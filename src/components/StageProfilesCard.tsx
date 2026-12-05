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
    : `${settings.humClosePct}–${settings.humOpenPct} %`;

  const activeSoilPct = activeStage
    ? activeStage.values.soilDryPct
    : settings.soilDryPct;

  return (
    <section className="border-b border-[#DCD8CE] dark:border-[#2B2F2B] pb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
            <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Stage Profiles
            </h2>
          </div>
          {!activeStage && (
            <span className="text-xs font-medium text-[#9A5B25] dark:text-[#C99053]">
              · Custom setpoints active
            </span>
          )}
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
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-md font-medium text-xs transition-colors cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Save current</span>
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
              className={`relative rounded-md border transition-colors ${
                isActive
                  ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                  : 'bg-[#EFECE6]/70 dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] border-[#DCD8CE] dark:border-[#2B2F2B] hover:border-[#2A4734] dark:hover:border-[#7E9E87]'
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
                className="w-full text-left p-3.5 min-h-[86px] rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734]"
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span
                    className={`text-[11px] truncate max-w-full ${
                      isActive
                        ? 'text-[#F6F4EF]/80 dark:text-[#141614]/75'
                        : 'text-[#686D66] dark:text-[#8F948C]'
                    }`}
                  >
                    {stage.code}
                  </span>
                  {isActive && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium shrink-0">
                      <Check className="w-3 h-3" />
                      Active
                    </span>
                  )}
                </div>
                <div className="font-medium text-sm leading-snug pr-5">
                  {stage.name}
                </div>
                <div
                  className={`font-mono text-[11px] mt-1.5 tabular-nums ${
                    isActive
                      ? 'text-[#F6F4EF]/85 dark:text-[#141614]/80'
                      : 'text-[#686D66] dark:text-[#8F948C]'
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
                  className={`absolute bottom-2.5 right-2.5 p-1.5 rounded transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#F6F4EF]/75 hover:text-[#F6F4EF] dark:text-[#141614]/70 dark:hover:text-[#141614]'
                      : 'text-[#686D66] hover:text-[#9E332B] dark:text-[#8F948C] dark:hover:text-[#D4726A]'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
        <p className="text-[#686D66] dark:text-[#8F948C] leading-relaxed">
          <strong className="font-medium text-[#1C1F1C] dark:text-[#EAE6DF] mr-1.5">
            {activeStage ? activeStage.name : 'Custom'}:
          </strong>
          {activeStage
            ? activeStage.description
            : 'Manual slider adjustments are currently active.'}
        </p>

        <div className="font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums shrink-0">
          Temp {activeTempLabel} · RH {activeHumLabel} · Soil &lt;{' '}
          {activeSoilPct}%
        </div>
      </div>

      <p className="mt-2 text-[11px] text-[#686D66] dark:text-[#8F948C]">
        Starting reference values only — adjust watering duration to suit pot
        volume and substrate drainage.
      </p>

      {isViewer && (
        <p className="mt-2 text-xs text-[#9A5B25] dark:text-[#C99053]">
          View only. Ask the owner for control access.
        </p>
      )}

      {/* Confirm apply stage modal */}
      {confirmStage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-confirm-title"
        >
          <div className="w-full max-w-md rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="stage-confirm-title"
                className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]"
              >
                Apply {confirmStage.name}?
              </h3>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setConfirmStage(null)}
                className="p-1.5 rounded text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              This updates chamber setpoints in a single command. Your
              fertiliser dose duration ({settings.fertSeconds} s) stays
              unchanged.
            </p>

            <dl className="mt-4 divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] border-y border-[#DCD8CE] dark:border-[#2B2F2B] text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#686D66] dark:text-[#8F948C]">
                  Temperature open / close
                </dt>
                <dd className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {formatTempValue(confirmStage.values.tempOpenC, tempUnit, 0)}°
                  / {formatTempValue(confirmStage.values.tempCloseC, tempUnit, 0)}
                  °{tempUnit}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#686D66] dark:text-[#8F948C]">
                  Humidity open / close
                </dt>
                <dd className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  {confirmStage.values.humOpenPct}% /{' '}
                  {confirmStage.values.humClosePct}%
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#686D66] dark:text-[#8F948C]">
                  Water below / pulse
                </dt>
                <dd className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  &lt; {confirmStage.values.soilDryPct}% ·{' '}
                  {confirmStage.values.waterSeconds} s
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <dt className="text-[#686D66] dark:text-[#8F948C]">
                  Fertiliser interval
                </dt>
                <dd className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
                  Every {Math.round(confirmStage.values.fertEveryHours / 24)}{' '}
                  days
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmStage(null)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmApply}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] cursor-pointer"
              >
                Apply profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save custom stage modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-stage-title"
        >
          <form
            onSubmit={handleCreateCustom}
            className="w-full max-w-sm rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl"
          >
            <h3
              id="save-stage-title"
              className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]"
            >
              Save custom profile
            </h3>
            <p className="mt-1 text-xs text-[#686D66] dark:text-[#8F948C]">
              Saves your current temperature, humidity, soil, and watering
              setpoints ({4 - customStages.length} slots left).
            </p>
            <input
              type="text"
              maxLength={28}
              autoFocus
              required
              placeholder="e.g. Sweet Basil Summer"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="mt-3.5 w-full min-h-[40px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] text-sm text-[#1C1F1C] dark:text-[#EAE6DF] focus:outline-none focus:border-[#2A4734] dark:focus:border-[#7E9E87]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] cursor-pointer"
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
