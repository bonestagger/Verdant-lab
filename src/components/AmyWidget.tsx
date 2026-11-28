import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sprout,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  EditableSettingKey,
  Settings,
  Telemetry,
  VoiceSettings,
} from '../types/greenhouse';
import {
  extractSuggestedSettings,
  sanitizeForSpeech,
} from '../utils/greenhouseRules';
import { sendAmyChat } from '../lib/apiClient';
import { getDemoAmyReply } from '../utils/demoSimulator';

interface AmyWidgetProps {
  open: boolean;
  onSetOpen: (open: boolean) => void;
  disabled?: boolean;
  disabledTooltip?: string;
  isDemo?: boolean;
  isViewer?: boolean;
  userFirstName?: string;
  plantName: string;
  onChangePlantName: (name: string) => void;
  activeStageName?: string | null;
  telemetry?: Telemetry | null;
  settings?: Settings;
  messages: ChatMessage[];
  onChangeMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  maxPumpSeconds: number;
  voiceSettings: VoiceSettings;
  onApplySuggestedSettings: (
    patch: Partial<Record<EditableSettingKey, number>>,
  ) => void;
  queuedPrompt: { id: number; text: string } | null;
  onConsumeQueuedPrompt: () => void;
}

type SpeechState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const QUICK_QUESTIONS = [
  'How is my plant doing?',
  'Should I water now?',
  'Why is the lid open?',
  'Explain my settings',
];

const SETTING_LABELS: Record<EditableSettingKey, string> = {
  soilDryPct: 'Water below soil',
  waterSeconds: 'Watering time',
  fertSeconds: 'Fertiliser dose time',
  fertEveryHours: 'Fertiliser interval (h)',
  tempOpenC: 'Open lid temp (°C)',
  tempCloseC: 'Close lid temp (°C)',
  humOpenPct: 'Open lid humidity (%)',
  humClosePct: 'Close lid humidity (%)',
  growMode: 'Grow light mode',
  growBright: 'Grow light brightness (%)',
  growOnBelowPct: 'Grow light on below (%)',
  growStartHour: 'Grow light start hour',
  growEndHour: 'Grow light end hour',
  growColor: 'Grow light colour',
};

export function AmyWidget({
  open,
  onSetOpen,
  disabled = false,
  disabledTooltip = 'Sign in to chat with Amy',
  isDemo = false,
  isViewer = false,
  userFirstName,
  plantName,
  onChangePlantName,
  activeStageName = null,
  telemetry = null,
  settings,
  messages,
  onChangeMessages,
  maxPumpSeconds,
  voiceSettings,
  onApplySuggestedSettings,
  queuedPrompt,
  onConsumeQueuedPrompt,
}: AmyWidgetProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [speechState, setSpeechState] = useState<SpeechState>('idle');
  const [liveCaption, setLiveCaption] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceActiveRef = useRef(false);
  const mutedRef = useRef(false);
  const voiceSettingsRef = useRef(voiceSettings);

  useEffect(() => {
    voiceActiveRef.current = voiceActive;
  }, [voiceActive]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
  }, [voiceSettings]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages, loading, liveCaption]);

  const stopSpeechSynthesis = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopVoiceLoop = useCallback(() => {
    voiceActiveRef.current = false;
    setVoiceActive(false);
    setLiveCaption('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopSpeechSynthesis();
    setSpeechState('idle');
  }, [stopSpeechSynthesis]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && voiceActiveRef.current) {
        stopVoiceLoop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopVoiceLoop();
    };
  }, [stopVoiceLoop]);

  const startListeningOnce = useCallback(() => {
    if (!voiceActiveRef.current) return;
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice(
        'Voice chat works best in Chrome or Edge. You can still type to Amy.',
      );
      stopVoiceLoop();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = voiceSettingsRef.current.lang || 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      recognitionRef.current = rec;
      setSpeechState('listening');
      setLiveCaption('');

      let finalTranscript = '';

      rec.onresult = (ev) => {
        let interim = '';
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item[0]?.transcript || '';
          if (item.isFinal) {
            finalTranscript += text + ' ';
          } else {
            interim += text;
          }
        }
        setLiveCaption((finalTranscript + interim).trim());
      };

      rec.onerror = (ev) => {
        if (
          ev.error === 'not-allowed' ||
          ev.error === 'service-not-allowed' ||
          ev.error === 'audio-capture'
        ) {
          setVoiceNotice(
            'Voice chat works best in Chrome or Edge. You can still type to Amy.',
          );
          stopVoiceLoop();
        } else if (ev.error === 'no-speech' && voiceActiveRef.current) {
          setSpeechState('idle');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        const spoken = finalTranscript.trim();
        setLiveCaption('');
        if (!voiceActiveRef.current) {
          setSpeechState('idle');
          return;
        }
        if (spoken) {
          if (/^(stop|stop listening|exit voice)$/i.test(spoken)) {
            stopVoiceLoop();
            return;
          }
          void sendMessage(spoken, true);
        } else if (voiceActiveRef.current) {
          // Quiet pause — re-open mic cleanly
          window.setTimeout(() => {
            if (voiceActiveRef.current) startListeningOnce();
          }, 250);
        }
      };

      rec.start();
    } catch {
      setVoiceNotice(
        'Voice chat works best in Chrome or Edge. You can still type to Amy.',
      );
      stopVoiceLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopVoiceLoop]);

  const speakText = useCallback(
    (rawText: string, resumeVoiceAfter: boolean) => {
      const clean = sanitizeForSpeech(rawText);
      const vs = voiceSettingsRef.current;
      if (
        !clean ||
        !vs.speakReplies ||
        mutedRef.current ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        setSpeechState('idle');
        if (resumeVoiceAfter && voiceActiveRef.current) {
          startListeningOnce();
        }
        return;
      }

      stopSpeechSynthesis();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.rate = vs.rate || 1.0;
      utterance.lang = vs.lang || 'en-US';
      if (vs.voiceURI) {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.voiceURI === vs.voiceURI);
        if (match) utterance.voice = match;
      }

      setSpeechState('speaking');
      utterance.onend = () => {
        setSpeechState('idle');
        if (resumeVoiceAfter && voiceActiveRef.current) {
          window.setTimeout(() => startListeningOnce(), 180);
        }
      };
      utterance.onerror = () => {
        setSpeechState('idle');
        if (resumeVoiceAfter && voiceActiveRef.current) {
          window.setTimeout(() => startListeningOnce(), 180);
        }
      };
      window.speechSynthesis.speak(utterance);
    },
    [startListeningOnce, stopSpeechSynthesis],
  );

  const sendMessage = useCallback(
    async (rawText: string, isVoiceTurn = false) => {
      const trimmed = rawText.trim();
      if (!trimmed || loading) return;

      setErrorMsg(null);
      setLastFailedText(null);
      setVoiceNotice(null);

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        tsMs: Date.now(),
      };

      const nextHistory = [...messages, userMsg].slice(-10);
      onChangeMessages(() => nextHistory);
      setInput('');
      setLoading(true);
      setSpeechState('thinking');

      try {
        const isVoice = isVoiceTurn || voiceActiveRef.current;
        let replyText = '';

        if (isDemo && settings) {
          await new Promise((resolve) => window.setTimeout(resolve, 260));
          replyText = getDemoAmyReply({
            question: trimmed,
            telemetry,
            settings,
            plantName,
            voiceMode: isVoice,
          });
        } else {
          const data = await sendAmyChat({
            message: trimmed,
            history: nextHistory.map((m) => ({
              role: m.role,
              text: m.text,
            })),
            plantName,
            activeStageName,
            voiceMode: isVoice,
            language: voiceSettingsRef.current.lang,
          });
          replyText = data.text;
        }

        const parsed = extractSuggestedSettings(replyText, maxPumpSeconds);
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: parsed.cleanText || replyText,
          tsMs: Date.now(),
          suggestedSettings: parsed.suggestedSettings,
        };

        onChangeMessages((prev) => [...prev, assistantMsg].slice(-10));
        setLoading(false);

        if (isVoice) {
          speakText(assistantMsg.text, true);
        } else {
          setSpeechState('idle');
        }
      } catch (err) {
        setLoading(false);
        setSpeechState('idle');
        setLastFailedText(trimmed);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to reach Amy right now.',
        );
      }
    },
    [
      activeStageName,
      isDemo,
      loading,
      maxPumpSeconds,
      messages,
      onChangeMessages,
      plantName,
      settings,
      speakText,
      telemetry,
    ],
  );

  // Handle queued prompts (e.g. from Health Scanner "Ask Amy" button)
  useEffect(() => {
    if (queuedPrompt) {
      onSetOpen(true);
      void sendMessage(queuedPrompt.text, false);
      onConsumeQueuedPrompt();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedPrompt]);

  const handleToggleVoice = () => {
    if (disabled) return;
    if (voiceActive) {
      stopVoiceLoop();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    onSetOpen(true);
    if (!SpeechRec) {
      setVoiceNotice(
        'Voice chat works best in Chrome or Edge. You can still type to Amy.',
      );
      return;
    }

    setVoiceNotice(null);
    voiceActiveRef.current = true;
    setVoiceActive(true);
    startListeningOnce();
  };

  const handleAvatarClick = () => {
    if (disabled) return;
    if (speechState === 'speaking') {
      stopSpeechSynthesis();
      setSpeechState('idle');
      return;
    }
    onSetOpen(!open);
  };

  const statusDotClass = disabled
    ? 'bg-slate-400'
    : speechState === 'thinking'
      ? 'bg-[#f59e0b]'
      : speechState === 'listening' || speechState === 'speaking'
        ? 'bg-[#38bdf8]'
        : 'bg-[#34d399]';

  const statusText =
    speechState === 'listening'
      ? 'Listening...'
      : speechState === 'thinking'
        ? 'Thinking...'
        : speechState === 'speaking'
          ? 'Speaking...'
          : 'Ready';

  const greetingPrefix =
    userFirstName && userFirstName.toLowerCase() !== 'demo'
      ? `Hi ${userFirstName}!`
      : 'Hi!';

  return (
    <div className="fixed right-4 bottom-20 md:bottom-5 z-[70] flex flex-col items-end">
      {/* Expandable Chat Panel */}
      {open && !disabled && (
        <section
          aria-label="Amy Agronomist chat"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[380px] max-h-[70vh] rounded-[18px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Panel header */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-full bg-[#eef1f5] border border-slate-300 flex items-center justify-center shrink-0">
                <AmyFaceSvg speaking={speechState === 'speaking'} size="sm" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9] truncate">
                  Amy · Agronomist
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500 dark:text-[#8d95a8]">
                  <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                  <span>{statusText}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={muted ? 'Unmute Amy spoken replies' : 'Mute Amy spoken replies'}
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  if (next) stopSpeechSynthesis();
                }}
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-[#8d95a8] dark:hover:text-white cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                aria-label="Close Amy chat panel"
                onClick={() => onSetOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-[#8d95a8] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Plant name bar */}
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-[#232838] flex items-center gap-2 bg-white dark:bg-[#12151f]">
            <Sprout className="w-3.5 h-3.5 text-emerald-500 dark:text-[#34d399] shrink-0" />
            <input
              type="text"
              value={plantName}
              onChange={(e) => onChangePlantName(e.target.value)}
              placeholder="What plant are you growing? (e.g. Basil)"
              aria-label="What plant are you growing?"
              className="w-full text-xs bg-transparent text-slate-800 dark:text-[#f3f5f9] placeholder:text-slate-400 dark:placeholder:text-[#8d95a8] focus:outline-none"
            />
          </div>

          {/* Voice notice or live captions */}
          {voiceNotice && (
            <div className="px-3.5 py-2 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-800 dark:text-[#f59e0b]">
              {voiceNotice}
            </div>
          )}

          {voiceActive && (
            <div className="px-3.5 py-2 bg-sky-500/10 border-b border-sky-500/25 flex items-center justify-between gap-2 text-[11px] text-sky-700 dark:text-[#38bdf8]">
              <span className="truncate font-mono">
                {liveCaption
                  ? `"${liveCaption}"`
                  : speechState === 'listening'
                    ? 'Listening... say "stop" or press Esc to end'
                    : 'Voice mode active'}
              </span>
              <button
                type="button"
                onClick={stopVoiceLoop}
                className="shrink-0 font-semibold underline cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}

          {/* Message history */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-[180px]">
            {messages.length === 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] p-3 text-xs text-slate-600 dark:text-[#8d95a8] leading-relaxed">
                {greetingPrefix} I&apos;m Amy. I can see your greenhouse&apos;s live
                sensors, last 6-hour trends, and setpoints. Ask me anything or
                tap a quick question below!
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] rounded-br-sm'
                      : 'bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] text-slate-900 dark:text-[#f3f5f9] rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>

                {msg.suggestedSettings && (
                  <div className="mt-2 w-[92%] rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-[#34d399] mb-1.5">
                      Suggested settings
                    </div>
                    <ul className="space-y-1 font-mono text-[11px] text-slate-800 dark:text-[#f3f5f9]">
                      {(
                        Object.entries(msg.suggestedSettings) as Array<
                          [EditableSettingKey, number]
                        >
                      ).map(([k, v]) => (
                        <li key={k} className="flex justify-between gap-2">
                          <span className="text-slate-600 dark:text-[#8d95a8]">
                            {SETTING_LABELS[k] || k}
                          </span>
                          <span className="font-semibold tabular-nums">{v}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      disabled={isViewer}
                      title={
                        isViewer
                          ? 'View only. Ask the owner for control access.'
                          : undefined
                      }
                      onClick={() =>
                        onApplySuggestedSettings(msg.suggestedSettings!)
                      }
                      className="mt-2.5 w-full min-h-[38px] rounded-lg font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {isViewer
                          ? 'View only (cannot apply)'
                          : 'Apply to Settings'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-[#181c29] border border-slate-200 dark:border-[#232838] px-3.5 py-2.5 text-xs text-slate-500 dark:text-[#8d95a8] font-mono">
                  Amy is checking your sensors...
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-[#f87171] flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                {lastFailedText && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedText)}
                    className="shrink-0 inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}
            <div ref={listEndRef} />
          </div>

          {/* 4 Quick-question chips */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-[#232838] flex flex-wrap gap-1.5 bg-slate-50/70 dark:bg-[#141824]">
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(q)}
                className="text-[11px] px-2.5 py-1 rounded-full border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9] hover:border-slate-400 dark:hover:border-[#434e6e] cursor-pointer disabled:opacity-45"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="p-2.5 border-t border-slate-200 dark:border-[#232838] flex items-center gap-1.5 bg-white dark:bg-[#12151f]"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Amy about your plant..."
              aria-label="Message Amy"
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-xs sm:text-sm text-slate-900 dark:text-[#f3f5f9] focus:outline-none focus:ring-2 focus:ring-emerald-400"
            />
            <button
              type="button"
              onClick={handleToggleVoice}
              aria-label={voiceActive ? 'Stop voice chat' : 'Start voice chat'}
              className={`min-w-[42px] min-h-[42px] rounded-xl border flex items-center justify-center cursor-pointer ${
                voiceActive
                  ? 'border-sky-500 bg-sky-500/20 text-sky-600 dark:text-[#38bdf8]'
                  : 'border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#181c29] text-slate-700 dark:text-[#f3f5f9]'
              }`}
            >
              {voiceActive ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message to Amy"
              className="min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center cursor-pointer bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] disabled:opacity-45"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}

      {/* Always-visible Bottom-Right Floating Widget: Mic button + Round 64px Amy Avatar */}
      <div
        className="group relative flex items-center gap-2.5"
        title={disabled ? disabledTooltip : undefined}
      >
        {disabled && (
          <div
            role="tooltip"
            className="pointer-events-none absolute bottom-[74px] right-0 whitespace-nowrap rounded-lg border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#181c29] px-3 py-1.5 font-mono text-[11px] text-slate-700 dark:text-[#f3f5f9] shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
          >
            {disabledTooltip}
          </div>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={handleToggleVoice}
          aria-label={
            disabled
              ? disabledTooltip
              : voiceActive
                ? 'Stop Amy voice chat'
                : 'Start Amy voice chat'
          }
          title={
            disabled
              ? disabledTooltip
              : voiceActive
                ? 'Stop voice chat'
                : 'Voice chat with Amy'
          }
          className={`w-12 h-12 rounded-2xl border shadow-xl flex items-center justify-center transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            disabled
              ? 'opacity-55 grayscale cursor-not-allowed border-slate-200 dark:border-[#232838] bg-white dark:bg-[#181c29] text-slate-500'
              : voiceActive
                ? 'border-sky-400 bg-sky-500 text-white animate-pulse cursor-pointer'
                : 'border-slate-200 dark:border-[#2c334a] bg-white dark:bg-[#181c29] text-slate-800 dark:text-[#f3f5f9] hover:border-slate-400 dark:hover:border-[#49557a] cursor-pointer'
          }`}
        >
          {voiceActive && !disabled ? (
            <MicOff className="w-5 h-5" />
          ) : (
            <Mic className="w-5 h-5" />
          )}
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={handleAvatarClick}
          aria-label={
            disabled
              ? disabledTooltip
              : speechState === 'speaking'
                ? 'Stop Amy speaking'
                : open
                  ? 'Close Amy Assistant'
                  : 'Open Amy Assistant'
          }
          title={disabled ? disabledTooltip : 'Chat with Amy'}
          className={`relative w-16 h-16 rounded-full bg-[#eef1f5] border-2 border-slate-300 dark:border-white shadow-2xl flex items-center justify-center transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            disabled
              ? 'opacity-55 grayscale cursor-not-allowed'
              : 'hover:scale-105 cursor-pointer'
          } ${
            !disabled && speechState === 'listening'
              ? 'ring-4 ring-sky-400/60 animate-pulse'
              : ''
          }`}
        >
          <AmyFaceSvg speaking={!disabled && speechState === 'speaking'} size="lg" />
          <span
            className={`absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-white dark:border-[#0a0c14] ${statusDotClass}`}
          />
        </button>
      </div>
    </div>
  );
}

function AmyFaceSvg({
  speaking,
  size,
}: {
  speaking: boolean;
  size: 'sm' | 'lg';
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={size === 'lg' ? 'w-14 h-14' : 'w-7 h-7'}
      aria-hidden="true"
    >
      {/* Tiny green sprout on top */}
      <path
        d="M32 10 L32 4"
        stroke="#10b981"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M32 7 C26 2 22 4 24 8 C26 10 30 9 32 7 Z"
        fill="#34d399"
      />
      <path
        d="M32 6 C38 1 42 3 40 7 C38 9 34 8 32 6 Z"
        fill="#4ade80"
      />

      {/* Oval dark eyes */}
      <ellipse cx="23" cy="31" rx="3.2" ry="4.5" fill="#0f172a" />
      <ellipse cx="41" cy="31" rx="3.2" ry="4.5" fill="#0f172a" />
      <circle cx="22" cy="29.5" r="1" fill="#ffffff" />
      <circle cx="40" cy="29.5" r="1" fill="#ffffff" />

      {/* Soft pink cheeks */}
      <ellipse cx="17" cy="37" rx="4" ry="2.2" fill="#fda4af" opacity="0.8" />
      <ellipse cx="47" cy="37" rx="4" ry="2.2" fill="#fda4af" opacity="0.8" />

      {/* Mouth: animated speaking oval or friendly smile */}
      {speaking ? (
        <ellipse
          cx="32"
          cy="41"
          rx="4.2"
          ry="3.2"
          fill="#0f172a"
          className="animate-pulse"
        />
      ) : (
        <path
          d="M26 39 Q32 45 38 39"
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
