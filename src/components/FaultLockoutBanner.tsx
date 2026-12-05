import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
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
        } w-full border-b border-[#9E332B] bg-[#9E332B] text-[#F6F4EF] dark:bg-[#7B2822] dark:border-[#9E332B]`}
      >
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-2.5 sm:py-3">
          {/* Mobile collapsed bar */}
          <button
            type="button"
            onClick={() => setMobileExpanded((prev) => !prev)}
            aria-expanded={mobileExpanded}
            className="md:hidden w-full min-h-[40px] flex items-center justify-between gap-2 text-left cursor-pointer focus:outline-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold shrink-0">
                Automatic mode stopped
              </span>
              <span className="text-xs opacity-90 truncate">
                · {info.title}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] opacity-90 shrink-0">
              <span>{mobileExpanded ? 'Hide' : 'Details'}</span>
              {mobileExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {/* Full details */}
          <div
            className={`${
              mobileExpanded ? 'block mt-2.5 pt-2.5 border-t border-[#F6F4EF]/25' : 'hidden'
            } md:block`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="hidden md:block w-5 h-5 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider opacity-90">
                      Automatic mode stopped
                    </span>
                    <span className="font-serif-editorial text-base font-medium">
                      — {info.title}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm opacity-95 leading-snug">
                    {info.whatHappened}
                  </p>
                  <p className="text-xs opacity-90 leading-snug">
                    <span className="font-semibold mr-1">What to check:</span>
                    {info.whatToCheck}
                  </p>
                  {isViewer ? (
                    <p className="text-[11px] opacity-90">
                      View only. Ask the owner for control access.
                    </p>
                  ) : isOffline ? (
                    <p className="text-[11px] opacity-90">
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
                  className="min-h-[38px] px-3.5 rounded-md bg-[#F6F4EF] text-[#1C1F1C] hover:bg-white font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>I fixed it — restart automatic mode</span>
                </button>

                <button
                  type="button"
                  onClick={onAskAmyFault}
                  className="min-h-[38px] px-3 rounded-md border border-[#F6F4EF]/45 hover:bg-[#F6F4EF]/10 text-[#F6F4EF] font-medium text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Ask Amy</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation dialog */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-[#1C1F1C]/45 dark:bg-black/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Restart automatic mode confirmation"
        >
          <div className="w-full max-w-sm rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl">
            <div className="flex items-center gap-2 text-[#9E332B] dark:text-[#D4726A]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Restart automatic mode?
              </h3>
            </div>
            <p className="mt-2 text-xs sm:text-sm text-[#686D66] dark:text-[#8F948C] leading-relaxed">
              Only do this after you have checked the wiring. If the problem is
              still there it will lock again.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#141614] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  onClearFault();
                }}
                className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#9E332B] hover:bg-[#842922] text-[#F6F4EF] cursor-pointer"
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
