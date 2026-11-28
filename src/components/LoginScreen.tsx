import { AlertCircle, Loader2, Play, Sprout } from 'lucide-react';

interface LoginScreenProps {
  onContinueWithGoogle: () => void;
  onStartDemo: () => void;
  signingIn: boolean;
  authError: string | null;
}

export function LoginScreen({
  onContinueWithGoogle,
  onStartDemo,
  signingIn,
  authError,
}: LoginScreenProps) {
  return (
    <div className="min-h-screen gg-grid-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-[20px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-6 sm:p-8 shadow-2xl">
        {/* Verdant Logo */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="h-14 w-14 rounded-2xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] flex items-center justify-center font-mono text-xl font-bold shadow-md mb-4">
            V
          </div>
          <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-emerald-600 dark:text-[#34d399]">
            Smart Greenhouse
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-[#f3f5f9]">
            Verdant
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-[#8d95a8] leading-relaxed">
            Sign in with an approved Google account to view live sensors and
            control the ESP32 greenhouse.
          </p>
        </div>

        {authError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-[#f87171] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        <div className="space-y-3">
          {/* Primary white button: Continue with Google */}
          <button
            type="button"
            disabled={signingIn}
            onClick={onContinueWithGoogle}
            className="w-full min-h-[48px] px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer bg-[#eef1f5] text-[#0a0c14] hover:bg-white border border-slate-300 dark:border-[#eef1f5] shadow-md disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
            ) : (
              <GoogleGIcon />
            )}
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          {/* Smaller button: Try Demo mode (no login) */}
          <button
            type="button"
            disabled={signingIn}
            onClick={onStartDemo}
            className="w-full min-h-[44px] px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#37405a] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <Play className="w-3.5 h-3.5 text-sky-500 dark:text-[#38bdf8]" />
            <span>Try Demo mode (no login)</span>
          </button>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-[#232838] flex items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-[#8d95a8] text-center">
          <Sprout className="w-3.5 h-3.5 text-emerald-500 dark:text-[#34d399] shrink-0" />
          <span>Demo mode uses simulated sensors and never needs an account.</span>
        </div>
      </div>
    </div>
  );
}

function GoogleGIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}
