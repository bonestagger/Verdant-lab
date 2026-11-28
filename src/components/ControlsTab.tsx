import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Droplets,
  FlaskConical,
  Gauge,
  OctagonX,
  RotateCcw,
  Save,
  Sun,
  Wind,
} from 'lucide-react';
import type {
  CommandPayload,
  ConnectionStatus,
  EditableSettingKey,
  Settings,
  StageProfile,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';
import {
  SETTINGS_RANGES,
  cToF,
  formatTempValue,
  getChangedSettingsKeys,
  validateSettings,
} from '../utils/greenhouseRules';
import { StageProfilesCard } from './StageProfilesCard';

interface ControlsTabProps {
  telemetry: Telemetry | null;
  settings: Settings;
  draftSettings: Settings;
  onChangeDraftSettings: (next: Settings) => void;
  status: ConnectionStatus;
  tempUnit: TempUnit;
  activeStage: StageProfile | null;
  customStages: StageProfile[];
  isViewer?: boolean;
  onApplyStage: (stage: StageProfile, cmd: CommandPayload) => void;
  onSaveCustomStage: (name: string) => void;
  onDeleteCustomStage: (id: string) => void;
  onSendCommand: (cmd: CommandPayload) => void;
  pumpCooldownUntilMs: number;
}

export function ControlsTab({
  telemetry,
  settings,
  draftSettings,
  onChangeDraftSettings,
  status,
  tempUnit,
  activeStage,
  customStages,
  isViewer = false,
  onApplyStage,
  onSaveCustomStage,
  onDeleteCustomStage,
  onSendCommand,
  pumpCooldownUntilMs,
}: ControlsTabProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [waterRunSec, setWaterRunSec] = useState(settings.waterSeconds);
  const [fertRunSec, setFertRunSec] = useState(settings.fertSeconds);
  const [confirmPump, setConfirmPump] = useState<{
    type: 'water' | 'fert';
    seconds: number;
  } | null>(null);
  const [confirmMode, setConfirmMode] = useState<'auto' | 'manual' | null>(null);
  const [confirmCalibrate, setConfirmCalibrate] = useState<
    'soilDry' | 'soilWet' | null
  >(null);

  useEffect(() => {
    setWaterRunSec(settings.waterSeconds);
  }, [settings.waterSeconds]);

  useEffect(() => {
    setFertRunSec(settings.fertSeconds);
  }, [settings.fertSeconds]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const isOffline =
    status === 'offline' ||
    status === 'connecting' ||
    status === 'not-configured';
  const controlsLocked = isOffline || isViewer;
  const waterTankEmpty = telemetry?.waterTank === false;
  const fertTankEmpty = telemetry?.fertTank === false;
  const pumpCoolingDown = nowMs < pumpCooldownUntilMs;
  const maxPump = Math.max(1, Math.min(15, settings.maxPumpSeconds || 15));
  const mode = telemetry?.mode ?? 'auto';
  const lidOpen = telemetry?.lid === 'open';

  const changedKeys = getChangedSettingsKeys(settings, draftSettings);
  const GROW_KEYS: EditableSettingKey[] = [
    'growMode',
    'growBright',
    'growOnBelowPct',
    'growStartHour',
    'growEndHour',
    'growColor',
  ];
  const CLIMATE_KEYS: EditableSettingKey[] = [
    'soilDryPct',
    'waterSeconds',
    'fertSeconds',
    'fertEveryHours',
    'tempOpenC',
    'tempCloseC',
    'humOpenPct',
    'humClosePct',
  ];

  const changedClimateKeys: Partial<Record<EditableSettingKey, number>> = {};
  for (const k of CLIMATE_KEYS) {
    if (changedKeys[k] !== undefined) changedClimateKeys[k] = changedKeys[k];
  }
  const changedGrowKeys: Partial<Record<EditableSettingKey, number>> = {};
  for (const k of GROW_KEYS) {
    if (changedKeys[k] !== undefined) changedGrowKeys[k] = changedKeys[k];
  }

  const hasUnsavedChanges = Object.keys(changedClimateKeys).length > 0;
  const hasUnsavedGrowChanges = Object.keys(changedGrowKeys).length > 0;
  const validationErrors = validateSettings(draftSettings);
  const growValidationErrors = validationErrors.filter((e) =>
    e.toLowerCase().includes('grow light'),
  );
  const climateValidationErrors = validationErrors.filter(
    (e) => !e.toLowerCase().includes('grow light'),
  );

  const handlePumpTrigger = (type: 'water' | 'fert', seconds: number) => {
    if (controlsLocked || pumpCoolingDown) return;
    if (type === 'water' && waterTankEmpty) return;
    if (type === 'fert' && fertTankEmpty) return;
    if (seconds >= 10) {
      setConfirmPump({ type, seconds });
      return;
    }
    onSendCommand({ cmd: type, seconds });
  };

  const handleSaveSetpoints = () => {
    if (
      controlsLocked ||
      !hasUnsavedChanges ||
      climateValidationErrors.length > 0
    ) {
      return;
    }
    onSendCommand({ cmd: 'settings', ...changedClimateKeys });
  };

  const handleRevertSetpoints = () => {
    if (isViewer) return;
    const reverted = { ...draftSettings };
    for (const k of CLIMATE_KEYS) {
      reverted[k] = settings[k];
    }
    onChangeDraftSettings(reverted);
  };

  const handleSaveGrowLight = () => {
    if (
      controlsLocked ||
      !hasUnsavedGrowChanges ||
      growValidationErrors.length > 0
    ) {
      return;
    }
    onSendCommand({ cmd: 'settings', ...changedGrowKeys });
  };

  const handleRevertGrowLight = () => {
    if (isViewer) return;
    const reverted = { ...draftSettings };
    for (const k of GROW_KEYS) {
      reverted[k] = settings[k];
    }
    onChangeDraftSettings(reverted);
  };

  const updateDraft = (key: EditableSettingKey, val: number) => {
    if (isViewer) return;
    onChangeDraftSettings({ ...draftSettings, [key]: val });
  };

  const formatHourLabel = (hour: number) =>
    `${String(hour).padStart(2, '0')}:00`;

  return (
    <div className="space-y-5">
      <StageProfilesCard
        settings={settings}
        activeStage={activeStage}
        customStages={customStages}
        tempUnit={tempUnit}
        isOffline={isOffline}
        isViewer={isViewer}
        onApplyStage={onApplyStage}
        onSaveCustomStage={onSaveCustomStage}
        onDeleteCustomStage={onDeleteCustomStage}
      />

      {isViewer ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-[#f59e0b]">
          View only. Ask the owner for control access.
        </div>
      ) : (
        isOffline && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-[#f59e0b]">
            Device is offline — pump, lid, and setpoint controls are disabled
            until telemetry resumes.
          </div>
        )
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column: Actuators + sticky STOP PUMPS */}
        <div className="lg:col-span-5 space-y-5">
          {/* IRRIGATION card */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                  IRRIGATION
                </h2>
              </div>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() =>
                  setConfirmMode(mode === 'auto' ? 'manual' : 'auto')
                }
                className={`min-h-[34px] px-3 rounded-full border font-mono text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  telemetry?.fault && telemetry.fault !== 'none'
                    ? 'border-rose-500/45 bg-rose-500/20 text-rose-700 dark:text-[#f87171] font-semibold'
                    : mode === 'auto'
                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-[#34d399]'
                      : 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-[#f59e0b]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    telemetry?.fault && telemetry.fault !== 'none'
                      ? 'bg-[#f87171] animate-pulse'
                      : mode === 'auto'
                        ? 'bg-[#34d399]'
                        : 'bg-[#f59e0b]'
                  }`}
                />
                <span>
                  {telemetry?.fault && telemetry.fault !== 'none'
                    ? 'LOCKED - auto stopped'
                    : mode === 'auto'
                      ? 'Auto Loop Active'
                      : 'Manual Mode'}
                </span>
              </button>
            </div>

            <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  Irrigation Water Pump
                </div>
                <div className="font-mono text-xs text-slate-500 dark:text-[#8d95a8] tabular-nums">
                  {settings.waterSeconds} s cycle
                  {telemetry?.water ? ' · Running now' : ''}
                </div>
                {waterTankEmpty && (
                  <div className="mt-1 font-mono text-[11px] font-semibold text-rose-600 dark:text-[#f87171]">
                    Water tank empty
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={controlsLocked || pumpCoolingDown || waterTankEmpty}
                onClick={() => handlePumpTrigger('water', waterRunSec)}
                className="min-h-[44px] px-4 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {telemetry?.water ? 'Running...' : 'Water Now'}
              </button>
            </div>

            <div className="mt-3.5">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="manual-water-sec"
                  className="text-slate-600 dark:text-[#8d95a8]"
                >
                  Run for
                </label>
                <span className="font-mono font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {waterRunSec} s
                </span>
              </div>
              <input
                id="manual-water-sec"
                type="range"
                min={1}
                max={maxPump}
                step={1}
                disabled={controlsLocked}
                value={waterRunSec}
                onChange={(e) => setWaterRunSec(Number(e.target.value))}
                className="w-full gg-slider cursor-pointer disabled:opacity-45"
              />
            </div>
          </section>

          {/* Liquid Fertilizer Dosing Pump card */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-amber-500 dark:text-[#f59e0b]" />
                <h2 className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  Liquid Fertilizer Dosing Pump
                </h2>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-md border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
                {settings.fertSeconds} s / dose
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8d95a8] mb-3.5">
              Delivers a timed nutrient pulse via Relay 2. Only one pump runs at
              a time to protect the 5 V supply.
            </p>

            <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  Liquid Plant Nutrient
                </div>
                <div className="font-mono text-xs text-slate-500 dark:text-[#8d95a8] tabular-nums">
                  Every {Math.round(settings.fertEveryHours / 24)} days
                  {telemetry?.fert ? ' · Dosing now' : ''}
                </div>
                {fertTankEmpty && (
                  <div className="mt-1 font-mono text-[11px] font-semibold text-rose-600 dark:text-[#f87171]">
                    Fertiliser tank empty
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={controlsLocked || pumpCoolingDown || fertTankEmpty}
                onClick={() => handlePumpTrigger('fert', fertRunSec)}
                className="min-h-[44px] px-4 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {telemetry?.fert ? 'Dosing...' : 'Dose Fertilizer'}
              </button>
            </div>

            <div className="mt-3.5">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="manual-fert-sec"
                  className="text-slate-600 dark:text-[#8d95a8]"
                >
                  Dose time
                </label>
                <span className="font-mono font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {fertRunSec} s
                </span>
              </div>
              <input
                id="manual-fert-sec"
                type="range"
                min={1}
                max={maxPump}
                step={1}
                disabled={controlsLocked}
                value={fertRunSec}
                onChange={(e) => setFertRunSec(Number(e.target.value))}
                className="w-full gg-slider cursor-pointer disabled:opacity-45"
              />
            </div>
          </section>

          {/* Humidity Exhaust Lid (Servo Motor) card */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <Wind className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
                <h2 className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  Humidity Exhaust Lid (Servo Motor)
                </h2>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-md border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
                {lidOpen ? '90° aperture' : '0° aperture'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8d95a8] mb-3.5 leading-relaxed">
              Controls the physical servo angle of the lid to regulate humidity.
              Opening the lid lets out extra humidity and heat; sealing it keeps
              moisture inside.
            </p>

            <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  {lidOpen ? 'Open Chamber (90°)' : 'Sealed Chamber (0°)'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  Using lid buttons switches to Manual mode
                </div>
              </div>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() =>
                  onSendCommand({
                    cmd: 'lid',
                    state: lidOpen ? 'close' : 'open',
                  })
                }
                className="min-h-[44px] px-4 rounded-xl text-xs font-semibold shrink-0 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {lidOpen ? 'Seal Lid (0°)' : 'Open Lid (90°)'}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => onSendCommand({ cmd: 'lid', state: 'close' })}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  !lidOpen
                    ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                    : 'bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838]'
                }`}
              >
                0° Seal
              </button>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => onSendCommand({ cmd: 'lid', state: 'open' })}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  lidOpen
                    ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                    : 'bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838]'
                }`}
              >
                90° Open
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#232838] flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
              <span className="text-slate-500 dark:text-[#8d95a8]">
                Auto-Humidity Action:
              </span>
              <span className="font-mono text-[11px] text-slate-800 dark:text-[#f3f5f9] tabular-nums">
                Opens above {settings.humOpenPct}% or{' '}
                {formatTempValue(settings.tempOpenC, tempUnit, 0)}°{tempUnit} ·
                Closes below {settings.humClosePct}% and{' '}
                {formatTempValue(settings.tempCloseC, tempUnit, 0)}°{tempUnit}
              </span>
            </div>
          </section>

          {/* Soil Sensor Calibration card (v3.1) */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-emerald-500 dark:text-[#4ade80]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                  SOIL SENSOR CALIBRATION
                </h2>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8]">
                Stored on the ESP32
              </span>
            </div>

            <ol className="space-y-1.5 text-xs text-slate-600 dark:text-[#8d95a8] list-decimal pl-4 mb-3.5 leading-relaxed">
              <li>
                Take the soil sensor out and hold it in the air for 5 seconds,
                then press{' '}
                <strong className="text-slate-800 dark:text-[#f3f5f9]">
                  Save DRY point
                </strong>
                .
              </li>
              <li>
                Put the sensor in a glass of water up to the line for 5 seconds,
                then press{' '}
                <strong className="text-slate-800 dark:text-[#f3f5f9]">
                  Save WET point
                </strong>
                .
              </li>
            </ol>

            <div className="grid grid-cols-3 gap-2 mb-3.5">
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Live raw
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {telemetry ? telemetry.soilRaw : '--'}
                </div>
              </div>
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Dry point
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {telemetry ? telemetry.calDry : '--'}
                </div>
              </div>
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Wet point
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {telemetry ? telemetry.calWet : '--'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => setConfirmCalibrate('soilDry')}
                className="min-h-[44px] px-3 rounded-xl text-xs font-semibold cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Save DRY point
              </button>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => setConfirmCalibrate('soilWet')}
                className="min-h-[44px] px-3 rounded-xl text-xs font-semibold cursor-pointer border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-900 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#39425a] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Save WET point
              </button>
            </div>

            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-[#8d95a8]">
              The device refuses a result where Dry is not at least 300 above
              Wet.
            </p>
          </section>

          {/* GROW LIGHT card (v3.3.1 — keeps working during safety lockout) */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Sun className="w-4 h-4 text-amber-500 dark:text-[#f59e0b]" />
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                    GROW LIGHT
                  </h2>
                </div>
                <p
                  className={`font-mono text-[11px] mt-0.5 ${
                    hasUnsavedGrowChanges
                      ? 'text-amber-600 dark:text-[#f59e0b]'
                      : 'text-emerald-600 dark:text-[#34d399]'
                  }`}
                >
                  {hasUnsavedGrowChanges
                    ? 'Unsaved changes'
                    : 'Synced with device'}
                </p>
              </div>
              {telemetry?.grow ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-[#34d399]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#34d399]" />
                  ON
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-slate-300 dark:border-[#2e354d] bg-slate-200/70 dark:bg-[#1e2334] text-slate-700 dark:text-[#8d95a8]">
                  OFF
                </span>
              )}
            </div>

            {/* 3-way segmented control: Off / Auto / On */}
            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-[#f3f5f9] mb-1.5">
                Mode
              </div>
              <div
                role="group"
                aria-label="Grow light mode"
                className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-1"
              >
                {[
                  { value: 0, label: 'Off' },
                  { value: 1, label: 'Auto' },
                  { value: 2, label: 'On' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={controlsLocked}
                    aria-pressed={draftSettings.growMode === opt.value}
                    onClick={() => updateDraft('growMode', opt.value)}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      draftSettings.growMode === opt.value
                        ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]'
                        : 'text-slate-600 dark:text-[#8d95a8] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Brightness slider 5 to 100 % */}
            <SliderRow
              id="grow-light-brightness"
              label="Brightness"
              valueLabel={`${draftSettings.growBright} %`}
              min={SETTINGS_RANGES.growBright.min}
              max={SETTINGS_RANGES.growBright.max}
              value={draftSettings.growBright}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('growBright', v)}
            />

            {/* Colour selector with 3 swatches */}
            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-[#f3f5f9] mb-1.5">
                Colour
              </div>
              <div
                role="group"
                aria-label="Grow light colour"
                className="grid grid-cols-3 gap-2"
              >
                {[
                  {
                    value: 0,
                    label: 'Pink grow',
                    swatchClass: 'bg-fuchsia-400 border-fuchsia-300',
                  },
                  {
                    value: 1,
                    label: 'White',
                    swatchClass: 'bg-white border-slate-300',
                  },
                  {
                    value: 2,
                    label: 'Warm white',
                    swatchClass: 'bg-amber-200 border-amber-300',
                  },
                ].map((swatch) => {
                  const selected = draftSettings.growColor === swatch.value;
                  return (
                    <button
                      key={swatch.value}
                      type="button"
                      disabled={controlsLocked}
                      aria-pressed={selected}
                      onClick={() => updateDraft('growColor', swatch.value)}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        selected
                          ? 'border-emerald-500/70 bg-emerald-500/10 text-slate-900 dark:text-[#f3f5f9] ring-1 ring-emerald-500/40'
                          : 'border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#8d95a8] hover:border-slate-300 dark:hover:border-[#39425a]'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full border shadow-xs ${swatch.swatchClass}`}
                      />
                      <span className="leading-tight text-center">
                        {swatch.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto-only controls */}
            {draftSettings.growMode === 1 && (
              <div className="space-y-3 pt-1">
                <SliderRow
                  id="grow-light-threshold"
                  label="Switch on below"
                  valueLabel={`${draftSettings.growOnBelowPct} %`}
                  min={SETTINGS_RANGES.growOnBelowPct.min}
                  max={SETTINGS_RANGES.growOnBelowPct.max}
                  value={draftSettings.growOnBelowPct}
                  disabled={controlsLocked}
                  onChange={(v) => updateDraft('growOnBelowPct', v)}
                />

                <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="grow-start-hour"
                        className="block text-xs font-medium text-slate-700 dark:text-[#f3f5f9] mb-1"
                      >
                        Active from
                      </label>
                      <select
                        id="grow-start-hour"
                        disabled={controlsLocked}
                        value={draftSettings.growStartHour}
                        onChange={(e) =>
                          updateDraft('growStartHour', Number(e.target.value))
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] font-mono text-xs text-slate-900 dark:text-[#f3f5f9] disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>
                            {formatHourLabel(h)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="grow-end-hour"
                        className="block text-xs font-medium text-slate-700 dark:text-[#f3f5f9] mb-1"
                      >
                        until
                      </label>
                      <select
                        id="grow-end-hour"
                        disabled={controlsLocked}
                        value={draftSettings.growEndHour}
                        onChange={(e) =>
                          updateDraft('growEndHour', Number(e.target.value))
                        }
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] font-mono text-xs text-slate-900 dark:text-[#f3f5f9] disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <option key={h} value={h}>
                            {formatHourLabel(h)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[11px] text-slate-500 dark:text-[#8d95a8] leading-relaxed">
                    Automatic mode also needs the light sensor not to see the
                    grow light, and the time comes from the internet.
                  </p>
                </div>
              </div>
            )}

            {growValidationErrors.length > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-[#f87171] space-y-1"
              >
                {growValidationErrors.map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 dark:border-[#232838] flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  controlsLocked ||
                  !hasUnsavedGrowChanges ||
                  growValidationErrors.length > 0
                }
                onClick={handleSaveGrowLight}
                className="min-h-[44px] px-4 rounded-xl font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Save className="w-4 h-4" />
                <span>Save grow light</span>
              </button>
              <button
                type="button"
                disabled={!hasUnsavedGrowChanges || isViewer}
                onClick={handleRevertGrowLight}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#232838] text-xs font-medium text-slate-700 dark:text-[#f3f5f9] hover:bg-slate-100 dark:hover:bg-[#181c29] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Revert</span>
              </button>
            </div>
          </section>

          {/* Always-visible sticky red STOP PUMPS button */}
          <div className="sticky bottom-20 md:bottom-4 z-20">
            <button
              type="button"
              disabled={controlsLocked}
              onClick={() => onSendCommand({ cmd: 'stop' })}
              className="w-full min-h-[52px] rounded-[14px] bg-rose-600 hover:bg-rose-500 text-white font-mono text-sm font-bold tracking-wider uppercase shadow-xl flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <OctagonX className="w-5 h-5" />
              <span>STOP PUMPS</span>
            </button>
          </div>
        </div>

        {/* Right column: Climate Target Setpoints */}
        <section className="lg:col-span-7 rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="font-semibold text-base text-slate-900 dark:text-[#f3f5f9]">
                Climate Target Setpoints
              </h2>
              <p
                className={`font-mono text-xs mt-0.5 ${
                  hasUnsavedChanges
                    ? 'text-amber-600 dark:text-[#f59e0b]'
                    : 'text-emerald-600 dark:text-[#34d399]'
                }`}
              >
                {hasUnsavedChanges ? 'Unsaved changes' : 'Synced with device'}
              </p>
            </div>
            <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-600 dark:text-[#8d95a8]">
              ESP32 Flash Config
            </span>
          </div>

          <div className="space-y-4">
            {/* 1. tempOpenC */}
            <SliderRow
              id="setpoint-temp-open"
              label="Open lid above (temperature)"
              valueLabel={`${
                tempUnit === 'F'
                  ? `${Math.round(cToF(draftSettings.tempOpenC))} °F`
                  : `${draftSettings.tempOpenC} °C`
              }`}
              min={SETTINGS_RANGES.tempOpenC.min}
              max={SETTINGS_RANGES.tempOpenC.max}
              value={draftSettings.tempOpenC}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('tempOpenC', v)}
            />

            {/* 2. tempCloseC */}
            <SliderRow
              id="setpoint-temp-close"
              label="Close lid below (temperature)"
              valueLabel={`${
                tempUnit === 'F'
                  ? `${Math.round(cToF(draftSettings.tempCloseC))} °F`
                  : `${draftSettings.tempCloseC} °C`
              }`}
              min={SETTINGS_RANGES.tempCloseC.min}
              max={SETTINGS_RANGES.tempCloseC.max}
              value={draftSettings.tempCloseC}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('tempCloseC', v)}
            />

            {/* 3. humOpenPct */}
            <SliderRow
              id="setpoint-hum-open"
              label="Open lid above (humidity)"
              helper="Lid servo automatically opens to let out humidity if the chamber goes above this"
              valueLabel={`${draftSettings.humOpenPct} %`}
              min={SETTINGS_RANGES.humOpenPct.min}
              max={SETTINGS_RANGES.humOpenPct.max}
              value={draftSettings.humOpenPct}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('humOpenPct', v)}
            />

            {/* 4. humClosePct */}
            <SliderRow
              id="setpoint-hum-close"
              label="Close lid below (humidity)"
              valueLabel={`${draftSettings.humClosePct} %`}
              min={SETTINGS_RANGES.humClosePct.min}
              max={SETTINGS_RANGES.humClosePct.max}
              value={draftSettings.humClosePct}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('humClosePct', v)}
            />

            {/* 5. soilDryPct */}
            <SliderRow
              id="setpoint-soil-dry"
              label="Water when soil drops below"
              valueLabel={`${draftSettings.soilDryPct} %`}
              min={SETTINGS_RANGES.soilDryPct.min}
              max={SETTINGS_RANGES.soilDryPct.max}
              value={draftSettings.soilDryPct}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('soilDryPct', v)}
            />

            {/* 6. waterSeconds */}
            <SliderRow
              id="setpoint-water-sec"
              label="Watering time per cycle"
              valueLabel={`${draftSettings.waterSeconds} s`}
              min={SETTINGS_RANGES.waterSeconds.min}
              max={maxPump}
              value={draftSettings.waterSeconds}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('waterSeconds', v)}
            />

            {/* 7. fertSeconds */}
            <SliderRow
              id="setpoint-fert-sec"
              label="Fertiliser dose time"
              valueLabel={`${draftSettings.fertSeconds} s`}
              min={SETTINGS_RANGES.fertSeconds.min}
              max={maxPump}
              value={draftSettings.fertSeconds}
              disabled={controlsLocked}
              onChange={(v) => updateDraft('fertSeconds', v)}
            />

            {/* 8. fertEveryHours shown as days */}
            <SliderRow
              id="setpoint-fert-days"
              label="Fertiliser every"
              valueLabel={`${Math.round(draftSettings.fertEveryHours / 24)} days`}
              min={1}
              max={60}
              value={Math.round(draftSettings.fertEveryHours / 24)}
              disabled={controlsLocked}
              onChange={(days) => updateDraft('fertEveryHours', days * 24)}
            />
          </div>

          {climateValidationErrors.length > 0 && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-[#f87171] space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Fix setpoint range before saving:</span>
              </div>
              {climateValidationErrors.map((err) => (
                <p key={err} className="pl-5">
                  {err}
                </p>
              ))}
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-[#232838] flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={
                controlsLocked ||
                !hasUnsavedChanges ||
                climateValidationErrors.length > 0
              }
              onClick={handleSaveSetpoints}
              className="min-h-[44px] px-5 rounded-xl font-semibold text-sm inline-flex items-center gap-2 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Save className="w-4 h-4" />
              <span>Save to greenhouse</span>
            </button>

            <button
              type="button"
              disabled={!hasUnsavedChanges || isViewer}
              onClick={handleRevertSetpoints}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm font-medium text-slate-700 dark:text-[#f3f5f9] hover:bg-slate-100 dark:hover:bg-[#181c29] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Revert</span>
            </button>
          </div>
        </section>
      </div>

      {/* Confirmation dialog for >= 10 s pump run */}
      {confirmPump && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5 shadow-2xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]">
              Confirm {confirmPump.seconds} s pump run?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-[#8d95a8]">
              You requested a {confirmPump.seconds}-second{' '}
              {confirmPump.type === 'water' ? 'watering' : 'fertiliser'} run.
              Make sure there is enough room in the saucer or tray.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPump(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSendCommand({
                    cmd: confirmPump.type,
                    seconds: confirmPump.seconds,
                  });
                  setConfirmPump(null);
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] cursor-pointer"
              >
                Run {confirmPump.seconds} s
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation dialog for Auto / Manual mode switch */}
      {confirmMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5 shadow-2xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]">
              Switch to {confirmMode === 'auto' ? 'Auto' : 'Manual'} mode?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-[#8d95a8]">
              {confirmMode === 'auto'
                ? 'Auto mode lets the ESP32 open/close the lid and run watering automatically from your setpoints.'
                : 'Manual mode pauses automatic lid and pump cycles until you switch back to Auto.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMode(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSendCommand({ cmd: 'mode', value: confirmMode });
                  setConfirmMode(null);
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] cursor-pointer"
              >
                Switch to {confirmMode === 'auto' ? 'Auto' : 'Manual'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation dialog for Soil Sensor Calibration */}
      {confirmCalibrate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5 shadow-2xl">
            <h3 className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]">
              Save current reading as{' '}
              {confirmCalibrate === 'soilDry' ? 'DRY' : 'WET'} point?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-[#8d95a8] leading-relaxed">
              {confirmCalibrate === 'soilDry'
                ? 'Make sure the soil sensor has been held in dry air for 5 seconds.'
                : 'Make sure the soil sensor has been sitting in a glass of water up to the line for 5 seconds.'}{' '}
              The ESP32 will save its live raw reading (currently{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-[#f3f5f9]">
                {telemetry ? telemetry.soilRaw : '--'}
              </span>
              ) to flash memory.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCalibrate(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSendCommand({ cmd: 'calibrate', target: confirmCalibrate });
                  setConfirmCalibrate(null);
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] cursor-pointer"
              >
                Confirm {confirmCalibrate === 'soilDry' ? 'DRY' : 'WET'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface SliderRowProps {
  id: string;
  label: string;
  helper?: string;
  valueLabel: string;
  min: number;
  max: number;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

function SliderRow({
  id,
  label,
  helper,
  valueLabel,
  min,
  max,
  value,
  disabled,
  onChange,
}: SliderRowProps) {
  return (
    <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <label
          htmlFor={id}
          className="text-xs sm:text-sm font-medium text-slate-800 dark:text-[#f3f5f9]"
        >
          {label}
        </label>
        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
          {valueLabel}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full gg-slider cursor-pointer disabled:opacity-45"
      />
      {helper && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-[#8d95a8]">
          {helper}
        </p>
      )}
    </div>
  );
}
