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
    <div className="min-h-screen gg-paper-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-7 sm:p-9">
        {/* Verdant Editorial Masthead */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="h-11 w-11 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] flex items-center justify-center font-serif-editorial text-xl font-medium mb-4">
            V
          </div>
          <div className="text-xs text-[#686D66] dark:text-[#8F948C]">
            Botanical Chamber Ledger
          </div>
          <h1 className="mt-1 font-serif-editorial text-3xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
            Verdant
          </h1>
          <p className="mt-2.5 text-sm text-[#686D66] dark:text-[#8F948C] leading-relaxed">
            Sign in with an approved Google account to inspect live chamber
            readings and manage your ESP32 greenhouse.
          </p>
        </div>

        {authError && (
          <div
            role="alert"
            className="mb-5 rounded-md border border-[#9E332B]/40 dark:border-[#D4726A]/40 bg-[#EFECE6] dark:bg-[#141614] p-3 text-xs text-[#9E332B] dark:text-[#D4726A] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={signingIn}
            onClick={onContinueWithGoogle}
            className="w-full min-h-[46px] px-4 rounded-md font-medium text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A4734]"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <GoogleGIcon />
            )}
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <button
            type="button"
            disabled={signingIn}
            onClick={onStartDemo}
            className="w-full min-h-[42px] px-4 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
            <span>Try Demo mode (no login)</span>
          </button>
        </div>

        <div className="mt-6 pt-4 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-center gap-2 text-[11px] text-[#686D66] dark:text-[#8F948C] text-center">
          <Sprout className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C] shrink-0" />
          <span>Demo mode uses simulated sensors and never needs an account.</span>
        </div>
      </div>
    </div>
  );
}

function GoogleGIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.8 10.2h-9.8v3.9h5.6c-.25 1.3-1 2.4-2.1 3.1v2.6h3.4c2-1.8 3.1-4.5 3.1-7.7 0-.65-.06-1.28-.2-1.9zM12 22c2.8 0 5.1-.92 6.8-2.5l-3.4-2.6c-.92.62-2.1 1-3.4 1-2.6 0-4.9-1.78-5.7-4.18H2.8v2.68C4.5 19.75 8 22 12 22zM6.3 13.72a5.8 5.8 0 0 1 0-3.44V7.6H2.8a9.9 9.9 0 0 0 0 8.8l3.5-2.68zM12 6.1c1.5 0 2.9.52 3.9 1.54l2.9-2.9C17.1 3.1 14.8 2 12 2 8 2 4.5 4.25 2.8 7.6l3.5 2.68C7.1 7.88 9.4 6.1 12 6.1z"
      />
    </svg>
  );
}
