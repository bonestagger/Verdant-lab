import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  CategoryScale,
  type Plugin,
} from 'chart.js';
import { Droplets, Sprout, Sun, Thermometer } from 'lucide-react';
import type {
  AnalyticsMetric,
  AnalyticsRange,
  HistoryPoint,
  Settings,
  StoredReading,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';
import { cToF, formatLocalTime, formatTempValue } from '../utils/greenhouseRules';
import { fetchHistory } from '../lib/apiClient';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
);

interface AnalyticsTabProps {
  isDemo: boolean;
  readings: StoredReading[];
  telemetry: Telemetry | null;
  lastUpdatedMs: number | null;
  settings: Settings;
  tempUnit: TempUnit;
  isDark: boolean;
}

interface MetricConfig {
  id: AnalyticsMetric;
  name: string;
  styleLabel: string;
  color: string;
  dash: number[];
  Icon: typeof Thermometer;
}

const METRICS: MetricConfig[] = [
  {
    id: 'temp',
    name: 'Temperature',
    styleLabel: 'Solid',
    color: '#f87171',
    dash: [],
    Icon: Thermometer,
  },
  {
    id: 'hum',
    name: 'Humidity',
    styleLabel: 'Dashed',
    color: '#38bdf8',
    dash: [8, 5],
    Icon: Droplets,
  },
  {
    id: 'soil',
    name: 'Soil Moisture',
    styleLabel: 'Dotted',
    color: '#4ade80',
    dash: [2, 5],
    Icon: Sprout,
  },
  {
    id: 'light',
    name: 'Light Level',
    styleLabel: 'Dash-dot',
    color: '#facc15',
    dash: [10, 4, 2, 4],
    Icon: Sun,
  },
];

const RANGES: AnalyticsRange[] = ['1h', '24h', '7d'];

export function AnalyticsTab({
  isDemo,
  readings,
  telemetry,
  lastUpdatedMs,
  settings,
  tempUnit,
  isDark,
}: AnalyticsTabProps) {
  const [range, setRange] = useState<AnalyticsRange>('24h');
  const [metric, setMetric] = useState<AnalyticsMetric>('temp');
  const [serverPoints, setServerPoints] = useState<HistoryPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart<'line'> | null>(null);

  const activeMetric = METRICS.find((m) => m.id === metric) ?? METRICS[0];

  // Load history from server in live mode when range changes
  useEffect(() => {
    if (isDemo) {
      setServerPoints([]);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    fetchHistory(range)
      .then((res) => {
        if (!cancelled) {
          setServerPoints(Array.isArray(res.points) ? res.points : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerPoints([]);
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isDemo, range]);

  // Append newest telemetry reading from GET /api/state as it arrives in live mode
  useEffect(() => {
    if (isDemo || !telemetry || !lastUpdatedMs) return;
    const newestT = Math.floor(lastUpdatedMs / 1000);
    setServerPoints((prev) => {
      const last = prev[prev.length - 1];
      if (last && newestT - last.t < 20) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          t: newestT,
          temp: telemetry.temp,
          hum: telemetry.hum,
          soil: telemetry.soil,
          light: telemetry.light,
        };
        return updated;
      }
      return [
        ...prev,
        {
          t: newestT,
          temp: telemetry.temp,
          hum: telemetry.hum,
          soil: telemetry.soil,
          light: telemetry.light,
        },
      ].slice(-1600);
    });
  }, [isDemo, telemetry, lastUpdatedMs]);

  const filteredReadings = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === '1h'
        ? now - 3600_000
        : range === '24h'
          ? now - 24 * 3600_000
          : now - 7 * 24 * 3600_000;

    if (!isDemo) {
      return serverPoints
        .filter((p) => p.t * 1000 >= cutoff)
        .map((p) => ({
          tsMs: p.t * 1000,
          temp: p.temp,
          hum: p.hum,
          soil: p.soil,
          light: p.light,
        }));
    }

    return readings
      .filter((r) => r.tsMs >= cutoff)
      .map((r) => ({
        tsMs: r.tsMs,
        temp: r.temp,
        hum: r.hum,
        soil: r.soil,
        light: r.light,
      }));
  }, [isDemo, serverPoints, readings, range]);

  const seriesPoints = useMemo(() => {
    const pts: Array<{ tsMs: number; label: string; value: number }> = [];
    for (const r of filteredReadings) {
      let val: number | null = null;
      if (metric === 'temp') {
        val = r.temp === null ? null : tempUnit === 'F' ? cToF(r.temp) : r.temp;
      } else if (metric === 'hum') {
        val = r.hum;
      } else if (metric === 'soil') {
        val = r.soil;
      } else {
        val = r.light;
      }
      if (val === null || !Number.isFinite(val)) continue;
      const d = new Date(r.tsMs);
      const label =
        range === '7d'
          ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
            ' ' +
            d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      pts.push({ tsMs: r.tsMs, label, value: Number(val.toFixed(1)) });
    }
    return pts;
  }, [filteredReadings, metric, range, tempUnit]);

  const stats = useMemo(() => {
    if (seriesPoints.length === 0) {
      return { min: '--', max: '--', avg: '--' };
    }
    let min = seriesPoints[0].value;
    let max = seriesPoints[0].value;
    let sum = 0;
    for (const p of seriesPoints) {
      if (p.value < min) min = p.value;
      if (p.value > max) max = p.value;
      sum += p.value;
    }
    const decimals = metric === 'temp' ? 1 : 0;
    return {
      min: min.toFixed(decimals),
      max: max.toFixed(decimals),
      avg: (sum / seriesPoints.length).toFixed(decimals),
    };
  }, [seriesPoints, metric]);

  const unitSuffix = metric === 'temp' ? `°${tempUnit}` : '%';

  const limitInfo = useMemo(() => {
    if (metric === 'temp') {
      const val =
        tempUnit === 'F'
          ? Math.round(cToF(settings.tempOpenC))
          : settings.tempOpenC;
      return {
        value: val,
        barText: `Limit Line: ${val} °${tempUnit} | ${activeMetric.styleLabel} line`,
        lineLabel: `Limit: ${val} °${tempUnit}`,
      };
    }
    if (metric === 'hum') {
      return {
        value: settings.humOpenPct,
        barText: `Limit Line: ${settings.humOpenPct} % | ${activeMetric.styleLabel} line`,
        lineLabel: `Limit: ${settings.humOpenPct} %`,
      };
    }
    if (metric === 'soil') {
      return {
        value: settings.soilDryPct,
        barText: `Dry below: ${settings.soilDryPct} % | ${activeMetric.styleLabel} line`,
        lineLabel: `Dry: ${settings.soilDryPct} %`,
      };
    }
    return {
      value: null,
      barText: `No limit line | ${activeMetric.styleLabel} line`,
      lineLabel: '',
    };
  }, [metric, settings, tempUnit, activeMetric.styleLabel]);

  const liveReadingText = useMemo(() => {
    if (!telemetry) return '--';
    if (metric === 'temp') {
      return telemetry.temp === null
        ? '--'
        : `${formatTempValue(telemetry.temp, tempUnit, 1)} °${tempUnit}`;
    }
    if (metric === 'hum') {
      return telemetry.hum === null ? '--' : `${Math.round(telemetry.hum)} %`;
    }
    if (metric === 'soil') {
      return telemetry.soilOk ? `${telemetry.soil} %` : '--';
    }
    return `${telemetry.light} %`;
  }, [telemetry, metric, tempUnit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, `${activeMetric.color}40`);
    gradient.addColorStop(1, `${activeMetric.color}00`);

    const limitLinePlugin: Plugin<'line'> = {
      id: 'limitLinePlugin',
      afterDatasetsDraw(chart) {
        if (limitInfo.value === null) return;
        const {
          ctx: c,
          chartArea,
          scales: { y },
        } = chart;
        if (!y || !chartArea) return;
        const yPx = y.getPixelForValue(limitInfo.value);
        if (yPx < chartArea.top - 4 || yPx > chartArea.bottom + 4) return;

        c.save();
        c.beginPath();
        c.setLineDash([6, 4]);
        c.strokeStyle = '#f59e0b';
        c.lineWidth = 1.5;
        c.moveTo(chartArea.left, yPx);
        c.lineTo(chartArea.right, yPx);
        c.stroke();

        // Small label at right end
        c.setLineDash([]);
        c.font = '600 11px "JetBrains Mono", monospace';
        const labelText = limitInfo.lineLabel;
        const textWidth = c.measureText(labelText).width;
        const boxW = textWidth + 10;
        const boxH = 18;
        const boxX = chartArea.right - boxW - 4;
        const boxY = Math.max(chartArea.top + 2, yPx - boxH - 4);
        c.fillStyle = isDark ? 'rgba(18, 21, 31, 0.92)' : 'rgba(255, 255, 255, 0.92)';
        c.strokeStyle = 'rgba(245, 158, 11, 0.6)';
        c.lineWidth = 1;
        c.beginPath();
        c.roundRect(boxX, boxY, boxW, boxH, 5);
        c.fill();
        c.stroke();
        c.fillStyle = '#f59e0b';
        c.fillText(labelText, boxX + 5, boxY + 12.5);
        c.restore();
      },
    };

    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';
    const tickColor = isDark ? '#8d95a8' : '#64748b';

    const vals = seriesPoints.map((p) => p.value);
    const minVal = vals.length > 0 ? Math.min(...vals) : 0;
    const maxVal = vals.length > 0 ? Math.max(...vals) : 100;
    const suggestedMin =
      limitInfo.value !== null ? Math.min(minVal, limitInfo.value) - 3 : minVal - 3;
    const suggestedMax =
      limitInfo.value !== null ? Math.max(maxVal, limitInfo.value) + 3 : maxVal + 3;

    chartRef.current = new Chart(ctx, {
      type: 'line',
      data: {
        labels: seriesPoints.map((p) => p.label),
        datasets: [
          {
            label: activeMetric.name,
            data: seriesPoints.map((p) => p.value),
            borderColor: activeMetric.color,
            borderWidth: 2.25,
            borderDash: activeMetric.dash,
            backgroundColor: gradient,
            fill: true,
            tension: 0.32,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: activeMetric.color,
            pointHoverBorderColor: isDark ? '#0a0c14' : '#ffffff',
            pointHoverBorderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: isDark ? '#181c29' : '#0f172a',
            titleColor: '#f3f5f9',
            bodyColor: '#f3f5f9',
            borderColor: '#232838',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              title: (items) => {
                const idx = items[0]?.dataIndex ?? 0;
                const pt = seriesPoints[idx];
                return pt ? formatLocalTime(pt.tsMs) : '';
              },
              label: (item) =>
                `${activeMetric.name}: ${item.formattedValue} ${unitSuffix}`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: {
              color: tickColor,
              maxTicksLimit: 7,
              font: { family: 'JetBrains Mono, monospace', size: 10 },
            },
          },
          y: {
            suggestedMin: Math.floor(suggestedMin),
            suggestedMax: Math.ceil(suggestedMax),
            border: { display: false, dash: [4, 4] },
            grid: {
              color: gridColor,
            },
            ticks: {
              color: tickColor,
              font: { family: 'JetBrains Mono, monospace', size: 10 },
              callback: (v) => `${v} ${unitSuffix}`,
            },
          },
        },
      },
      plugins: [limitLinePlugin],
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [seriesPoints, activeMetric, limitInfo, isDark, unitSuffix]);

  return (
    <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-6 shadow-sm">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-rose-500 dark:text-[#f87171]">
            <Thermometer className="w-4 h-4" />
          </span>
          <div>
            <h2 className="font-semibold text-base sm:text-lg text-slate-900 dark:text-[#f3f5f9]">
              Sensor Trends &amp; Colorblind-Safe Analytics
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8d95a8]">
              Paired with distinct line styles, glyph icons, and exact numerical
              readouts
            </p>
          </div>
        </div>

        {/* 1h / 24h / 7d segmented control (default 24h) */}
        <div
          role="group"
          aria-label="Chart time range"
          className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-100 dark:bg-[#181c29] p-1"
        >
          {RANGES.map((r) => {
            const active = range === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`min-h-[34px] px-3 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] shadow-xs'
                    : 'text-slate-600 dark:text-[#8d95a8] hover:text-slate-900 dark:hover:text-[#f3f5f9]'
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>
      </div>

      {/* Four metric selector tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {METRICS.map((m) => {
          const isSelected = metric === m.id;
          const Icon = m.Icon;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setMetric(m.id)}
              className={`min-h-[54px] px-3.5 py-2.5 rounded-[12px] border flex items-center justify-between gap-2 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                isSelected
                  ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                  : 'bg-slate-50 dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-[#37405a]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Icon
                  className="w-4 h-4 shrink-0"
                  style={{ color: isSelected ? undefined : m.color }}
                />
                <span className="font-medium text-xs sm:text-sm truncate">
                  {m.name}
                </span>
              </div>
              <span
                className={`font-mono text-[11px] shrink-0 ${
                  isSelected
                    ? 'text-slate-300 dark:text-slate-600'
                    : 'text-slate-500 dark:text-[#8d95a8]'
                }`}
              >
                {m.styleLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live Reading bar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-4 py-2.5 mb-4 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
        <div>
          <span className="text-slate-500 dark:text-[#8d95a8] mr-1.5">
            Live Reading:
          </span>
          <strong className="text-slate-900 dark:text-[#f3f5f9] font-bold">
            {liveReadingText}
          </strong>
        </div>
        <div className="text-slate-600 dark:text-[#8d95a8]">{limitInfo.barText}</div>
      </div>

      {/* Chart panel */}
      <div className="rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#0d1019] p-3 sm:p-4">
        <div className="h-[270px] sm:h-[310px] w-full relative">
          {historyLoading && seriesPoints.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-slate-500 dark:text-[#8d95a8]">
              Loading sensor history...
            </div>
          ) : seriesPoints.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-slate-500 dark:text-[#8d95a8]">
              Waiting for sensor history in this time range...
            </div>
          ) : (
            <canvas ref={canvasRef} />
          )}
        </div>
      </div>

      {/* Min / Max / Average row */}
      <div className="mt-4 grid grid-cols-3 gap-3">
        <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 text-center">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
            Min ({range})
          </div>
          <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
            {stats.min} {stats.min === '--' ? '' : unitSuffix}
          </div>
        </div>
        <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 text-center">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
            Max ({range})
          </div>
          <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
            {stats.max} {stats.max === '--' ? '' : unitSuffix}
          </div>
        </div>
        <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 text-center">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
            Average ({range})
          </div>
          <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
            {stats.avg} {stats.avg === '--' ? '' : unitSuffix}
          </div>
        </div>
      </div>
    </section>
  );
}
