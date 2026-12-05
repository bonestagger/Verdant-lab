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
    <div className="min-h-screen gg-paper-bg text-[#1C1F1C] dark:text-[#EAE6DF] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-7 sm:p-9">
        <div className="flex flex-col items-center text-center">
          <div className="h-11 w-11 rounded-md bg-[#EFECE6] dark:bg-[#141614] border border-[#DCD8CE] dark:border-[#2B2F2B] text-[#5C615B] dark:text-[#8F948C] flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>

          <h1 className="mt-4 font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
            Owner not configured
          </h1>

          <p className="mt-2 text-sm text-[#686D66] dark:text-[#8F948C] leading-relaxed">
            Add the secret{' '}
            <code className="font-mono text-xs text-[#1C1F1C] dark:text-[#EAE6DF]">
              OWNER_EMAIL
            </code>{' '}
            in the AI Studio Secrets panel.
          </p>

          <div className="mt-5 w-full border-t border-b border-[#DCD8CE] dark:border-[#2B2F2B] py-3.5 text-left text-xs text-[#686D66] dark:text-[#8F948C] space-y-1.5">
            <div className="font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Quick setup
            </div>
            <p>
              1. Open <strong>Settings &gt; Secrets</strong> in AI Studio.
            </p>
            <p>
              2. Add <code className="font-mono">OWNER_EMAIL</code> with your
              Gmail address.
            </p>
            <p>3. Reload this page and sign in again.</p>
          </div>
        </div>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={onStartDemo}
            className="w-full min-h-[42px] px-4 rounded-md bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Try Demo mode</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[40px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] hover:border-[#2A4734] dark:hover:border-[#7E9E87] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
