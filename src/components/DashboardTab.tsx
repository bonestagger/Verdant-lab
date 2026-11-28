import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Droplets,
  MessageCircle,
  SlidersHorizontal,
  Sprout,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import type {
  CommandPayload,
  ConnectionStatus,
  Settings,
  StageProfile,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';
import {
  formatLightLabel,
  formatSoilLabel,
  formatTempRange,
  formatTempValue,
  formatTimeAgoSeconds,
  formatUptime,
} from '../utils/greenhouseRules';
import { ChamberReplicaSvg } from './ChamberReplicaSvg';
import { StageProfilesCard } from './StageProfilesCard';

interface DashboardTabProps {
  telemetry: Telemetry | null;
  settings: Settings;
  status: ConnectionStatus;
  lastUpdatedMs: number | null;
  tempUnit: TempUnit;
  onToggleTempUnit: () => void;
  activeStage: StageProfile | null;
  customStages: StageProfile[];
  isViewer?: boolean;
  onApplyStage: (stage: StageProfile, cmd: CommandPayload) => void;
  onSaveCustomStage: (name: string) => void;
  onDeleteCustomStage: (id: string) => void;
  onSendCommand: (cmd: CommandPayload) => void;
  pumpCooldownUntilMs: number;
  onNavigateTab: (tab: 'controls') => void;
  onOpenAmy: () => void;
}

export function DashboardTab({
  telemetry,
  settings,
  status,
  lastUpdatedMs,
  tempUnit,
  onToggleTempUnit,
  activeStage,
  customStages,
  isViewer = false,
  onApplyStage,
  onSaveCustomStage,
  onDeleteCustomStage,
  onSendCommand,
  pumpCooldownUntilMs,
  onNavigateTab,
  onOpenAmy,
}: DashboardTabProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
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
  const controlsDisabled = isOffline || isViewer;
  const pumpCoolingDown = nowMs < pumpCooldownUntilMs;

  const waterTankEmpty = telemetry?.waterTank === false;
  const fertTankEmpty = telemetry?.fertTank === false;

  const lidOpen = telemetry?.lid === 'open';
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

  // Status evaluation for telemetry stat cards
  const tempMinC = activeStage ? activeStage.tempMin : settings.tempCloseC;
  const tempMaxC = activeStage ? activeStage.tempMax : settings.tempOpenC;
  const tempBadge = (() => {
    if (!telemetry || telemetry.temp === null) {
      return { text: 'No data', tone: 'amber' as const };
    }
    if (telemetry.temp > tempMaxC) return { text: 'Hot', tone: 'amber' as const };
    if (telemetry.temp < tempMinC) return { text: 'Cool', tone: 'amber' as const };
    return { text: 'In Spec', tone: 'green' as const };
  })();

  const humMin = activeStage ? activeStage.humMin : settings.humClosePct;
  const humMax = activeStage ? activeStage.humMax : settings.humOpenPct;
  const humBadge = (() => {
    if (!telemetry || telemetry.hum === null) {
      return { text: 'No data', tone: 'amber' as const };
    }
    if (telemetry.hum > humMax) return { text: 'High', tone: 'amber' as const };
    if (telemetry.hum < humMin) return { text: 'Low', tone: 'amber' as const };
    return { text: 'Optimal', tone: 'green' as const };
  })();

  const soilLabel = telemetry
    ? formatSoilLabel(telemetry.soil, telemetry.soilOk, settings.soilDryPct)
    : 'No data';
  const soilTone: 'red' | 'green' | 'blue' | 'amber' = !telemetry || !telemetry.soilOk
    ? 'amber'
    : soilLabel === 'Dry (Water)'
      ? 'red'
      : soilLabel === 'Wet'
        ? 'blue'
        : 'green';

  const lightLabel = telemetry ? formatLightLabel(telemetry.light) : 'No data';
  const lightTone: 'green' | 'amber' | 'slate' = !telemetry
    ? 'amber'
    : lightLabel === 'Nominal'
      ? 'green'
      : lightLabel === 'Bright'
        ? 'amber'
        : 'slate';

  const pillToneClass = {
    green:
      'bg-emerald-500/15 text-emerald-700 dark:text-[#34d399] border-emerald-500/30',
    amber:
      'bg-amber-500/15 text-amber-700 dark:text-[#f59e0b] border-amber-500/30',
    red: 'bg-rose-500/15 text-rose-700 dark:text-[#f87171] border-rose-500/30',
    blue: 'bg-sky-500/15 text-sky-700 dark:text-[#38bdf8] border-sky-500/30',
    slate:
      'bg-slate-200/70 text-slate-700 dark:bg-[#1e2334] dark:text-[#8d95a8] border-slate-300 dark:border-[#2e354d]',
  };

  const vpdBadge = (() => {
    if (!telemetry || telemetry.vpd === null) return null;
    if (telemetry.vpd < 0.4) return { text: 'Low', tone: 'amber' as const };
    if (telemetry.vpd >= 0.8 && telemetry.vpd <= 1.2) {
      return { text: 'Ideal', tone: 'green' as const };
    }
    if (telemetry.vpd > 1.6) return { text: 'High', tone: 'amber' as const };
    return { text: 'OK', tone: 'slate' as const };
  })();

  const rssiVal = telemetry?.rssi;
  const rssiStrong = typeof rssiVal === 'number' && rssiVal >= -65;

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column */}
        <div className="lg:col-span-5 space-y-5">
          {/* Greenhouse Chamber Replica card */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <h2 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-[#f3f5f9]">
                Greenhouse Chamber Replica
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] px-2 py-0.5 rounded-md border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
                  Servo Vent: {lidOpen ? '90°' : '0°'}
                </span>
                {telemetry?.fault && telemetry.fault !== 'none' ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border border-rose-500/45 bg-rose-500/20 text-rose-700 dark:text-[#f87171]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f87171] animate-pulse" />
                    LOCKED
                  </span>
                ) : (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-md border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#8d95a8]">
                    {mode === 'auto' ? 'Auto mode' : 'Manual mode'}
                  </span>
                )}
              </div>
            </div>

            <ChamberReplicaSvg
              light={lightVal}
              soil={soilVal}
              soilOk={telemetry ? soilOk : true}
              soilDryPct={settings.soilDryPct}
              lid={lidOpen ? 'open' : 'closed'}
              water={Boolean(telemetry?.water)}
              fert={Boolean(telemetry?.fert)}
            />

            <div className="mt-3.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={controlsDisabled || pumpCoolingDown || waterTankEmpty}
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : waterTankEmpty
                      ? 'Water tank empty'
                      : undefined
                }
                onClick={() => handleQuickPump('water')}
                className={`min-h-[44px] px-2.5 rounded-xl border font-medium text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  telemetry?.water
                    ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                    : 'bg-slate-50 dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-[#39425a]'
                }`}
              >
                <Droplets className="w-3.5 h-3.5 text-sky-500 dark:text-[#38bdf8]" />
                <span>Water</span>
              </button>

              <button
                type="button"
                disabled={controlsDisabled || pumpCoolingDown || fertTankEmpty}
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : fertTankEmpty
                      ? 'Fertiliser tank empty'
                      : undefined
                }
                onClick={() => handleQuickPump('fert')}
                className={`min-h-[44px] px-2.5 rounded-xl border font-medium text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  telemetry?.fert
                    ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                    : 'bg-slate-50 dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-[#39425a]'
                }`}
              >
                <Sprout className="w-3.5 h-3.5 text-amber-500 dark:text-[#f59e0b]" />
                <span>Fertilizer</span>
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : undefined
                }
                onClick={handleQuickLid}
                className={`min-h-[44px] px-2.5 rounded-xl border font-medium text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  lidOpen
                    ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5]'
                    : 'bg-slate-50 dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-[#39425a]'
                }`}
              >
                <Wind className="w-3.5 h-3.5" />
                <span>{lidOpen ? 'Lid: 90°' : 'Lid: 0°'}</span>
              </button>
            </div>

            {isViewer ? (
              <p className="mt-2.5 text-[11px] font-mono text-amber-600 dark:text-[#f59e0b]">
                View only. Ask the owner for control access.
              </p>
            ) : isOffline ? (
              <p className="mt-2.5 text-[11px] font-mono text-amber-600 dark:text-[#f59e0b]">
                Device is offline — quick controls disabled.
              </p>
            ) : (waterTankEmpty || fertTankEmpty) ? (
              <p className="mt-2.5 text-[11px] font-mono text-rose-600 dark:text-[#f87171]">
                {waterTankEmpty && fertTankEmpty
                  ? 'Water tank empty · Fertiliser tank empty'
                  : waterTankEmpty
                    ? 'Water tank empty — Water button disabled'
                    : 'Fertiliser tank empty — Fertilizer button disabled'}
              </p>
            ) : null}
          </section>

          {/* ESP32 Controller & Network card */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-slate-500 dark:text-[#8d95a8]" />
                <h2 className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                  ESP32 Controller &amp; Network
                </h2>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span
                  className={`inline-flex items-center gap-1.5 ${
                    isOffline
                      ? 'text-rose-600 dark:text-[#f87171]'
                      : 'text-emerald-600 dark:text-[#34d399]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isOffline ? 'bg-[#f87171]' : 'bg-[#34d399]'
                    }`}
                  />
                  {status === 'connecting'
                    ? 'Connecting'
                    : isOffline
                      ? 'Offline'
                      : 'Bus Active'}
                </span>
                <span className="text-slate-400 dark:text-[#8d95a8] tabular-nums">
                  Last update: {formatTimeAgoSeconds(lastUpdatedMs, nowMs)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Device ID
                </div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-[#f3f5f9] truncate">
                  {isOffline || !telemetry ? '--' : telemetry.id}
                </div>
              </div>

              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  IP Address
                </div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {isOffline || !telemetry ? '--' : telemetry.ip}
                </div>
              </div>

              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Firmware
                </div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {isOffline || !telemetry || telemetry.fw === '--'
                    ? '--'
                    : `v${telemetry.fw.replace(/^v/i, '')}`}
                </div>
              </div>

              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Signal (RSSI)
                </div>
                <div
                  className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
                    isOffline || !telemetry
                      ? 'text-slate-900 dark:text-[#f3f5f9]'
                      : rssiStrong
                        ? 'text-emerald-600 dark:text-[#34d399]'
                        : 'text-amber-600 dark:text-[#f59e0b]'
                  }`}
                >
                  {isOffline || !telemetry ? '--' : `${telemetry.rssi} dBm`}
                </div>
              </div>
            </div>

            {telemetry && !isOffline && (
              <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-[#8d95a8]">
                <span>Controller uptime</span>
                <span className="tabular-nums">{formatUptime(telemetry.uptime)}</span>
              </div>
            )}
          </section>
        </div>

        {/* Right column */}
        <div className="lg:col-span-7 space-y-5">
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-mono text-xs sm:text-[13px] font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-[#f3f5f9]">
                  LIVE ENVIRONMENTAL TELEMETRY
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8d95a8] mt-0.5">
                  Calibrated ESP32 Bus
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTempUnit}
                className="min-h-[38px] px-3.5 rounded-xl font-mono text-xs font-semibold cursor-pointer transition-colors bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {tempUnit === 'C' ? 'Switch to °F' : 'Switch to °C'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* AIR TEMP */}
              <div className="rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-rose-500 dark:text-[#f87171]" />
                    <span className="font-mono text-[11px] uppercase tracking-wider text-slate-600 dark:text-[#8d95a8]">
                      AIR TEMP
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded-md border ${pillToneClass[tempBadge.tone]}`}
                  >
                    {tempBadge.text}
                  </span>
                </div>
                <div className="my-4 flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                    {telemetry && telemetry.temp !== null
                      ? formatTempValue(telemetry.temp, tempUnit, 1)
                      : '--'}
                  </span>
                  <span className="font-mono text-sm text-slate-500 dark:text-[#8d95a8]">
                    °{tempUnit}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-[#8d95a8]">
                    Target Range
                  </span>
                  <span className="font-mono font-medium text-slate-800 dark:text-[#f3f5f9] tabular-nums">
                    {formatTempRange(tempMinC, tempMaxC, tempUnit)}
                  </span>
                </div>
              </div>

              {/* HUMIDITY */}
              <div className="rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Droplets className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
                    <span className="font-mono text-[11px] uppercase tracking-wider text-slate-600 dark:text-[#8d95a8]">
                      HUMIDITY
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded-md border ${pillToneClass[humBadge.tone]}`}
                  >
                    {humBadge.text}
                  </span>
                </div>
                <div className="my-4 flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                    {telemetry && telemetry.hum !== null
                      ? Math.round(telemetry.hum)
                      : '--'}
                  </span>
                  <span className="font-mono text-sm text-slate-500 dark:text-[#8d95a8]">
                    % RH
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-[#8d95a8]">
                    Target Range
                  </span>
                  <span className="font-mono font-medium text-slate-800 dark:text-[#f3f5f9] tabular-nums">
                    {humMin}-{humMax} %
                  </span>
                </div>
              </div>

              {/* SOIL MOISTURE */}
              <div className="rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sprout className="w-4 h-4 text-emerald-500 dark:text-[#4ade80]" />
                    <span className="font-mono text-[11px] uppercase tracking-wider text-slate-600 dark:text-[#8d95a8]">
                      SOIL MOISTURE
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-md border ${pillToneClass[soilTone]}`}
                  >
                    {soilLabel === 'Dry (Water)' && (
                      <AlertTriangle className="w-3 h-3" />
                    )}
                    {!telemetry || !telemetry.soilOk ? 'No data' : soilLabel}
                  </span>
                </div>
                <div className="my-4 flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                    {telemetry && telemetry.soilOk ? telemetry.soil : '--'}
                  </span>
                  <span className="font-mono text-sm text-slate-500 dark:text-[#8d95a8]">
                    % VWC
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-[#8d95a8]">
                    Threshold
                  </span>
                  <span className="font-mono font-medium text-slate-800 dark:text-[#f3f5f9] tabular-nums">
                    Pump &lt; {settings.soilDryPct}%
                  </span>
                </div>
              </div>

              {/* LIGHT LEVEL */}
              <div className="rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sun className="w-4 h-4 text-yellow-500 dark:text-[#facc15]" />
                    <span className="font-mono text-[11px] uppercase tracking-wider text-slate-600 dark:text-[#8d95a8]">
                      LIGHT LEVEL
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded-md border ${pillToneClass[lightTone]}`}
                  >
                    {lightLabel}
                  </span>
                </div>
                <div className="my-4 flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                    {telemetry ? telemetry.light : '--'}
                  </span>
                  <span className="font-mono text-sm text-slate-500 dark:text-[#8d95a8]">
                    % light
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-[#8d95a8]">
                    Sensor
                  </span>
                  <span className="font-mono font-medium text-slate-800 dark:text-[#f3f5f9]">
                    Photoresistor (LDR)
                  </span>
                </div>
              </div>
            </div>

            {/* Extra readout row (v3.3.1): VPD, WATER TANK, FERT TANK, GROW LIGHT */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {/* VPD */}
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-3 py-2.5 flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                    VPD
                  </span>
                  {vpdBadge && (
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded border leading-none ${pillToneClass[vpdBadge.tone]}`}
                    >
                      {vpdBadge.text}
                    </span>
                  )}
                </div>
                <div className="font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9] tabular-nums">
                  {telemetry && telemetry.vpd !== null
                    ? `${telemetry.vpd.toFixed(2)} kPa`
                    : '--'}
                </div>
              </div>

              {/* WATER TANK */}
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-3 py-2.5 flex flex-col justify-between gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  WATER TANK
                </span>
                <div>
                  {!telemetry ? (
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9]">
                      --
                    </span>
                  ) : telemetry.waterTank ? (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.green}`}
                    >
                      OK
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.red}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f87171] animate-pulse" />
                      EMPTY
                    </span>
                  )}
                </div>
              </div>

              {/* FERT TANK */}
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-3 py-2.5 flex flex-col justify-between gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  FERT TANK
                </span>
                <div>
                  {!telemetry ? (
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9]">
                      --
                    </span>
                  ) : telemetry.fertTank ? (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.green}`}
                    >
                      OK
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.red}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f87171] animate-pulse" />
                      EMPTY
                    </span>
                  )}
                </div>
              </div>

              {/* GROW LIGHT */}
              <div className="rounded-[12px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-3 py-2.5 flex flex-col justify-between gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  GROW LIGHT
                </span>
                <div>
                  {!telemetry ? (
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-[#f3f5f9]">
                      --
                    </span>
                  ) : telemetry.grow ? (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.amber}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" />
                      ON
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-2 py-0.5 rounded-md border ${pillToneClass.slate}`}
                    >
                      OFF
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Bottom two shortcut cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => onNavigateTab('controls')}
              className="group text-left rounded-[16px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] hover:border-slate-300 dark:hover:border-[#39425a] p-4 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500 dark:text-[#8d95a8]">
                  ACTUATORS
                </span>
                <SlidersHorizontal className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-[#f3f5f9]" />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                    Climate Controls
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8d95a8] mt-0.5">
                    Irrigation, lid &amp; nutrient dosing
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenAmy}
              className="group text-left rounded-[16px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] hover:border-slate-300 dark:hover:border-[#39425a] p-4 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-500 dark:text-[#8d95a8]">
                  LIVE ADVISOR
                </span>
                <MessageCircle className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9]">
                    Amy Agronomist
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8d95a8] mt-0.5">
                    Voice &amp; telemetry advice
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation dialog for >= 10 s pump quick action */}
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
              Running the {confirmPump.type === 'water' ? 'water' : 'fertiliser'}{' '}
              pump for {confirmPump.seconds} seconds will deliver a large dose.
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
    </div>
  );
}
