import { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  HeartPulse,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import type {
  ConnectionStatus,
  PhotoCheckResult,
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
import { analyzeLeafPhoto } from '../lib/apiClient';
import { getDemoLeafPhotoResult } from '../utils/demoSimulator';

interface HealthScannerTabProps {
  telemetry: Telemetry | null;
  settings: Settings;
  status: ConnectionStatus;
  lastUpdatedMs: number | null;
  readings: StoredReading[];
  activeStage: StageProfile | null;
  isDemo: boolean;
  plantName: string;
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
  telemetry,
  settings,
  status,
  lastUpdatedMs,
  readings,
  activeStage,
  isDemo,
  plantName,
  onAskAmyHealth,
}: HealthScannerTabProps) {
  const [lastScanMs, setLastScanMs] = useState<number>(() => Date.now());
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoResult, setPhotoResult] = useState<PhotoCheckResult | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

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
    const wifiStatus: DiagStatus = !telemetry || !isOnlineOrDemo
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
          : 'Check the DHT22 wiring on GPIO 4',
      },
      {
        id: 'soil',
        label: 'Capacitive soil sensor',
        status: !telemetry ? 'Warning' : soilOk ? 'OK' : 'Fault',
        detail: soilOk
          ? `${telemetry?.soil}% (raw ${telemetry?.soilRaw})`
          : 'Raw reading out of range',
        tip: soilOk
          ? 'Soil probe reading cleanly on GPIO 34.'
          : 'Check the soil sensor wire on GPIO 34',
      },
      {
        id: 'light',
        label: 'LDR light sensor',
        status: stuckLight ? 'Warning' : telemetry ? 'OK' : 'Warning',
        detail: telemetry ? `${telemetry.light}% light` : 'No data',
        tip: stuckLight
          ? 'Light stayed at 0% or 100% for an hour — check the 10 kΩ divider on GPIO 35.'
          : 'Photoresistor reading is varying normally.',
      },
      {
        id: 'wifi',
        label: 'Wi-Fi signal strength',
        status: wifiStatus,
        detail: telemetry ? `${rssiLabel} (${telemetry.rssi} dBm)` : '--',
        tip:
          wifiStatus === 'OK'
            ? 'Strong wireless link to router.'
            : 'Move the ESP32 closer to Wi-Fi if telemetry drops.',
      },
      {
        id: 'connection',
        label: 'Device connection',
        status: isOnlineOrDemo ? 'OK' : 'Fault',
        detail: isOnlineOrDemo
          ? `${status === 'demo' ? 'Demo active' : 'Online'} · ${formatTimeAgoSeconds(lastUpdatedMs, lastScanMs)}`
          : `Offline · ${formatTimeAgoSeconds(lastUpdatedMs, lastScanMs)}`,
        tip: isOnlineOrDemo
          ? 'HTTPS device sync arriving on schedule.'
          : 'Check USB/5 V power, Wi-Fi credentials, SERVER_URL, and DEVICE_KEY.',
      },
      {
        id: 'water-tank',
        label: 'Water tank',
        status: !telemetry
          ? 'Warning'
          : telemetry.waterTank
            ? 'OK'
            : 'Fault',
        detail: !telemetry
          ? 'Unknown'
          : telemetry.waterTank
            ? 'Water present'
            : 'EMPTY',
        tip: !telemetry
          ? 'Waiting for tank float switch telemetry on GPIO 32.'
          : telemetry.waterTank
            ? 'Float switch on GPIO 32 reports water available.'
            : 'Tank empty: refill it',
      },
      {
        id: 'fert-tank',
        label: 'Fertiliser tank',
        status: !telemetry
          ? 'Warning'
          : telemetry.fertTank
            ? 'OK'
            : 'Fault',
        detail: !telemetry
          ? 'Unknown'
          : telemetry.fertTank
            ? 'Liquid present'
            : 'EMPTY',
        tip: !telemetry
          ? 'Waiting for tank float switch telemetry on GPIO 33.'
          : telemetry.fertTank
            ? 'Float switch on GPIO 33 reports nutrient available.'
            : 'Tank empty: refill it',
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
            ? 'None'
            : FAULT_INFO[telemetry.fault].title,
        tip: !telemetry
          ? 'Waiting for safety status telemetry.'
          : telemetry.fault === 'none'
            ? 'No safety lockout active — automatic mode is allowed to run.'
            : FAULT_INFO[telemetry.fault].whatToCheck,
      },
      {
        id: 'actuators',
        label: 'Pumps & lid servo',
        status: telemetry ? 'OK' : 'Warning',
        detail: telemetry
          ? `Lid ${telemetry.lid} · Water ${telemetry.water ? 'ON' : 'idle'} · Fert ${telemetry.fert ? 'ON' : 'idle'}`
          : 'Unknown state',
        tip:
          telemetry?.fault && telemetry.fault !== 'none'
            ? 'Automatic mode is stopped by safety lockout; manual buttons still work.'
            : telemetry?.mode === 'manual'
              ? 'Manual mode active — auto lid/watering is paused.'
              : 'Auto control loop guarding pumps and servo.',
      },
    ];
  }, [telemetry, stuckLight, isOnlineOrDemo, status, lastUpdatedMs, lastScanMs]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoError(null);
    setPhotoResult(null);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setPhotoError('Could not read that image file.');
        return;
      }
      setPhotoPreviewUrl(dataUrl);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      const mimeType = file.type || 'image/jpeg';

      setPhotoLoading(true);
      try {
        if (isDemo) {
          await new Promise((resolve) => window.setTimeout(resolve, 250));
          setPhotoResult(getDemoLeafPhotoResult(plantName));
        } else {
          const data = await analyzeLeafPhoto({
            imageBase64: base64,
            mimeType,
            plantName,
            activeStageName: activeStage?.name ?? null,
          });
          setPhotoResult({
            whatISee: data.whatISee,
            likelyCauses: data.likelyCauses,
            whatToTry: data.whatToTry,
          });
        }
      } catch (err) {
        setPhotoError(
          err instanceof Error ? err.message : 'Unable to inspect photo right now.',
        );
      } finally {
        setPhotoLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // Ring geometry
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (health.score / 100) * circumference;
  const ringStroke =
    health.label === 'Critical'
      ? '#f87171'
      : health.score >= 85
        ? '#34d399'
        : health.score >= 65
          ? '#38bdf8'
          : health.score >= 40
            ? '#f59e0b'
            : '#f87171';

  const statusBadgeStyle: Record<DiagStatus, string> = {
    OK: 'bg-emerald-500/15 text-emerald-700 dark:text-[#34d399] border-emerald-500/30',
    Warning:
      'bg-amber-500/15 text-amber-700 dark:text-[#f59e0b] border-amber-500/30',
    Fault:
      'bg-rose-500/15 text-rose-700 dark:text-[#f87171] border-rose-500/30',
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Plant Health Score card */}
        <section className="lg:col-span-5 rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                PLANT HEALTH SCORE
              </h2>
            </div>
            <button
              type="button"
              onClick={onAskAmyHealth}
              className="min-h-[38px] px-3.5 rounded-xl font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Ask Amy</span>
            </button>
          </div>

          <div className="flex flex-col items-center py-3">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90">
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  strokeWidth="10"
                  className="stroke-slate-200 dark:stroke-[#1d2233]"
                />
                <circle
                  cx="66"
                  cy="66"
                  r={radius}
                  fill="none"
                  stroke={ringStroke}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={offset}
                  style={{ transition: 'stroke-dashoffset 450ms ease' }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-bold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {health.score}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  {health.label}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#232838]">
            <h3 className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8] mb-2">
              What is affecting the score
            </h3>
            {health.issues.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2 text-xs text-emerald-700 dark:text-[#34d399]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Temperature, humidity, soil, and sensors are all inside your
                  target range.
                </span>
              </div>
            ) : (
              <ul className="space-y-2">
                {health.issues.map((issue) => (
                  <li
                    key={issue.id}
                    className={`rounded-xl border p-2.5 text-xs flex items-start gap-2 ${
                      issue.severity === 'fault'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-[#f87171]'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-[#f59e0b]'
                    }`}
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Sensor Scanner card */}
        <section className="lg:col-span-7 rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                SENSOR SCANNER
              </h2>
              <p className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8] mt-0.5 tabular-nums">
                Last scan: {formatLocalTime(lastScanMs)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastScanMs(Date.now())}
              className="min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Run scan</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {rows.map((row) => (
              <div
                key={row.id}
                className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-slate-900 dark:text-[#f3f5f9]">
                      {row.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8] tabular-nums">
                      {row.detail}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#8d95a8] mt-0.5">
                    {row.tip}
                  </p>
                </div>

                <span
                  className={`self-start sm:self-center shrink-0 font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-md border ${statusBadgeStyle[row.status]}`}
                >
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Optional Photo check card */}
      <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
            <div>
              <h2 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-[#f3f5f9]">
                Leaf Photo Check (Optional)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8d95a8]">
                Upload a leaf photo for Amy to inspect alongside your greenhouse
                sensors. Photos stay in memory only and are never saved.
              </p>
            </div>
          </div>

          <label className="min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white">
            <Upload className="w-4 h-4" />
            <span>Choose leaf photo</span>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoSelect}
              className="sr-only"
            />
          </label>
        </div>

        {photoLoading && (
          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-4 text-xs text-slate-600 dark:text-[#8d95a8]">
            Amy is looking at your leaf photo and comparing it with live sensor
            data...
          </div>
        )}

        {photoError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-[#f87171]">
            {photoError}
          </div>
        )}

        {(photoPreviewUrl || photoResult) && (
          <div className="mt-3 grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            {photoPreviewUrl && (
              <div className="md:col-span-4 rounded-xl overflow-hidden border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29]">
                <img
                  src={photoPreviewUrl}
                  alt="Uploaded leaf for plant check"
                  className="w-full h-48 object-cover"
                />
              </div>
            )}

            {photoResult && (
              <div className="md:col-span-8 space-y-2.5">
                <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-600 dark:text-[#34d399] mb-1">
                    What I can see
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-[#f3f5f9]">
                    {photoResult.whatISee}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-amber-600 dark:text-[#f59e0b] mb-1">
                    Likely causes
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-[#f3f5f9]">
                    {photoResult.likelyCauses}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-sky-600 dark:text-[#38bdf8] mb-1">
                    What to try
                  </div>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-[#f3f5f9]">
                    {photoResult.whatToTry}
                  </p>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  This is a helpful guess, not a doctor&apos;s diagnosis.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
