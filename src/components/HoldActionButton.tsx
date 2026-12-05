import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

export interface ActivePumpRunState {
  startedAtMs: number;
  durationMs: number;
}

interface HoldActionButtonProps {
  onConfirm: () => void;
  disabled?: boolean;
  holdEnabled?: boolean;
  holdDurationMs?: number;
  activeRun?: ActivePumpRunState | null;
  runningLabelPrefix?: string;
  title?: string;
  ariaLabel?: string;
  className?: string;
  fillClassName?: string;
  holdingLabel?: string;
  children: ReactNode;
}

/**
 * Press-and-hold action button designed to prevent accidental pump taps on
 * mobile touchscreens and desktop mice. Supports instant click when
 * `holdEnabled` is false, cancels cleanly if the user scrolls/drags (> 12 px),
 * supports keyboard Space/Enter hold, and morphs into a smooth 60 fps
 * progress bar while a physical relay (`activeRun`) is running.
 */
export function HoldActionButton({
  onConfirm,
  disabled = false,
  holdEnabled = true,
  holdDurationMs = 800,
  activeRun = null,
  runningLabelPrefix = 'Running',
  title,
  ariaLabel,
  className = '',
  fillClassName = 'text-[#2A4734]/25 dark:text-[#7E9E87]/30',
  holdingLabel = 'Hold...',
  children,
}: HoldActionButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0); // 0 to 100 (hold confirmation)
  const [shortTapHint, setShortTapHint] = useState(false);

  // Smooth 60 fps progress state while physical relay is running
  const [runProgressPct, setRunProgressPct] = useState(0);
  const [runRemainingSec, setRunRemainingSec] = useState(0);

  const rafRef = useRef<number | null>(null);
  const runRafRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const completedRef = useRef<boolean>(false);
  const hintTimerRef = useRef<number | null>(null);

  const isRunning = Boolean(
    activeRun && activeRun.durationMs > 0,
  );

  const cancelHold = useCallback(
    (showHint = false) => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const wasHolding = startMsRef.current > 0;
      const elapsed = wasHolding ? performance.now() - startMsRef.current : 0;
      startMsRef.current = 0;
      startPosRef.current = null;
      activePointerIdRef.current = null;
      setHolding(false);
      setProgress(0);

      if (
        showHint &&
        wasHolding &&
        !completedRef.current &&
        elapsed < holdDurationMs
      ) {
        setShortTapHint(true);
        if (hintTimerRef.current !== null) {
          window.clearTimeout(hintTimerRef.current);
        }
        hintTimerRef.current = window.setTimeout(() => {
          setShortTapHint(false);
        }, 1500);
      }
    },
    [holdDurationMs],
  );

  // Drive smooth real-time progress bar while pump is running
  useEffect(() => {
    if (runRafRef.current !== null) {
      window.cancelAnimationFrame(runRafRef.current);
      runRafRef.current = null;
    }

    if (!activeRun || activeRun.durationMs <= 0) {
      setRunProgressPct(0);
      setRunRemainingSec(0);
      return;
    }

    cancelHold(false);
    const { startedAtMs, durationMs } = activeRun;

    const tick = () => {
      const elapsed = Math.max(0, Date.now() - startedAtMs);
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      const rem = Math.max(0, (durationMs - elapsed) / 1000);
      setRunProgressPct(pct);
      setRunRemainingSec(rem);
      if (elapsed < durationMs) {
        runRafRef.current = window.requestAnimationFrame(tick);
      } else {
        runRafRef.current = null;
      }
    };

    tick();
    return () => {
      if (runRafRef.current !== null) {
        window.cancelAnimationFrame(runRafRef.current);
        runRafRef.current = null;
      }
    };
  }, [activeRun, cancelHold]);

  useEffect(() => {
    if (disabled || isRunning) {
      cancelHold(false);
    }
  }, [disabled, isRunning, cancelHold]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (runRafRef.current !== null) window.cancelAnimationFrame(runRafRef.current);
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  const effectiveDisabled = disabled || isRunning;

  const startHold = useCallback(() => {
    if (effectiveDisabled) return;
    completedRef.current = false;
    setShortTapHint(false);
    setHolding(true);
    setProgress(0);
    startMsRef.current = performance.now();

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startMsRef.current);
      const pct = Math.max(0, Math.min(100, (elapsed / holdDurationMs) * 100));
      setProgress(pct);
      if (elapsed >= holdDurationMs) {
        completedRef.current = true;
        cancelHold(false);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(18);
          } catch {
            // ignore unsupported haptics
          }
        }
        onConfirm();
        return;
      }
      rafRef.current = window.requestAnimationFrame(step);
    };

    rafRef.current = window.requestAnimationFrame(step);
  }, [effectiveDisabled, holdDurationMs, cancelHold, onConfirm]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (effectiveDisabled || !holdEnabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerIdRef.current = e.pointerId;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    startHold();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!holding || !startPosRef.current) return;
    if (
      activePointerIdRef.current !== null &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > 12 || dy > 12) {
      cancelHold(false);
    }
  };

  const handlePointerUp = () => {
    if (!holdEnabled) return;
    if (holding) {
      cancelHold(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (effectiveDisabled || !holdEnabled) return;
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !holding) {
      e.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!holdEnabled) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (holding) {
        cancelHold(true);
      }
    }
  };

  const handleClick = () => {
    if (effectiveDisabled) return;
    if (!holdEnabled) {
      onConfirm();
    }
  };

  const computedTitle = isRunning
    ? `${runningLabelPrefix} (${runRemainingSec.toFixed(1)} s remaining)`
    : title ||
      (holdEnabled
        ? 'Press and hold briefly to prevent accidental taps'
        : undefined);

  const runningOverrideClasses = isRunning
    ? '!bg-[#1E3526] !text-[#F6F4EF] !border-[#2A4734] dark:!bg-[#243228] dark:!text-[#EAE6DF] dark:!border-[#7E9E87] !opacity-100 cursor-progress'
    : '';

  return (
    <button
      type="button"
      disabled={effectiveDisabled}
      aria-busy={isRunning || undefined}
      title={computedTitle}
      aria-label={ariaLabel}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => cancelHold(false)}
      onPointerLeave={() => {
        if (holding) cancelHold(false);
      }}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onContextMenu={(e) => {
        if (holdEnabled) e.preventDefault();
      }}
      className={`relative overflow-hidden select-none ${className} ${runningOverrideClasses}`}
    >
      {/* Tactile pump-run progress bar overlay (0 -> 100% over pump duration) */}
      {isRunning && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <rect
            x="0"
            y="0"
            width={runProgressPct}
            height="100"
            className="fill-[#376146] dark:fill-[#4D6E57]"
          />
          {runProgressPct > 0.5 && runProgressPct < 99.5 && (
            <rect
              x={Math.max(0, runProgressPct - 0.9)}
              y="0"
              width="0.9"
              height="100"
              className="fill-[#A7C7B0] dark:fill-[#9BBFA6]"
            />
          )}
        </svg>
      )}

      {/* Hold-to-confirm sweep fill */}
      {!isRunning && holdEnabled && holding && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className={`pointer-events-none absolute inset-0 h-full w-full ${fillClassName}`}
        >
          <rect x="0" y="0" width={progress} height="100" fill="currentColor" />
        </svg>
      )}

      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
        {isRunning ? (
          <span className="font-mono tabular-nums">
            {runningLabelPrefix} {runRemainingSec.toFixed(1)}s
          </span>
        ) : holding ? (
          holdingLabel
        ) : shortTapHint ? (
          'Hold 0.8 s'
        ) : (
          children
        )}
      </span>
    </button>
  );
}
