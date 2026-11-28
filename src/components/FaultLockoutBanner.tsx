import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import type { ConnectionStatus, FaultCode } from '../types/greenhouse';
import { FAULT_INFO } from '../utils/greenhouseRules';

interface FaultLockoutBannerProps {
  fault: FaultCode;
  status: ConnectionStatus;
  isViewer: boolean;
  aboveSettings?: boolean;
  onClearFault: () => void;
  onAskAmyFault: () => void;
}

export function FaultLockoutBanner({
  fault,
  status,
  isViewer,
  aboveSettings = false,
  onClearFault,
  onAskAmyFault,
}: FaultLockoutBannerProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (fault === 'none') return null;

  const info = FAULT_INFO[fault];
  const isOffline =
    status === 'offline' ||
    status === 'connecting' ||
    status === 'not-configured';
  const clearDisabled = isViewer || isOffline;

  return (
    <>
      <div
        role="alert"
        aria-live="assertive"
        className={`${
          aboveSettings ? 'relative shrink-0 z-[61]' : 'sticky top-16 z-[45]'
        } w-full border-b-2 border-rose-500/80 bg-rose-950/95 text-rose-50 shadow-xl backdrop-blur-md`}
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2.5 sm:py-3.5">
          {/* Mobile collapsed bar (under 768px) — expands on tap, never dismissible */}
          <button
            type="button"
            onClick={() => setMobileExpanded((prev) => !prev)}
            aria-expanded={mobileExpanded}
            className="md:hidden w-full min-h-[44px] flex items-center justify-between gap-2 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 animate-pulse" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-white shrink-0">
                AUTOMATIC MODE STOPPED
              </span>
              <span className="text-xs text-rose-100 truncate">
                · {info.title}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-rose-200 shrink-0">
              <span>{mobileExpanded ? 'Hide' : 'Details'}</span>
              {mobileExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {/* Full details: always visible on md+, toggled on phones */}
          <div
            className={`${
              mobileExpanded ? 'block mt-2.5 pt-2.5 border-t border-rose-500/40' : 'hidden'
            } md:block`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="hidden md:flex h-10 w-10 rounded-xl bg-rose-500/25 border border-rose-400/50 items-center justify-center shrink-0 mt-0.5">
                  <AlertTriangle className="w-5 h-5 text-rose-200 animate-pulse" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold uppercase tracking-[0.08em] px-2 py-0.5 rounded bg-rose-600 text-white">
                      AUTOMATIC MODE STOPPED
                    </span>
                    <span className="font-semibold text-sm sm:text-base text-white">
                      {info.title}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-rose-100 leading-snug">
                    {info.whatHappened}
                  </p>
                  <p className="text-xs text-rose-200/95 leading-snug">
                    <span className="font-mono uppercase text-[11px] font-semibold text-white mr-1.5">
                      What to check:
                    </span>
                    {info.whatToCheck}
                  </p>
                  {isViewer ? (
                    <p className="font-mono text-[11px] text-amber-200">
                      View only. Ask the owner for control access.
                    </p>
                  ) : isOffline ? (
                    <p className="font-mono text-[11px] text-amber-200">
                      Device is offline — reconnect the ESP32 or hold its RESET
                      button for 2 s.
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={clearDisabled}
                  onClick={() => setConfirmOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-white text-rose-950 hover:bg-rose-50 font-semibold text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>I fixed it - restart automatic mode</span>
                </button>

                <button
                  type="button"
                  onClick={onAskAmyFault}
                  className="min-h-[44px] px-3.5 rounded-xl border border-rose-300/60 bg-rose-900/70 hover:bg-rose-800/80 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Ask Amy</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation dialog before sending clearFault */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Restart automatic mode confirmation"
        >
          <div className="w-full max-w-sm rounded-[18px] border border-rose-500/40 bg-white dark:bg-[#12151f] p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-600 dark:text-[#f87171]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-[#f3f5f9]">
                Restart automatic mode?
              </h3>
            </div>
            <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-[#8d95a8] leading-relaxed">
              Only do this after you have checked the wiring. If the problem is
              still there it will lock again.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-sm font-medium text-slate-700 dark:text-[#f3f5f9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  onClearFault();
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
              >
                Restart automatic mode
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
