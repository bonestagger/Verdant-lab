import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  HeartPulse,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  ConnectionStatus,
  Settings,
  StageProfile,
  StoredReading,
  Telemetry,
} from '../types/greenhouse';
import {
  FAULT_INFO,
  computeHealthScore,
  formatLocalTime,
  formatRssiLabel,
  formatTimeAgoSeconds,
  isLightSensorStuck,
} from '../utils/greenhouseRules';

interface HealthScannerTabProps {
  open: boolean;
  onClose: () => void;
  telemetry: Telemetry | null;
  settings: Settings;
  status: ConnectionStatus;
  lastUpdatedMs: number | null;
  readings: StoredReading[];
  activeStage: StageProfile | null;
  onAskAmyHealth: () => void;
}

type DiagStatus = 'OK' | 'Warning' | 'Fault';

interface DiagnosticRow {
  id: string;
  label: string;
  status: DiagStatus;
  detail: string;
  tip: string;
}

export function HealthScannerTab({
  open,
  onClose,
  telemetry,
  settings,
  status,
  lastUpdatedMs,
  readings,
  activeStage,
  onAskAmyHealth,
}: HealthScannerTabProps) {
  const [lastScanMs, setLastScanMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!open) return;
    setLastScanMs(Date.now());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const isOnlineOrDemo = status === 'online' || status === 'demo';

  const health = useMemo(
    () =>
      computeHealthScore({
        telemetry,
        settings,
        isOnlineOrDemo,
        activeStage,
      }),
    [telemetry, settings, isOnlineOrDemo, activeStage],
  );

  const stuckLight = useMemo(
    () => isLightSensorStuck(readings, lastScanMs),
    [readings, lastScanMs],
  );

  const rows: DiagnosticRow[] = useMemo(() => {
    const dhtOk = Boolean(
      telemetry && telemetry.temp !== null && telemetry.hum !== null,
    );
    const soilOk = Boolean(telemetry && telemetry.soilOk);
    const rssiLabel = telemetry ? formatRssiLabel(telemetry.rssi) : '--';
    const wifiStatus: DiagStatus =
      !telemetry || !isOnlineOrDemo
        ? 'Warning'
        : rssiLabel === 'Weak'
          ? 'Warning'
          : 'OK';

    return [
      {
        id: 'dht22',
        label: 'DHT22 temperature & humidity',
        status: !telemetry ? 'Warning' : dhtOk ? 'OK' : 'Fault',
        detail: dhtOk
          ? `${telemetry?.temp?.toFixed(1)} °C · ${Math.round(telemetry?.hum ?? 0)}% RH`
          : 'No valid reading',
        tip: dhtOk
          ? 'Sensor responding normally on GPIO 4.'
          : 'Check the DHT22 wiring on GPIO 4.',
      },
      {
        id: 'soil',
        label: 'Capacitive soil probe',
        status: !telemetry ? 'Warning' : soilOk ? 'OK' : 'Fault',
        detail: soilOk
          ? `${telemetry?.soil}% (raw ${telemetry?.soilRaw})`
          : 'Raw reading out of range',
        tip: soilOk
          ? 'Soil probe reading cleanly on GPIO 34.'
          : 'Check the soil sensor wire on GPIO 34.',
      },
      {
        id: 'light',
        label: 'LDR ambient light sensor',
        status: stuckLight ? 'Warning' : telemetry ? 'OK' : 'Warning',
        detail: telemetry ? `${telemetry.light}% light` : 'No signal',
        tip: stuckLight
          ? 'Light remained at 0% or 100% for an hour — inspect the 10 kΩ divider on GPIO 35.'
          : 'Photoresistor reading is varying normally.',
      },
      {
        id: 'wifi',
        label: 'Wi-Fi signal strength',
        status: wifiStatus,
        detail: telemetry ? `${rssiLabel} (${telemetry.rssi} dBm)` : '--',
        tip:
          wifiStatus === 'OK'
            ? 'Steady wireless link to router.'
            : 'Move the ESP32 closer to Wi-Fi if telemetry drops.',
      },
      {
        id: 'connection',
        label: 'Controller sync',
        status: isOnlineOrDemo ? 'OK' : 'Fault',
        detail: isOnlineOrDemo
          ? `${status === 'demo' ? 'Demo active' : 'Online'} · ${formatTimeAgoSeconds(lastUpdatedMs, lastScanMs)}`
          : `Offline · ${formatTimeAgoSeconds(lastUpdatedMs, lastScanMs)}`,
        tip: isOnlineOrDemo
          ? 'HTTPS device sync arriving on schedule.'
          : 'Check 5 V power, Wi-Fi credentials, SERVER_URL, and DEVICE_KEY.',
      },
      {
        id: 'water-tank',
        label: 'Water reservoir',
        status: !telemetry
          ? 'Warning'
          : telemetry.waterTank
            ? 'OK'
            : 'Fault',
        detail: !telemetry
          ? 'Unknown'
          : telemetry.waterTank
            ? 'Water present'
            : 'Empty',
        tip: !telemetry
          ? 'Waiting for float switch telemetry on GPIO 32.'
          : telemetry.waterTank
            ? 'Float switch on GPIO 32 reports water available.'
            : 'Reservoir empty — refill before watering.',
      },
      {
        id: 'fert-tank',
        label: 'Fertiliser reservoir',
        status: !telemetry
          ? 'Warning'
          : telemetry.fertTank
            ? 'OK'
            : 'Fault',
        detail: !telemetry
          ? 'Unknown'
          : telemetry.fertTank
            ? 'Liquid present'
            : 'Empty',
        tip: !telemetry
          ? 'Waiting for float switch telemetry on GPIO 33.'
          : telemetry.fertTank
            ? 'Float switch on GPIO 33 reports nutrient available.'
            : 'Reservoir empty — refill nutrient bottle.',
      },
      {
        id: 'safety-lockout',
        label: 'Safety lockout',
        status: !telemetry
          ? 'Warning'
          : telemetry.fault === 'none'
            ? 'OK'
            : 'Fault',
        detail: !telemetry
          ? 'Unknown'
          : telemetry.fault === 'none'
            ? 'Clear'
            : FAULT_INFO[telemetry.fault].title,
        tip: !telemetry
          ? 'Waiting for safety telemetry.'
          : telemetry.fault === 'none'
            ? 'No safety lockout active — automatic control loop enabled.'
            : FAULT_INFO[telemetry.fault].whatToCheck,
      },
      {
        id: 'actuators',
        label: 'Pumps & exhaust servo',
        status: telemetry ? 'OK' : 'Warning',
        detail: telemetry
          ? `Lid ${telemetry.lid} · Water ${telemetry.water ? 'on' : 'idle'} · Fert ${telemetry.fert ? 'on' : 'idle'}`
          : 'Unknown state',
        tip:
          telemetry?.fault && telemetry.fault !== 'none'
            ? 'Automatic mode paused by safety lockout; manual controls remain available.'
            : telemetry?.mode === 'manual'
              ? 'Manual mode active — automatic vent and irrigation are paused.'
              : 'Automatic control loop active.',
      },
    ];
  }, [telemetry, stuckLight, isOnlineOrDemo, status, lastUpdatedMs, lastScanMs]);

  if (!open) return null;

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (health.score / 100) * circumference;
  const ringStrokeClass =
    health.label === 'Critical' || health.score < 40
      ? 'stroke-[#9E332B] dark:stroke-[#D4726A]'
      : health.score >= 65
        ? 'stroke-[#2A4734] dark:stroke-[#7E9E87]'
        : 'stroke-[#9A5B25] dark:stroke-[#C99053]';

  const statusTextClass: Record<DiagStatus, string> = {
    OK: 'text-[#2E5A3C] dark:text-[#7E9E87]',
    Warning: 'text-[#9A5B25] dark:text-[#C99053]',
    Fault: 'text-[#9E332B] dark:text-[#D4726A]',
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex justify-end bg-[#1C1F1C]/35 dark:bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Plant Health and Sensor Diagnostics"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="w-full max-w-lg h-full bg-[#F6F4EF] dark:bg-[#141614] border-l border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <HeartPulse className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                Health &amp; Sensor Diagnostics
              </h2>
              <p className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                Checked {formatLocalTime(lastScanMs)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setLastScanMs(Date.now())}
              aria-label="Re-check diagnostics"
              title="Re-check"
              className="min-w-[36px] min-h-[36px] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Close diagnostics"
              onClick={onClose}
              className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Score + Ask Amy summary */}
          <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6]/70 dark:bg-[#1C1F1C] p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 92 92" className="w-full h-full -rotate-90">
                  <circle
                    cx="46"
                    cy="46"
                    r={radius}
                    fill="none"
                    strokeWidth="6"
                    className="stroke-[#DCD8CE] dark:stroke-[#2B2F2B]"
                  />
                  <circle
                    cx="46"
                    cy="46"
                    r={radius}
                    fill="none"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={offset}
                    className={`${ringStrokeClass} transition-all duration-500`}
                  />
                </svg>
                <span className="absolute font-mono text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {health.score}
                </span>
              </div>

              <div className="min-w-0">
                <div className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  {health.label}
                </div>
                <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-0.5 leading-relaxed">
                  {health.issues.length === 0
                    ? 'All sensors and climate bands are within target.'
                    : `${health.issues.length} active ${health.issues.length === 1 ? 'observation' : 'observations'} to review.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onAskAmyHealth();
              }}
              className="min-h-[34px] px-3 rounded-md font-medium text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099]"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Ask Amy</span>
            </button>
          </div>

          {/* Active Observations */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-medium text-[#686D66] dark:text-[#8F948C]">
              Observations
            </h3>
            {health.issues.length === 0 ? (
              <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[#2E5A3C] dark:text-[#7E9E87]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Temperature, humidity, soil moisture, and hardware links are
                  all operating normally.
                </span>
              </div>
            ) : (
              <ul className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                {health.issues.map((issue) => (
                  <li
                    key={issue.id}
                    className={`px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                      issue.severity === 'fault'
                        ? 'text-[#9E332B] dark:text-[#D4726A]'
                        : 'text-[#9A5B25] dark:text-[#C99053]'
                    }`}
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{issue.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Hardware Bus Diagnostics */}
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-[#686D66] dark:text-[#8F948C]">
              Hardware Checklist
            </h3>
            <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] border-t border-[#DCD8CE] dark:border-[#2B2F2B]">
              {rows.map((row) => (
                <div
                  key={row.id}
                  className="py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-medium text-xs text-[#1C1F1C] dark:text-[#EAE6DF]">
                        {row.label}
                      </span>
                      <span className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                        {row.detail}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#686D66] dark:text-[#8F948C] mt-0.5 leading-relaxed">
                      {row.tip}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${statusTextClass[row.status]}`}
                  >
                    ● {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
