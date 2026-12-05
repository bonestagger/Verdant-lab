import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sprout,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AmySuggestionRecord,
  ChatMessage,
  ConnectionStatus,
  EditableSettingKey,
  Settings,
  SettingsPatch,
  Telemetry,
  TempUnit,
  VoiceSettings,
} from '../types/greenhouse';
import {
  EDITABLE_SETTING_KEYS,
  SETTING_DISPLAY_LABELS,
  extractSuggestedSettings,
  formatSettingDelta,
  formatSettingValue,
  getAmyThinkingStatus,
  prepareSetpointProposal,
  sanitizeForSpeech,
  summarizeProposalRationale,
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
  connectionStatus: ConnectionStatus;
  tempUnit: TempUnit;
  userFirstName?: string;
  plantName: string;
  onChangePlantName: (name: string) => void;
  activeStageName?: string | null;
  telemetry?: Telemetry | null;
  settings?: Settings;
  messages: ChatMessage[];
  onChangeMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  suggestions: AmySuggestionRecord[];
  maxPumpSeconds: number;
  voiceSettings: VoiceSettings;
  onApplyProposalNow: (params: {
    messageId: string;
    proposed: SettingsPatch;
    previous: SettingsPatch;
    summary: string;
  }) => Promise<string | null>;
  onReviewInControls: (patch: SettingsPatch) => void;
  onDismissProposal: (params: {
    messageId: string;
    proposed: SettingsPatch;
    previous: SettingsPatch;
    summary: string;
  }) => Promise<void>;
  onRevertSuggestion: (record: AmySuggestionRecord) => Promise<void>;
  queuedPrompt: { id: number; text: string } | null;
  onConsumeQueuedPrompt: () => void;
}

type SpeechState = 'idle' | 'listening' | 'thinking' | 'speaking';
type DrawerTab = 'chat' | 'suggestions';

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
  'Recommend optimal setpoints',
  'How is my plant doing?',
  'Should I water now?',
  'Why is the lid open?',
];

function formatSuggestionTime(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(tsMs).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildRecordDiffRows(record: AmySuggestionRecord, tempUnit: TempUnit) {
  const rows: Array<{
    key: EditableSettingKey;
    label: string;
    previousFormatted: string;
    proposedFormatted: string;
    deltaFormatted: string;
  }> = [];

  for (const key of EDITABLE_SETTING_KEYS) {
    const proposedVal = record.proposed[key];
    const previousVal = record.previous[key];
    if (proposedVal === undefined || previousVal === undefined) continue;
    rows.push({
      key,
      label: SETTING_DISPLAY_LABELS[key],
      previousFormatted: formatSettingValue(key, previousVal, tempUnit),
      proposedFormatted: formatSettingValue(key, proposedVal, tempUnit),
      deltaFormatted: formatSettingDelta(key, previousVal, proposedVal, tempUnit),
    });
  }
  return rows;
}

export function AmyWidget({
  open,
  onSetOpen,
  disabled = false,
  isDemo = false,
  isViewer = false,
  connectionStatus,
  tempUnit,
  userFirstName,
  plantName,
  onChangePlantName,
  activeStageName = null,
  telemetry = null,
  settings,
  messages,
  onChangeMessages,
  suggestions,
  maxPumpSeconds,
  voiceSettings,
  onApplyProposalNow,
  onReviewInControls,
  onDismissProposal,
  onRevertSuggestion,
  queuedPrompt,
  onConsumeQueuedPrompt,
}: AmyWidgetProps) {
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('chat');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState('Amy is thinking...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [speechState, setSpeechState] = useState<SpeechState>('idle');
  const [liveCaption, setLiveCaption] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceActiveRef = useRef(false);
  const mutedRef = useRef(false);
  const voiceSettingsRef = useRef(voiceSettings);

  const isOffline =
    !isDemo &&
    (connectionStatus === 'offline' ||
      connectionStatus === 'connecting' ||
      connectionStatus === 'not-configured');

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
    if (open && drawerTab === 'chat') {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, drawerTab, messages, loading, liveCaption]);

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
      if (e.key === 'Escape') {
        if (voiceActiveRef.current) {
          stopVoiceLoop();
        } else if (open) {
          onSetOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onSetOpen, stopVoiceLoop]);

  useEffect(() => {
    return () => {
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

      setDrawerTab('chat');
      setErrorMsg(null);
      setLastFailedText(null);
      setVoiceNotice(null);

      const lastExisting = messages[messages.length - 1];
      const isRetryOfLastUser =
        lastExisting?.role === 'user' && lastExisting.text === trimmed;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        tsMs: Date.now(),
      };

      const nextHistory = isRetryOfLastUser
        ? messages.slice(-10)
        : [...messages, userMsg].slice(-10);
      if (!isRetryOfLastUser) {
        onChangeMessages(() => nextHistory);
      }
      setInput('');
      setThinkingLabel(getAmyThinkingStatus(trimmed));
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

  // Handle queued prompts (e.g. from Plant Health or Controls "Ask Amy to tune setpoints")
  useEffect(() => {
    if (queuedPrompt) {
      setDrawerTab('chat');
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

  if (!open || disabled) return null;

  const statusText =
    speechState === 'listening'
      ? '● Listening'
      : speechState === 'thinking'
        ? '● Thinking'
        : speechState === 'speaking'
          ? '● Speaking'
          : '● Ready';

  const statusTone =
    speechState === 'thinking'
      ? 'text-[#9A5B25] dark:text-[#C99053]'
      : 'text-[#2E5A3C] dark:text-[#7E9E87]';

  const greetingPrefix =
    userFirstName && userFirstName.toLowerCase() !== 'demo'
      ? `Hello ${userFirstName}.`
      : 'Hello.';

  const suggestionById = new Map(suggestions.map((s) => [s.id, s]));

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-[#1C1F1C]/35 dark:bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Amy Agronomist drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onSetOpen(false);
      }}
    >
      <section className="w-full max-w-md h-full bg-[#F6F4EF] dark:bg-[#141614] border-l border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col">
        {/* Drawer header */}
        <div className="px-5 py-4 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
              Amy Agronomist
            </h2>
            <div className={`text-[11px] font-medium ${statusTone}`}>
              {statusText}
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
              className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              aria-label="Close Amy drawer"
              onClick={() => onSetOpen(false)}
              className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer tab switcher: Chat | Suggestions */}
        <div
          role="tablist"
          aria-label="Amy views"
          className="px-5 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center gap-6 bg-[#F6F4EF] dark:bg-[#141614]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'chat'}
            onClick={() => setDrawerTab('chat')}
            className={`py-2.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap ${
              drawerTab === 'chat'
                ? 'border-[#2A4734] dark:border-[#7E9E87] text-[#1C1F1C] dark:text-[#EAE6DF]'
                : 'border-transparent text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'suggestions'}
            onClick={() => setDrawerTab('suggestions')}
            className={`py-2.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              drawerTab === 'suggestions'
                ? 'border-[#2A4734] dark:border-[#7E9E87] text-[#1C1F1C] dark:text-[#EAE6DF]'
                : 'border-transparent text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
            }`}
          >
            <span>Suggestions</span>
            {suggestions.length > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-[#686D66] dark:text-[#8F948C]">
                {suggestions.length}
              </span>
            )}
          </button>
        </div>

        {/* Plant specimen bar */}
        <div className="px-5 py-2.5 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center gap-2.5 bg-[#EFECE6]/60 dark:bg-[#1C1F1C]/60">
          <Sprout className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C] shrink-0" />
          <input
            type="text"
            value={plantName}
            onChange={(e) => onChangePlantName(e.target.value)}
            placeholder="Specimen name (e.g. Sweet Basil, Monstera)"
            aria-label="What plant are you growing?"
            className="w-full text-xs bg-transparent text-[#1C1F1C] dark:text-[#EAE6DF] placeholder:text-[#686D66] dark:placeholder:text-[#8F948C] focus:outline-none"
          />
        </div>

        {/* Voice notice or live captions */}
        {voiceNotice && (
          <div className="px-5 py-2 border-b border-[#DCD8CE] dark:border-[#2B2F2B] text-[11px] text-[#9A5B25] dark:text-[#C99053] bg-[#EFECE6] dark:bg-[#1C1F1C]">
            {voiceNotice}
          </div>
        )}

        {voiceActive && (
          <div className="px-5 py-2 border-b border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] flex items-center justify-between gap-2 text-[11px] text-[#2A4734] dark:text-[#7E9E87]">
            <span className="truncate font-mono">
              {liveCaption
                ? `"${liveCaption}"`
                : speechState === 'listening'
                  ? 'Listening... say "stop" or press Esc'
                  : 'Voice mode active'}
            </span>
            <button
              type="button"
              onClick={stopVoiceLoop}
              className="shrink-0 font-medium underline cursor-pointer"
            >
              Stop
            </button>
          </div>
        )}

        {drawerTab === 'chat' ? (
          <>
            {/* Message history */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {messages.length === 0 && (
                <div className="border-l-2 border-[#2A4734] dark:border-[#7E9E87] pl-3.5 py-1 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                  {greetingPrefix} I&apos;m Amy. I review your chamber&apos;s
                  live readings, 6-hour history, and current setpoints. Ask a
                  question or choose a prompt below.
                </div>
              )}

              {messages.map((msg) => {
                const linkedRecord = msg.suggestionId
                  ? suggestionById.get(msg.suggestionId)
                  : undefined;
                const effectiveStatus =
                  linkedRecord?.status ?? msg.suggestionStatus;

                const proposal =
                  msg.role === 'assistant' && msg.suggestedSettings && settings
                    ? prepareSetpointProposal({
                        rawPatch:
                          linkedRecord?.proposed ?? msg.suggestedSettings,
                        currentSettings:
                          effectiveStatus &&
                          (linkedRecord?.previous || msg.suggestionPrevious)
                            ? {
                                ...settings,
                                ...(linkedRecord?.previous ??
                                  msg.suggestionPrevious),
                              }
                            : settings,
                        tempUnit,
                        maxPumpSeconds,
                      })
                    : null;

                const isBusy =
                  busyActionId === msg.id ||
                  (linkedRecord !== undefined &&
                    busyActionId === linkedRecord.id);

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-md px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                          : 'bg-[#EFECE6] dark:bg-[#1C1F1C] border border-[#DCD8CE] dark:border-[#2B2F2B] text-[#1C1F1C] dark:text-[#EAE6DF]'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {proposal && (
                      <div
                        data-testid="amy-proposal-card"
                        className="mt-2 w-full max-w-[94%] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
                          <span className="text-[11px] font-medium uppercase tracking-wider text-[#686D66] dark:text-[#8F948C]">
                            Proposed setpoints
                          </span>
                          {effectiveStatus === 'applied' ? (
                            <span className="text-[11px] font-medium text-[#2E5A3C] dark:text-[#7E9E87]">
                              ● Applied
                            </span>
                          ) : effectiveStatus === 'reverted' ? (
                            <span className="text-[11px] font-medium text-[#686D66] dark:text-[#8F948C]">
                              ● Reverted
                            </span>
                          ) : effectiveStatus === 'dismissed' ? (
                            <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                              Dismissed
                            </span>
                          ) : (
                            <span className="font-mono text-[11px] tabular-nums text-[#686D66] dark:text-[#8F948C]">
                              {proposal.rows.length}{' '}
                              {proposal.rows.length === 1
                                ? 'change'
                                : 'changes'}
                            </span>
                          )}
                        </div>

                        {proposal.rows.length === 0 ? (
                          <p className="pt-2.5 text-xs text-[#686D66] dark:text-[#8F948C]">
                            Your active setpoints already match this
                            recommendation.
                          </p>
                        ) : (
                          <>
                            <ul className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                              {proposal.rows.map((row) => (
                                <li
                                  key={row.key}
                                  className="py-2 flex items-baseline justify-between gap-3"
                                >
                                  <span className="text-[#686D66] dark:text-[#8F948C] leading-snug">
                                    {row.label}
                                  </span>
                                  <span className="font-mono tabular-nums text-right shrink-0 whitespace-nowrap">
                                    <span className="text-[#686D66] dark:text-[#8F948C]">
                                      {row.currentFormatted}
                                    </span>
                                    <span className="mx-1.5 text-[#8F948C]">
                                      →
                                    </span>
                                    <span className="font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                                      {row.proposedFormatted}
                                    </span>
                                    {row.deltaFormatted && (
                                      <span className="ml-2 text-[11px] text-[#2A4734] dark:text-[#7E9E87]">
                                        {row.deltaFormatted}
                                      </span>
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>

                            {!effectiveStatus &&
                              proposal.autoAdjustedHysteresis && (
                                <p className="mt-2 text-[11px] text-[#686D66] dark:text-[#8F948C]">
                                  Paired vent threshold adjusted to preserve
                                  safe hysteresis.
                                </p>
                              )}

                            {!effectiveStatus &&
                              proposal.validationErrors.length > 0 && (
                                <p className="mt-2 text-[11px] text-[#9E332B] dark:text-[#D4726A]">
                                  {proposal.validationErrors[0]}
                                </p>
                              )}

                            {!effectiveStatus && isViewer && (
                              <p className="mt-2 text-[11px] text-[#9A5B25] dark:text-[#C99053]">
                                View only — ask the owner for control access.
                              </p>
                            )}

                            {!effectiveStatus && !isViewer && isOffline && (
                              <p className="mt-2 text-[11px] text-[#9A5B25] dark:text-[#C99053]">
                                ● Offline — connect ESP32 to apply directly.
                              </p>
                            )}

                            {/* Action bar by status */}
                            {!effectiveStatus && (
                              <div className="mt-3 pt-2.5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={
                                    isViewer ||
                                    isOffline ||
                                    !proposal.isValid ||
                                    isBusy
                                  }
                                  onClick={() => {
                                    setBusyActionId(msg.id);
                                    void onApplyProposalNow({
                                      messageId: msg.id,
                                      proposed: proposal.proposed,
                                      previous: proposal.previous,
                                      summary: summarizeProposalRationale(
                                        msg.text,
                                      ),
                                    }).finally(() => setBusyActionId(null));
                                  }}
                                  className="min-h-[34px] px-3.5 rounded-md font-medium text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {isBusy ? 'Applying...' : 'Apply now'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isViewer || isBusy}
                                  onClick={() =>
                                    onReviewInControls(proposal.proposed)
                                  }
                                  className="min-h-[34px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>Load in Controls</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={isViewer || isBusy}
                                  onClick={() => {
                                    setBusyActionId(msg.id);
                                    void onDismissProposal({
                                      messageId: msg.id,
                                      proposed: proposal.proposed,
                                      previous: proposal.previous,
                                      summary: summarizeProposalRationale(
                                        msg.text,
                                      ),
                                    }).finally(() => setBusyActionId(null));
                                  }}
                                  className="ml-auto text-xs text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] px-1 py-1 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  Dismiss
                                </button>
                              </div>
                            )}

                            {effectiveStatus === 'applied' && (
                              <div className="mt-3 pt-2.5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-2">
                                <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                                  {isDemo
                                    ? 'Active in simulated controller'
                                    : 'Synced to controller'}
                                </span>
                                <button
                                  type="button"
                                  disabled={isViewer || isOffline || isBusy}
                                  onClick={() => {
                                    const revertRecord: AmySuggestionRecord =
                                      linkedRecord ?? {
                                        id: msg.suggestionId ?? msg.id,
                                        status: 'applied',
                                        plantName,
                                        summary: summarizeProposalRationale(
                                          msg.text,
                                        ),
                                        actorEmail: '',
                                        actorName: '',
                                        proposed: proposal.proposed,
                                        previous:
                                          msg.suggestionPrevious ??
                                          proposal.previous,
                                        createdAtMs: msg.tsMs,
                                        updatedAtMs: msg.tsMs,
                                      };
                                    setBusyActionId(revertRecord.id);
                                    void onRevertSuggestion(
                                      revertRecord,
                                    ).finally(() => setBusyActionId(null));
                                  }}
                                  className="min-h-[32px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>
                                    {isBusy ? 'Reverting...' : 'Revert'}
                                  </span>
                                </button>
                              </div>
                            )}

                            {effectiveStatus === 'reverted' && (
                              <div className="mt-2.5 pt-2 border-t border-[#DCD8CE] dark:border-[#2B2F2B] text-[11px] text-[#686D66] dark:text-[#8F948C]">
                                Previous setpoints restored.
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="flex items-start">
                  <div className="rounded-md bg-[#EFECE6] dark:bg-[#1C1F1C] border border-[#DCD8CE] dark:border-[#2B2F2B] px-3.5 py-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                    {thinkingLabel}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-md border border-[#9E332B]/40 dark:border-[#D4726A]/40 bg-[#EFECE6] dark:bg-[#1C1F1C] p-3 text-xs text-[#9E332B] dark:text-[#D4726A] flex items-center justify-between gap-2">
                  <span>{errorMsg}</span>
                  {lastFailedText && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(lastFailedText)}
                      className="shrink-0 inline-flex items-center gap-1 font-medium underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}
              <div ref={listEndRef} />
            </div>

            {/* Quick prompts */}
            <div className="px-5 py-2.5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-wrap gap-1.5">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(q)}
                  className="text-[11px] px-2.5 py-1 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6]/70 dark:bg-[#1C1F1C] text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] transition-colors cursor-pointer disabled:opacity-45"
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
              className="px-5 py-3.5 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center gap-2 bg-[#F6F4EF] dark:bg-[#141614]"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Amy about your chamber..."
                aria-label="Message Amy"
                className="flex-1 min-h-[40px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs sm:text-sm text-[#1C1F1C] dark:text-[#EAE6DF] placeholder:text-[#686D66] dark:placeholder:text-[#8F948C] focus:outline-none focus:border-[#2A4734] dark:focus:border-[#7E9E87]"
              />
              <button
                type="button"
                onClick={handleToggleVoice}
                aria-label={voiceActive ? 'Stop voice chat' : 'Start voice chat'}
                title={voiceActive ? 'Stop voice chat' : 'Voice chat'}
                className={`min-w-[40px] min-h-[40px] rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
                  voiceActive
                    ? 'border-[#2A4734] bg-[#2A4734] text-[#F6F4EF] dark:border-[#7E9E87] dark:bg-[#7E9E87] dark:text-[#141614]'
                    : 'border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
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
                className="min-w-[40px] min-h-[40px] rounded-md flex items-center justify-center cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614] dark:hover:bg-[#90B099] disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          /* Synced Suggestions Ledger */
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <div className="pb-3 border-b border-[#DCD8CE] dark:border-[#2B2F2B] flex items-baseline justify-between gap-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#686D66] dark:text-[#8F948C]">
                Recommendation history
              </div>
              <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                {isDemo ? 'Stored locally' : 'Synced across devices'}
              </span>
            </div>

            {suggestions.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed max-w-[260px] mx-auto">
                  No setpoint recommendations recorded yet. Ask Amy to review
                  live telemetry and propose calibrated targets.
                </p>
                <button
                  type="button"
                  onClick={() => void sendMessage('Recommend optimal setpoints')}
                  className="min-h-[36px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] cursor-pointer whitespace-nowrap"
                >
                  Ask Amy to tune setpoints
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                {suggestions.map((record) => {
                  const diffRows = buildRecordDiffRows(record, tempUnit);
                  const isBusy = busyActionId === record.id;
                  return (
                    <li
                      key={record.id}
                      data-testid="amy-suggestion-ledger-item"
                      className="py-4 space-y-2.5"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={`text-xs font-medium ${
                            record.status === 'applied'
                              ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                              : 'text-[#686D66] dark:text-[#8F948C]'
                          }`}
                        >
                          {record.status === 'applied'
                            ? '● Applied'
                            : record.status === 'reverted'
                              ? '● Reverted'
                              : 'Dismissed'}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#686D66] dark:text-[#8F948C]">
                          {formatSuggestionTime(record.createdAtMs)}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                        {record.plantName || 'Chamber specimen'}
                        {record.actorName ? ` · ${record.actorName}` : ''}
                      </div>

                      {record.summary && (
                        <p className="text-xs text-[#1C1F1C] dark:text-[#EAE6DF] leading-relaxed">
                          {record.summary}
                        </p>
                      )}

                      {diffRows.length > 0 && (
                        <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6]/70 dark:bg-[#1C1F1C] px-3 py-1 divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                          {diffRows.map((row) => (
                            <div
                              key={row.key}
                              className="py-1.5 flex items-baseline justify-between gap-2 text-[11px]"
                            >
                              <span className="text-[#686D66] dark:text-[#8F948C]">
                                {row.label}
                              </span>
                              <span className="font-mono tabular-nums whitespace-nowrap">
                                <span className="text-[#686D66] dark:text-[#8F948C]">
                                  {row.previousFormatted}
                                </span>
                                <span className="mx-1 text-[#8F948C]">→</span>
                                <span className="font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                                  {row.proposedFormatted}
                                </span>
                                {row.deltaFormatted && (
                                  <span className="ml-1.5 text-[#2A4734] dark:text-[#7E9E87]">
                                    {row.deltaFormatted}
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {record.status === 'applied' && (
                        <div className="pt-1 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                            {isViewer
                              ? 'View only'
                              : isOffline
                                ? '● Offline'
                                : 'Restore prior values'}
                          </span>
                          <button
                            type="button"
                            disabled={isViewer || isOffline || isBusy}
                            onClick={() => {
                              setBusyActionId(record.id);
                              void onRevertSuggestion(record).finally(() =>
                                setBusyActionId(null),
                              );
                            }}
                            className="min-h-[32px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#141614] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{isBusy ? 'Reverting...' : 'Revert'}</span>
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
