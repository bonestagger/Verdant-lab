import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Droplets,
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
  PumpFlowRates,
  ReservoirConfig,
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
import {
  HoldActionButton,
  type ActivePumpRunState,
} from './HoldActionButton';
import { SoilCalibrationWizard } from './SoilCalibrationWizard';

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
  pumpHoldToConfirm?: boolean;
  onApplyStage: (stage: StageProfile, cmd: CommandPayload) => void;
  onSaveCustomStage: (name: string) => void;
  onDeleteCustomStage: (id: string) => void;
  onSendCommand: (cmd: CommandPayload) => void;
  pumpCooldownUntilMs: number;
  activePumpRuns?: {
    water: ActivePumpRunState | null;
    fert: ActivePumpRunState | null;
  };
  effectiveLidState?: 'open' | 'closed';
  pumpFlowRates: PumpFlowRates;
  onChangePumpFlowRates: (rates: PumpFlowRates) => void;
  reservoirConfig: ReservoirConfig;
  onUpdateReservoirConfig: (next: ReservoirConfig) => void;
  onAskAmyOptimize?: () => void;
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
  pumpHoldToConfirm = true,
  onApplyStage,
  onSaveCustomStage,
  onDeleteCustomStage,
  onSendCommand,
  pumpCooldownUntilMs,
  activePumpRuns,
  effectiveLidState,
  pumpFlowRates,
  onChangePumpFlowRates,
  reservoirConfig,
  onUpdateReservoirConfig,
  onAskAmyOptimize,
}: ControlsTabProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [waterRunSec, setWaterRunSec] = useState(settings.waterSeconds);
  const [fertRunSec, setFertRunSec] = useState(settings.fertSeconds);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [fineTuneHysteresis, setFineTuneHysteresis] = useState(false);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [waterCapDraft, setWaterCapDraft] = useState(
    String(reservoirConfig.waterCapacityMl),
  );
  const [fertCapDraft, setFertCapDraft] = useState(
    String(reservoirConfig.fertCapacityMl),
  );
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
    setWaterCapDraft(String(reservoirConfig.waterCapacityMl));
  }, [reservoirConfig.waterCapacityMl]);

  useEffect(() => {
    setFertCapDraft(String(reservoirConfig.fertCapacityMl));
  }, [reservoirConfig.fertCapacityMl]);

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
  const anyPumpActive = Boolean(
    telemetry?.water ||
      telemetry?.fert ||
      activePumpRuns?.water ||
      activePumpRuns?.fert,
  );
  const pumpCoolingDown = nowMs < pumpCooldownUntilMs;
  const maxPump = Math.max(1, Math.min(15, settings.maxPumpSeconds || 15));
  const mode = telemetry?.mode ?? 'auto';
  const lidOpen = (effectiveLidState ?? telemetry?.lid) === 'open';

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

  const updateTempTarget = (val: number) => {
    if (isViewer) return;
    if (fineTuneHysteresis) {
      onChangeDraftSettings({ ...draftSettings, tempOpenC: val });
      return;
    }
    const autoClose = Math.max(
      SETTINGS_RANGES.tempCloseC.min,
      Math.min(SETTINGS_RANGES.tempCloseC.max, val - 3),
    );
    onChangeDraftSettings({
      ...draftSettings,
      tempOpenC: val,
      tempCloseC: autoClose,
    });
  };

  const updateHumTarget = (val: number) => {
    if (isViewer) return;
    if (fineTuneHysteresis) {
      onChangeDraftSettings({ ...draftSettings, humOpenPct: val });
      return;
    }
    const autoClose = Math.max(
      SETTINGS_RANGES.humClosePct.min,
      Math.min(SETTINGS_RANGES.humClosePct.max, val - 8),
    );
    onChangeDraftSettings({
      ...draftSettings,
      humOpenPct: val,
      humClosePct: autoClose,
    });
  };

  const handleFlowRateChange = (
    key: 'waterMlPerSec' | 'fertMlPerSec',
    rawVal: string,
  ) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onChangePumpFlowRates({ ...pumpFlowRates, [key]: parsed });
  };

  const commitCapacity = (kind: 'water' | 'fert') => {
    if (isViewer) return;
    const raw = Number(kind === 'water' ? waterCapDraft : fertCapDraft);
    if (!Number.isFinite(raw)) {
      setWaterCapDraft(String(reservoirConfig.waterCapacityMl));
      setFertCapDraft(String(reservoirConfig.fertCapacityMl));
      return;
    }
    const clamped =
      kind === 'water'
        ? Math.round(Math.min(50000, Math.max(100, raw)))
        : Math.round(Math.min(20000, Math.max(50, raw)));
    const current =
      kind === 'water'
        ? reservoirConfig.waterCapacityMl
        : reservoirConfig.fertCapacityMl;
    if (kind === 'water') setWaterCapDraft(String(clamped));
    else setFertCapDraft(String(clamped));
    if (clamped === current) return;
    onUpdateReservoirConfig({
      ...reservoirConfig,
      ...(kind === 'water'
        ? { waterCapacityMl: clamped }
        : { fertCapacityMl: clamped }),
    });
  };

  const formatHourLabel = (hour: number) =>
    `${String(hour).padStart(2, '0')}:00`;

  return (
    <div className="space-y-8">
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
        <div className="border-l-2 border-[#9A5B25] dark:border-[#C99053] pl-3.5 py-1 text-xs text-[#9A5B25] dark:text-[#C99053]">
          View only. Ask the owner for control access.
        </div>
      ) : (
        isOffline && (
          <div className="border-l-2 border-[#9A5B25] dark:border-[#C99053] pl-3.5 py-1 text-xs text-[#9A5B25] dark:text-[#C99053]">
            ● Offline — pump, lid, and setpoint controls are paused until
            telemetry resumes.
          </div>
        )
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left column: Irrigation & Dosing (with docked Stop Pumps), Exhaust Vent, Soil Calibration, Grow Light */}
        <div className="lg:col-span-5 space-y-9">
          {/* Unified Irrigation & Dosing section with cleanly docked STOP PUMPS button */}
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
              <div className="flex items-center gap-2">
                <Droplets className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Irrigation &amp; Dosing
                </h2>
              </div>

              {/* Cleanly docked emergency stop button — never overlaps sliders */}
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => onSendCommand({ cmd: 'stop' })}
                className={`min-h-[34px] px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  anyPumpActive
                    ? 'bg-[#9E332B] text-[#F6F4EF] hover:bg-[#842922]'
                    : 'border border-[#9E332B]/55 dark:border-[#D4726A]/55 text-[#9E332B] dark:text-[#D4726A] hover:bg-[#9E332B] hover:text-[#F6F4EF] dark:hover:bg-[#9E332B] dark:hover:text-[#F6F4EF]'
                }`}
              >
                <OctagonX className="w-3.5 h-3.5" />
                <span>Stop pumps</span>
              </button>
            </div>

            {/* Loop mode line */}
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-[#686D66] dark:text-[#8F948C]">
                Control loop:{' '}
                <strong
                  className={
                    telemetry?.fault && telemetry.fault !== 'none'
                      ? 'font-medium text-[#9E332B] dark:text-[#D4726A]'
                      : mode === 'auto'
                        ? 'font-medium text-[#2E5A3C] dark:text-[#7E9E87]'
                        : 'font-medium text-[#9A5B25] dark:text-[#C99053]'
                  }
                >
                  {telemetry?.fault && telemetry.fault !== 'none'
                    ? '● Locked'
                    : mode === 'auto'
                      ? '● Auto active'
                      : '● Manual'}
                </strong>
              </span>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() =>
                  setConfirmMode(mode === 'auto' ? 'manual' : 'auto')
                }
                className="text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Switch to {mode === 'auto' ? 'Manual' : 'Auto'}
              </button>
            </div>

            {/* Water pump block */}
            <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
              <div className="pb-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Water pump
                    </div>
                    <div className="font-mono text-xs text-[#686D66] dark:text-[#8F948C] tabular-nums">
                      Default cycle {settings.waterSeconds} s
                      {telemetry?.water ? ' · Running' : ''}
                    </div>
                    {waterTankEmpty && (
                      <div className="mt-1 text-xs font-medium text-[#9E332B] dark:text-[#D4726A]">
                        ● Water reservoir empty
                      </div>
                    )}
                  </div>
                  <HoldActionButton
                    holdEnabled={pumpHoldToConfirm}
                    disabled={controlsLocked || pumpCoolingDown || waterTankEmpty}
                    activeRun={activePumpRuns?.water ?? null}
                    runningLabelPrefix="Watering ·"
                    holdingLabel="Hold..."
                    onConfirm={() => handlePumpTrigger('water', waterRunSec)}
                    className="min-h-[38px] min-w-[126px] px-4 rounded-md border border-[#2A4734] dark:border-[#7E9E87] text-xs font-medium shrink-0 transition-colors cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {telemetry?.water ? 'Running...' : 'Water now'}
                  </HoldActionButton>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <label
                      htmlFor="manual-water-sec"
                      className="text-[#686D66] dark:text-[#8F948C]"
                    >
                      Manual run time
                    </label>
                    <span className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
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
              </div>

              {/* Liquid fertiliser block */}
              <div className="pt-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Liquid fertiliser dosing
                    </div>
                    <div className="font-mono text-xs text-[#686D66] dark:text-[#8F948C] tabular-nums">
                      {settings.fertSeconds} s every{' '}
                      {Math.round(settings.fertEveryHours / 24)} days
                      {telemetry?.fert ? ' · Dosing' : ''}
                    </div>
                    {fertTankEmpty && (
                      <div className="mt-1 text-xs font-medium text-[#9E332B] dark:text-[#D4726A]">
                        ● Fertiliser reservoir empty
                      </div>
                    )}
                  </div>
                  <HoldActionButton
                    holdEnabled={pumpHoldToConfirm}
                    disabled={controlsLocked || pumpCoolingDown || fertTankEmpty}
                    activeRun={activePumpRuns?.fert ?? null}
                    runningLabelPrefix="Dosing ·"
                    holdingLabel="Hold..."
                    onConfirm={() => handlePumpTrigger('fert', fertRunSec)}
                    className="min-h-[38px] min-w-[126px] px-4 rounded-md border border-[#2A4734] dark:border-[#7E9E87] text-xs font-medium shrink-0 transition-colors cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {telemetry?.fert ? 'Dosing...' : 'Dose fertiliser'}
                  </HoldActionButton>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <label
                      htmlFor="manual-fert-sec"
                      className="text-[#686D66] dark:text-[#8F948C]"
                    >
                      Dose time
                    </label>
                    <span className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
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

                <p className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                  Only one pump runs at a time to protect the 5 V supply.
                  {pumpHoldToConfirm
                    ? ' Hold pump buttons for 0.8 s to confirm.'
                    : ''}
                </p>
              </div>
            </div>
          </section>

          {/* Exhaust Vent (Servo Motor) */}
          <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wind className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Exhaust Vent
                </h2>
              </div>
              <span className="font-mono text-xs text-[#686D66] dark:text-[#8F948C] tabular-nums">
                {lidOpen ? '90° open' : '0° sealed'}
              </span>
            </div>

            <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Opening the servo vent releases excess heat and humidity; sealing
              it retains moisture. Manual lid commands switch the loop to
              Manual mode.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => onSendCommand({ cmd: 'lid', state: 'close' })}
                className={`min-h-[40px] rounded-md border font-mono text-xs font-medium cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  !lidOpen
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                0° Seal
              </button>
              <button
                type="button"
                disabled={controlsLocked}
                onClick={() => onSendCommand({ cmd: 'lid', state: 'open' })}
                className={`min-h-[40px] rounded-md border font-mono text-xs font-medium cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  lidOpen
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                90° Open
              </button>
            </div>

            <div className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Auto rule:{' '}
              <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                Opens &gt; {settings.humOpenPct}% or{' '}
                {formatTempValue(settings.tempOpenC, tempUnit, 0)}°{tempUnit} ·
                Closes &lt; {settings.humClosePct}% and{' '}
                {formatTempValue(settings.tempCloseC, tempUnit, 0)}°{tempUnit}
              </span>
            </div>
          </section>

          {/* Grow Light */}
          <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Sun className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                  <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Grow Light
                  </h2>
                </div>
                <p
                  className={`text-xs mt-0.5 ${
                    hasUnsavedGrowChanges
                      ? 'text-[#9A5B25] dark:text-[#C99053]'
                      : 'text-[#2E5A3C] dark:text-[#7E9E87]'
                  }`}
                >
                  {hasUnsavedGrowChanges
                    ? '● Unsaved changes'
                    : '● Synced with device'}
                </p>
              </div>
              <span
                className={`text-xs font-medium ${
                  telemetry?.grow
                    ? 'text-[#9A5B25] dark:text-[#C99053]'
                    : 'text-[#686D66] dark:text-[#8F948C]'
                }`}
              >
                {telemetry?.grow ? '● Active' : 'Off'}
              </span>
            </div>

            <div>
              <div className="text-xs text-[#686D66] dark:text-[#8F948C] mb-1.5">
                Mode
              </div>
              <div
                role="group"
                aria-label="Grow light mode"
                className="grid grid-cols-3 gap-1 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-1"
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
                    className={`min-h-[34px] rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      draftSettings.growMode === opt.value
                        ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                        : 'text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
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

              <div className="py-5">
                <div className="text-xs text-[#686D66] dark:text-[#8F948C] mb-2">
                  Spectrum colour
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
                      swatchClass: 'bg-[#C97FA8] border-[#B46992]',
                    },
                    {
                      value: 1,
                      label: 'Daylight',
                      swatchClass: 'bg-[#FAF9F6] border-[#DCD8CE]',
                    },
                    {
                      value: 2,
                      label: 'Warm white',
                      swatchClass: 'bg-[#E9D2A6] border-[#D4B882]',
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
                        className={`min-h-[42px] px-2 py-2 rounded-md border text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          selected
                            ? 'border-[#2A4734] dark:border-[#7E9E87] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF]'
                            : 'border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent text-[#686D66] dark:text-[#8F948C] hover:border-[#2A4734]/60'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-full border ${swatch.swatchClass}`}
                        />
                        <span className="leading-tight text-center">
                          {swatch.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {draftSettings.growMode === 1 && (
                <>
                  <SliderRow
                    id="grow-light-threshold"
                    label="Switch on below ambient light"
                    valueLabel={`${draftSettings.growOnBelowPct} %`}
                    min={SETTINGS_RANGES.growOnBelowPct.min}
                    max={SETTINGS_RANGES.growOnBelowPct.max}
                    value={draftSettings.growOnBelowPct}
                    disabled={controlsLocked}
                    onChange={(v) => updateDraft('growOnBelowPct', v)}
                  />

                  <div className="py-5 space-y-2.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="grow-start-hour"
                          className="block text-xs text-[#686D66] dark:text-[#8F948C] mb-1"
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
                          className="w-full min-h-[38px] px-2.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] disabled:opacity-45"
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
                          className="block text-xs text-[#686D66] dark:text-[#8F948C] mb-1"
                        >
                          Until
                        </label>
                        <select
                          id="grow-end-hour"
                          disabled={controlsLocked}
                          value={draftSettings.growEndHour}
                          onChange={(e) =>
                            updateDraft('growEndHour', Number(e.target.value))
                          }
                          className="w-full min-h-[38px] px-2.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] disabled:opacity-45"
                        >
                          {Array.from({ length: 24 }, (_, h) => (
                            <option key={h} value={h}>
                              {formatHourLabel(h)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                      Shield the LDR from direct grow-light glare for reliable
                      automatic daylight tracking.
                    </p>
                  </div>
                </>
              )}
            </div>

            {growValidationErrors.length > 0 && (
              <div
                role="alert"
                className="border-l-2 border-[#9E332B] dark:border-[#D4726A] pl-3 py-1 text-xs text-[#9E332B] dark:text-[#D4726A] space-y-1"
              >
                {growValidationErrors.map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={
                  controlsLocked ||
                  !hasUnsavedGrowChanges ||
                  growValidationErrors.length > 0
                }
                onClick={handleSaveGrowLight}
                className="min-h-[38px] px-4 rounded-md font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save grow light</span>
              </button>
              <button
                type="button"
                disabled={!hasUnsavedGrowChanges || isViewer}
                onClick={handleRevertGrowLight}
                className="min-h-[38px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Revert</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right column: Flattened Climate Setpoints (open column with 1px horizontal dividers, 24px vertical spacing) */}
        <section className="lg:col-span-7 lg:border-l lg:border-[#DCD8CE] dark:lg:border-[#2B2F2B] lg:pl-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
            <div>
              <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Climate Setpoints
              </h2>
              <p
                className={`text-xs mt-1 ${
                  hasUnsavedChanges
                    ? 'text-[#9A5B25] dark:text-[#C99053]'
                    : 'text-[#2E5A3C] dark:text-[#7E9E87]'
                }`}
              >
                {hasUnsavedChanges ? '● Unsaved changes' : '● Synced with ESP32'}
              </p>
            </div>
            {onAskAmyOptimize ? (
              <button
                type="button"
                onClick={onAskAmyOptimize}
                className="text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
              >
                Ask Amy to tune setpoints →
              </button>
            ) : (
              <span className="text-xs text-[#686D66] dark:text-[#8F948C]">
                Stored in controller flash
              </span>
            )}
          </div>

          <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
            <SliderRow
              id="setpoint-temp-open"
              label={
                fineTuneHysteresis
                  ? 'Open lid above (temperature)'
                  : 'Target max temperature'
              }
              helper={
                fineTuneHysteresis
                  ? undefined
                  : `Vent opens above ${
                      tempUnit === 'F'
                        ? `${Math.round(cToF(draftSettings.tempOpenC))} °F`
                        : `${draftSettings.tempOpenC} °C`
                    } and seals automatically below ${
                      tempUnit === 'F'
                        ? `${Math.round(cToF(draftSettings.tempCloseC))} °F`
                        : `${draftSettings.tempCloseC} °C`
                    }.`
              }
              valueLabel={`${
                tempUnit === 'F'
                  ? `${Math.round(cToF(draftSettings.tempOpenC))} °F`
                  : `${draftSettings.tempOpenC} °C`
              }`}
              min={SETTINGS_RANGES.tempOpenC.min}
              max={SETTINGS_RANGES.tempOpenC.max}
              value={draftSettings.tempOpenC}
              disabled={controlsLocked}
              onChange={updateTempTarget}
            />

            {fineTuneHysteresis && (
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
            )}

            <SliderRow
              id="setpoint-hum-open"
              label={
                fineTuneHysteresis
                  ? 'Open lid above (humidity)'
                  : 'Target max humidity'
              }
              helper={
                fineTuneHysteresis
                  ? 'Servo opens the vent when chamber humidity exceeds this threshold.'
                  : `Vent opens above ${draftSettings.humOpenPct}% RH and seals automatically below ${draftSettings.humClosePct}% RH.`
              }
              valueLabel={`${draftSettings.humOpenPct} %`}
              min={SETTINGS_RANGES.humOpenPct.min}
              max={SETTINGS_RANGES.humOpenPct.max}
              value={draftSettings.humOpenPct}
              disabled={controlsLocked}
              onChange={updateHumTarget}
            />

            {fineTuneHysteresis && (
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
            )}

            <div className="py-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                {fineTuneHysteresis
                  ? 'Manual open/close vent hysteresis enabled'
                  : 'Automatic 3 °C / 8% close hysteresis active'}
              </span>
              <button
                type="button"
                aria-expanded={fineTuneHysteresis}
                onClick={() => setFineTuneHysteresis((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>
                  {fineTuneHysteresis
                    ? 'Use simple targets'
                    : 'Fine-tune hysteresis'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    fineTuneHysteresis ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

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

            <SliderRow
              id="setpoint-fert-days"
              label="Fertiliser interval"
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
              className="mt-4 border-l-2 border-[#9E332B] dark:border-[#D4726A] pl-3.5 py-1 text-xs text-[#9E332B] dark:text-[#D4726A] space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Adjust setpoint range before saving:</span>
              </div>
              {climateValidationErrors.map((err) => (
                <p key={err} className="pl-5">
                  {err}
                </p>
              ))}
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={
                controlsLocked ||
                !hasUnsavedChanges ||
                climateValidationErrors.length > 0
              }
              onClick={handleSaveSetpoints}
              className="min-h-[40px] px-5 rounded-md font-medium text-xs inline-flex items-center gap-2 cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save setpoints</span>
            </button>

            <button
              type="button"
              disabled={!hasUnsavedChanges || isViewer}
              onClick={handleRevertSetpoints}
              className="min-h-[40px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revert</span>
            </button>
          </div>

          {/* Consolidated Collapsible Hardware Calibration & Setup (Soil Probe, Pump Rates, Tank Capacities) */}
          <div className="mt-8 pt-6 border-t border-[#DCD8CE] dark:border-[#2B2F2B]">
            <button
              type="button"
              aria-expanded={calibrationOpen}
              onClick={() => setCalibrationOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer group"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Gauge className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C] shrink-0" />
                <div>
                  <h3 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Hardware Calibration &amp; Setup
                  </h3>
                  <p className="text-xs text-[#686D66] dark:text-[#8F948C]">
                    Soil probe ADC points, pump flow rates, and reservoir tank sizes
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#686D66] dark:text-[#8F948C] group-hover:text-[#1C1F1C] dark:group-hover:text-[#EAE6DF] whitespace-nowrap shrink-0">
                <span>{calibrationOpen ? 'Hide' : 'Configure'}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    calibrationOpen ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {calibrationOpen && (
              <div className="mt-5 space-y-6 pt-5 border-t border-[#DCD8CE] dark:border-[#2B2F2B]">
                {/* Soil probe calibration */}
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Soil Moisture Probe
                    </span>
                    <button
                      type="button"
                      onClick={() => setWizardOpen(true)}
                      className="text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Open guided wizard →
                    </button>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-[#DCD8CE] dark:divide-[#2B2F2B] border-y border-[#DCD8CE] dark:border-[#2B2F2B] py-2.5 text-center">
                    <div>
                      <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                        Live raw
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                        {telemetry ? telemetry.soilRaw : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                        Dry point
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                        {telemetry ? telemetry.calDry : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                        Wet point
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                        {telemetry ? telemetry.calWet : '--'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={controlsLocked}
                      onClick={() => setConfirmCalibrate('soilDry')}
                      className="min-h-[38px] px-3 rounded-md text-xs font-medium cursor-pointer border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Save DRY point
                    </button>
                    <button
                      type="button"
                      disabled={controlsLocked}
                      onClick={() => setConfirmCalibrate('soilWet')}
                      className="min-h-[38px] px-3 rounded-md text-xs font-medium cursor-pointer border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Save WET point
                    </button>
                  </div>
                </div>

                {/* Pump Flow Rates & Reservoir Capacities */}
                <div className="pt-5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="space-y-3">
                    <div className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Pump Flow Rates
                    </div>
                    <label className="flex items-center justify-between gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <span>Water pump</span>
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          step={0.5}
                          disabled={isViewer}
                          aria-label="Water pump flow rate in mL per second"
                          value={pumpFlowRates.waterMlPerSec}
                          onChange={(e) =>
                            handleFlowRateChange('waterMlPerSec', e.target.value)
                          }
                          className="w-20 px-2 py-1.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums disabled:opacity-45"
                        />
                        <span className="font-mono text-[11px] w-9">mL/s</span>
                      </span>
                    </label>
                    <label className="flex items-center justify-between gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <span>Fertiliser pump</span>
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0.5}
                          max={200}
                          step={0.5}
                          disabled={isViewer}
                          aria-label="Fertiliser pump flow rate in mL per second"
                          value={pumpFlowRates.fertMlPerSec}
                          onChange={(e) =>
                            handleFlowRateChange('fertMlPerSec', e.target.value)
                          }
                          className="w-20 px-2 py-1.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums disabled:opacity-45"
                        />
                        <span className="font-mono text-[11px] w-9">mL/s</span>
                      </span>
                    </label>
                  </div>

                  <div className="space-y-3">
                    <div className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Reservoir Capacities
                    </div>
                    <label className="flex items-center justify-between gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <span>Water tank</span>
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={100}
                          max={50000}
                          step={50}
                          disabled={isViewer}
                          aria-label="Water reservoir capacity in mL"
                          value={waterCapDraft}
                          onChange={(e) => setWaterCapDraft(e.target.value)}
                          onBlur={() => commitCapacity('water')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-20 px-2 py-1.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums disabled:opacity-45"
                        />
                        <span className="font-mono text-[11px] w-9">mL</span>
                      </span>
                    </label>
                    <label className="flex items-center justify-between gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <span>Fertiliser bottle</span>
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={50}
                          max={20000}
                          step={25}
                          disabled={isViewer}
                          aria-label="Fertiliser reservoir capacity in mL"
                          value={fertCapDraft}
                          onChange={(e) => setFertCapDraft(e.target.value)}
                          onBlur={() => commitCapacity('fert')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-20 px-2 py-1.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums disabled:opacity-45"
                        />
                        <span className="font-mono text-[11px] w-9">mL</span>
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Guided Soil Calibration Wizard */}
      <SoilCalibrationWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        telemetry={telemetry}
        controlsLocked={controlsLocked}
        onSendCommand={onSendCommand}
      />

      {/* Confirmation dialog for >= 10 s pump run */}
      {confirmPump && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl">
            <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Confirm {confirmPump.seconds} s pump run?
            </h3>
            <p className="mt-1.5 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              You requested a {confirmPump.seconds}-second{' '}
              {confirmPump.type === 'water' ? 'watering' : 'fertiliser'} run.
              Ensure the tray has capacity for this volume.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPump(null)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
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
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] cursor-pointer"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl">
            <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Switch to {confirmMode === 'auto' ? 'Auto' : 'Manual'} mode?
            </h3>
            <p className="mt-1.5 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              {confirmMode === 'auto'
                ? 'Auto mode lets the ESP32 open/close the vent and run irrigation automatically from your setpoints.'
                : 'Manual mode pauses automatic vent and irrigation cycles until you return to Auto.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMode(null)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSendCommand({ cmd: 'mode', value: confirmMode });
                  setConfirmMode(null);
                }}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] cursor-pointer"
              >
                Switch to {confirmMode === 'auto' ? 'Auto' : 'Manual'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation dialog for quick Dry/Wet save */}
      {confirmCalibrate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl">
            <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Save current reading as{' '}
              {confirmCalibrate === 'soilDry' ? 'DRY' : 'WET'} point?
            </h3>
            <p className="mt-1.5 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              {confirmCalibrate === 'soilDry'
                ? 'Ensure the soil probe has been held in dry air for 5 seconds.'
                : 'Ensure the soil probe has been sitting in water up to the line for 5 seconds.'}{' '}
              The ESP32 will save its live raw reading (
              <span className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                {telemetry ? telemetry.soilRaw : '--'}
              </span>
              ) to flash memory.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCalibrate(null)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSendCommand({ cmd: 'calibrate', target: confirmCalibrate });
                  setConfirmCalibrate(null);
                }}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] cursor-pointer"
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
    <div className="py-6">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <label
          htmlFor={id}
          className="text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]"
        >
          {label}
        </label>
        <span className="font-mono text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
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
        <p className="mt-2 text-xs text-[#686D66] dark:text-[#8F948C]">
          {helper}
        </p>
      )}
    </div>
  );
}
