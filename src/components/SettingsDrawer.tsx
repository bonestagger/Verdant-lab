import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  User,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AnalyticsRange,
  DeviceKeyMeta,
  DeviceStatusInfo,
  FaultCode,
  MemberRecord,
  StoredReading,
  TempUnit,
  ThemePreference,
  UserRole,
  VoiceSettings,
} from '../types/greenhouse';
import {
  FAULT_INFO,
  formatTimeAgoSeconds,
  formatUptime,
  historyPointsToCsv,
  readingsToCsv,
} from '../utils/greenhouseRules';
import {
  deleteMember,
  fetchDeviceMeta,
  fetchHistory,
  fetchMembers,
  fetchNotifyStatus,
  generateNewDeviceKey,
  sendTestTelegramNotification,
  upsertMember,
} from '../lib/apiClient';

interface SettingsDrawerProps {
  open: boolean;
  initialSection?: 'profile' | 'device' | 'access';
  onClose: () => void;
  isDemo: boolean;
  isSignedIn: boolean;
  userPhotoURL: string | null;
  userDisplayName: string;
  userEmail: string;
  userRole: UserRole | null;
  isOwner: boolean;
  onSignOut: () => void;
  onEnterDemo: () => void;
  onExitDemoToLogin: () => void;
  deviceStatus: DeviceStatusInfo | null;
  lastUpdatedMs: number | null;
  tempUnit: TempUnit;
  onChangeTempUnit: (unit: TempUnit) => void;
  themePref: ThemePreference;
  onChangeThemePref: (pref: ThemePreference) => void;
  voiceSettings: VoiceSettings;
  onChangeVoiceSettings: (next: VoiceSettings) => void;
  notificationsEnabled: boolean;
  onChangeNotificationsEnabled: (enabled: boolean) => void;
  browserNotifEnabled: boolean;
  onChangeBrowserNotifEnabled: (enabled: boolean) => void;
  alertSoundEnabled: boolean;
  onChangeAlertSoundEnabled: (enabled: boolean) => void;
  demoFault: FaultCode;
  onChangeDemoFault: (fault: FaultCode) => void;
  demoWaterTankEmpty: boolean;
  onChangeDemoWaterTankEmpty: (empty: boolean) => void;
  demoReadings: StoredReading[];
  onOpenBuildGuide: () => void;
  lockoutBanner?: ReactNode;
}

const LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'pt-BR', label: 'Portuguese' },
  { code: 'ja-JP', label: 'Japanese' },
];

function formatShortDate(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return '';
  try {
    return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatDateTimeFromMs(ms: number | null): string {
  if (!ms) return 'Never';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'Never';
  }
}

export function SettingsDrawer({
  open,
  initialSection,
  onClose,
  isDemo,
  isSignedIn,
  userPhotoURL,
  userDisplayName,
  userEmail,
  userRole,
  isOwner,
  onSignOut,
  onEnterDemo,
  onExitDemoToLogin,
  deviceStatus,
  lastUpdatedMs,
  tempUnit,
  onChangeTempUnit,
  themePref,
  onChangeThemePref,
  voiceSettings,
  onChangeVoiceSettings,
  notificationsEnabled,
  onChangeNotificationsEnabled,
  browserNotifEnabled,
  onChangeBrowserNotifEnabled,
  alertSoundEnabled,
  onChangeAlertSoundEnabled,
  demoFault,
  onChangeDemoFault,
  demoWaterTankEmpty,
  onChangeDemoWaterTankEmpty,
  demoReadings,
  onOpenBuildGuide,
  lockoutBanner,
}: SettingsDrawerProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Owner-only Device state
  const [deviceMeta, setDeviceMeta] = useState<DeviceKeyMeta | null>(null);
  const [loadingDeviceMeta, setLoadingDeviceMeta] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [confirmReplaceKey, setConfirmReplaceKey] = useState(false);
  const [oneTimeKey, setOneTimeKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedServerUrl, setCopiedServerUrl] = useState(false);

  // Owner-only Telegram status state
  const [telegramConnected, setTelegramConnected] = useState<boolean | null>(
    null,
  );
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramFeedback, setTelegramFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Browser notification permission (read-only until user presses Enable)
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return window.Notification.permission;
  });

  // Owner-only Access management state
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<'controller' | 'viewer'>('viewer');
  const [addingMember, setAddingMember] = useState(false);
  const [accessFeedback, setAccessFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(
    null,
  );
  const [busyMemberEmail, setBusyMemberEmail] = useState<string | null>(null);

  // Voice & data state
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [csvRange, setCsvRange] = useState<AnalyticsRange>('24h');
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  const deviceRef = useRef<HTMLElement | null>(null);
  const accessRef = useRef<HTMLElement | null>(null);

  const serverAddress =
    typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    setAvatarFailed(false);
  }, [userPhotoURL]);

  const loadOwnerPanels = useCallback(async () => {
    if (!isOwner || isDemo) return;

    setLoadingDeviceMeta(true);
    setDeviceError(null);
    setMembersLoading(true);
    setMembersError(null);

    const [devRes, memRes, notifyRes] = await Promise.allSettled([
      fetchDeviceMeta(),
      fetchMembers(),
      fetchNotifyStatus(),
    ]);

    if (devRes.status === 'fulfilled') {
      setDeviceMeta(devRes.value);
    } else {
      setDeviceError('Could not load device key status right now.');
    }
    setLoadingDeviceMeta(false);

    if (memRes.status === 'fulfilled') {
      setMembers(memRes.value.members);
    } else {
      setMembersError('Could not load the approved people list right now.');
    }
    setMembersLoading(false);

    if (notifyRes.status === 'fulfilled') {
      setTelegramConnected(notifyRes.value.telegram);
    } else {
      setTelegramConnected(false);
    }
  }, [isOwner, isDemo]);

  // Load owner Device metadata and Members list when drawer opens; wipe sensitive key state on close
  useEffect(() => {
    if (!open) {
      setOneTimeKey(null);
      setCopiedKey(false);
      setConfirmReplaceKey(false);
      setAccessFeedback(null);
      setCsvFeedback(null);
      setTelegramFeedback(null);
      return;
    }

    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(window.Notification.permission);
    }

    if (isOwner && !isDemo) {
      void loadOwnerPanels();
    }
  }, [open, isOwner, isDemo, loadOwnerPanels]);

  useEffect(() => {
    if (!open) return;
    if (initialSection === 'device' && isOwner && !isDemo) {
      window.setTimeout(() => {
        deviceRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    } else if (initialSection === 'access' && isOwner && !isDemo) {
      window.setTimeout(() => {
        accessRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    }
  }, [open, initialSection, isOwner, isDemo]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const load = () => {
      setVoices(window.speechSynthesis.getVoices());
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  if (!open) return null;

  const handleCopyServerUrl = async () => {
    try {
      await navigator.clipboard.writeText(serverAddress);
      setCopiedServerUrl(true);
      window.setTimeout(() => setCopiedServerUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGenerateKey = async () => {
    setGeneratingKey(true);
    setDeviceError(null);
    setConfirmReplaceKey(false);
    try {
      const res = await generateNewDeviceKey();
      setOneTimeKey(res.key);
      setCopiedKey(false);
      setDeviceMeta({ hasKey: true, createdAt: res.createdAt });
    } catch (err) {
      setDeviceError(
        err instanceof Error
          ? err.message
          : 'Could not generate a device key right now.',
      );
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleCopyOneTimeKey = async () => {
    if (!oneTimeKey) return;
    try {
      await navigator.clipboard.writeText(oneTimeKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2200);
    } catch {
      // ignore
    }
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setAccessFeedback({
        ok: false,
        message: 'Please type a valid Google email address.',
      });
      return;
    }

    setAddingMember(true);
    setAccessFeedback(null);
    try {
      const { member } = await upsertMember(cleaned, newRole);
      setMembers((prev) => {
        const filtered = prev.filter((m) => m.email !== member.email);
        return [...filtered, member];
      });
      setNewEmail('');
      setAccessFeedback({
        ok: true,
        message: `Added ${cleaned} as ${newRole === 'controller' ? 'Controller' : 'Viewer'}.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Could not add that person right now.',
      });
    } finally {
      setAddingMember(false);
    }
  };

  const handleChangeMemberRole = async (
    email: string,
    role: 'controller' | 'viewer',
  ) => {
    setBusyMemberEmail(email);
    setAccessFeedback(null);
    try {
      const { member } = await upsertMember(email, role);
      setMembers((prev) =>
        prev.map((m) => (m.email === member.email ? member : m)),
      );
      setAccessFeedback({
        ok: true,
        message: `Updated ${email} to ${role === 'controller' ? 'Controller' : 'Viewer'}.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Could not update that role right now.',
      });
    } finally {
      setBusyMemberEmail(null);
    }
  };

  const handleRemoveMember = async (email: string) => {
    setBusyMemberEmail(email);
    setAccessFeedback(null);
    try {
      await deleteMember(email);
      setMembers((prev) => prev.filter((m) => m.email !== email));
      setConfirmRemoveEmail(null);
      setAccessFeedback({
        ok: true,
        message: `Removed ${email} from this greenhouse.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Could not remove that person right now.',
      });
    } finally {
      setBusyMemberEmail(null);
    }
  };

  const handleDownloadCsv = async () => {
    setDownloadingCsv(true);
    setCsvFeedback(null);
    try {
      let csv = '';
      if (isDemo) {
        const rangeMs =
          csvRange === '1h'
            ? 3600_000
            : csvRange === '24h'
              ? 24 * 3600_000
              : 7 * 24 * 3600_000;
        const cutoff = Date.now() - rangeMs;
        const filtered = demoReadings.filter((r) => r.tsMs >= cutoff);
        csv = readingsToCsv(filtered);
      } else {
        const res = await fetchHistory(csvRange);
        csv = historyPointsToCsv(res.points);
      }

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `verdant-${csvRange}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setCsvFeedback(`Downloaded ${csvRange} readings CSV.`);
    } catch {
      setCsvFeedback('Could not download CSV right now.');
    } finally {
      setDownloadingCsv(false);
    }
  };

  const roleBadge = isDemo
    ? {
        label: 'DEMO',
        className:
          'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-[#38bdf8]',
      }
    : userRole === 'owner'
      ? {
          label: 'OWNER',
          className:
            'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#34d399]',
        }
      : userRole === 'controller'
        ? {
            label: 'CONTROLLER',
            className:
              'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-[#38bdf8]',
          }
        : {
            label: 'VIEWER',
            className:
              'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-[#f59e0b]',
          };

  const profileInitial = (userDisplayName.trim()[0] || 'G').toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Settings menu"
    >
      {lockoutBanner}
      <div className="flex-1 min-h-0 flex justify-end bg-black/60 backdrop-blur-xs">
        <div className="w-full max-w-lg h-full bg-white dark:bg-[#0f131d] border-l border-slate-200 dark:border-[#232838] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232838] flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-lg text-slate-900 dark:text-[#f3f5f9]">
              Settings
            </h2>
            <p className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8]">
              {isOwner && !isDemo
                ? 'Profile, ESP32 device setup, access, Amy & Build Guide'
                : 'Profile, theme & units, Amy voice, data & ESP32 Build Guide'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Settings"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-[#232838] flex items-center justify-center text-slate-600 dark:text-[#8d95a8] hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 pb-28 space-y-5">
          {/* 1. Profile */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                  Profile
                </h3>
              </div>
              <span
                className={`font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border ${roleBadge.className}`}
              >
                {roleBadge.label}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {userPhotoURL && !avatarFailed ? (
                <img
                  src={userPhotoURL}
                  alt={userDisplayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-12 w-12 rounded-full object-cover border border-slate-300 dark:border-[#353d56] shrink-0"
                />
              ) : (
                <div className="h-12 w-12 rounded-full bg-slate-200 dark:bg-[#181c29] border border-slate-300 dark:border-[#2c334a] flex items-center justify-center font-mono text-base font-bold text-slate-800 dark:text-[#f3f5f9] shrink-0">
                  {profileInitial}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900 dark:text-[#f3f5f9] truncate">
                  {userDisplayName}
                </div>
                <div className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8] truncate">
                  {isDemo
                    ? 'Simulated greenhouse (no login required)'
                    : userEmail}
                </div>
              </div>
            </div>

            {isDemo ? (
              <button
                type="button"
                onClick={onExitDemoToLogin}
                className="w-full min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>
                  {isSignedIn
                    ? 'Back to live greenhouse'
                    : 'Sign in with Google'}
                </span>
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onEnterDemo}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-sky-500/35 bg-sky-500/10 text-xs font-semibold text-sky-700 dark:text-[#38bdf8] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-sky-500/15"
                >
                  <span>Preview in Demo mode (test faults)</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-[#f87171] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-rose-500/15"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </section>

          {/* 2. Device (OWNER ONLY) */}
          {isOwner && !isDemo && (
            <section
              ref={deviceRef}
              className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                    Device
                  </h3>
                </div>
                <span className="font-mono text-[10px] text-emerald-600 dark:text-[#34d399]">
                  OWNER ONLY
                </span>
              </div>

              {/* Server address for the ESP32 */}
              <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  Server address for the ESP32
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    readOnly
                    value={serverAddress}
                    aria-label="Server address for the ESP32"
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] font-mono text-[11px] text-slate-900 dark:text-[#f3f5f9]"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyServerUrl()}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-xs font-medium text-slate-800 dark:text-[#f3f5f9] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedServerUrl ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedServerUrl ? 'Copied' : 'Copy'}</span>
                    </button>
                    <a
                      href="/api/health"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-xs font-medium text-sky-700 dark:text-[#38bdf8] inline-flex items-center gap-1.5"
                    >
                      <span>Check</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#8d95a8] leading-relaxed">
                  Use the published address of the app, not the editor preview
                  address. The ESP32 needs an address that works without any
                  Google login.
                </p>
              </div>

              {/* Device key */}
              <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-[#f3f5f9]">
                    <KeyRound className="w-3.5 h-3.5 text-emerald-500 dark:text-[#34d399]" />
                    <span>Device key</span>
                  </div>
                  {deviceMeta?.hasKey && (
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-[#34d399]">
                      ACTIVE
                    </span>
                  )}
                </div>

                {loadingDeviceMeta ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8d95a8]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking device key...</span>
                  </div>
                ) : deviceMeta?.hasKey ? (
                  <div className="space-y-2.5">
                    <div className="text-xs text-slate-600 dark:text-[#8d95a8]">
                      Key created on{' '}
                      <span className="font-mono text-slate-900 dark:text-[#f3f5f9]">
                        {formatShortDate(deviceMeta.createdAt) || 'record'}
                      </span>
                      . Only its hash is stored on the server.
                    </div>
                    {confirmReplaceKey ? (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2.5">
                        <p className="text-xs text-amber-900 dark:text-[#f59e0b]">
                          The ESP32 will stop working until you paste the new
                          key into its code.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={generatingKey}
                            onClick={() => void handleGenerateKey()}
                            className="min-h-[36px] px-3.5 rounded-lg bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {generatingKey && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>Yes, replace key</span>
                          </button>
                          <button
                            type="button"
                            disabled={generatingKey}
                            onClick={() => setConfirmReplaceKey(false)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-[#232838] text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={generatingKey}
                        onClick={() => setConfirmReplaceKey(true)}
                        className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-xs font-semibold text-slate-800 dark:text-[#f3f5f9] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Replace key</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-600 dark:text-[#8d95a8]">
                      Generate a secret key once, then paste it into your ESP32
                      sketch so only your greenhouse can send data.
                    </p>
                    <button
                      type="button"
                      disabled={generatingKey}
                      onClick={() => void handleGenerateKey()}
                      className="min-h-[42px] px-4 rounded-xl text-xs font-semibold bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {generatingKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {generatingKey ? 'Generating...' : 'Generate device key'}
                      </span>
                    </button>
                  </div>
                )}

                {deviceError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-[#f87171]">
                    {deviceError}
                  </div>
                )}
              </div>

              {/* Device status */}
              <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-[#f3f5f9]">
                    Device status
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md border ${
                      deviceStatus?.online
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#34d399]'
                        : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-[#f87171]'
                    }`}
                  >
                    {deviceStatus?.online ? 'Online' : 'Offline'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[11px]">
                  <div className="text-slate-500 dark:text-[#8d95a8]">Last seen</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9] truncate">
                    {lastUpdatedMs
                      ? `${formatTimeAgoSeconds(lastUpdatedMs)} (${formatDateTimeFromMs(lastUpdatedMs)})`
                      : 'Never'}
                  </div>
                  <div className="text-slate-500 dark:text-[#8d95a8]">Device ID</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9] truncate">
                    {deviceStatus?.id || '--'}
                  </div>
                  <div className="text-slate-500 dark:text-[#8d95a8]">IP address</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9] truncate">
                    {deviceStatus?.ip || '--'}
                  </div>
                  <div className="text-slate-500 dark:text-[#8d95a8]">Firmware</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9]">
                    {deviceStatus?.fw && deviceStatus.fw !== '--'
                      ? `v${deviceStatus.fw}`
                      : '--'}
                  </div>
                  <div className="text-slate-500 dark:text-[#8d95a8]">Wi-Fi RSSI</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9]">
                    {deviceStatus?.rssi !== null && deviceStatus?.rssi !== undefined
                      ? `${deviceStatus.rssi} dBm`
                      : '--'}
                  </div>
                  <div className="text-slate-500 dark:text-[#8d95a8]">Uptime</div>
                  <div className="text-right text-slate-900 dark:text-[#f3f5f9]">
                    {formatUptime(deviceStatus?.uptime)}
                  </div>
                </div>
              </div>

              {/* Setup steps */}
              <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  Setup steps
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-[#8d95a8] leading-relaxed">
                  <li>Generate the key above.</li>
                  <li>
                    Paste the server address and the key into the ESP32 sketch
                    (Build Guide below).
                  </li>
                  <li>Upload the sketch to your ESP32.</li>
                  <li>
                    The status here turns Online within about 10 seconds.
                  </li>
                </ol>
              </div>
            </section>
          )}

          {/* 3. Access (OWNER ONLY) */}
          {isOwner && !isDemo && (
            <section
              ref={accessRef}
              className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                    Access
                  </h3>
                </div>
                <span className="font-mono text-[10px] text-slate-500 dark:text-[#8d95a8] tabular-nums">
                  {members.length}{' '}
                  {members.length === 1 ? 'person' : 'people'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-[#8d95a8] leading-relaxed">
                Add classmates, teachers, or family by their Google email.
                Controllers can run pumps and move the lid; Viewers can only
                watch live data.
              </p>

              <form
                onSubmit={(e) => void handleAddPerson(e)}
                className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3 space-y-2.5"
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-[#8d95a8]">
                  Add person
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="friend@gmail.com"
                    aria-label="Google email address to add"
                    className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-xs text-slate-900 dark:text-[#f3f5f9]"
                  />
                  <select
                    value={newRole}
                    onChange={(e) =>
                      setNewRole(e.target.value as 'controller' | 'viewer')
                    }
                    aria-label="Role for new person"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-xs text-slate-900 dark:text-[#f3f5f9]"
                  >
                    <option value="viewer">Viewer</option>
                    <option value="controller">Controller</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={addingMember || !newEmail.trim()}
                  className="w-full min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] disabled:opacity-45"
                >
                  {addingMember ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="w-3.5 h-3.5" />
                  )}
                  <span>{addingMember ? 'Adding...' : 'Add person'}</span>
                </button>
              </form>

              {accessFeedback && (
                <div
                  className={`rounded-xl border p-2.5 text-xs flex items-start gap-2 ${
                    accessFeedback.ok
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#34d399]'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-[#f87171]'
                  }`}
                >
                  {accessFeedback.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{accessFeedback.message}</span>
                </div>
              )}

              {membersError && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-[#f87171]">
                  {membersError}
                </div>
              )}

              <div className="space-y-2">
                {membersLoading && members.length === 0 ? (
                  <div className="py-3 text-xs text-slate-500 dark:text-[#8d95a8] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading approved people...</span>
                  </div>
                ) : (
                  members.map((member) => {
                    const isOwnerRow = member.role === 'owner';
                    const isBusy = busyMemberEmail === member.email;
                    const confirming = confirmRemoveEmail === member.email;

                    return (
                      <div
                        key={member.email}
                        className="rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-[#f3f5f9] truncate">
                              {member.name || member.email}
                            </div>
                            {member.name && member.name !== member.email && (
                              <div className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8] truncate">
                                {member.email}
                              </div>
                            )}
                            {member.addedAt > 0 && (
                              <div className="mt-1 font-mono text-[10px] text-slate-400 dark:text-[#8d95a8]">
                                Added {formatShortDate(member.addedAt)}
                              </div>
                            )}
                          </div>

                          {isOwnerRow ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-[#34d399] shrink-0">
                              <Shield className="w-3 h-3" />
                              <span>Owner</span>
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                disabled={isBusy}
                                value={
                                  member.role === 'controller'
                                    ? 'controller'
                                    : 'viewer'
                                }
                                onChange={(e) =>
                                  void handleChangeMemberRole(
                                    member.email,
                                    e.target.value as 'controller' | 'viewer',
                                  )
                                }
                                aria-label={`Role for ${member.email}`}
                                className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] text-[11px] text-slate-900 dark:text-[#f3f5f9] disabled:opacity-50"
                              >
                                <option value="viewer">Viewer</option>
                                <option value="controller">Controller</option>
                              </select>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmRemoveEmail(member.email)
                                }
                                aria-label={`Remove ${member.email}`}
                                className="min-w-[34px] min-h-[34px] rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-[#f87171] flex items-center justify-center cursor-pointer disabled:opacity-45"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {confirming && !isOwnerRow && (
                          <div className="pt-2 border-t border-slate-200 dark:border-[#232838] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-rose-700 dark:text-[#f87171]">
                              Remove access for {member.email}?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleRemoveMember(member.email)
                                }
                                className="min-h-[34px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? 'Removing...' : 'Confirm remove'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmRemoveEmail(null)}
                                className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-[#232838] text-xs cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8d95a8]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  The owner account is set by the server secret and cannot be
                  removed.
                </span>
              </div>
            </section>
          )}

          {/* 4. Theme & Units */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-3">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
              Theme &amp; Units
            </h3>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-[#f3f5f9]">
                Temperature unit
              </span>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-1">
                {(['C', 'F'] as TempUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onChangeTempUnit(u)}
                    className={`min-h-[34px] px-3 rounded-lg font-mono text-xs font-semibold cursor-pointer ${
                      tempUnit === u
                        ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]'
                        : 'text-slate-600 dark:text-[#8d95a8]'
                    }`}
                  >
                    °{u}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-[#f3f5f9]">
                Theme
              </span>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-1">
                {(['dark', 'light', 'system'] as ThemePreference[]).map(
                  (pref) => (
                    <button
                      key={pref}
                      type="button"
                      onClick={() => onChangeThemePref(pref)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                        themePref === pref
                          ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]'
                          : 'text-slate-600 dark:text-[#8d95a8]'
                      }`}
                    >
                      {pref}
                    </button>
                  ),
                )}
              </div>
            </div>
          </section>

          {/* 5. Voice (Amy) */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                Voice (Amy)
              </h3>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-xs text-slate-700 dark:text-[#f3f5f9]">
                Speak Amy&apos;s replies aloud
              </span>
              <input
                type="checkbox"
                checked={voiceSettings.speakReplies}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    speakReplies: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-emerald-500"
              />
            </label>

            <div>
              <label
                htmlFor="amy-voice-select"
                className="block text-[11px] text-slate-600 dark:text-[#8d95a8] mb-1"
              >
                Voice
              </label>
              <select
                id="amy-voice-select"
                value={voiceSettings.voiceURI}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    voiceURI: e.target.value,
                  })
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] text-xs text-slate-900 dark:text-[#f3f5f9]"
              >
                <option value="">System default</option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-[#8d95a8] mb-1">
                <label htmlFor="amy-rate-slider">Speaking speed</label>
                <span className="font-mono">{voiceSettings.rate.toFixed(1)}x</span>
              </div>
              <input
                id="amy-rate-slider"
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={voiceSettings.rate}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    rate: Number(e.target.value),
                  })
                }
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="amy-lang-select"
                className="block text-[11px] text-slate-600 dark:text-[#8d95a8] mb-1"
              >
                Language
              </label>
              <select
                id="amy-lang-select"
                value={voiceSettings.lang}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    lang: e.target.value,
                  })
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] text-xs text-slate-900 dark:text-[#f3f5f9]"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* 6. Notifications */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-3.5">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                Notifications
              </h3>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                  In-app alerts
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  Show greenhouse alerts in the top bell menu
                </div>
              </div>
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(e) => onChangeNotificationsEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>

            {/* Browser notifications (permission requested ONLY on button click) */}
            <div className="pt-3 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                  Browser notifications
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  {notifPermission === 'unsupported'
                    ? 'Not supported in this browser'
                    : notifPermission === 'denied'
                      ? 'Blocked in browser settings'
                      : 'Pop-up alert when locked out or offline'}
                </div>
              </div>
              {notifPermission === 'granted' ? (
                <input
                  type="checkbox"
                  aria-label="Browser notifications"
                  checked={browserNotifEnabled}
                  onChange={(e) =>
                    onChangeBrowserNotifEnabled(e.target.checked)
                  }
                  className="w-4 h-4 accent-emerald-500 cursor-pointer"
                />
              ) : (
                <button
                  type="button"
                  disabled={
                    notifPermission === 'unsupported' ||
                    notifPermission === 'denied'
                  }
                  onClick={async () => {
                    if (
                      typeof window === 'undefined' ||
                      !('Notification' in window)
                    ) {
                      return;
                    }
                    try {
                      const res = await window.Notification.requestPermission();
                      setNotifPermission(res);
                      if (res === 'granted') {
                        onChangeBrowserNotifEnabled(true);
                      }
                    } catch {
                      // ignore
                    }
                  }}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-semibold shrink-0 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Enable
                </button>
              )}
            </div>

            {/* Alert sound */}
            <label className="pt-3 border-t border-slate-200 dark:border-[#232838] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                  Alert sound
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                  Play a short chime on a new safety lockout or offline alert
                </div>
              </div>
              <input
                type="checkbox"
                checked={alertSoundEnabled}
                onChange={(e) => onChangeAlertSoundEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>

            {/* Owner-only Phone alerts (Telegram) */}
            {isOwner && !isDemo && (
              <div className="pt-3 border-t border-slate-200 dark:border-[#232838] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                      Phone alerts (Telegram)
                    </div>
                    <div className="mt-1">
                      {telegramConnected === null ? (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-[#8d95a8]">
                          Checking...
                        </span>
                      ) : telegramConnected ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-[#34d399]">
                          Connected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border border-slate-300 dark:border-[#2e354d] bg-slate-200/70 dark:bg-[#1e2334] text-slate-700 dark:text-[#8d95a8]">
                          Not set up
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={testingTelegram || !telegramConnected}
                    onClick={async () => {
                      setTestingTelegram(true);
                      setTelegramFeedback(null);
                      try {
                        await sendTestTelegramNotification();
                        setTelegramFeedback({
                          ok: true,
                          message: 'Test message sent to Telegram!',
                        });
                      } catch (err) {
                        setTelegramFeedback({
                          ok: false,
                          message:
                            err instanceof Error
                              ? err.message
                              : 'Could not send test message.',
                        });
                      } finally {
                        setTestingTelegram(false);
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer bg-[#0f172a] text-white hover:bg-slate-800 dark:bg-[#eef1f5] dark:text-[#0a0c14] dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {testingTelegram ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Send test message</span>
                  </button>
                </div>

                {telegramFeedback && (
                  <div
                    className={`text-[11px] font-mono ${
                      telegramFeedback.ok
                        ? 'text-emerald-600 dark:text-[#34d399]'
                        : 'text-rose-600 dark:text-[#f87171]'
                    }`}
                  >
                    {telegramFeedback.message}
                  </div>
                )}

                <p className="text-[11px] text-slate-500 dark:text-[#8d95a8] leading-relaxed">
                  To set it up, add the secrets{' '}
                  <code className="font-mono text-slate-700 dark:text-[#f3f5f9]">
                    TELEGRAM_BOT_TOKEN
                  </code>{' '}
                  and{' '}
                  <code className="font-mono text-slate-700 dark:text-[#f3f5f9]">
                    TELEGRAM_CHAT_ID
                  </code>{' '}
                  (see the setup guide).
                </p>
              </div>
            )}

            {/* Demo-only fault & empty-tank simulator (or quick switch from Live mode) */}
            {isDemo ? (
              <div className="pt-3 border-t border-slate-200 dark:border-[#232838] space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="demo-fault-select"
                    className="block text-xs font-medium text-slate-900 dark:text-[#f3f5f9]"
                  >
                    Simulate a fault
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                    Preview the safety lockout banner and recovery flow in Demo
                    mode.
                  </p>
                  <select
                    id="demo-fault-select"
                    value={demoFault}
                    onChange={(e) =>
                      onChangeDemoFault(e.target.value as FaultCode)
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] text-xs text-slate-900 dark:text-[#f3f5f9]"
                  >
                    <option value="none">None (normal operation)</option>
                    {(
                      Object.keys(FAULT_INFO) as Array<Exclude<FaultCode, 'none'>>
                    ).map((code) => (
                      <option key={code} value={code}>
                        {FAULT_INFO[code].title} ({code})
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                      Simulate empty water tank
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                      Show the red EMPTY tank warning and block watering
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={demoWaterTankEmpty}
                    onChange={(e) =>
                      onChangeDemoWaterTankEmpty(e.target.checked)
                    }
                    className="w-4 h-4 accent-rose-500"
                  />
                </label>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-200 dark:border-[#232838] flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-[#f3f5f9]">
                    Test safety lockouts or no-water alerts
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#8d95a8]">
                    Fault simulation is in Demo mode so it never affects live
                    ESP32 data. You stay signed in.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onEnterDemo}
                  className="min-h-[36px] px-3 rounded-xl border border-sky-500/35 bg-sky-500/10 text-xs font-semibold text-sky-700 dark:text-[#38bdf8] shrink-0 cursor-pointer hover:bg-sky-500/15"
                >
                  Open Demo mode
                </button>
              </div>
            )}
          </section>

          {/* 7. Data */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-sky-500 dark:text-[#38bdf8]" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                Data
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8d95a8]">
              Export greenhouse history (time, temp, hum, soil, light) as a CSV
              spreadsheet.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#161a26] p-1">
                {(['1h', '24h', '7d'] as AnalyticsRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setCsvRange(r)}
                    className={`min-h-[34px] px-3 rounded-lg font-mono text-xs font-semibold cursor-pointer ${
                      csvRange === r
                        ? 'bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]'
                        : 'text-slate-600 dark:text-[#8d95a8]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={downloadingCsv}
                onClick={() => void handleDownloadCsv()}
                className="min-h-[42px] px-4 rounded-xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {downloadingCsv ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download CSV</span>
              </button>
            </div>
            {csvFeedback && (
              <div className="text-[11px] font-mono text-emerald-600 dark:text-[#34d399]">
                {csvFeedback}
              </div>
            )}
          </section>

          {/* 8. Build Guide */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-500 dark:text-[#34d399]" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#f3f5f9]">
                Build Guide
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8d95a8]">
              Parts list, wiring pin map, moisture calibration, and the complete
              ESP32 v3 HTTPS Arduino sketch.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBuildGuide();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-[#34d399] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-emerald-500/15"
            >
              <BookOpen className="w-4 h-4" />
              <span>Open ESP32 Build Guide</span>
            </button>
          </section>

          {/* 9. About */}
          <section className="rounded-[16px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#12151f] p-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-[#8d95a8]">
            <Info className="w-4 h-4 text-slate-400 shrink-0" />
            <span>Verdant v3 - made by a student with an ESP32</span>
          </section>
        </div>
        </div>
      </div>

      {/* One-time Device Key modal (cleared from memory when closed) */}
      {oneTimeKey && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="New device key"
        >
          <div className="w-full max-w-md rounded-[20px] border border-emerald-500/35 bg-white dark:bg-[#12151f] p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-[#34d399]">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-[#f3f5f9]">
                  Your new ESP32 device key
                </h3>
                <p className="text-xs text-amber-700 dark:text-[#f59e0b]">
                  Copy it now. You cannot see it again.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#0d1018] p-3 font-mono text-xs break-all text-slate-900 dark:text-[#f3f5f9] select-all">
              {oneTimeKey}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyOneTimeKey()}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedKey ? (
                  <Check className="w-4 h-4 text-emerald-500" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copiedKey ? 'Copied!' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOneTimeKey(null);
                  setCopiedKey(false);
                }}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-[#232838] text-xs font-semibold text-slate-700 dark:text-[#f3f5f9] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
