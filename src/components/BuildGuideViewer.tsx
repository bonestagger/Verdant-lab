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
      className="fixed inset-0 z-[60] gg-paper-bg overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="ESP32 Build Guide"
    >
      <div className="sticky top-0 z-10 border-b border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF]/95 dark:bg-[#141614]/95 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 cursor-pointer hover:border-[#2A4734] dark:hover:border-[#7E9E87]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
              <span>Back</span>
            </button>
            <div>
              <h1 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                ESP32 Greenhouse Build Guide
              </h1>
              <p className="text-xs text-[#686D66] dark:text-[#8F948C]">
                Parts list, GPIO pin map, wiring safety notes &amp; v3.3.3 sketch
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-7 pb-28 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Parts list */}
          <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-5">
            <div className="flex items-center gap-2 mb-3">
              <ListChecks className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
              <h2 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Parts list
              </h2>
            </div>
            <ul className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] text-xs sm:text-sm text-[#1C1F1C] dark:text-[#EAE6DF]">
              {PARTS_LIST.map((part) => (
                <li key={part} className="py-2.5">
                  {part}
                </li>
              ))}
            </ul>
          </section>

          {/* Pin table + wiring notes */}
          <div className="space-y-8">
            <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-5">
              <div className="flex items-center gap-2 mb-3">
                <Cpu className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h2 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  ESP32 GPIO pin map
                </h2>
              </div>
              <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] overflow-hidden">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-[#EFECE6] dark:bg-[#1C1F1C] text-[11px] font-medium text-[#686D66] dark:text-[#8F948C]">
                    <tr>
                      <th className="px-3.5 py-2.5">Component</th>
                      <th className="px-3.5 py-2.5 text-right">ESP32 GPIO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                    {PIN_TABLE.map((row) => (
                      <tr key={row.gpio}>
                        <td className="px-3.5 py-2 text-[#1C1F1C] dark:text-[#EAE6DF]">
                          {row.part}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono text-xs font-medium text-[#2A4734] dark:text-[#7E9E87]">
                          GPIO {row.gpio}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-5">
              <div className="flex items-center gap-2 mb-3">
                <Wrench className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h2 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Wiring notes
                </h2>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-[#686D66] dark:text-[#8F948C] list-disc pl-4 leading-relaxed">
                {WIRING_NOTES.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {/* Autonomous notes */}
        <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-5">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
            <h2 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
              Autonomous behaviour
            </h2>
          </div>
          <ul className="space-y-2 text-xs sm:text-sm text-[#686D66] dark:text-[#8F948C] list-disc pl-4 leading-relaxed">
            {AUTONOMOUS_BEHAVIOR_NOTES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        {/* ESP32 Arduino sketch */}
        <section className="border-t border-[#DCD8CE] dark:border-[#2B2F2B] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="font-serif-editorial text-xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                ESP32 Arduino sketch
              </h2>
              <p className="text-xs text-[#686D66] dark:text-[#8F948C] mt-0.5">
                Fill in your Wi-Fi credentials, <code className="font-mono">SERVER_URL</code>, and{' '}
                <code className="font-mono">DEVICE_KEY</code> before uploading.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[38px] px-4 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099]"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy sketch</span>
                </>
              )}
            </button>
          </div>

          <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#1C1F1C] text-[#EAE6DF] max-h-[520px] overflow-auto">
            <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre">
              <code>{ESP32_SOURCE_CODE}</code>
            </pre>
          </div>
        </section>
      </main>
    </div>
  );
}
