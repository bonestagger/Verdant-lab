import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Cpu,
  ListChecks,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  AUTONOMOUS_BEHAVIOR_NOTES,
  ESP32_SOURCE_CODE,
  PARTS_LIST,
  PIN_TABLE,
  WIRING_NOTES,
} from '../utils/buildGuideData';

interface BuildGuideViewerProps {
  onBack: () => void;
}

export function BuildGuideViewer({ onBack }: BuildGuideViewerProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ESP32_SOURCE_CODE);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy
      const el = document.createElement('textarea');
      el.value = ESP32_SOURCE_CODE;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] gg-grid-bg overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="ESP32 Build Guide"
    >
      <div className="sticky top-0 z-10 border-b border-slate-200 dark:border-[#232838] bg-white/95 dark:bg-[#0a0c14]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-sm font-medium text-slate-900 dark:text-[#f3f5f9] inline-flex items-center gap-1.5 cursor-pointer hover:border-slate-400"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div>
              <h1 className="font-semibold text-base sm:text-lg text-slate-900 dark:text-[#f3f5f9]">
                ESP32 Greenhouse Build Guide
              </h1>
              <p className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8]">
                Parts list, GPIO pin map, wiring safety notes &amp; v3.3.3 sketch
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-4 py-6 pb-28 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Parts list */}
          <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5">
            <div className="flex items-center gap-2 mb-3">
              <ListChecks className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                Parts List
              </h2>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#f3f5f9]">
              {PARTS_LIST.map((part) => (
                <li
                  key={part}
                  className="rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] px-3 py-2"
                >
                  {part}
                </li>
              ))}
            </ul>
          </section>

          {/* Pin table + wiring notes */}
          <div className="space-y-5">
            <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Cpu className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                  ESP32 GPIO Pin Table
                </h2>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#232838]">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-100 dark:bg-[#181c29] font-mono text-[11px] uppercase text-slate-500 dark:text-[#8d95a8]">
                    <tr>
                      <th className="px-3 py-2">Part</th>
                      <th className="px-3 py-2 text-right">ESP32 GPIO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#232838]">
                    {PIN_TABLE.map((row) => (
                      <tr key={row.gpio}>
                        <td className="px-3 py-2 text-slate-800 dark:text-[#f3f5f9]">
                          {row.part}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-600 dark:text-[#34d399]">
                          GPIO {row.gpio}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Wrench className="w-4 h-4 text-amber-500 dark:text-[#f59e0b]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                  Wiring Notes
                </h2>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#8d95a8] list-disc pl-4">
                {WIRING_NOTES.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {/* What the ESP32 does on its own */}
        <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
              What the ESP32 does on its own
            </h2>
          </div>
          <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#8d95a8] list-disc pl-4">
            {AUTONOMOUS_BEHAVIOR_NOTES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        {/* ESP32 Arduino sketch with Copy button */}
        <section className="rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                ESP32 Arduino Sketch (greenhouse_controller.ino)
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8d95a8] mt-0.5">
                Fill in your Wi-Fi details, SERVER_URL, and DEVICE_KEY before
                uploading.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-500" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy code</span>
                </>
              )}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-950 text-slate-100 max-h-[520px] overflow-auto">
            <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre">
              <code>{ESP32_SOURCE_CODE}</code>
            </pre>
          </div>
        </section>
      </main>
    </div>
  );
}
