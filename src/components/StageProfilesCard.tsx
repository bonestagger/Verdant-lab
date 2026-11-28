import { useState } from 'react';
import { Check, Layers, Plus, Trash2, X } from 'lucide-react';
import type {
  CommandPayload,
  Settings,
  StageProfile,
  TempUnit,
} from '../types/greenhouse';
import {
  STAGE_PROFILES,
  formatTempRange,
  formatTempValue,
} from '../utils/greenhouseRules';

interface StageProfilesCardProps {
  settings: Settings;
  activeStage: StageProfile | null;
  customStages: StageProfile[];
  tempUnit: TempUnit;
  isOffline: boolean;
  isViewer?: boolean;
  onApplyStage: (stage: StageProfile, cmd: CommandPayload) => void;
  onSaveCustomStage: (name: string) => void;
  onDeleteCustomStage: (id: string) => void;
}

export function StageProfilesCard({
  settings,
  activeStage,
  customStages,
  tempUnit,
  isOffline,
  isViewer = false,
  onApplyStage,
  onSaveCustomStage,
  onDeleteCustomStage,
}: StageProfilesCardProps) {
  const [confirmStage, setConfirmStage] = useState<StageProfile | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');

  const allStages = [...STAGE_PROFILES, ...customStages];

  const handleConfirmApply = () => {
    if (!confirmStage) return;
    const v = confirmStage.values;
    onApplyStage(confirmStage, {
      cmd: 'settings',
      tempOpenC: v.tempOpenC,
      tempCloseC: v.tempCloseC,
      humOpenPct: v.humOpenPct,
      humClosePct: v.humClosePct,
      soilDryPct: v.soilDryPct,
      waterSeconds: v.waterSeconds,
      fertEveryHours: v.fertEveryHours,
    });
    setConfirmStage(null);
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onSaveCustomStage(trimmed);
    setCustomName('');
    setSaveModalOpen(false);
  };

  const activeTempLabel = activeStage
    ? formatTempRange(activeStage.tempMin, activeStage.tempMax, tempUnit)
    : formatTempRange(settings.tempCloseC, settings.tempOpenC, tempUnit);

  const activeHumLabel = activeStage
    ? activeStage.humRangeLabel
    : `${settings.humClosePct}-${settings.humOpenPct} %`;

  const activeSoilPct = activeStage
    ? activeStage.values.soilDryPct
    : settings.soilDryPct;

  return (
    <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-4 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-slate-600 dark:text-[#8d95a8]">
            <Layers className="w-4 h-4" />
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-mono text-xs sm:text-[13px] font-semibold uppercase tracking-[0.08em] text-slate-800 dark:text-[#f3f5f9]">
              ENVIRONMENT STAGE PROFILES
            </h2>
            {!activeStage && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-[#f59e0b]">
                Custom
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSaveModalOpen(true)}
          disabled={customStages.length >= 4}
          title={
            customStages.length >= 4
              ? 'Maximum of 4 custom profiles reached'
              : 'Save current setpoints as a custom profile'
          }
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl font-medium text-xs transition-colors cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Save Current</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {allStages.map((stage) => {
          const isActive = activeStage?.id === stage.id;
          const stageTemp = formatTempRange(
            stage.tempMin,
            stage.tempMax,
            tempUnit,
          );
          return (
            <div
              key={stage.id}
              className={`relative rounded-[12px] border transition-all ${
                isActive
                  ? 'bg-[#0f172a] text-white border-[#0f172a] dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:border-[#eef1f5] shadow-sm'
                  : 'bg-slate-50 dark:bg-[#181c29] text-slate-900 dark:text-[#f3f5f9] border-slate-200 dark:border-[#232838] hover:border-slate-300 dark:hover:border-[#343c54]'
              }`}
            >
              <button
                type="button"
                disabled={isOffline || isViewer}
                onClick={() => {
                  if (isViewer) return;
                  setConfirmStage(stage);
                }}
                title={
                  isViewer
                    ? 'View only. Ask the owner for control access.'
                    : undefined
                }
                className="w-full text-left p-2.5 sm:p-3.5 min-h-[88px] rounded-[12px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <span
                    className={`font-mono text-[9.5px] sm:text-[10px] tracking-[0.06em] uppercase truncate max-w-full ${
                      isActive
                        ? 'text-slate-300 dark:text-slate-600'
                        : 'text-slate-500 dark:text-[#8d95a8]'
                    }`}
                  >
                    {stage.code}
                  </span>
                  {isActive && (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[9.5px] sm:text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 dark:bg-[#0a0c14]/10 dark:text-[#0a0c14] shrink-0">
                      <Check className="w-2.5 h-2.5" />
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="font-semibold text-[13px] sm:text-sm leading-snug pr-4">
                  {stage.name}
                </div>
                <div
                  className={`font-mono text-[10.5px] sm:text-[11px] mt-1 tabular-nums ${
                    isActive
                      ? 'text-slate-300 dark:text-slate-700'
                      : 'text-slate-500 dark:text-[#8d95a8]'
                  }`}
                >
                  {stageTemp} · {stage.humRangeLabel}
                </div>
              </button>

              {stage.isCustom && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCustomStage(stage.id);
                  }}
                  aria-label={`Delete custom profile ${stage.name}`}
                  className={`absolute bottom-2.5 right-2.5 p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isActive
                      ? 'text-slate-300 hover:text-white dark:text-slate-600 dark:hover:text-[#0a0c14]'
                      : 'text-slate-400 hover:text-rose-500 dark:text-[#8d95a8] dark:hover:text-[#f87171]'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3.5 pt-3 border-t border-slate-200 dark:border-[#232838] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <p className="text-xs text-slate-600 dark:text-[#8d95a8] leading-relaxed">
          <span className="font-mono font-semibold text-slate-900 dark:text-[#f3f5f9] uppercase mr-1.5">
            {activeStage ? activeStage.code : 'CUSTOM'}
          </span>
          {activeStage
            ? activeStage.description
            : 'Custom setpoints active from manual slider adjustments.'}
        </p>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
            Temp {activeTempLabel}
          </span>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
            RH {activeHumLabel}
          </span>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-slate-700 dark:text-[#f3f5f9] tabular-nums">
            Soil &lt; {activeSoilPct}%
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-[11px] text-slate-500 dark:text-[#8d95a8]">
        These are rough starting values. Check your plant&apos;s care guide and
        watch how fast the soil dries. A bigger pot needs a longer watering time.
      </p>

      {isViewer && (
        <p className="mt-2 text-[11px] font-mono text-amber-600 dark:text-[#f59e0b]">
          View only. Ask the owner for control access.
        </p>
      )}

      {/* Confirm apply stage modal */}
      {confirmStage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-confirm-title"
        >
          <div className="w-full max-w-md rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="stage-confirm-title"
                className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]"
              >
                Apply {confirmStage.name} to the greenhouse?
              </h3>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setConfirmStage(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-[#8d95a8]">
              This will update your greenhouse setpoints in one command. Your
              fertiliser dose duration ({settings.fertSeconds} s) stays unchanged.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 font-mono text-xs tabular-nums">
              <div>
                <span className="text-slate-500 dark:text-[#8d95a8] block text-[10px]">
                  TEMP OPEN / CLOSE
                </span>
                <span className="font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  {formatTempValue(confirmStage.values.tempOpenC, tempUnit, 0)}° /{' '}
                  {formatTempValue(confirmStage.values.tempCloseC, tempUnit, 0)}°
                  {tempUnit}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-[#8d95a8] block text-[10px]">
                  HUMIDITY OPEN / CLOSE
                </span>
                <span className="font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  {confirmStage.values.humOpenPct}% /{' '}
                  {confirmStage.values.humClosePct}%
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-[#8d95a8] block text-[10px]">
                  WATER BELOW / CYCLE
                </span>
                <span className="font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  &lt; {confirmStage.values.soilDryPct}% ·{' '}
                  {confirmStage.values.waterSeconds} s
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-[#8d95a8] block text-[10px]">
                  FERTILISER EVERY
                </span>
                <span className="font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  {Math.round(confirmStage.values.fertEveryHours / 24)} days
                </span>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmStage(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm font-medium text-slate-700 dark:text-[#f3f5f9] hover:bg-slate-100 dark:hover:bg-[#181c29] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmApply}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save custom stage modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-stage-title"
        >
          <form
            onSubmit={handleCreateCustom}
            className="w-full max-w-sm rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5 shadow-2xl"
          >
            <h3
              id="save-stage-title"
              className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]"
            >
              Save custom stage profile
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-[#8d95a8]">
              Saves your current temperature, humidity, soil, and watering
              setpoints ({4 - customStages.length} slots left).
            </p>
            <input
              type="text"
              maxLength={28}
              autoFocus
              required
              placeholder="e.g. Basil Summer"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="mt-3 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-sm text-slate-900 dark:text-[#f3f5f9] focus:outline-none focus:ring-2 focus:ring-emerald-400"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm text-slate-700 dark:text-[#f3f5f9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] cursor-pointer"
              >
                Save profile
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
