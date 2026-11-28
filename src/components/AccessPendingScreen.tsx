import { useState } from 'react';
import { Check, Copy, Lock, LogOut, Play } from 'lucide-react';
import type { User } from 'firebase/auth';

interface AccessPendingScreenProps {
  user: User;
  onStartDemo: () => void;
  onSignOut: () => void;
}

export function AccessPendingScreen({
  user,
  onStartDemo,
  onSignOut,
}: AccessPendingScreenProps) {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const email = (user.email || '').trim().toLowerCase();
  const displayName = user.displayName || email || 'Signed-in user';
  const initial = (displayName[0] || 'U').toUpperCase();

  const handleCopyEmail = async () => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      const el = document.createElement('textarea');
      el.value = email;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen gg-grid-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-[20px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-6 sm:p-8 shadow-2xl text-center">
        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider px-2.5 py-1 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-[#f59e0b] mb-5">
          <Lock className="w-3.5 h-3.5" />
          <span>Access pending</span>
        </div>

        {/* User Google photo + name + email */}
        <div className="flex flex-col items-center">
          {user.photoURL && !imgFailed ? (
            <img
              src={user.photoURL}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-16 w-16 rounded-full border-2 border-slate-200 dark:border-[#2c334a] object-cover shadow-md"
            />
          ) : (
            <div className="h-16 w-16 rounded-full bg-slate-200 dark:bg-[#181c29] border-2 border-slate-300 dark:border-[#2c334a] flex items-center justify-center font-mono text-xl font-bold text-slate-800 dark:text-[#f3f5f9]">
              {initial}
            </div>
          )}

          <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-[#f3f5f9]">
            {displayName}
          </h1>
          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-[#8d95a8] break-all">
            {email}
          </div>
        </div>

        <p className="mt-4 text-sm text-slate-600 dark:text-[#8d95a8] leading-relaxed">
          Ask the owner of this greenhouse to add this email address.
        </p>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => void handleCopyEmail()}
            className="w-full min-h-[44px] px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-500" />
                <span>Email copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy my email</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onStartDemo}
            className="w-full min-h-[44px] px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] hover:border-slate-300 dark:hover:border-[#37405a]"
          >
            <Play className="w-3.5 h-3.5 text-sky-500 dark:text-[#38bdf8]" />
            <span>Try Demo mode</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[44px] px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer text-rose-600 dark:text-[#f87171] hover:bg-rose-500/10"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
