import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Droplets,
  HeartPulse,
  Sprout,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  CommandPayload,
  ConnectionStatus,
  ReservoirEstimates,
  Settings,
  StageProfile,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';
import {
  computeHealthScore,
  formatDaysRemaining,
  formatLightLabel,
  formatSoilLabel,
  formatTempRange,
  formatTempValue,
  formatTimeAgoSeconds,
  formatUptime,
  formatVolumeMl,
} from '../utils/greenhouseRules';
import { ChamberReplicaSvg } from './ChamberReplicaSvg';
import {
  HoldActionButton,
  type ActivePumpRunState,
} from './HoldActionButton';

interface DashboardTabProps {
  telemetry: Telemetry | null;
  settings: Settings;
  status: ConnectionStatus;
  lastUpdatedMs: number | null;
  tempUnit: TempUnit;
  onToggleTempUnit: () => void;
  activeStage: StageProfile | null;
  isViewer?: boolean;
  pumpHoldToConfirm?: boolean;
  onSendCommand: (cmd: CommandPayload) => void;
  pumpCooldownUntilMs: number;
  activePumpRuns?: {
    water: ActivePumpRunState | null;
    fert: ActivePumpRunState | null;
  };
  effectiveLidState?: 'open' | 'closed';
  reservoirEstimates?: ReservoirEstimates;
  onNavigateTab: (tab: 'controls' | 'analytics') => void;
  onOpenDiagnostics: () => void;
}

export function DashboardTab({
  telemetry,
  settings,
  status,
  lastUpdatedMs,
  tempUnit,
  onToggleTempUnit,
  activeStage,
  isViewer = false,
  pumpHoldToConfirm = true,
  onSendCommand,
  pumpCooldownUntilMs,
  activePumpRuns,
  effectiveLidState,
  reservoirEstimates,
  onNavigateTab,
  onOpenDiagnostics,
}: DashboardTabProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [controllerDetailsOpen, setControllerDetailsOpen] = useState(false);
  const [confirmPump, setConfirmPump] = useState<{
    type: 'water' | 'fert';
    seconds: number;
  } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isOffline =
    status === 'offline' ||
    status === 'connecting' ||
    status === 'not-configured';
  const isOnlineOrDemo = status === 'online' || status === 'demo';
  const controlsDisabled = isOffline || isViewer;
  const pumpCoolingDown = nowMs < pumpCooldownUntilMs;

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

  const waterTankEmpty = telemetry?.waterTank === false;
  const fertTankEmpty = telemetry?.fertTank === false;

  const lidOpen = (effectiveLidState ?? telemetry?.lid) === 'open';
  const mode = telemetry?.mode ?? 'auto';
  const lightVal = telemetry?.light ?? 0;
  const soilVal = telemetry?.soil ?? 0;
  const soilOk = telemetry?.soilOk ?? false;

  const handleQuickPump = (type: 'water' | 'fert') => {
    if (controlsDisabled || pumpCoolingDown) return;
    if (type === 'water' && waterTankEmpty) return;
    if (type === 'fert' && fertTankEmpty) return;
    const seconds =
      type === 'water' ? settings.waterSeconds : settings.fertSeconds;
    if (seconds >= 10) {
      setConfirmPump({ type, seconds });
      return;
    }
    onSendCommand({ cmd: type, seconds });
  };

  const handleQuickLid = () => {
    if (controlsDisabled) return;
    onSendCommand({ cmd: 'lid', state: lidOpen ? 'close' : 'open' });
  };

  // Status evaluation for telemetry ledger
  const tempMinC = activeStage ? activeStage.tempMin : settings.tempCloseC;
  const tempMaxC = activeStage ? activeStage.tempMax : settings.tempOpenC;
  const tempStatus = (() => {
    if (!telemetry || telemetry.temp === null) {
      return { text: 'No signal', tone: 'muted' as const };
    }
    if (telemetry.temp > tempMaxC) return { text: '● Above target', tone: 'warn' as const };
    if (telemetry.temp < tempMinC) return { text: '● Below target', tone: 'warn' as const };
    return { text: '● In spec', tone: 'ok' as const };
  })();

  const humMin = activeStage ? activeStage.humMin : settings.humClosePct;
  const humMax = activeStage ? activeStage.humMax : settings.humOpenPct;
  const humStatus = (() => {
    if (!telemetry || telemetry.hum === null) {
      return { text: 'No signal', tone: 'muted' as const };
    }
    if (telemetry.hum > humMax) return { text: '● High', tone: 'warn' as const };
    if (telemetry.hum < humMin) return { text: '● Low', tone: 'warn' as const };
    return { text: '● Optimal', tone: 'ok' as const };
  })();

  const soilLabel = telemetry
    ? formatSoilLabel(telemetry.soil, telemetry.soilOk, settings.soilDryPct)
    : 'No signal';
  const soilStatus: { text: string; tone: 'ok' | 'warn' | 'danger' | 'muted' } =
    !telemetry || !telemetry.soilOk
      ? { text: 'No signal', tone: 'muted' }
      : soilLabel === 'Dry (Water)'
        ? { text: '● Dry — water', tone: 'danger' }
        : soilLabel === 'Wet'
          ? { text: '● Hydrated', tone: 'ok' }
          : { text: '● Optimal', tone: 'ok' };

  const lightLabel = telemetry ? formatLightLabel(telemetry.light) : 'No signal';
  const lightStatus: { text: string; tone: 'ok' | 'warn' | 'muted' } =
    !telemetry
      ? { text: 'No signal', tone: 'muted' }
      : lightLabel === 'Nominal'
        ? { text: '● Nominal', tone: 'ok' }
        : lightLabel === 'Bright'
          ? { text: '● Bright', tone: 'warn' }
          : { text: lightLabel, tone: 'muted' };

  const statusToneClass = {
    ok: 'text-[#2E5A3C] dark:text-[#7E9E87]',
    warn: 'text-[#9A5B25] dark:text-[#C99053]',
    danger: 'text-[#9E332B] dark:text-[#D4726A]',
    muted: 'text-[#686D66] dark:text-[#8F948C]',
  };

  const vpdStatus = (() => {
    if (!telemetry || telemetry.vpd === null) return null;
    if (telemetry.vpd < 0.4) return { text: 'Low', tone: 'warn' as const };
    if (telemetry.vpd >= 0.8 && telemetry.vpd <= 1.2) {
      return { text: 'Ideal', tone: 'ok' as const };
    }
    if (telemetry.vpd > 1.6) return { text: 'High', tone: 'warn' as const };
    return { text: 'Balanced', tone: 'muted' as const };
  })();

  const activeProfileName = activeStage ? activeStage.name : 'Custom';
  const targetTempSummary = formatTempRange(tempMinC, tempMaxC, tempUnit);
  const targetHumSummary = `${humMin}–${humMax}% RH`;

  return (
    <div className="space-y-6">
      {/* Compact single-line editorial status bar (replaces 4-card Stage Profiles on Dashboard) */}
      <div className="border-b border-[#DCD8CE] dark:border-[#2B2F2B] pb-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#686D66] dark:text-[#8F948C]">
          <span>
            Active Profile:{' '}
            <strong className="font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              {activeProfileName}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
            Target {targetTempSummary} · {targetHumSummary} · Soil &lt;{' '}
            {settings.soilDryPct}%
          </span>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('controls')}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
        >
          <span>Edit on Controls</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main editorial 2-column grid (stays side-by-side at md / 150%+ zoom) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 items-start">
        {/* Greenhouse Chamber */}
        <section className="md:col-span-5 md:col-start-1 md:row-start-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Greenhouse Chamber
              </h2>
              <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                <span className="font-mono tabular-nums">
                  Vent {lidOpen ? '90°' : '0°'}
                </span>
                <span aria-hidden="true">·</span>
                {telemetry?.fault && telemetry.fault !== 'none' ? (
                  <span className="font-medium text-[#9E332B] dark:text-[#D4726A]">
                    ● Locked
                  </span>
                ) : (
                  <span>{mode === 'auto' ? 'Auto mode' : 'Manual mode'}</span>
                )}
              </div>
            </div>

            <ChamberReplicaSvg
              light={lightVal}
              soil={soilVal}
              soilOk={telemetry ? soilOk : true}
              soilDryPct={settings.soilDryPct}
              lid={lidOpen ? 'open' : 'closed'}
              lidAngleDeg={lidOpen ? 90 : 0}
              water={Boolean(telemetry?.water || activePumpRuns?.water)}
              fert={Boolean(telemetry?.fert || activePumpRuns?.fert)}
              grow={Boolean(telemetry?.grow)}
            />

            {/* Quick actuator controls */}
            <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
              <HoldActionButton
                holdEnabled={pumpHoldToConfirm}
                disabled={controlsDisabled || pumpCoolingDown || waterTankEmpty}
                activeRun={activePumpRuns?.water ?? null}
                runningLabelPrefix="Water"
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : waterTankEmpty
                      ? 'Water tank empty'
                      : pumpHoldToConfirm
                        ? 'Hold 0.8 s to run water pump'
                        : 'Run water pump'
                }
                holdingLabel="Hold..."
                onConfirm={() => handleQuickPump('water')}
                className={`min-h-[40px] px-1.5 sm:px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  telemetry?.water
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                <Droplets className="w-3.5 h-3.5 opacity-75 shrink-0" />
                <span>Water</span>
              </HoldActionButton>

              <HoldActionButton
                holdEnabled={pumpHoldToConfirm}
                disabled={controlsDisabled || pumpCoolingDown || fertTankEmpty}
                activeRun={activePumpRuns?.fert ?? null}
                runningLabelPrefix="Fert"
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : fertTankEmpty
                      ? 'Fertiliser tank empty'
                      : pumpHoldToConfirm
                        ? 'Hold 0.8 s to dose fertiliser'
                        : 'Dose fertiliser'
                }
                holdingLabel="Hold..."
                onConfirm={() => handleQuickPump('fert')}
                className={`min-h-[40px] px-1.5 sm:px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  telemetry?.fert
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                <Sprout className="w-3.5 h-3.5 opacity-75 shrink-0" />
                <span>Fertiliser</span>
              </HoldActionButton>

              <button
                type="button"
                disabled={controlsDisabled}
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : undefined
                }
                onClick={handleQuickLid}
                className={`min-h-[40px] px-1.5 sm:px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  lidOpen
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : 'bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
                }`}
              >
                <Wind className="w-3.5 h-3.5 opacity-75 shrink-0" />
                <span className="font-mono tabular-nums">
                  {lidOpen ? 'Lid 90°' : 'Lid 0°'}
                </span>
              </button>
            </div>

            {pumpHoldToConfirm && !controlsDisabled && (
              <p className="mt-2 text-[11px] text-[#686D66] dark:text-[#8F948C]">
                Hold Water or Fertiliser for 0.8 s to trigger a manual pulse.
              </p>
            )}

            {isViewer ? (
              <p className="mt-2 text-xs text-[#9A5B25] dark:text-[#C99053]">
                View only. Ask the owner for control access.
              </p>
            ) : isOffline ? (
              <p className="mt-2 text-xs text-[#9A5B25] dark:text-[#C99053]">
                ● Offline — manual controls paused until the ESP32 reconnects.
              </p>
            ) : waterTankEmpty || fertTankEmpty ? (
              <p className="mt-2 text-xs text-[#9E332B] dark:text-[#D4726A]">
                {waterTankEmpty && fertTankEmpty
                  ? '● Water and fertiliser reservoirs are empty.'
                  : waterTankEmpty
                    ? '● Water reservoir empty — watering disabled.'
                    : '● Fertiliser reservoir empty — dosing disabled.'}
              </p>
            ) : null}
          </section>

        {/* Collapsible ESP32 Controller details (hidden by default so Dashboard stays calm) */}
        <section className="md:col-span-5 md:col-start-1 md:row-start-2 border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-4 order-3 md:order-none">
          <button
            type="button"
            aria-expanded={controllerDetailsOpen}
            onClick={() => setControllerDetailsOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer group"
          >
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span
                className={`font-medium shrink-0 ${
                  isOffline
                    ? 'text-[#9A5B25] dark:text-[#C99053]'
                    : 'text-[#2E5A3C] dark:text-[#7E9E87]'
                }`}
              >
                ●{' '}
                {status === 'connecting'
                  ? 'Connecting'
                  : isOffline
                    ? 'Offline'
                    : 'Synced'}
              </span>
              <span aria-hidden="true" className="text-[#8F948C]">
                ·
              </span>
              <span className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums truncate">
                {formatTimeAgoSeconds(lastUpdatedMs, nowMs)}
              </span>
            </div>

            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#686D66] dark:text-[#8F948C] group-hover:text-[#1C1F1C] dark:group-hover:text-[#EAE6DF] whitespace-nowrap shrink-0">
              <span>Controller details</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  controllerDetailsOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {controllerDetailsOpen && (
            <dl className="mt-3 divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] border-t border-[#DCD8CE] dark:border-[#2B2F2B] text-xs">
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-[#686D66] dark:text-[#8F948C]">Device ID</dt>
                <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                  {isOffline || !telemetry ? '--' : telemetry.id}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-[#686D66] dark:text-[#8F948C]">IP address</dt>
                <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {isOffline || !telemetry ? '--' : telemetry.ip}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-[#686D66] dark:text-[#8F948C]">Firmware</dt>
                <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {isOffline || !telemetry || telemetry.fw === '--'
                    ? '--'
                    : `v${telemetry.fw.replace(/^v/i, '')}`}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-[#686D66] dark:text-[#8F948C]">Wi-Fi signal</dt>
                <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {isOffline || !telemetry ? '--' : `${telemetry.rssi} dBm`}
                </dd>
              </div>
              {telemetry && !isOffline && (
                <>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Uptime</dt>
                    <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {formatUptime(telemetry.uptime)}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Soil probe raw</dt>
                    <dd className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry.soilRaw} ADC
                    </dd>
                  </div>
                </>
              )}
            </dl>
          )}
        </section>

        {/* Right column: Single Flattened Telemetry Ledger + Editorial Shortcuts */}
        <div className="md:col-span-7 md:col-start-6 md:row-start-1 md:row-span-2 space-y-6 lg:space-y-8 order-2 md:order-none">
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
              <div>
                <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Chamber Telemetry
                </h2>
                <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-0.5">
                  Live calibrated sensor readings from the ESP32 bus
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTempUnit}
                className="min-h-[34px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF] transition-colors cursor-pointer"
              >
                {tempUnit === 'C' ? 'Display °F' : 'Display °C'}
              </button>
            </div>

            {/* Single flattened ledger container divided only by 1px hairline rules */}
            <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614] overflow-hidden">
              {/* Primary 2x2 metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
                {/* Air Temp */}
                <div className="p-4 lg:p-6 sm:border-r sm:border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <Thermometer className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                      <span>Air Temperature</span>
                    </div>
                    <span className={`text-xs font-medium ${statusToneClass[tempStatus.tone]}`}>
                      {tempStatus.text}
                    </span>
                  </div>
                  <div className="my-3.5 lg:my-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl lg:text-4xl font-medium tracking-tight text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry && telemetry.temp !== null
                        ? formatTempValue(telemetry.temp, tempUnit, 1)
                        : '--'}
                    </span>
                    <span className="font-mono text-sm text-[#686D66] dark:text-[#8F948C]">
                      °{tempUnit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#686D66] dark:text-[#8F948C]">
                    <span>Target range</span>
                    <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {formatTempRange(tempMinC, tempMaxC, tempUnit)}
                    </span>
                  </div>
                </div>

                {/* Humidity */}
                <div className="p-4 lg:p-6 sm:border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <Droplets className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                      <span>Relative Humidity</span>
                    </div>
                    <span className={`text-xs font-medium ${statusToneClass[humStatus.tone]}`}>
                      {humStatus.text}
                    </span>
                  </div>
                  <div className="my-3.5 lg:my-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl lg:text-4xl font-medium tracking-tight text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry && telemetry.hum !== null
                        ? Math.round(telemetry.hum)
                        : '--'}
                    </span>
                    <span className="font-mono text-sm text-[#686D66] dark:text-[#8F948C]">
                      % RH
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#686D66] dark:text-[#8F948C]">
                    <span>Target range</span>
                    <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {humMin}–{humMax} %
                    </span>
                  </div>
                </div>

                {/* Soil Moisture */}
                <div className="p-4 lg:p-6 sm:border-r border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <Sprout className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                      <span>Soil Moisture</span>
                    </div>
                    <span className={`text-xs font-medium ${statusToneClass[soilStatus.tone]}`}>
                      {soilStatus.text}
                    </span>
                  </div>
                  <div className="my-3.5 lg:my-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl lg:text-4xl font-medium tracking-tight text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry && telemetry.soilOk ? telemetry.soil : '--'}
                    </span>
                    <span className="font-mono text-sm text-[#686D66] dark:text-[#8F948C]">
                      % VWC
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#686D66] dark:text-[#8F948C]">
                    <span>Irrigation trigger</span>
                    <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      &lt; {settings.soilDryPct}%
                    </span>
                  </div>
                </div>

                {/* Light Level */}
                <div className="p-4 lg:p-6 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                      <Sun className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                      <span>Ambient Light</span>
                    </div>
                    <span className={`text-xs font-medium ${statusToneClass[lightStatus.tone]}`}>
                      {lightStatus.text}
                    </span>
                  </div>
                  <div className="my-3.5 lg:my-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl sm:text-3xl lg:text-4xl font-medium tracking-tight text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry ? telemetry.light : '--'}
                    </span>
                    <span className="font-mono text-sm text-[#686D66] dark:text-[#8F948C]">
                      %
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#686D66] dark:text-[#8F948C]">
                    <span>Sensor</span>
                    <span className="text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Photoresistor (LDR)
                    </span>
                  </div>
                </div>
              </div>

              {/* Secondary hairline-divided telemetry strip: VPD, Water Tank, Fert Tank, Grow Light */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[#DCD8CE] dark:divide-[#2B2F2B] bg-[#EFECE6]/55 dark:bg-[#1C1F1C]/65">
                {/* VPD */}
                <div className="px-4 py-3.5">
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Vapour Pressure Deficit
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                      {telemetry && telemetry.vpd !== null
                        ? `${telemetry.vpd.toFixed(2)} kPa`
                        : '--'}
                    </span>
                    {vpdStatus && (
                      <span className={`text-[11px] font-medium ${statusToneClass[vpdStatus.tone]}`}>
                        {vpdStatus.text}
                      </span>
                    )}
                  </div>
                </div>

                {/* Water Tank */}
                <button
                  type="button"
                  onClick={() => onNavigateTab('analytics')}
                  className="px-4 py-3.5 text-left hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Water Reservoir
                  </div>
                  <div className="mt-1 text-sm font-medium">
                    {!telemetry ? (
                      <span className="font-mono text-[#686D66] dark:text-[#8F948C]">--</span>
                    ) : !telemetry.waterTank ? (
                      <span className="text-[#9E332B] dark:text-[#D4726A]">
                        ● Empty (sensor)
                      </span>
                    ) : reservoirEstimates?.water.status === 'low' ? (
                      <span className="text-[#9A5B25] dark:text-[#C99053]">● Low</span>
                    ) : reservoirEstimates?.water.status === 'empty-estimate' ? (
                      <span className="text-[#9E332B] dark:text-[#D4726A]">● Refill due</span>
                    ) : (
                      <span className="text-[#2E5A3C] dark:text-[#7E9E87]">● Ready</span>
                    )}
                  </div>
                  {telemetry && telemetry.waterTank && reservoirEstimates && (
                    <div className="mt-0.5 font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                      {formatVolumeMl(reservoirEstimates.water.remainingMl)}
                      {reservoirEstimates.water.daysRemaining !== null
                        ? ` · ${formatDaysRemaining(reservoirEstimates.water.daysRemaining)}`
                        : ''}
                    </div>
                  )}
                </button>

                {/* Fert Tank */}
                <button
                  type="button"
                  onClick={() => onNavigateTab('analytics')}
                  className="px-4 py-3.5 text-left hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Fertiliser Reservoir
                  </div>
                  <div className="mt-1 text-sm font-medium">
                    {!telemetry ? (
                      <span className="font-mono text-[#686D66] dark:text-[#8F948C]">--</span>
                    ) : !telemetry.fertTank ? (
                      <span className="text-[#9E332B] dark:text-[#D4726A]">
                        ● Empty (sensor)
                      </span>
                    ) : reservoirEstimates?.fert.status === 'low' ? (
                      <span className="text-[#9A5B25] dark:text-[#C99053]">● Low</span>
                    ) : reservoirEstimates?.fert.status === 'empty-estimate' ? (
                      <span className="text-[#9E332B] dark:text-[#D4726A]">● Refill due</span>
                    ) : (
                      <span className="text-[#2E5A3C] dark:text-[#7E9E87]">● Ready</span>
                    )}
                  </div>
                  {telemetry && telemetry.fertTank && reservoirEstimates && (
                    <div className="mt-0.5 font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                      {formatVolumeMl(reservoirEstimates.fert.remainingMl)}
                      {reservoirEstimates.fert.daysRemaining !== null
                        ? ` · ${formatDaysRemaining(reservoirEstimates.fert.daysRemaining)}`
                        : ''}
                    </div>
                  )}
                </button>

                {/* Grow Light */}
                <div className="px-4 py-3.5">
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Grow Light
                  </div>
                  <div className="mt-1 text-sm font-medium">
                    {!telemetry ? (
                      <span className="font-mono text-[#686D66] dark:text-[#8F948C]">--</span>
                    ) : telemetry.grow ? (
                      <span className="text-[#9A5B25] dark:text-[#C99053]">● Active</span>
                    ) : (
                      <span className="text-[#686D66] dark:text-[#8F948C]">Off</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Compact Plant Health summary row opening the slide-over Diagnostics sheet */}
          <div className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs min-w-0">
              <HeartPulse className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C] shrink-0" />
              <span className="text-[#686D66] dark:text-[#8F948C]">
                Plant Health
              </span>
              <span className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                {health.score}/100
              </span>
              <span aria-hidden="true" className="text-[#8F948C]">
                ·
              </span>
              <span
                className={`font-medium ${
                  health.label === 'Critical' || health.score < 40
                    ? 'text-[#9E332B] dark:text-[#D4726A]'
                    : health.score >= 65
                      ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                      : 'text-[#9A5B25] dark:text-[#C99053]'
                }`}
              >
                {health.label}
                {health.issues.length > 0
                  ? ` (${health.issues.length} ${health.issues.length === 1 ? 'issue' : 'issues'})`
                  : ''}
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>Run diagnostics</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation dialog for >= 10 s pump quick action */}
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
              Running the {confirmPump.type === 'water' ? 'water' : 'fertiliser'}{' '}
              pump for {confirmPump.seconds} seconds will deliver a larger dose.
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
    </div>
  );
}
