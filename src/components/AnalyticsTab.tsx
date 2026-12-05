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
  type UpdateMode,
} from 'chart.js';
import {
  ArrowRight,
  Download,
  Droplets,
  FlaskConical,
  Loader2,
  RotateCcw,
  Sprout,
  Sun,
  Thermometer,
} from 'lucide-react';
import type {
  AnalyticsMetric,
  AnalyticsRange,
  ChartEventMarker,
  EventCategory,
  EventItem,
  HistoryPoint,
  MarkerEventCategory,
  PumpFlowRates,
  ReservoirEstimates,
  ReservoirTankEstimate,
  Settings,
  StoredReading,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';
import {
  cToF,
  classifyEventCategory,
  computePumpUsage,
  formatDaysRemaining,
  formatLocalTime,
  formatRelativeAge,
  formatTempValue,
  formatVolumeMl,
  historyPointsToCsv,
  mapEventsToChartMarkers,
  readingsToCsv,
} from '../utils/greenhouseRules';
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
  isViewer?: boolean;
  readings: StoredReading[];
  events: EventItem[];
  telemetry: Telemetry | null;
  lastUpdatedMs: number | null;
  settings: Settings;
  tempUnit: TempUnit;
  isDark: boolean;
  pumpFlowRates: PumpFlowRates;
  reservoirEstimates: ReservoirEstimates;
  onMarkReservoirRefilled: (kind: 'water' | 'fert') => void;
  onNavigateControls?: () => void;
}

interface MetricConfig {
  id: AnalyticsMetric;
  name: string;
  styleLabel: string;
  lightColor: string;
  darkColor: string;
  dash: number[];
  Icon: typeof Thermometer;
}

const METRICS: MetricConfig[] = [
  {
    id: 'temp',
    name: 'Temperature',
    styleLabel: 'Solid',
    lightColor: '#9E332B',
    darkColor: '#D4726A',
    dash: [],
    Icon: Thermometer,
  },
  {
    id: 'hum',
    name: 'Humidity',
    styleLabel: 'Dashed',
    lightColor: '#3D6A75',
    darkColor: '#7AA7B3',
    dash: [8, 5],
    Icon: Droplets,
  },
  {
    id: 'soil',
    name: 'Soil Moisture',
    styleLabel: 'Dotted',
    lightColor: '#2A4734',
    darkColor: '#7E9E87',
    dash: [2, 5],
    Icon: Sprout,
  },
  {
    id: 'light',
    name: 'Ambient Light',
    styleLabel: 'Dash-dot',
    lightColor: '#9A5B25',
    darkColor: '#C99053',
    dash: [10, 4, 2, 4],
    Icon: Sun,
  },
];

const RANGES: AnalyticsRange[] = ['1h', '24h', '7d'];

const MARKER_META: Record<
  MarkerEventCategory,
  {
    label: string;
    glyph: string;
    lightColor: string;
    darkColor: string;
    textClass: string;
  }
> = {
  water: {
    label: 'Water',
    glyph: 'W',
    lightColor: '#2A4734',
    darkColor: '#7E9E87',
    textClass: 'text-[#2E5A3C] dark:text-[#7E9E87]',
  },
  fert: {
    label: 'Fertiliser',
    glyph: 'F',
    lightColor: '#5C6B43',
    darkColor: '#A3B884',
    textClass: 'text-[#5C6B43] dark:text-[#A3B884]',
  },
  vent: {
    label: 'Vent',
    glyph: 'V',
    lightColor: '#5C615B',
    darkColor: '#8F948C',
    textClass: 'text-[#686D66] dark:text-[#8F948C]',
  },
  alert: {
    label: 'Alerts',
    glyph: '!',
    lightColor: '#9E332B',
    darkColor: '#D4726A',
    textClass: 'text-[#9E332B] dark:text-[#D4726A]',
  },
};

const MARKER_CATEGORIES: MarkerEventCategory[] = ['water', 'fert', 'vent', 'alert'];

type LedgerFilter = 'all' | MarkerEventCategory;

const LEDGER_FILTERS: Array<{ id: LedgerFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'water', label: 'Water' },
  { id: 'fert', label: 'Fertiliser' },
  { id: 'vent', label: 'Vent' },
  { id: 'alert', label: 'Alerts' },
];

function formatLedgerTimestamp(tsMs: number, nowMs: number): string {
  const ageMs = nowMs - tsMs;
  if (ageMs >= 20 * 3600_000) {
    const d = new Date(tsMs);
    return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  return formatLocalTime(tsMs);
}

interface ReservoirPanelProps {
  title: string;
  Icon: typeof Droplets;
  estimate: ReservoirTankEstimate;
  onMarkRefilled: () => void;
  isViewer: boolean;
  isDark: boolean;
  nowMs: number;
  todaySummary: string;
  weekSummary: string;
  allTimeSummary: string;
}

function ReservoirPanel({
  title,
  Icon,
  estimate,
  onMarkRefilled,
  isViewer,
  isDark,
  nowMs,
  todaySummary,
  weekSummary,
  allTimeSummary,
}: ReservoirPanelProps) {
  const isEmptySensor = estimate.status === 'empty-sensor';
  const isEmptyEst = estimate.status === 'empty-estimate';
  const isLow = estimate.status === 'low';

  const statusTextClass =
    isEmptySensor || isEmptyEst
      ? 'text-[#9E332B] dark:text-[#D4726A]'
      : isLow
        ? 'text-[#9A5B25] dark:text-[#C99053]'
        : 'text-[#2E5A3C] dark:text-[#7E9E87]';

  const barFillHex =
    isEmptySensor || isEmptyEst
      ? isDark
        ? '#D4726A'
        : '#9E332B'
      : isLow
        ? isDark
          ? '#C99053'
          : '#9A5B25'
        : isDark
          ? '#7E9E87'
          : '#2A4734';

  const barTrackHex = isDark ? '#2B2F2B' : '#DCD8CE';
  const clampedPct = Math.max(0, Math.min(100, estimate.remainingPct));

  const burnRateLabel =
    estimate.burnSource === 'history'
      ? `~${formatVolumeMl(estimate.dailyBurnMl)}/day`
      : estimate.burnSource === 'schedule'
        ? `~${estimate.dailyBurnMl.toFixed(1)} mL/day (schedule)`
        : 'No recent burn';

  return (
    <div className="p-5 flex flex-col justify-between gap-5">
      <div className="space-y-3.5">
        {/* Tank Title + Mark Refilled action */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
            <Icon className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
            <span>{title}</span>
          </div>

          {!isViewer && (
            <button
              type="button"
              onClick={onMarkRefilled}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] text-[11px] font-medium text-[#1C1F1C] dark:text-[#EAE6DF] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3 text-[#5C615B] dark:text-[#8F948C]" />
              <span>Mark refilled</span>
            </button>
          )}
        </div>

        {/* Remaining volume & Days-left headline */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {isEmptySensor ? (
            <div className="text-sm font-medium text-[#9E332B] dark:text-[#D4726A]">
              ● Empty (float switch)
            </div>
          ) : (
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {formatVolumeMl(estimate.remainingMl)}
              </span>
              <span className="font-mono text-xs text-[#686D66] dark:text-[#8F948C] tabular-nums">
                / {formatVolumeMl(estimate.capacityMl)} · {clampedPct}%
              </span>
            </div>
          )}

          <div className={`font-mono text-xs font-medium tabular-nums ${statusTextClass}`}>
            {isEmptySensor
              ? 'Refill required'
              : isEmptyEst
                ? '● Refill due'
                : estimate.daysRemaining !== null
                  ? `${formatDaysRemaining(estimate.daysRemaining)} left`
                  : 'Runway pending'}
          </div>
        </div>

        {/* Crisp 4px hairline progress rule via SVG (zero inline styles) */}
        <svg
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          className="w-full h-1.5 rounded-sm overflow-hidden block"
          role="progressbar"
          aria-label={`${title} estimated level`}
          aria-valuenow={clampedPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <rect x="0" y="0" width="100" height="4" fill={barTrackHex} />
          <rect
            x="0"
            y="0"
            width={clampedPct}
            height="4"
            fill={barFillHex}
            className="transition-all duration-300"
          />
        </svg>

        {/* Capacity & refill metadata row */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-[#686D66] dark:text-[#8F948C]">
          <span className="font-mono tabular-nums">
            Tank {formatVolumeMl(estimate.capacityMl)} · {burnRateLabel}
          </span>
          <span className="font-mono tabular-nums">
            Refill {formatRelativeAge(estimate.refilledAtMs, nowMs)}
          </span>
        </div>
      </div>

      {/* Dispensed usage ledger */}
      <dl className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-2 divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] text-xs">
        <div className="py-2 flex items-center justify-between gap-2">
          <dt className="text-[#686D66] dark:text-[#8F948C]">Since refill</dt>
          <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
            {formatVolumeMl(estimate.usedSinceRefillMl)} dispensed
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-2">
          <dt className="text-[#686D66] dark:text-[#8F948C]">Today</dt>
          <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
            {todaySummary}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-2">
          <dt className="text-[#686D66] dark:text-[#8F948C]">Last 7 days</dt>
          <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
            {weekSummary}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-2">
          <dt className="text-[#686D66] dark:text-[#8F948C]">Recorded log</dt>
          <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
            {allTimeSummary}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function AnalyticsTab({
  isDemo,
  isViewer = false,
  readings,
  events,
  telemetry,
  lastUpdatedMs,
  settings,
  tempUnit,
  isDark,
  pumpFlowRates,
  reservoirEstimates,
  onMarkReservoirRefilled,
  onNavigateControls,
}: AnalyticsTabProps) {
  const [range, setRange] = useState<AnalyticsRange>('24h');
  const [metric, setMetric] = useState<AnalyticsMetric>('temp');
  const [serverPoints, setServerPoints] = useState<HistoryPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);

  const [markerVisibility, setMarkerVisibility] = useState<
    Record<MarkerEventCategory, boolean>
  >({
    water: true,
    fert: true,
    vent: true,
    alert: true,
  });
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart<'line'> | null>(null);

  const activeMetric = METRICS.find((m) => m.id === metric) ?? METRICS[0];
  const activeStrokeColor = isDark
    ? activeMetric.darkColor
    : activeMetric.lightColor;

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

  const nowMs = Date.now();

  const filteredReadings = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === '1h'
        ? now - 3600_000
        : range === '24h'
          ? now - 24 * 3600_000
          : now - 7 * 24 * 3600_000;

    const raw = !isDemo
      ? serverPoints
          .filter((p) => p.t * 1000 >= cutoff)
          .map((p) => ({
            tsMs: p.t * 1000,
            temp: p.temp,
            hum: p.hum,
            soil: p.soil,
            light: p.light,
          }))
      : readings
          .filter((r) => r.tsMs >= cutoff)
          .map((r) => ({
            tsMs: r.tsMs,
            temp: r.temp,
            hum: r.hum,
            soil: r.soil,
            light: r.light,
          }));

    if (range === '1h' || raw.length <= 2) {
      return raw;
    }

    // Keep roughly uniform horizontal time spacing on 24h / 7d charts so high-frequency
    // recent ticks do not stretch the right half of the chart flat, while always keeping
    // the newest reading at the right tip.
    const minStepMs = range === '24h' ? 15 * 60_000 : 2 * 3600_000;
    const spaced: typeof raw = [];
    let lastKeptTs = -Infinity;
    for (let i = 0; i < raw.length - 1; i++) {
      const pt = raw[i];
      if (pt.tsMs - lastKeptTs >= minStepMs) {
        spaced.push(pt);
        lastKeptTs = pt.tsMs;
      }
    }
    spaced.push(raw[raw.length - 1]);
    return spaced;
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
      pts.push({ tsMs: r.tsMs, label, value: Number(val.toFixed(2)) });
    }
    return pts;
  }, [filteredReadings, metric, range, tempUnit]);

  // All markers in the active chart window (used for category counts in the toggle bar)
  const allRangeMarkers = useMemo(
    () =>
      mapEventsToChartMarkers(seriesPoints, events, {
        water: true,
        fert: true,
        vent: true,
        alert: true,
      }),
    [seriesPoints, events],
  );

  const markerCountsByCategory = useMemo(() => {
    const counts: Record<MarkerEventCategory, number> = {
      water: 0,
      fert: 0,
      vent: 0,
      alert: 0,
    };
    for (const m of allRangeMarkers) {
      for (const ev of m.events) {
        counts[ev.category] += 1;
      }
    }
    return counts;
  }, [allRangeMarkers]);

  const visibleMarkers = useMemo(
    () => mapEventsToChartMarkers(seriesPoints, events, markerVisibility),
    [seriesPoints, events, markerVisibility],
  );

  const plottedEventIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of visibleMarkers) {
      for (const ev of m.events) {
        set.add(ev.id);
      }
    }
    return set;
  }, [visibleMarkers]);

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
        barText: `Threshold ${val} °${tempUnit} · ${activeMetric.styleLabel} line`,
        lineLabel: `Limit ${val} °${tempUnit}`,
      };
    }
    if (metric === 'hum') {
      return {
        value: settings.humOpenPct,
        barText: `Threshold ${settings.humOpenPct} % · ${activeMetric.styleLabel} line`,
        lineLabel: `Limit ${settings.humOpenPct} %`,
      };
    }
    if (metric === 'soil') {
      return {
        value: settings.soilDryPct,
        barText: `Dry below ${settings.soilDryPct} % · ${activeMetric.styleLabel} line`,
        lineLabel: `Dry ${settings.soilDryPct} %`,
      };
    }
    return {
      value: null,
      barText: `No threshold · ${activeMetric.styleLabel} line`,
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

  const pumpUsage = useMemo(
    () => computePumpUsage(events, pumpFlowRates, Date.now()),
    [events, pumpFlowRates],
  );

  // Activity Ledger rows (newest first, filtered by category)
  const ledgerRows = useMemo(() => {
    const sorted = [...events].sort((a, b) => b.tsMs - a.tsMs);
    const enriched = sorted.map((ev) => ({
      ev,
      category: classifyEventCategory(ev),
    }));
    if (ledgerFilter === 'all') return enriched;
    return enriched.filter((row) => row.category === ledgerFilter);
  }, [events, ledgerFilter]);

  const hasSeriesPoints = seriesPoints.length > 0;

  const markersByIndex = useMemo(() => {
    const map = new Map<number, ChartEventMarker>();
    for (const m of visibleMarkers) {
      map.set(m.index, m);
    }
    return map;
  }, [visibleMarkers]);

  const chartStateRef = useRef({
    seriesPoints,
    activeMetric,
    activeStrokeColor,
    limitInfo,
    isDark,
    unitSuffix,
    visibleMarkers,
    markersByIndex,
    selectedEventId,
  });

  chartStateRef.current = {
    seriesPoints,
    activeMetric,
    activeStrokeColor,
    limitInfo,
    isDark,
    unitSuffix,
    visibleMarkers,
    markersByIndex,
    selectedEventId,
  };

  const prevChartContextRef = useRef<{
    metric: AnalyticsMetric;
    range: AnalyticsRange;
    tempUnit: TempUnit;
    isDark: boolean;
  } | null>(null);

  // Mount persistent Chart.js instance once whenever canvas becomes available
  useEffect(() => {
    if (!hasSeriesPoints) {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
      prevChartContextRef.current = null;
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initial = chartStateRef.current;

    const buildGradient = (strokeHex: string) => {
      const grad = ctx.createLinearGradient(0, 0, 0, 260);
      grad.addColorStop(0, `${strokeHex}28`);
      grad.addColorStop(1, `${strokeHex}00`);
      return grad;
    };

    const eventMarkersPlugin: Plugin<'line'> = {
      id: 'eventMarkersPlugin',
      afterDatasetsDraw(chart) {
        const st = chartStateRef.current;
        if (st.visibleMarkers.length === 0) return;
        const {
          ctx: c,
          chartArea,
          scales: { x },
        } = chart;
        if (!x || !chartArea) return;

        const bgFill = st.isDark ? '#1C1F1C' : '#EFECE6';
        const selectedTextFill = st.isDark ? '#141614' : '#F6F4EF';

        c.save();
        for (const marker of st.visibleMarkers) {
          const xPx = x.getPixelForValue(marker.index);
          if (xPx < chartArea.left - 1 || xPx > chartArea.right + 1) continue;

          const meta = MARKER_META[marker.primaryCategory];
          const color = st.isDark ? meta.darkColor : meta.lightColor;
          const isSelected =
            st.selectedEventId !== null &&
            marker.events.some((e) => e.id === st.selectedEventId);

          // Vertical hairline rule
          c.beginPath();
          c.setLineDash(isSelected ? [] : [3, 3]);
          c.strokeStyle = isSelected ? color : `${color}7A`;
          c.lineWidth = isSelected ? 1.75 : 1;
          c.moveTo(xPx, chartArea.top + 17);
          c.lineTo(xPx, chartArea.bottom);
          c.stroke();

          // Compact top-edge marker square
          const size = 15;
          const bx = Math.max(
            chartArea.left + 1,
            Math.min(chartArea.right - size - 1, xPx - size / 2),
          );
          const by = chartArea.top + 2;

          c.setLineDash([]);
          c.fillStyle = isSelected ? color : bgFill;
          c.strokeStyle = color;
          c.lineWidth = isSelected ? 1.25 : 1;
          c.beginPath();
          c.roundRect(bx, by, size, size, 3);
          c.fill();
          c.stroke();

          c.fillStyle = isSelected ? selectedTextFill : color;
          c.font = '600 9.5px "JetBrains Mono", monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(meta.glyph, bx + size / 2, by + size / 2 + 0.5);

          // Subtle multi-event dot when events share the same bucket
          if (marker.events.length > 1) {
            c.beginPath();
            c.fillStyle = color;
            c.arc(bx + size - 1.5, by + 1.5, 2.2, 0, Math.PI * 2);
            c.fill();
          }
        }
        c.restore();
      },
    };

    const limitLinePlugin: Plugin<'line'> = {
      id: 'limitLinePlugin',
      afterDatasetsDraw(chart) {
        const st = chartStateRef.current;
        if (st.limitInfo.value === null) return;
        const {
          ctx: c,
          chartArea,
          scales: { y },
        } = chart;
        if (!y || !chartArea) return;
        const yPx = y.getPixelForValue(st.limitInfo.value);
        if (yPx < chartArea.top - 4 || yPx > chartArea.bottom + 4) return;

        const limitColor = st.isDark ? '#C99053' : '#9A5B25';

        c.save();
        c.beginPath();
        c.setLineDash([5, 4]);
        c.strokeStyle = limitColor;
        c.lineWidth = 1.25;
        c.moveTo(chartArea.left, yPx);
        c.lineTo(chartArea.right, yPx);
        c.stroke();

        c.setLineDash([]);
        c.font = '500 10.5px "JetBrains Mono", monospace';
        c.textAlign = 'left';
        c.textBaseline = 'alphabetic';
        const labelText = st.limitInfo.lineLabel;
        const textWidth = c.measureText(labelText).width;
        const boxW = textWidth + 10;
        const boxH = 18;
        const boxX = chartArea.right - boxW - 4;
        const boxY = Math.max(chartArea.top + 22, yPx - boxH - 4);
        c.fillStyle = st.isDark
          ? 'rgba(28, 31, 28, 0.94)'
          : 'rgba(246, 244, 239, 0.94)';
        c.strokeStyle = limitColor;
        c.lineWidth = 0.9;
        c.beginPath();
        c.roundRect(boxX, boxY, boxW, boxH, 4);
        c.fill();
        c.stroke();
        c.fillStyle = limitColor;
        c.fillText(labelText, boxX + 5, boxY + 12.5);
        c.restore();
      },
    };

    const gridColor = initial.isDark ? '#2B2F2B' : '#DCD8CE';
    const tickColor = initial.isDark ? '#8F948C' : '#686D66';
    const vals = initial.seriesPoints.map((p) => p.value);
    const minVal = vals.length > 0 ? Math.min(...vals) : 0;
    const maxVal = vals.length > 0 ? Math.max(...vals) : 100;
    const suggestedMin =
      initial.limitInfo.value !== null
        ? Math.min(minVal, initial.limitInfo.value) - 3
        : minVal - 3;
    const suggestedMax =
      initial.limitInfo.value !== null
        ? Math.max(maxVal, initial.limitInfo.value) + 4
        : maxVal + 4;

    const chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: initial.seriesPoints.map((p) => p.label),
        datasets: [
          {
            label: initial.activeMetric.name,
            data: initial.seriesPoints.map((p) => p.value),
            borderColor: initial.activeStrokeColor,
            borderWidth: 2,
            borderCapStyle: 'round',
            borderJoinStyle: 'round',
            borderDash: initial.activeMetric.dash,
            backgroundColor: buildGradient(initial.activeStrokeColor),
            fill: true,
            cubicInterpolationMode: 'default',
            tension: 0.42,
            pointRadius: 0,
            pointHoverRadius: 4.5,
            pointHoverBackgroundColor: initial.activeStrokeColor,
            pointHoverBorderColor: initial.isDark ? '#141614' : '#F6F4EF',
            pointHoverBorderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        devicePixelRatio: Math.max(
          typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
          2,
        ),
        animation: {
          duration: 0,
        },
        transitions: {
          morph: {
            animation: {
              duration: 850,
              easing: 'easeInOutQuart',
            },
          },
          tick: {
            animation: {
              duration: 550,
              easing: 'easeOutCubic',
            },
          },
        },
        onClick: (event, _elements, chartInstance) => {
          const st = chartStateRef.current;
          if (st.visibleMarkers.length === 0) return;
          const clickX = event.x;
          if (typeof clickX !== 'number') return;
          const xScale = chartInstance.scales.x;
          if (!xScale) return;

          let closest: ChartEventMarker | null = null;
          let bestDist = 18;
          for (const m of st.visibleMarkers) {
            const dist = Math.abs(xScale.getPixelForValue(m.index) - clickX);
            if (dist < bestDist) {
              bestDist = dist;
              closest = m;
            }
          }
          if (closest && closest.events[0]) {
            const targetId = closest.events[0].id;
            setSelectedEventId((prev) => (prev === targetId ? null : targetId));
          }
        },
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1C1F1C',
            titleColor: '#EAE6DF',
            bodyColor: '#EAE6DF',
            borderColor: '#2B2F2B',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              title: (items) => {
                const st = chartStateRef.current;
                const idx = items[0]?.dataIndex ?? 0;
                const pt = st.seriesPoints[idx];
                return pt ? formatLocalTime(pt.tsMs) : '';
              },
              label: (item) => {
                const st = chartStateRef.current;
                const rawY = item.parsed.y;
                const formatted =
                  typeof rawY === 'number' && Number.isFinite(rawY)
                    ? rawY.toFixed(st.activeMetric.id === 'temp' ? 1 : 0)
                    : item.formattedValue;
                return `${st.activeMetric.name}: ${formatted} ${st.unitSuffix}`;
              },
              afterBody: (items) => {
                const st = chartStateRef.current;
                const idx = items[0]?.dataIndex;
                if (typeof idx !== 'number') return [];
                const hit =
                  st.markersByIndex.get(idx) ??
                  st.markersByIndex.get(idx - 1) ??
                  st.markersByIndex.get(idx + 1);
                if (!hit) return [];
                return hit.events
                  .slice(0, 3)
                  .map(
                    (ev) =>
                      `• ${MARKER_META[ev.category].label}: ${ev.text}`,
                  );
              },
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
              callback: (v) => `${v} ${chartStateRef.current.unitSuffix}`,
            },
          },
        },
      },
      plugins: [eventMarkersPlugin, limitLinePlugin],
    });

    chartRef.current = chart;
    prevChartContextRef.current = {
      metric,
      range,
      tempUnit,
      isDark,
    };

    return () => {
      chart.destroy();
      chartRef.current = null;
      prevChartContextRef.current = null;
    };
    // Intentionally mount/unmount only when canvas appears or disappears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSeriesPoints]);

  // Update chart in-place: slow smooth warp on metric/range switch, forward glide on live ticks
  useEffect(() => {
    const chart = chartRef.current;
    const canvas = canvasRef.current;
    if (!chart || !canvas || seriesPoints.length === 0) return;

    const prevCtx = prevChartContextRef.current;
    const isMetricOrRangeChange =
      prevCtx !== null &&
      (prevCtx.metric !== metric ||
        prevCtx.range !== range ||
        prevCtx.tempUnit !== tempUnit);
    const isThemeChange = prevCtx !== null && prevCtx.isDark !== isDark;

    const ctx = canvas.getContext('2d');
    const dataset = chart.data.datasets[0];
    if (dataset) {
      dataset.label = activeMetric.name;
      dataset.data = seriesPoints.map((p) => p.value);
      dataset.borderColor = activeStrokeColor;
      dataset.borderDash = activeMetric.dash;
      dataset.pointHoverBackgroundColor = activeStrokeColor;
      dataset.pointHoverBorderColor = isDark ? '#141614' : '#F6F4EF';
      if (ctx) {
        const gradient = ctx.createLinearGradient(0, 0, 0, 260);
        gradient.addColorStop(0, `${activeStrokeColor}28`);
        gradient.addColorStop(1, `${activeStrokeColor}00`);
        dataset.backgroundColor = gradient;
      }
    }
    chart.data.labels = seriesPoints.map((p) => p.label);

    const gridColor = isDark ? '#2B2F2B' : '#DCD8CE';
    const tickColor = isDark ? '#8F948C' : '#686D66';
    const vals = seriesPoints.map((p) => p.value);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const suggestedMin =
      limitInfo.value !== null
        ? Math.min(minVal, limitInfo.value) - 3
        : minVal - 3;
    const suggestedMax =
      limitInfo.value !== null
        ? Math.max(maxVal, limitInfo.value) + 4
        : maxVal + 4;

    if (chart.options.scales?.x?.ticks) {
      chart.options.scales.x.ticks.color = tickColor;
    }
    if (chart.options.scales?.y) {
      chart.options.scales.y.suggestedMin = Math.floor(suggestedMin);
      chart.options.scales.y.suggestedMax = Math.ceil(suggestedMax);
      if (chart.options.scales.y.grid) {
        chart.options.scales.y.grid.color = gridColor;
      }
      if (chart.options.scales.y.ticks) {
        chart.options.scales.y.ticks.color = tickColor;
      }
    }

    prevChartContextRef.current = {
      metric,
      range,
      tempUnit,
      isDark,
    };

    if (isThemeChange || prevCtx === null) {
      chart.update('none');
    } else if (isMetricOrRangeChange) {
      chart.update('morph' as UpdateMode);
    } else {
      chart.update('tick' as UpdateMode);
    }
  }, [
    seriesPoints,
    metric,
    range,
    tempUnit,
    activeMetric,
    activeStrokeColor,
    limitInfo,
    isDark,
  ]);

  // Repaint event markers & highlights instantly without re-animating the line
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.draw();
  }, [visibleMarkers, selectedEventId]);

  const handleDownloadCsv = async () => {
    setDownloadingCsv(true);
    try {
      let csv = '';
      if (isDemo) {
        const rangeMs =
          range === '1h'
            ? 3600_000
            : range === '24h'
              ? 24 * 3600_000
              : 7 * 24 * 3600_000;
        const cutoff = Date.now() - rangeMs;
        const filtered = readings.filter((r) => r.tsMs >= cutoff);
        csv = readingsToCsv(filtered);
      } else {
        try {
          const res = await fetchHistory(range);
          csv = historyPointsToCsv(res.points);
        } catch {
          csv = historyPointsToCsv(serverPoints);
        }
      }

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `verdant-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingCsv(false);
    }
  };

  const toggleMarkerCategory = (cat: MarkerEventCategory) => {
    setMarkerVisibility((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const renderCategoryIndicator = (cat: EventCategory) => {
    if (cat === 'system') {
      return (
        <span className="text-[11px] font-medium text-[#686D66] dark:text-[#8F948C] whitespace-nowrap">
          System
        </span>
      );
    }
    const meta = MARKER_META[cat];
    const rowLabel = cat === 'alert' ? 'Alert' : meta.label;
    return (
      <span className={`text-[11px] font-medium whitespace-nowrap ${meta.textClass}`}>
        ● {rowLabel}
      </span>
    );
  };

  return (
    <div className="space-y-10">
      {/* Main Sensor History section */}
      <section className="space-y-5">
        {/* Header row */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
          <div>
            <h2 className="font-serif-editorial text-2xl sm:text-3xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Sensor History
            </h2>
            <p className="text-xs sm:text-sm text-[#686D66] dark:text-[#8F948C] mt-1">
              Chamber telemetry curves correlated with target thresholds and
              hardware events
            </p>
          </div>

          {/* Range selector + CSV export */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Chart time range"
              className="inline-flex items-center rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-1"
            >
              {RANGES.map((r) => {
                const active = range === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className={`min-h-[32px] px-3 rounded font-mono text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                        : 'text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={downloadingCsv}
              onClick={() => void handleDownloadCsv()}
              className="min-h-[40px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {downloadingCsv ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5C615B] dark:text-[#8F948C]" />
              ) : (
                <Download className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
              )}
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Four metric selectors */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {METRICS.map((m) => {
            const isSelected = metric === m.id;
            const Icon = m.Icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-md border flex items-center justify-between gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734] ${
                  isSelected
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6]/70 dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isSelected
                        ? 'opacity-90'
                        : 'text-[#5C615B] dark:text-[#8F948C]'
                    }`}
                  />
                  <span className="font-medium text-xs sm:text-sm truncate">
                    {m.name}
                  </span>
                </div>
                <span
                  className={`font-mono text-[11px] shrink-0 ${
                    isSelected
                      ? 'text-[#F6F4EF]/80 dark:text-[#141614]/75'
                      : 'text-[#686D66] dark:text-[#8F948C]'
                  }`}
                >
                  {m.styleLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Reading & Event Marker Overlay Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-[#686D66] dark:text-[#8F948C]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>
              Live reading:{' '}
              <strong className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {liveReadingText}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] tabular-nums">
              {limitInfo.barText}
            </span>
          </div>

          <div
            role="group"
            aria-label="Chart event marker overlays"
            className="flex flex-wrap items-center gap-x-3 gap-y-1"
          >
            <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
              Markers:
            </span>
            {MARKER_CATEGORIES.map((cat) => {
              const meta = MARKER_META[cat];
              const enabled = markerVisibility[cat];
              const count = markerCountsByCategory[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={enabled}
                  onClick={() => toggleMarkerCategory(cat)}
                  className={`inline-flex items-center gap-1.5 text-[11px] transition-opacity cursor-pointer whitespace-nowrap ${
                    enabled
                      ? 'text-[#1C1F1C] dark:text-[#EAE6DF]'
                      : 'text-[#686D66] dark:text-[#8F948C] opacity-45 line-through'
                  }`}
                >
                  <span
                    className={`inline-flex items-center justify-center w-4 h-4 rounded-[3px] border font-mono text-[9.5px] font-semibold leading-none ${
                      cat === 'alert'
                        ? 'border-[#9E332B] dark:border-[#D4726A] text-[#9E332B] dark:text-[#D4726A]'
                        : cat === 'water'
                          ? 'border-[#2A4734] dark:border-[#7E9E87] text-[#2A4734] dark:text-[#7E9E87]'
                          : cat === 'fert'
                            ? 'border-[#5C6B43] dark:border-[#A3B884] text-[#5C6B43] dark:text-[#A3B884]'
                            : 'border-[#5C615B] dark:border-[#8F948C] text-[#5C615B] dark:text-[#8F948C]'
                    }`}
                  >
                    {meta.glyph}
                  </span>
                  <span>{meta.label}</span>
                  <span className="font-mono text-[10px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Chart panel + flattened Min/Max/Average ledger */}
        <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] overflow-hidden">
          <div className="bg-[#EFECE6] dark:bg-[#1C1F1C] p-4 sm:p-5">
            <div className="h-[270px] sm:h-[310px] w-full relative">
              {historyLoading && seriesPoints.length === 0 ? (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-[#686D66] dark:text-[#8F948C]">
                  Loading sensor history...
                </div>
              ) : seriesPoints.length === 0 ? (
                <div className="absolute inset-0 flex items-center justify-center text-center px-6 text-xs sm:text-sm text-[#686D66] dark:text-[#8F948C]">
                  No telemetry recorded for this window. Connect the ESP32 bus to
                  begin logging.
                </div>
              ) : (
                <canvas ref={canvasRef} />
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#DCD8CE] dark:divide-[#2B2F2B] border-t border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614]">
            <div className="py-3.5 px-3 text-center">
              <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                Minimum ({range})
              </div>
              <div className="mt-1 font-mono text-sm sm:text-base font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {stats.min} {stats.min === '--' ? '' : unitSuffix}
              </div>
            </div>
            <div className="py-3.5 px-3 text-center">
              <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                Maximum ({range})
              </div>
              <div className="mt-1 font-mono text-sm sm:text-base font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {stats.max} {stats.max === '--' ? '' : unitSuffix}
              </div>
            </div>
            <div className="py-3.5 px-3 text-center">
              <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                Average ({range})
              </div>
              <div className="mt-1 font-mono text-sm sm:text-base font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {stats.avg} {stats.avg === '--' ? '' : unitSuffix}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Filterable Activity Ledger */}
      <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-7 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Activity Ledger
            </h3>
            <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-1">
              Select a plotted entry to highlight its vertical marker on the
              chart above
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
              {ledgerRows.length}{' '}
              {ledgerRows.length === 1 ? 'entry' : 'entries'}
            </span>
            {selectedEventId && (
              <button
                type="button"
                onClick={() => setSelectedEventId(null)}
                className="text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
              >
                Clear highlight
              </button>
            )}
            <div
              role="group"
              aria-label="Filter activity ledger by category"
              className="inline-flex flex-wrap items-center rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-1"
            >
              {LEDGER_FILTERS.map((f) => {
                const active = ledgerFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLedgerFilter(f.id)}
                    className={`min-h-[28px] px-2.5 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                        : 'text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614] overflow-hidden">
          {ledgerRows.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[#686D66] dark:text-[#8F948C]">
              No logged events match this filter yet.
            </div>
          ) : (
            <div className="max-h-[300px] overflow-y-auto divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
              {ledgerRows.map(({ ev, category }) => {
                const isPlotted = plottedEventIds.has(ev.id);
                const isHighlighted = selectedEventId === ev.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    disabled={!isPlotted}
                    onClick={() =>
                      setSelectedEventId((prev) =>
                        prev === ev.id ? null : ev.id,
                      )
                    }
                    className={`w-full text-left px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1 text-xs transition-colors ${
                      isHighlighted
                        ? 'bg-[#EFECE6] dark:bg-[#1C1F1C]'
                        : isPlotted
                          ? 'hover:bg-[#EFECE6]/60 dark:hover:bg-[#1C1F1C]/60 cursor-pointer'
                          : 'cursor-default'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums shrink-0 w-32 whitespace-nowrap">
                        {formatLedgerTimestamp(ev.tsMs, nowMs)}
                      </span>
                      <span className="w-20 shrink-0">
                        {renderCategoryIndicator(category)}
                      </span>
                      <span className="text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                        {ev.text}
                      </span>
                    </div>

                    <span
                      className={`font-mono text-[10px] shrink-0 whitespace-nowrap ${
                        isHighlighted
                          ? 'font-medium text-[#2A4734] dark:text-[#7E9E87]'
                          : isPlotted
                            ? 'text-[#686D66] dark:text-[#8F948C]'
                            : 'text-[#686D66]/55 dark:text-[#8F948C]/50'
                      }`}
                    >
                      {isHighlighted
                        ? '● Highlighted'
                        : isPlotted
                          ? `On ${range} chart`
                          : category === 'system'
                            ? 'Log only'
                            : `Outside ${range}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Reservoirs & Pump Usage Ledger */}
      <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-7 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Reservoirs &amp; Pump Usage
            </h3>
            <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-1">
              Estimated remaining tank volume, days until refill, and calibrated
              pump delivery totals
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#686D66] dark:text-[#8F948C]">
            <span className="font-mono text-[11px] tabular-nums">
              Water {pumpFlowRates.waterMlPerSec} mL/s · Fert{' '}
              {pumpFlowRates.fertMlPerSec} mL/s
            </span>
            {!isViewer && onNavigateControls && (
              <button
                type="button"
                onClick={onNavigateControls}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>Calibrate in Controls</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#DCD8CE] dark:divide-[#2B2F2B]">
            <ReservoirPanel
              title="Water Reservoir"
              Icon={Droplets}
              estimate={reservoirEstimates.water}
              onMarkRefilled={() => onMarkReservoirRefilled('water')}
              isViewer={isViewer}
              isDark={isDark}
              nowMs={nowMs}
              todaySummary={`${formatVolumeMl(pumpUsage.today.waterMl)} · ${pumpUsage.today.waterRuns} ${pumpUsage.today.waterRuns === 1 ? 'run' : 'runs'} (${pumpUsage.today.waterSeconds} s)`}
              weekSummary={`${formatVolumeMl(pumpUsage.week.waterMl)} · ${pumpUsage.week.waterRuns} ${pumpUsage.week.waterRuns === 1 ? 'run' : 'runs'} (${pumpUsage.week.waterSeconds} s)`}
              allTimeSummary={`${formatVolumeMl(pumpUsage.allTime.waterMl)} · ${pumpUsage.allTime.waterRuns} ${pumpUsage.allTime.waterRuns === 1 ? 'run' : 'runs'}`}
            />

            <ReservoirPanel
              title="Liquid Fertiliser"
              Icon={FlaskConical}
              estimate={reservoirEstimates.fert}
              onMarkRefilled={() => onMarkReservoirRefilled('fert')}
              isViewer={isViewer}
              isDark={isDark}
              nowMs={nowMs}
              todaySummary={`${formatVolumeMl(pumpUsage.today.fertMl)} · ${pumpUsage.today.fertRuns} ${pumpUsage.today.fertRuns === 1 ? 'dose' : 'doses'} (${pumpUsage.today.fertSeconds} s)`}
              weekSummary={`${formatVolumeMl(pumpUsage.week.fertMl)} · ${pumpUsage.week.fertRuns} ${pumpUsage.week.fertRuns === 1 ? 'dose' : 'doses'} (${pumpUsage.week.fertSeconds} s)`}
              allTimeSummary={`${formatVolumeMl(pumpUsage.allTime.fertMl)} · ${pumpUsage.allTime.fertRuns} ${pumpUsage.allTime.fertRuns === 1 ? 'dose' : 'doses'}`}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
