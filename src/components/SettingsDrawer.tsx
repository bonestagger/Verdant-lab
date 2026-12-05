import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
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
  Shield,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BackupStatusResponse,
  DeviceKeyMeta,
  DeviceStatusInfo,
  FaultCode,
  MemberRecord,
  TempUnit,
  ThemePreference,
  UserRole,
  VoiceSettings,
} from '../types/greenhouse';
import {
  FAULT_INFO,
  formatTimeAgoSeconds,
  formatUptime,
} from '../utils/greenhouseRules';
import {
  deleteMember,
  downloadFullBackup,
  fetchBackupStatus,
  fetchDeviceMeta,
  fetchMembers,
  generateNewDeviceKey,
  importJsonBackup,
  restoreCloudBackup,
  saveCloudBackup,
  upsertMember,
} from '../lib/apiClient';

type SettingsTabId = 'preferences' | 'device' | 'access';

interface SettingsDrawerProps {
  open: boolean;
  initialSection?: SettingsTabId;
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
  pumpHoldToConfirm: boolean;
  onChangePumpHoldToConfirm: (enabled: boolean) => void;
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
  onOpenBuildGuide: () => void;
  onRestoredBackup?: () => void;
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
  pumpHoldToConfirm,
  onChangePumpHoldToConfirm,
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
  onOpenBuildGuide,
  onRestoredBackup,
  lockoutBanner,
}: SettingsDrawerProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('preferences');

  // Owner-only Device state
  const [deviceMeta, setDeviceMeta] = useState<DeviceKeyMeta | null>(null);
  const [loadingDeviceMeta, setLoadingDeviceMeta] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [confirmReplaceKey, setConfirmReplaceKey] = useState(false);
  const [oneTimeKey, setOneTimeKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedServerUrl, setCopiedServerUrl] = useState(false);

  // Browser notification permission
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

  // Voice state
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Backup & Restore state (live mode)
  const [backupStatus, setBackupStatus] = useState<BackupStatusResponse | null>(
    null,
  );
  const [backupBusy, setBackupBusy] = useState<
    'cloud-save' | 'cloud-restore' | 'json-export' | 'json-import' | null
  >(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const serverAddress =
    typeof window !== 'undefined' ? window.location.origin : '';
  const canManageBackup = !isDemo && (userRole === 'owner' || userRole === 'controller');

  useEffect(() => {
    setAvatarFailed(false);
  }, [userPhotoURL]);

  const loadOwnerPanels = useCallback(async () => {
    if (!isOwner || isDemo) return;

    setLoadingDeviceMeta(true);
    setDeviceError(null);
    setMembersLoading(true);
    setMembersError(null);

    const [devRes, memRes] = await Promise.allSettled([
      fetchDeviceMeta(),
      fetchMembers(),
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
  }, [isOwner, isDemo]);

  useEffect(() => {
    if (!open) {
      setOneTimeKey(null);
      setCopiedKey(false);
      setConfirmReplaceKey(false);
      setAccessFeedback(null);
      setBackupFeedback(null);
      return;
    }

    if (initialSection === 'access' && isOwner && !isDemo) {
      setActiveTab('access');
    } else if (initialSection === 'device') {
      setActiveTab('device');
    } else {
      setActiveTab('preferences');
    }

    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(window.Notification.permission);
    }

    if (isOwner && !isDemo) {
      void loadOwnerPanels();
    }

    if (!isDemo && isSignedIn) {
      fetchBackupStatus()
        .then((res) => setBackupStatus(res))
        .catch(() => setBackupStatus(null));
    }
  }, [open, initialSection, isOwner, isDemo, isSignedIn, loadOwnerPanels]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !oneTimeKey) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, oneTimeKey, onClose]);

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
      // ignore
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
        message: 'Please enter a valid Google email address.',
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

  const handleCloudBackupSave = async () => {
    setBackupBusy('cloud-save');
    setBackupFeedback(null);
    try {
      const res = await saveCloudBackup();
      setBackupStatus((prev) => ({
        lastCloudBackupAt: res.savedAt,
        historyPointsCount: prev?.historyPointsCount ?? res.historyCount,
        eventsCount: prev?.eventsCount ?? res.eventCount,
      }));
      setBackupFeedback({
        ok: true,
        message: `Backed up ${res.historyCount} readings and ${res.eventCount} events to Firestore.`,
      });
    } catch (err) {
      setBackupFeedback({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Could not save cloud backup.',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleCloudBackupRestore = async () => {
    setBackupBusy('cloud-restore');
    setBackupFeedback(null);
    try {
      const res = await restoreCloudBackup();
      setBackupFeedback({
        ok: true,
        message: `Restored ${res.addedHistory} readings and ${res.addedEvents} events from cloud backup.`,
      });
      onRestoredBackup?.();
      const nextStatus = await fetchBackupStatus().catch(() => null);
      if (nextStatus) setBackupStatus(nextStatus);
    } catch (err) {
      setBackupFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Could not restore cloud backup.',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleExportJsonBackup = async () => {
    setBackupBusy('json-export');
    setBackupFeedback(null);
    try {
      const payload = await downloadFullBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `verdant-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        ok: true,
        message: `Exported ${payload.history.length} readings and ${payload.events.length} events to JSON.`,
      });
    } catch (err) {
      setBackupFeedback({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Could not export JSON backup.',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleImportJsonFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy('json-import');
    setBackupFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        history?: unknown;
        events?: unknown;
      };
      if (!Array.isArray(parsed.history) && !Array.isArray(parsed.events)) {
        throw new Error('Backup JSON must include a history or events array.');
      }
      const res = await importJsonBackup({
        history: Array.isArray(parsed.history) ? parsed.history : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
      });
      setBackupFeedback({
        ok: true,
        message: `Imported ${res.addedHistory} readings and ${res.addedEvents} events.`,
      });
      onRestoredBackup?.();
      const nextStatus = await fetchBackupStatus().catch(() => null);
      if (nextStatus) setBackupStatus(nextStatus);
    } catch (err) {
      setBackupFeedback({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Could not import JSON backup.',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  const roleLabel = isDemo
    ? 'Demo'
    : userRole === 'owner'
      ? 'Owner'
      : userRole === 'controller'
        ? 'Controller'
        : 'Viewer';

  const profileInitial = (userDisplayName.trim()[0] || 'V').toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Settings menu"
    >
      {lockoutBanner}
      <div
        className="flex-1 min-h-0 flex justify-end bg-[#1C1F1C]/40 dark:bg-black/65 backdrop-blur-[2px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-lg h-full bg-[#F6F4EF] dark:bg-[#141614] border-l border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-col">
          {/* Header + focused tab strip */}
          <div className="border-b border-[#DCD8CE] dark:border-[#2B2F2B]">
            <div className="px-6 pt-4 pb-3 flex items-center justify-between">
              <h2 className="font-serif-editorial text-2xl font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                Settings
              </h2>
              <button
                type="button"
                aria-label="Close Settings"
                onClick={onClose}
                className="min-w-[38px] min-h-[38px] rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-center text-[#5C615B] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav
              role="tablist"
              aria-label="Settings sections"
              className="px-6 flex items-center gap-6"
            >
              {(
                [
                  { id: 'preferences' as const, label: 'Preferences' },
                  { id: 'device' as const, label: 'Device & Data' },
                  ...(isOwner && !isDemo
                    ? [{ id: 'access' as const, label: 'Access' }]
                    : []),
                ]
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`pb-2.5 text-xs sm:text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'border-[#2A4734] text-[#1C1F1C] dark:border-[#7E9E87] dark:text-[#EAE6DF]'
                        : 'border-transparent text-[#686D66] dark:text-[#8F948C] hover:text-[#1C1F1C] dark:hover:text-[#EAE6DF]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Scrollable tab panel content separated by hairline rules */}
          <div className="flex-1 overflow-y-auto px-6 pb-20 divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
            {activeTab === 'preferences' && (
              <>
                {/* 1. Profile */}
                <section className="py-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                  <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Profile
                  </h3>
                </div>
                <span className="text-xs font-medium text-[#2E5A3C] dark:text-[#7E9E87]">
                  ● {roleLabel}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {userPhotoURL && !avatarFailed ? (
                  <img
                    src={userPhotoURL}
                    alt={userDisplayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-11 w-11 rounded-md object-cover border border-[#DCD8CE] dark:border-[#2B2F2B] shrink-0"
                  />
                ) : (
                  <div className="h-11 w-11 rounded-md bg-[#EFECE6] dark:bg-[#1C1F1C] border border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-center font-mono text-sm font-medium text-[#1C1F1C] dark:text-[#EAE6DF] shrink-0">
                    {profileInitial}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="font-medium text-sm text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                    {userDisplayName}
                  </div>
                  <div className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] truncate">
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
                  className="w-full min-h-[38px] px-4 rounded-md text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer bg-[#2A4734] text-[#F6F4EF] hover:bg-[#213829] dark:bg-[#7E9E87] dark:text-[#141614]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>
                    {isSignedIn
                      ? 'Return to live greenhouse'
                      : 'Sign in with Google'}
                  </span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onEnterDemo}
                    className="flex-1 min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] hover:border-[#2A4734] dark:hover:border-[#7E9E87] cursor-pointer"
                  >
                    Preview in Demo mode
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[38px] px-3.5 rounded-md border border-[#9E332B]/45 dark:border-[#D4726A]/45 text-xs font-medium text-[#9E332B] dark:text-[#D4726A] hover:bg-[#9E332B] hover:text-[#F6F4EF] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
                </section>
              </>
            )}

            {activeTab === 'device' && (
              <>
                {/* Controller Status */}
                <section className="py-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                      <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                        Controller Status
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        deviceStatus?.online
                          ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                          : 'text-[#9A5B25] dark:text-[#C99053]'
                      }`}
                    >
                      ● {isDemo ? 'Simulated' : deviceStatus?.online ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Last seen</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                      {lastUpdatedMs
                        ? `${formatTimeAgoSeconds(lastUpdatedMs)} (${formatDateTimeFromMs(lastUpdatedMs)})`
                        : 'Never'}
                    </dd>
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Device ID</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                      {deviceStatus?.id || '--'}
                    </dd>
                    <dt className="text-[#686D66] dark:text-[#8F948C]">IP address</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                      {deviceStatus?.ip || '--'}
                    </dd>
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Firmware</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF]">
                      {deviceStatus?.fw && deviceStatus.fw !== '--'
                        ? `v${deviceStatus.fw}`
                        : '--'}
                    </dd>
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Wi-Fi RSSI</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF]">
                      {deviceStatus?.rssi !== null &&
                      deviceStatus?.rssi !== undefined
                        ? `${deviceStatus.rssi} dBm`
                        : '--'}
                    </dd>
                    <dt className="text-[#686D66] dark:text-[#8F948C]">Uptime</dt>
                    <dd className="text-right font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF]">
                      {formatUptime(deviceStatus?.uptime)}
                    </dd>
                  </dl>
                </section>

                {/* Owner ESP32 Link & Device Key */}
                {isOwner && !isDemo && (
                  <section className="py-6 space-y-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                        <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                          ESP32 Link &amp; Key
                        </h3>
                      </div>
                  <span className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Owner only
                  </span>
                </div>

                <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B]">
                  {/* Server address */}
                  <div className="pb-5 space-y-2.5">
                    <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Server address
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        readOnly
                        value={serverAddress}
                        aria-label="Server address for the ESP32"
                        className="flex-1 min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] font-mono text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF]"
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyServerUrl()}
                          className="min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedServerUrl ? (
                            <Check className="w-3.5 h-3.5 text-[#2E5A3C] dark:text-[#7E9E87]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                          )}
                          <span>{copiedServerUrl ? 'Copied' : 'Copy'}</span>
                        </button>
                        <a
                          href="/api/health"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#2A4734] dark:text-[#7E9E87] hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] inline-flex items-center gap-1"
                        >
                          <span>Check</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                      Use the published app URL (not an editor preview URL) so
                      the ESP32 can reach the server without a Google login.
                    </p>
                  </div>

                  {/* Device key */}
                  <div className="py-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                        <KeyRound className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                        <span>Device key</span>
                      </div>
                      {deviceMeta?.hasKey && (
                        <span className="text-[11px] font-medium text-[#2E5A3C] dark:text-[#7E9E87]">
                          ● Active
                        </span>
                      )}
                    </div>

                    {loadingDeviceMeta ? (
                      <div className="flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Checking device key...</span>
                      </div>
                    ) : deviceMeta?.hasKey ? (
                      <div className="space-y-2.5">
                        <div className="text-xs text-[#686D66] dark:text-[#8F948C]">
                          Key created{' '}
                          <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF]">
                            {formatShortDate(deviceMeta.createdAt) || 'on record'}
                          </span>
                          . Only its SHA-256 hash is stored on the server.
                        </div>
                        {confirmReplaceKey ? (
                          <div className="border-l-2 border-[#9A5B25] dark:border-[#C99053] pl-3 py-1 space-y-2.5">
                            <p className="text-xs text-[#9A5B25] dark:text-[#C99053]">
                              The ESP32 will pause syncing until you paste the
                              new key into its firmware.
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={generatingKey}
                                onClick={() => void handleGenerateKey()}
                                className="min-h-[34px] px-3 rounded-md bg-[#9A5B25] text-[#F6F4EF] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                                className="min-h-[34px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs cursor-pointer"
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
                            className="min-h-[36px] px-3.5 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                            <span>Replace key</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-xs text-[#686D66] dark:text-[#8F948C]">
                          Generate a secret key once and paste it into your
                          ESP32 sketch so only your greenhouse can post data.
                        </p>
                        <button
                          type="button"
                          disabled={generatingKey}
                          onClick={() => void handleGenerateKey()}
                          className="min-h-[38px] px-4 rounded-md text-xs font-medium bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {generatingKey ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <KeyRound className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {generatingKey
                              ? 'Generating...'
                              : 'Generate device key'}
                          </span>
                        </button>
                      </div>
                    )}

                    {deviceError && (
                      <div className="text-xs text-[#9E332B] dark:text-[#D4726A]">
                        {deviceError}
                      </div>
                    )}
                  </div>

                  {/* Setup steps */}
                  <div className="pt-5 space-y-2">
                    <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Setup steps
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                      <li>Generate the device key above.</li>
                      <li>
                        Paste the server address and key into the ESP32 sketch
                        (Build Guide below).
                      </li>
                      <li>Upload the sketch to your ESP32.</li>
                      <li>
                        Status turns Online within roughly 10 seconds.
                      </li>
                    </ol>
                  </div>
                </div>
              </section>
            )}
              </>
            )}

            {/* 3. Access (OWNER ONLY tab) */}
            {activeTab === 'access' && isOwner && !isDemo && (
              <section className="py-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                    <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Access
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                    {members.length}{' '}
                    {members.length === 1 ? 'person' : 'people'}
                  </span>
                </div>

                <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                  Approve people by Google email. Controllers can run pumps and
                  move the vent; Viewers have read-only access.
                </p>

                <form
                  onSubmit={(e) => void handleAddPerson(e)}
                  className="space-y-2"
                >
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="friend@gmail.com"
                      aria-label="Google email address to add"
                      className="flex-1 min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs text-[#1C1F1C] dark:text-[#EAE6DF]"
                    />
                    <select
                      value={newRole}
                      onChange={(e) =>
                        setNewRole(e.target.value as 'controller' | 'viewer')
                      }
                      aria-label="Role for new person"
                      className="min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs text-[#1C1F1C] dark:text-[#EAE6DF]"
                    >
                      <option value="viewer">Viewer</option>
                      <option value="controller">Controller</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={addingMember || !newEmail.trim()}
                    className="w-full min-h-[38px] px-4 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] disabled:opacity-45"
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
                    className={`text-xs flex items-start gap-2 ${
                      accessFeedback.ok
                        ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                        : 'text-[#9E332B] dark:text-[#D4726A]'
                    }`}
                  >
                    {accessFeedback.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>{accessFeedback.message}</span>
                  </div>
                )}

                {membersError && (
                  <div className="text-xs text-[#9E332B] dark:text-[#D4726A]">
                    {membersError}
                  </div>
                )}

                <div className="divide-y divide-[#DCD8CE] dark:divide-[#2B2F2B] border-t border-[#DCD8CE] dark:border-[#2B2F2B]">
                  {membersLoading && members.length === 0 ? (
                    <div className="py-3 text-xs text-[#686D66] dark:text-[#8F948C] flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading approved people...</span>
                    </div>
                  ) : (
                    members.map((member) => {
                      const isOwnerRow = member.role === 'owner';
                      const isBusy = busyMemberEmail === member.email;
                      const confirming = confirmRemoveEmail === member.email;

                      return (
                        <div key={member.email} className="py-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] truncate">
                                {member.name || member.email}
                              </div>
                              {member.name && member.name !== member.email && (
                                <div className="font-mono text-[11px] text-[#686D66] dark:text-[#8F948C] truncate">
                                  {member.email}
                                </div>
                              )}
                              {member.addedAt > 0 && (
                                <div className="mt-0.5 font-mono text-[10px] text-[#686D66] dark:text-[#8F948C]">
                                  Added {formatShortDate(member.addedAt)}
                                </div>
                              )}
                            </div>

                            {isOwnerRow ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2E5A3C] dark:text-[#7E9E87] shrink-0">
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
                                  className="min-h-[32px] px-2 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[11px] text-[#1C1F1C] dark:text-[#EAE6DF] disabled:opacity-50"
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
                                  className="min-w-[32px] min-h-[32px] rounded border border-[#DCD8CE] dark:border-[#2B2F2B] text-[#9E332B] dark:text-[#D4726A] flex items-center justify-center cursor-pointer disabled:opacity-45"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {confirming && !isOwnerRow && (
                            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-[#9E332B] dark:text-[#D4726A]">
                                Remove access for {member.email}?
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleRemoveMember(member.email)
                                  }
                                  className="min-h-[32px] px-3 rounded bg-[#9E332B] text-[#F6F4EF] text-xs font-medium cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? 'Removing...' : 'Remove'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmRemoveEmail(null)}
                                  className="min-h-[32px] px-3 rounded border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs cursor-pointer"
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

                <div className="flex items-center gap-1.5 text-[11px] text-[#686D66] dark:text-[#8F948C]">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    The owner account is set by the server secret and cannot be
                    removed.
                  </span>
                </div>
              </section>
            )}

            {/* Preferences: Display, Voice & Notifications */}
            {activeTab === 'preferences' && (
              <>
                <section className="py-6 space-y-4">
                  <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Display &amp; Safety
                  </h3>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Temperature unit
                </span>
                <div className="inline-flex rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-0.5">
                  {(['C', 'F'] as TempUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => onChangeTempUnit(u)}
                      className={`min-h-[32px] px-3 rounded font-mono text-xs font-medium cursor-pointer ${
                        tempUnit === u
                          ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                          : 'text-[#686D66] dark:text-[#8F948C]'
                      }`}
                    >
                      °{u}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Theme
                </span>
                <div className="inline-flex rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-0.5">
                  {(['light', 'dark', 'system'] as ThemePreference[]).map(
                    (pref) => (
                      <button
                        key={pref}
                        type="button"
                        onClick={() => onChangeThemePref(pref)}
                        className={`min-h-[32px] px-2.5 rounded text-xs font-medium capitalize cursor-pointer ${
                          themePref === pref
                            ? 'bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614]'
                            : 'text-[#686D66] dark:text-[#8F948C]'
                        }`}
                      >
                        {pref}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <label className="pt-3 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Hold-to-confirm pump buttons
                  </div>
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Require a 0.8 s press on Water and Fertiliser buttons to
                    prevent accidental taps
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={pumpHoldToConfirm}
                  onChange={(e) => onChangePumpHoldToConfirm(e.target.checked)}
                  className="w-4 h-4 accent-[#2A4734] dark:accent-[#7E9E87] shrink-0"
                />
              </label>
            </section>

            {/* 5. Voice (Amy) */}
            <section className="py-6 space-y-3.5">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Amy Voice
                </h3>
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs text-[#1C1F1C] dark:text-[#EAE6DF]">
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
                  className="w-4 h-4 accent-[#2A4734] dark:accent-[#7E9E87]"
                />
              </label>

              <div>
                <label
                  htmlFor="amy-voice-select"
                  className="block text-[11px] text-[#686D66] dark:text-[#8F948C] mb-1"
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
                  className="w-full min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs text-[#1C1F1C] dark:text-[#EAE6DF]"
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
                <div className="flex items-center justify-between text-[11px] text-[#686D66] dark:text-[#8F948C] mb-1.5">
                  <label htmlFor="amy-rate-slider">Speaking speed</label>
                  <span className="font-mono text-[#1C1F1C] dark:text-[#EAE6DF]">
                    {voiceSettings.rate.toFixed(1)}x
                  </span>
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
                  className="w-full gg-slider"
                />
              </div>

              <div>
                <label
                  htmlFor="amy-lang-select"
                  className="block text-[11px] text-[#686D66] dark:text-[#8F948C] mb-1"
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
                  className="w-full min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs text-[#1C1F1C] dark:text-[#EAE6DF]"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            {/* 6. Notifications (Telegram removed) */}
            <section className="py-6 space-y-4">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Notifications
                </h3>
              </div>

              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    In-app alerts
                  </div>
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Show greenhouse alerts in the top bell log
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notificationsEnabled}
                  onChange={(e) =>
                    onChangeNotificationsEnabled(e.target.checked)
                  }
                  className="w-4 h-4 accent-[#2A4734] dark:accent-[#7E9E87]"
                />
              </label>

              <div className="pt-3 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Browser notifications
                  </div>
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    {notifPermission === 'unsupported'
                      ? 'Not supported in this browser'
                      : notifPermission === 'denied'
                        ? 'Blocked in browser settings'
                        : 'Alert when locked out or offline'}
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
                    className="w-4 h-4 accent-[#2A4734] dark:accent-[#7E9E87] cursor-pointer"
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
                        const res =
                          await window.Notification.requestPermission();
                        setNotifPermission(res);
                        if (res === 'granted') {
                          onChangeBrowserNotifEnabled(true);
                        }
                      } catch {
                        // ignore
                      }
                    }}
                    className="min-h-[34px] px-3 rounded-md text-xs font-medium shrink-0 cursor-pointer bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] disabled:opacity-45"
                  >
                    Enable
                  </button>
                )}
              </div>

              <label className="pt-3 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                    Alert chime
                  </div>
                  <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                    Play a soft chime on a new safety lockout or offline event
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={alertSoundEnabled}
                  onChange={(e) => onChangeAlertSoundEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#2A4734] dark:accent-[#7E9E87]"
                />
              </label>

              {/* Demo fault simulator */}
              {isDemo ? (
                <div className="pt-3 border-t border-[#DCD8CE] dark:border-[#2B2F2B] space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="demo-fault-select"
                      className="block text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]"
                    >
                      Simulate a fault
                    </label>
                    <p className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                      Preview the safety lockout banner and recovery flow in
                      Demo mode.
                    </p>
                    <select
                      id="demo-fault-select"
                      value={demoFault}
                      onChange={(e) =>
                        onChangeDemoFault(e.target.value as FaultCode)
                      }
                      className="w-full min-h-[38px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs text-[#1C1F1C] dark:text-[#EAE6DF]"
                    >
                      <option value="none">None (normal operation)</option>
                      {(
                        Object.keys(FAULT_INFO) as Array<
                          Exclude<FaultCode, 'none'>
                        >
                      ).map((code) => (
                        <option key={code} value={code}>
                          {FAULT_INFO[code].title} ({code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                        Simulate empty water reservoir
                      </div>
                      <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                        Show empty reservoir state and disable watering
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={demoWaterTankEmpty}
                      onChange={(e) =>
                        onChangeDemoWaterTankEmpty(e.target.checked)
                      }
                      className="w-4 h-4 accent-[#9E332B]"
                    />
                  </label>
                </div>
              ) : (
                <div className="pt-3 border-t border-[#DCD8CE] dark:border-[#2B2F2B] flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Test safety lockouts
                    </div>
                    <div className="text-[11px] text-[#686D66] dark:text-[#8F948C]">
                      Fault simulation runs in Demo mode without affecting live
                      ESP32 data.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onEnterDemo}
                    className="min-h-[34px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] shrink-0 cursor-pointer"
                  >
                    Open Demo
                  </button>
                </div>
              )}
                </section>
              </>
            )}

            {/* Device & Data: Cloud Backup, Build Guide & About */}
            {activeTab === 'device' && (
              <>
                <section className="py-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                    <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Data &amp; Backup
                    </h3>
                  </div>

                  {!isDemo && isSignedIn ? (
                    <div className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Cloud &amp; JSON archive
                    </div>
                    {backupStatus && (
                      <span className="font-mono text-[10.5px] text-[#686D66] dark:text-[#8F948C] tabular-nums">
                        {backupStatus.historyPointsCount} pts ·{' '}
                        {backupStatus.eventsCount} events
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                    Back up sensor history and pump logs to Firestore so they
                    survive server restarts, or export/import a local JSON file.
                    {backupStatus?.lastCloudBackupAt
                      ? ` Last cloud backup: ${formatDateTimeFromMs(backupStatus.lastCloudBackupAt * 1000)}.`
                      : ''}
                  </p>

                  {canManageBackup && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={backupBusy !== null}
                        onClick={() => void handleCloudBackupSave()}
                        className="min-h-[36px] px-3 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {backupBusy === 'cloud-save' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Cloud className="w-3.5 h-3.5" />
                        )}
                        <span>Back up to cloud</span>
                      </button>

                      <button
                        type="button"
                        disabled={backupBusy !== null}
                        onClick={() => void handleCloudBackupRestore()}
                        className="min-h-[36px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {backupBusy === 'cloud-restore' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CloudDownload className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                        )}
                        <span>Restore cloud</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={backupBusy !== null}
                      onClick={() => void handleExportJsonBackup()}
                      className="min-h-[36px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {backupBusy === 'json-export' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                      )}
                      <span>Export JSON</span>
                    </button>

                    {canManageBackup && (
                      <>
                        <input
                          ref={importInputRef}
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={(e) => void handleImportJsonFile(e)}
                        />
                        <button
                          type="button"
                          disabled={backupBusy !== null}
                          onClick={() => importInputRef.current?.click()}
                          className="min-h-[36px] px-3 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-transparent hover:bg-[#EFECE6] dark:hover:bg-[#1C1F1C] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {backupBusy === 'json-import' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                          )}
                          <span>Import JSON</span>
                        </button>
                      </>
                    )}
                  </div>

                  {backupFeedback && (
                    <div
                      className={`text-xs ${
                        backupFeedback.ok
                          ? 'text-[#2E5A3C] dark:text-[#7E9E87]'
                          : 'text-[#9E332B] dark:text-[#D4726A]'
                      }`}
                    >
                      {backupFeedback.message}
                    </div>
                  )}
                </div>
                  ) : (
                    <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                      Cloud &amp; JSON backups are available when signed in to a
                      live greenhouse. Use Export CSV on the Sensor History tab
                      to download readings anytime.
                    </p>
                  )}
                </section>

                {/* Build Guide */}
                <section className="py-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C]" />
                    <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                      Build Guide
                    </h3>
                  </div>
                  <p className="text-xs text-[#686D66] dark:text-[#8F948C] leading-relaxed">
                    Parts list, wiring pin map, moisture calibration, and the
                    complete ESP32 v3 HTTPS Arduino sketch.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenBuildGuide();
                    }}
                    className="w-full min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] hover:border-[#2A4734] dark:hover:border-[#7E9E87] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#5C615B] dark:text-[#8F948C]" />
                    <span>Open ESP32 Build Guide</span>
                  </button>
                </section>

                {/* About */}
                <section className="py-5 flex items-center gap-2 text-xs text-[#686D66] dark:text-[#8F948C]">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Verdant v3 — student-built ESP32 greenhouse ledger</span>
                </section>
              </>
            )}
          </div>
        </div>
      </div>

      {/* One-time Device Key modal */}
      {oneTimeKey && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#1C1F1C]/55 dark:bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="New device key"
        >
          <div className="w-full max-w-md rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-[#5C615B] dark:text-[#8F948C] mt-1 shrink-0" />
              <div>
                <h3 className="font-serif-editorial text-lg font-medium text-[#1C1F1C] dark:text-[#EAE6DF]">
                  Your new ESP32 device key
                </h3>
                <p className="text-xs text-[#9A5B25] dark:text-[#C99053] mt-0.5">
                  Copy it now — it will not be shown again.
                </p>
              </div>
            </div>

            <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#141614] p-3 font-mono text-xs break-all text-[#1C1F1C] dark:text-[#EAE6DF] select-all">
              {oneTimeKey}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyOneTimeKey()}
                className="flex-1 min-h-[38px] px-4 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedKey ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey ? 'Copied' : 'Copy key'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOneTimeKey(null);
                  setCopiedKey(false);
                }}
                className="min-h-[38px] px-4 rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] text-xs font-medium text-[#1C1F1C] dark:text-[#EAE6DF] cursor-pointer"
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
