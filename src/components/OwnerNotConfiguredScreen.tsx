import { KeyRound, LogOut, Play } from 'lucide-react';

interface OwnerNotConfiguredScreenProps {
  onStartDemo: () => void;
  onSignOut: () => void;
}

export function OwnerNotConfiguredScreen({
  onStartDemo,
  onSignOut,
}: OwnerNotConfiguredScreenProps) {
  return (
    <div className="min-h-screen gg-grid-bg text-slate-900 dark:text-[#f3f5f9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-[20px] border border-slate-200 dark:border-[#232838] bg-white/95 dark:bg-[#12151f]/95 p-6 sm:p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="h-14 w-14 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-[#f59e0b] flex items-center justify-center">
            <KeyRound className="w-6 h-6" />
          </div>

          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-[#f3f5f9]">
            Owner not set up
          </h1>

          <p className="mt-2 text-sm text-slate-600 dark:text-[#8d95a8] leading-relaxed">
            Add the secret <code className="font-mono font-semibold text-slate-900 dark:text-[#f3f5f9]">OWNER_EMAIL</code> in the AI Studio Secrets panel.
          </p>

          <div className="mt-4 w-full rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3.5 text-left text-xs text-slate-600 dark:text-[#8d95a8] space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
              Quick setup
            </div>
            <p>
              1. Open <strong>Settings &gt; Secrets</strong> in AI Studio.
            </p>
            <p>
              2. Add <code className="font-mono">OWNER_EMAIL</code> with your Gmail address.
            </p>
            <p>3. Reload this page and sign in again.</p>
          </div>
        </div>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={onStartDemo}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Try Demo mode</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] hover:border-slate-300 dark:hover:border-[#37405a] text-sm font-medium text-slate-700 dark:text-[#8d95a8] hover:text-slate-900 dark:hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
