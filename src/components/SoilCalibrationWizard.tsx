import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  Gauge,
  RotateCcw,
  Wind,
  X,
} from 'lucide-react';
import type { CommandPayload, Telemetry } from '../types/greenhouse';
import { evaluateCalibrationDelta } from '../utils/greenhouseRules';

interface SoilCalibrationWizardProps {
  open: boolean;
  onClose: () => void;
  telemetry: Telemetry | null;
  controlsLocked: boolean;
  onSendCommand: (cmd: CommandPayload) => void;
}

type WizardStep = 'dry' | 'wet' | 'done';

const SETTLE_SECONDS = 5;

export function SoilCalibrationWizard({
  open,
  onClose,
  telemetry,
  controlsLocked,
  onSendCommand,
}: SoilCalibrationWizardProps) {
  const [step, setStep] = useState<WizardStep>('dry');
  const [countdown, setCountdown] = useState<number>(SETTLE_SECONDS);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [drySavedFromRaw, setDrySavedFromRaw] = useState<number | null>(null);
  const [wetSavedFromRaw, setWetSavedFromRaw] = useState<number | null>(null);
  const [waitingTarget, setWaitingTarget] = useState<'soilDry' | 'soilWet' | null>(
    null,
  );
  const prevCalRef = useRef<{ dry: number; wet: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep('dry');
    setCountdown(SETTLE_SECONDS);
    setTimerRunning(false);
    setDrySavedFromRaw(null);
    setWetSavedFromRaw(null);
    setWaitingTarget(null);
    prevCalRef.current = telemetry
      ? { dry: telemetry.calDry, wet: telemetry.calWet }
      : null;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !timerRunning) return;
    if (countdown <= 0) {
      setTimerRunning(false);
      return;
    }
    const id = window.setTimeout(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [open, timerRunning, countdown]);

  useEffect(() => {
    if (!open || !telemetry || !waitingTarget) return;
    const prev = prevCalRef.current;
    if (
      waitingTarget === 'soilDry' &&
      prev &&
      telemetry.calDry !== prev.dry
    ) {
      prevCalRef.current = { dry: telemetry.calDry, wet: telemetry.calWet };
      setDrySavedFromRaw(telemetry.calDry);
      setWaitingTarget(null);
    } else if (
      waitingTarget === 'soilWet' &&
      prev &&
      telemetry.calWet !== prev.wet
    ) {
      prevCalRef.current = { dry: telemetry.calDry, wet: telemetry.calWet };
      setWetSavedFromRaw(telemetry.calWet);
      setWaitingTarget(null);
    }
  }, [open, telemetry, waitingTarget]);

  const liveRaw = telemetry?.soilRaw ?? 0;
  const calDry = telemetry?.calDry ?? 3200;
  const calWet = telemetry?.calWet ?? 1400;
  const soilOk = telemetry?.soilOk ?? false;

  const currentCheck = useMemo(() => {
    if (!telemetry) return null;
    if (step === 'dry') {
      return evaluateCalibrationDelta('soilDry', liveRaw, calDry, calWet);
    }
    if (step === 'wet') {
      return evaluateCalibrationDelta('soilWet', liveRaw, calDry, calWet);
    }
    return null;
  }, [telemetry, step, liveRaw, calDry, calWet]);

  if (!open) return null;

  const toScaleX = (adc: number) =>
    Math.min(100, Math.max(0, (adc / 4095) * 100));
  const wetX = toScaleX(calWet);
  const dryX = toScaleX(calDry);
  const liveX = toScaleX(liveRaw);

  const handleSaveStep = (target: 'soilDry' | 'soilWet') => {
    if (controlsLocked || !telemetry || !soilOk) return;
    prevCalRef.current = { dry: telemetry.calDry, wet: telemetry.calWet };
    setWaitingTarget(target);
    onSendCommand({ cmd: 'calibrate', target });
    if (target === 'soilDry') {
      setDrySavedFromRaw(telemetry.soilRaw);
    } else {
      setWetSavedFromRaw(telemetry.soilRaw);
    }
  };

  const goToStep = (next: WizardStep) => {
    setStep(next);
    setCountdown(SETTLE_SECONDS);
    setTimerRunning(false);
    setWaitingTarget(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Guided Soil Calibration Wizard"
    >
      <div className="w-full max-w-lg rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 sm:p-6 shadow-xl space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Gauge className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C] mt-1 shrink-0" />
            <div>
              <h3 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Guided Soil Calibration
              </h3>
              <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-0.5">
                Two quick steps so 0% matches dry air and 100% matches water
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibration wizard"
            className="h-8 w-8 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step selector */}
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            { id: 'dry' as const, label: '1. Dry air' },
            { id: 'wet' as const, label: '2. In water' },
            { id: 'done' as const, label: '3. Verify' },
          ].map((item) => {
            const active = step === item.id;
            const completed =
              (item.id === 'dry' && drySavedFromRaw !== null) ||
              (item.id === 'wet' && wetSavedFromRaw !== null);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goToStep(item.id)}
                className={`min-h-[36px] px-2.5 rounded-md border font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#2A4734] text-[#F6F4EF] border-[#2A4734] dark:bg-[#7E9E87] dark:text-[#141614] dark:border-[#7E9E87]'
                    : completed
                      ? 'border-[#2E5A3C]/45 bg-[#EFECE6] dark:bg-[#141614] text-[#2E5A3C] dark:text-[#7E9E87]'
                      : 'border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent text-[#686D66] dark:text-[#8F948C]'
                }`}
              >
                {completed && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Live 0-4095 raw ADC scale */}
        <div className="border-y border-[#DCD8CE] dark:border-[#2B2F2B] py-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#686D66] dark:text-[#8F948C]">
              ESP32 ADC scale (0–4095)
            </span>
            <span className="font-mono font-medium text-[#1C1F1C] dark:text-[#EAE6DF] tabular-nums">
              Live raw: {telemetry ? telemetry.soilRaw : '--'} (
              {telemetry && telemetry.soilOk ? `${telemetry.soil}%` : '--'})
            </span>
          </div>

          <svg
            viewBox="0 0 100 18"
            className="w-full h-7 overflow-visible"
            role="img"
            aria-label={`Soil sensor ADC scale. Wet point ${calWet}, Dry point ${calDry}, Live reading ${liveRaw}`}
          >
            <rect
              x="0"
              y="7"
              width="100"
              height="4"
              rx="1.5"
              className="fill-[#DCD8CE] dark:fill-[#2B2F2B]"
            />
            {dryX > wetX && (
              <rect
                x={wetX}
                y="7"
                width={dryX - wetX}
                height="4"
                rx="1.5"
                className="fill-[#2A4734]/40 dark:fill-[#7E9E87]/45"
              />
            )}
            <line
              x1={wetX}
              y1="4"
              x2={wetX}
              y2="14"
              strokeWidth="1.2"
              className="stroke-[#2A4734] dark:stroke-[#7E9E87]"
            />
            <line
              x1={dryX}
              y1="4"
              x2={dryX}
              y2="14"
              strokeWidth="1.2"
              className="stroke-[#9A5B25] dark:stroke-[#C99053]"
            />
            {telemetry && (
              <circle
                cx={liveX}
                cy="9"
                r="3.2"
                className="fill-[#1C1F1C] dark:fill-[#EAE6DF] stroke-[#F6F4EF] dark:stroke-[#1C1F1C]"
                strokeWidth="1"
              />
            )}
          </svg>

          <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums text-[#686D66] dark:text-[#8F948C]">
            <div>
              Wet:{' '}
              <strong className="text-[#1C1F1C] dark:text-[#EAE6DF]">
                {telemetry ? calWet : '--'}
              </strong>
            </div>
            <div className="text-center">
              Span:{' '}
              <strong className="text-[#2E5A3C] dark:text-[#7E9E87]">
                {telemetry ? calDry - calWet : '--'}
              </strong>
            </div>
            <div className="text-right">
              Dry:{' '}
              <strong className="text-[#1C1F1C] dark:text-[#EAE6DF]">
                {telemetry ? calDry : '--'}
              </strong>
            </div>
          </div>
        </div>

        {/* Sensor warning */}
        {(!telemetry || !soilOk) && (
          <div
            role="alert"
            className="border-l-2 border-[#9E332B] dark:border-[#D4726A] pl-3 py-1 text-xs text-[#9E332B] dark:text-[#D4726A] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {!telemetry
                ? 'Waiting for live ESP32 telemetry before calibrating.'
                : 'Soil probe looks disconnected on GPIO 34 — calibration is paused until readings return.'}
            </span>
          </div>
        )}

        {/* Step 1: Dry */}
        {step === 'dry' && (
          <div className="space-y-3.5">
            <div className="flex items-center gap-2">
              <Wind className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
              <h4 className="font-sans-ui text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Step 1 — Wipe dry &amp; hold in open air
              </h4>
            </div>
            <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Remove the probe from the substrate, wipe it clean, and hold it in
              dry air for 5 seconds until the raw reading settles near its
              highest number (typically 2800–3500).
            </p>

            <div className="flex items-center justify-between gap-2 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] px-3 py-2">
              <span className="font-mono text-xs text-[#686D66] dark:text-[#8F948C]">
                {countdown === 0
                  ? '5 s settled — ready to save DRY'
                  : timerRunning
                    ? `Hold steady... ${countdown} s`
                    : 'Optional 5 s settle timer'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setCountdown(SETTLE_SECONDS);
                  setTimerRunning(true);
                }}
                className="min-h-[30px] px-2.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] text-[11px] font-mono text-[#1C1F1C] dark:text-[#EAE6DF] cursor-pointer"
              >
                {timerRunning ? 'Restart' : 'Start 5 s'}
              </button>
            </div>

            {currentCheck && (
              <p
                className={`text-xs font-mono ${
                  currentCheck.valid
                    ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                    : 'text-[#9A5B25] dark:text-[#C99053]'
                }`}
              >
                {currentCheck.valid
                  ? `● Range check OK: Dry (${currentCheck.resultingDry}) is ${currentCheck.delta} above Wet (${currentCheck.resultingWet}).`
                  : `● Live raw (${currentCheck.resultingDry}) must be at least 300 above current Wet (${currentCheck.resultingWet}).`}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={
                  controlsLocked ||
                  !telemetry ||
                  !soilOk ||
                  (currentCheck !== null && !currentCheck.valid)
                }
                onClick={() => handleSaveStep('soilDry')}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {waitingTarget === 'soilDry'
                  ? 'Saving DRY to ESP32...'
                  : 'Save DRY point'}
              </button>

              <button
                type="button"
                onClick={() => goToStep('wet')}
                className="min-h-[38px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                <span>Next: Wet point</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Wet */}
        {step === 'wet' && (
          <div className="space-y-3.5">
            <div className="flex items-center gap-2">
              <Droplets className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
              <h4 className="font-sans-ui text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Step 2 — Dip in water up to the reference line
              </h4>
            </div>
            <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Submerge the sensing blade up to the white line without wetting
              the upper electronics. Wait 5 seconds until the raw reading
              settles near its lowest value (typically 1100–1700).
            </p>

            <div className="flex items-center justify-between gap-2 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] px-3 py-2">
              <span className="font-mono text-xs text-[#686D66] dark:text-[#8F948C]">
                {countdown === 0
                  ? '5 s settled — ready to save WET'
                  : timerRunning
                    ? `Hold steady... ${countdown} s`
                    : 'Optional 5 s settle timer'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setCountdown(SETTLE_SECONDS);
                  setTimerRunning(true);
                }}
                className="min-h-[30px] px-2.5 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] text-[11px] font-mono text-[#1C1F1C] dark:text-[#EAE6DF] cursor-pointer"
              >
                {timerRunning ? 'Restart' : 'Start 5 s'}
              </button>
            </div>

            {currentCheck && (
              <p
                className={`text-xs font-mono ${
                  currentCheck.valid
                    ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                    : 'text-[#9A5B25] dark:text-[#C99053]'
                }`}
              >
                {currentCheck.valid
                  ? `● Range check OK: Dry (${currentCheck.resultingDry}) is ${currentCheck.delta} above Wet (${currentCheck.resultingWet}).`
                  : `● Current Dry (${currentCheck.resultingDry}) must be at least 300 above Wet (${currentCheck.resultingWet}).`}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={
                  controlsLocked ||
                  !telemetry ||
                  !soilOk ||
                  (currentCheck !== null && !currentCheck.valid)
                }
                onClick={() => handleSaveStep('soilWet')}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {waitingTarget === 'soilWet'
                  ? 'Saving WET to ESP32...'
                  : 'Save WET point'}
              </button>

              <button
                type="button"
                onClick={() => goToStep('done')}
                className="min-h-[38px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                <span>Finish &amp; verify</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Verify */}
        {step === 'done' && (
          <div className="space-y-3.5">
            <div className="flex items-center gap-2 text-[#2E5A3C] dark:text-[#7E9E87]">
              <CheckCircle2 className="w-4 h-4" />
              <h4 className="font-sans-ui text-sm font-medium">
                Calibration saved to ESP32 flash
              </h4>
            </div>
            <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Your probe maps{' '}
              <strong className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF]">
                {calDry}
              </strong>{' '}
              → 0% (dry) and{' '}
              <strong className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF]">
                {calWet}
              </strong>{' '}
              → 100% (wet), with a calibrated span of{' '}
              <strong className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF]">
                {calDry - calWet}
              </strong>{' '}
              ADC units. Wipe the probe and place it back into the soil.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => goToStep('dry')}
                className="min-h-[38px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Recalibrate</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614]"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
