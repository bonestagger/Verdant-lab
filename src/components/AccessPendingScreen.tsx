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
    <div className="min-h-screen gg-paper-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-7 sm:p-9 text-center">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A5B25] dark:text-[#C99053] mb-5">
          <Lock className="w-3.5 h-3.5" />
          <span>Access pending</span>
        </div>

        <div className="flex flex-col items-center">
          {user.photoURL && !imgFailed ? (
            <img
              src={user.photoURL}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-14 w-14 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] object-cover"
            />
          ) : (
            <div className="h-14 w-14 rounded-md bg-[#EFECE6] dark:bg-[#141614] border border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-center font-mono text-lg font-semibold text-[#1C1F1C] dark:text-[#EAE6DF]">
              {initial}
            </div>
          )}

          <h1 className="mt-3 font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
            {displayName}
          </h1>
          <div className="mt-0.5 font-mono text-xs text-[#686D66] dark:text-[#8F948C] break-all">
            {email}
          </div>
        </div>

        <p className="mt-4 text-sm text-[#686D66] dark:text-[#8F948C] leading-relaxed">
          Ask the owner of this greenhouse to add this email address.
        </p>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => void handleCopyEmail()}
            className="w-full min-h-[42px] px-4 rounded-md font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099]"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4" />
                <span>Email copied</span>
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
            className="w-full min-h-[40px] px-4 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87]"
          >
            <Play className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
            <span>Try Demo mode</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[40px] px-4 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer text-[#9E332B] dark:text-[#D4726A] hover:bg-[#EFECE6] dark:hover:bg-[#141614]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
