import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  ChatMessage,
  CommandPayload,
  ConnectionStatus,
  DeviceStatusInfo,
  EditableSettingKey,
  EventItem,
  FaultCode,
  ServerStatePayload,
  Settings,
  StageProfile,
  StoredReading,
  TabId,
  Telemetry,
  TempUnit,
  ThemePreference,
  VoiceSettings,
} from './types/greenhouse';
import {
  DEFAULT_SETTINGS,
  FAULT_INFO,
  compactReadingsForStorage,
  findActiveStageProfile,
  parseFaultCode,
  resolveTimestampMs,
} from './utils/greenhouseRules';
import {
  loadAlertSoundEnabled,
  loadBrowserNotificationsEnabled,
  loadChatHistory,
  loadCustomStages,
  loadNotificationsEnabled,
  loadPlantName,
  loadReadAlertIds,
  loadTempUnit,
  loadThemePreference,
  loadVoiceSettings,
  purgeLegacyStorage,
  saveAlertSoundEnabled,
  saveBrowserNotificationsEnabled,
  saveChatHistory,
  saveCustomStages,
  saveNotificationsEnabled,
  savePlantName,
  saveReadAlertIds,
  saveTempUnit,
  saveThemePreference,
  saveVoiceSettings,
} from './utils/storage';
import {
  type DemoEngineState,
  applyDemoCommand,
  createInitialDemoState,
  generateDemoSeedHistory,
  setDemoFault,
  setDemoWaterTankEmpty,
  tickDemoEngine,
} from './utils/demoSimulator';
import { useAuth } from './lib/authContext';
import {
  ApiError,
  fetchState,
  registerApiHandlers,
  saveDeviceSettings,
  sendDeviceCommand,
} from './lib/apiClient';
import { loadUserPreferences, saveUserPreferences } from './lib/firestoreData';
import { LoginScreen } from './components/LoginScreen';
import { AccessPendingScreen } from './components/AccessPendingScreen';
import { OwnerNotConfiguredScreen } from './components/OwnerNotConfiguredScreen';
import { HeaderBar } from './components/HeaderBar';
import { FaultLockoutBanner } from './components/FaultLockoutBanner';
import { NavBar } from './components/NavBar';
import { DashboardTab } from './components/DashboardTab';
import { ControlsTab } from './components/ControlsTab';
import { HealthScannerTab } from './components/HealthScannerTab';
import { AnalyticsTab } from './components/AnalyticsTab';
import { AmyWidget } from './components/AmyWidget';
import { SettingsDrawer } from './components/SettingsDrawer';
import { BuildGuideViewer } from './components/BuildGuideViewer';

function playAlertBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore autoplay / unsupported audio errors
  }
}

function showBrowserNotification(title: string, body: string): void {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      window.Notification.permission !== 'granted'
    ) {
      return;
    }
    new window.Notification(title, { body });
  } catch {
    // Ignore notification errors
  }
}

function computeEffectiveDark(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

export default function App() {
  const auth = useAuth();

  // Demo mode runs purely locally with zero server or Firestore calls
  const [demoActive, setDemoActive] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  const [themePref, setThemePref] = useState<ThemePreference>(() =>
    loadThemePreference(),
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    computeEffectiveDark(loadThemePreference()),
  );
  const [tempUnit, setTempUnit] = useState<TempUnit>(() => loadTempUnit());
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(
    () => loadNotificationsEnabled(),
  );
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(() =>
    loadBrowserNotificationsEnabled(),
  );
  const [alertSoundEnabled, setAlertSoundEnabled] = useState<boolean>(() =>
    loadAlertSoundEnabled(),
  );
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() =>
    loadVoiceSettings(),
  );
  const [customStages, setCustomStages] = useState<StageProfile[]>(() =>
    loadCustomStages(),
  );

  // Live server state & Demo state
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusInfo | null>(
    null,
  );
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [draftSettings, setDraftSettings] = useState<Settings>({
    ...DEFAULT_SETTINGS,
  });
  const [demoReadings, setDemoReadings] = useState<StoredReading[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [readAlertIds, setReadAlertIds] = useState<Set<string>>(
    () => new Set(loadReadAlertIds()),
  );

  const [initialStateLoading, setInitialStateLoading] = useState(false);
  const [serverUnreachable, setServerUnreachable] = useState(false);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  const [plantName, setPlantName] = useState<string>(() => loadPlantName());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    loadChatHistory(),
  );
  const [amyOpen, setAmyOpen] = useState(false);
  const [queuedAmyPrompt, setQueuedAmyPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<
    'profile' | 'device' | 'access' | undefined
  >(undefined);
  const [buildGuideOpen, setBuildGuideOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [pumpCooldownUntilMs, setPumpCooldownUntilMs] = useState<number>(0);

  const demoRef = useRef<DemoEngineState>(createInitialDemoState());
  const toastTimerRef = useRef<number | null>(null);
  const prefsHydratedUidRef = useRef<string | null>(null);
  const prefsSaveTimerRef = useRef<number | null>(null);
  const lastSettingsRevRef = useRef<number | null>(null);
  const pendingSettingsAckRevRef = useRef<number | null>(null);
  const unreachableNotifiedRef = useRef<boolean>(false);
  const readAlertIdsRef = useRef<Set<string>>(readAlertIds);
  const signingOutRef = useRef<boolean>(false);
  const prevFaultRef = useRef<FaultCode>('none');
  const prevOnlineRef = useRef<boolean>(false);

  useEffect(() => {
    readAlertIdsRef.current = readAlertIds;
  }, [readAlertIds]);

  const isApprovedLive =
    !demoActive && auth.status === 'approved' && Boolean(auth.user && auth.role);
  const isOwner = isApprovedLive && auth.role === 'owner';
  const isViewer = isApprovedLive && auth.role === 'viewer';
  const activeFirstName = demoActive ? 'demo' : auth.firstName;
  const activePhotoURL = demoActive ? null : auth.user?.photoURL ?? null;

  // Purge any legacy v2 localStorage caches on startup
  useEffect(() => {
    purgeLegacyStorage();
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3400);
  }, []);

  // Theme management (dark default, light, or system)
  useEffect(() => {
    saveThemePreference(themePref);
    const apply = () => {
      const dark = computeEffectiveDark(themePref);
      setIsDark(dark);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();

    if (themePref === 'system' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => apply();
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
  }, [themePref]);

  useEffect(() => {
    saveTempUnit(tempUnit);
  }, [tempUnit]);

  useEffect(() => {
    saveNotificationsEnabled(notificationsEnabled);
  }, [notificationsEnabled]);

  useEffect(() => {
    saveBrowserNotificationsEnabled(browserNotifEnabled);
  }, [browserNotifEnabled]);

  useEffect(() => {
    saveAlertSoundEnabled(alertSoundEnabled);
  }, [alertSoundEnabled]);

  useEffect(() => {
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  useEffect(() => {
    saveCustomStages(customStages);
  }, [customStages]);

  useEffect(() => {
    savePlantName(plantName);
  }, [plantName]);

  useEffect(() => {
    saveChatHistory(chatMessages);
  }, [chatMessages]);

  // 1-second clock for live "last updated" and 15-second offline evaluation
  useEffect(() => {
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleSignOut = useCallback(
    async (message?: string) => {
      if (signingOutRef.current) return;
      signingOutRef.current = true;
      try {
        if (prefsSaveTimerRef.current) {
          window.clearTimeout(prefsSaveTimerRef.current);
          prefsSaveTimerRef.current = null;
        }
        prefsHydratedUidRef.current = null;
        lastSettingsRevRef.current = null;
        pendingSettingsAckRevRef.current = null;
        unreachableNotifiedRef.current = false;

        setDeviceStatus(null);
        setTelemetry(null);
        setEvents([]);
        setLastUpdatedMs(null);
        setServerUnreachable(false);
        setSettingsOpen(false);
        setBuildGuideOpen(false);
        setAmyOpen(false);
        setDemoActive(false);

        await auth.signOutUser();
        if (message) {
          showToast(message);
        }
      } finally {
        signingOutRef.current = false;
      }
    },
    [auth, showToast],
  );

  // Wire global API 401 & 429 handlers
  useEffect(() => {
    return registerApiHandlers({
      onUnauthorized: () => {
        void handleSignOut('Your sign-in session expired. Please sign in again.');
      },
      onRateLimit: () => {
        showToast('Slow down a little');
      },
    });
  }, [handleSignOut, showToast]);

  // Load user preferences from Firestore (`users/{uid}`) on sign-in
  useEffect(() => {
    if (!isApprovedLive || !auth.user) {
      prefsHydratedUidRef.current = null;
      return;
    }

    const uid = auth.user.uid;
    let cancelled = false;
    loadUserPreferences(uid)
      .then((cloudPrefs) => {
        if (cancelled) return;
        if (cloudPrefs) {
          if (cloudPrefs.tempUnit) setTempUnit(cloudPrefs.tempUnit);
          if (cloudPrefs.themePref) setThemePref(cloudPrefs.themePref);
          if (typeof cloudPrefs.plantName === 'string') {
            setPlantName(cloudPrefs.plantName);
          }
          if (cloudPrefs.voiceSettings) {
            setVoiceSettings(cloudPrefs.voiceSettings);
          }
          if (Array.isArray(cloudPrefs.customStages)) {
            setCustomStages(cloudPrefs.customStages);
          }
        }
        prefsHydratedUidRef.current = uid;
      })
      .catch(() => {
        if (!cancelled) {
          prefsHydratedUidRef.current = uid;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isApprovedLive, auth.user]);

  // Debounced (1 second) sync of harmless UI preferences to `users/{uid}`
  useEffect(() => {
    if (
      !isApprovedLive ||
      !auth.user ||
      prefsHydratedUidRef.current !== auth.user.uid
    ) {
      return;
    }
    const uid = auth.user.uid;
    if (prefsSaveTimerRef.current) {
      window.clearTimeout(prefsSaveTimerRef.current);
    }
    prefsSaveTimerRef.current = window.setTimeout(() => {
      void saveUserPreferences(uid, {
        tempUnit,
        themePref,
        plantName,
        voiceSettings,
        customStages,
      });
    }, 1000);

    return () => {
      if (prefsSaveTimerRef.current) {
        window.clearTimeout(prefsSaveTimerRef.current);
      }
    };
  }, [
    isApprovedLive,
    auth.user,
    tempUnit,
    themePref,
    plantName,
    voiceSettings,
    customStages,
  ]);

  const applyServerState = useCallback((payload: ServerStatePayload) => {
    setDeviceStatus(payload.device);
    setServerUnreachable(false);
    unreachableNotifiedRef.current = false;

    const seenMs = payload.device.lastSeen ? payload.device.lastSeen * 1000 : null;
    setLastUpdatedMs(seenMs);

    if (payload.telemetry) {
      setTelemetry({
        temp: payload.telemetry.temp,
        hum: payload.telemetry.hum,
        soil: payload.telemetry.soil,
        soilRaw: payload.telemetry.soilRaw,
        soilOk: payload.telemetry.soilOk,
        light: payload.telemetry.light,
        vpd: payload.telemetry.vpd ?? null,
        waterTank: payload.telemetry.waterTank ?? true,
        fertTank: payload.telemetry.fertTank ?? true,
        calDry: payload.telemetry.calDry ?? 3200,
        calWet: payload.telemetry.calWet ?? 1400,
        fault: parseFaultCode(payload.telemetry.fault),
        lid: payload.telemetry.lid,
        water: payload.telemetry.water,
        fert: payload.telemetry.fert,
        grow: Boolean(payload.telemetry.grow),
        mode: payload.telemetry.mode,
        rssi: payload.device.rssi ?? -70,
        uptime: payload.device.uptime ?? 0,
        fw: payload.device.fw || '--',
        ip: payload.device.ip || '--',
        id: payload.device.id || '--',
        ts: payload.device.lastSeen ?? 0,
      });
    } else {
      setTelemetry(null);
    }

    const nextSettings: Settings = {
      soilDryPct: payload.settings.soilDryPct,
      waterSeconds: payload.settings.waterSeconds,
      fertSeconds: payload.settings.fertSeconds,
      fertEveryHours: payload.settings.fertEveryHours,
      tempOpenC: payload.settings.tempOpenC,
      tempCloseC: payload.settings.tempCloseC,
      humOpenPct: payload.settings.humOpenPct,
      humClosePct: payload.settings.humClosePct,
      growMode: payload.settings.growMode ?? DEFAULT_SETTINGS.growMode,
      growBright: payload.settings.growBright ?? DEFAULT_SETTINGS.growBright,
      growOnBelowPct:
        payload.settings.growOnBelowPct ?? DEFAULT_SETTINGS.growOnBelowPct,
      growStartHour:
        payload.settings.growStartHour ?? DEFAULT_SETTINGS.growStartHour,
      growEndHour: payload.settings.growEndHour ?? DEFAULT_SETTINGS.growEndHour,
      growColor: payload.settings.growColor ?? DEFAULT_SETTINGS.growColor,
      maxPumpSeconds: payload.settings.maxPumpSeconds,
    };
    setSettings(nextSettings);

    // Only replace draftSettings on initial load or when server settings revision changes,
    // so 2-second polling never overwrites sliders the user is currently editing.
    if (lastSettingsRevRef.current !== payload.settings.rev) {
      lastSettingsRevRef.current = payload.settings.rev;
      setDraftSettings(nextSettings);
    }

    if (pendingSettingsAckRevRef.current !== null) {
      const targetTag = `(v${pendingSettingsAckRevRef.current})`;
      const confirmed = payload.events.some(
        (ev) =>
          ev.text.includes('Settings updated from the website') &&
          ev.text.includes(targetTag),
      );
      if (confirmed) {
        pendingSettingsAckRevRef.current = null;
        showToast('ESP32 confirmed the new settings');
      }
    }

    const readSet = readAlertIdsRef.current;
    const mappedEvents: EventItem[] = payload.events.map((ev) => ({
      id: ev.id,
      tsMs: ev.t * 1000,
      text: ev.text,
      isAlert: ev.level === 'alert',
      read: readSet.has(ev.id),
      source: 'device',
    }));
    setEvents(mappedEvents);
  }, [showToast]);

  const pollServerState = useCallback(async () => {
    try {
      const payload = await fetchState();
      applyServerState(payload);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
        return;
      }
      setServerUnreachable(true);
      if (!unreachableNotifiedRef.current) {
        unreachableNotifiedRef.current = true;
        showToast('Cannot reach the server');
      }
    }
  }, [applyServerState, showToast]);

  // Live 2-second polling of GET /api/state (paused automatically while tab is hidden)
  useEffect(() => {
    if (!isApprovedLive) {
      setInitialStateLoading(false);
      setServerUnreachable(false);
      lastSettingsRevRef.current = null;
      return;
    }

    let cancelled = false;
    let inFlight = false;
    setInitialStateLoading(true);

    const runPoll = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      inFlight = true;
      try {
        await pollServerState();
      } finally {
        inFlight = false;
        if (!cancelled) {
          setInitialStateLoading(false);
        }
      }
    };

    void runPoll();
    const intervalId = window.setInterval(() => {
      void runPoll();
    }, 2000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runPoll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isApprovedLive, pollServerState]);

  // Demo mode loop (5s simulated ticks, completely local — ZERO server or Firestore calls)
  const pushDemoEvent = useCallback((text: string, isAlert: boolean) => {
    const item: EventItem = {
      id: `demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tsMs: Date.now(),
      text,
      isAlert,
      read: false,
      source: 'demo',
    };
    setEvents((prev) => [item, ...prev].slice(0, 30));
  }, []);

  useEffect(() => {
    if (!demoActive) return;

    const seed = generateDemoSeedHistory();
    setDemoReadings(seed.readings);
    setEvents(seed.events);

    const initial = createInitialDemoState();
    demoRef.current = initial;
    setTelemetry(initial.telemetry);
    setSettings(initial.settings);
    setDraftSettings(initial.settings);
    setDeviceStatus({
      online: true,
      lastSeen: Math.floor(Date.now() / 1000),
      id: initial.telemetry.id,
      ip: initial.telemetry.ip,
      fw: initial.telemetry.fw,
      rssi: initial.telemetry.rssi,
      uptime: initial.telemetry.uptime,
    });
    setLastUpdatedMs(Date.now());

    const intervalId = window.setInterval(() => {
      const { nextState, telemetry: nextTel, emittedEvents } = tickDemoEngine(
        demoRef.current,
        Date.now(),
      );
      demoRef.current = nextState;
      setTelemetry(nextTel);
      setSettings(nextState.settings);
      setLastUpdatedMs(Date.now());
      setDeviceStatus({
        online: true,
        lastSeen: Math.floor(Date.now() / 1000),
        id: nextTel.id,
        ip: nextTel.ip,
        fw: nextTel.fw,
        rssi: nextTel.rssi,
        uptime: nextTel.uptime,
      });

      const reading: StoredReading = {
        tsMs: resolveTimestampMs(nextTel.ts, Date.now()),
        temp: nextTel.temp,
        hum: nextTel.hum,
        soil: nextTel.soil,
        light: nextTel.light,
        lid: nextTel.lid,
        water: nextTel.water,
        fert: nextTel.fert,
        mode: nextTel.mode,
      };
      setDemoReadings((prev) => compactReadingsForStorage([...prev, reading]));
      for (const ev of emittedEvents) {
        pushDemoEvent(ev, ev.startsWith('ALERT'));
      }
    }, 5000);

    return () => window.clearInterval(intervalId);
  }, [demoActive, pushDemoEvent]);

  // Derive connection status (15-second offline rule in v3)
  const connectionStatus: ConnectionStatus = useMemo(() => {
    if (demoActive) return 'demo';
    if (!isApprovedLive) return 'offline';
    if (initialStateLoading) return 'connecting';
    if (serverUnreachable) return 'offline';
    if (
      deviceStatus?.online &&
      lastUpdatedMs !== null &&
      nowTickMs - lastUpdatedMs <= 15_000
    ) {
      return 'online';
    }
    return 'offline';
  }, [
    demoActive,
    isApprovedLive,
    initialStateLoading,
    serverUnreachable,
    deviceStatus,
    lastUpdatedMs,
    nowTickMs,
  ]);

  const activeFault: FaultCode = telemetry?.fault ?? 'none';

  // Local device alerts (browser notification + Web Audio beep) on new lockout or offline transition
  useEffect(() => {
    const prevFault = prevFaultRef.current;
    if (prevFault === 'none' && activeFault !== 'none') {
      const info = FAULT_INFO[activeFault];
      if (alertSoundEnabled) playAlertBeep();
      if (browserNotifEnabled) {
        showBrowserNotification(
          'Verdant: Automatic mode stopped',
          `${info.title} — open the app to see what to check.`,
        );
      }
    }
    prevFaultRef.current = activeFault;
  }, [activeFault, alertSoundEnabled, browserNotifEnabled]);

  useEffect(() => {
    const isOnline = connectionStatus === 'online';
    if (prevOnlineRef.current && !isOnline && isApprovedLive && !demoActive) {
      if (alertSoundEnabled) playAlertBeep();
      if (browserNotifEnabled) {
        showBrowserNotification(
          'Verdant: Greenhouse offline',
          'No readings arrived for 15 seconds. Check ESP32 power and Wi-Fi.',
        );
      }
    }
    prevOnlineRef.current = isOnline;
  }, [
    connectionStatus,
    isApprovedLive,
    demoActive,
    alertSoundEnabled,
    browserNotifEnabled,
  ]);

  const sendCommand = useCallback(
    (cmd: CommandPayload) => {
      if (isViewer) {
        showToast('View only — ask the owner for control access');
        return;
      }

      if (cmd.cmd === 'water' || cmd.cmd === 'fert') {
        setPumpCooldownUntilMs(Date.now() + 2000);
      }

      if (demoActive) {
        const { nextState, emittedEvents } = applyDemoCommand(
          demoRef.current,
          cmd,
          Date.now(),
        );
        demoRef.current = nextState;
        setTelemetry({ ...nextState.telemetry });
        setSettings({ ...nextState.settings });
        setDraftSettings({ ...nextState.settings });
        setLastUpdatedMs(Date.now());
        for (const ev of emittedEvents) {
          pushDemoEvent(ev, ev.startsWith('ALERT'));
        }
        showToast(
          cmd.cmd === 'stop'
            ? 'All pumps stopped'
            : cmd.cmd === 'settings'
              ? 'Settings updated in greenhouse'
              : cmd.cmd === 'calibrate'
                ? 'Calibration sent. Check the numbers in a few seconds.'
                : cmd.cmd === 'clearFault'
                  ? 'Safety lockout cleared — automatic mode restarted'
                  : `Command sent: ${cmd.cmd}`,
        );
        return;
      }

      // Live mode: settings updates go to POST /api/settings (allowed even if ESP32 is temporarily offline, synced on next poll)
      if (cmd.cmd === 'settings') {
        const { cmd: _unused, ...patch } = cmd;
        void (async () => {
          try {
            const res = await saveDeviceSettings(patch);
            lastSettingsRevRef.current = res.rev;
            pendingSettingsAckRevRef.current = res.rev;
            setSettings(res.settings);
            setDraftSettings(res.settings);
            showToast('Settings saved — ESP32 will sync in ~3 s');
            void pollServerState();
          } catch (err) {
            if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
              return;
            }
            showToast(
              err instanceof Error
                ? err.message
                : 'Could not save settings right now',
            );
          }
        })();
        return;
      }

      // Actuator commands require the ESP32 to be online
      if (connectionStatus !== 'online') {
        showToast('Device is offline — command not sent');
        return;
      }

      void (async () => {
        try {
          await sendDeviceCommand(cmd);
          showToast(
            cmd.cmd === 'stop'
              ? 'Stop command queued — ESP32 will run it in ~3 s'
              : cmd.cmd === 'calibrate'
                ? 'Calibration sent. Check the numbers in a few seconds.'
                : cmd.cmd === 'clearFault'
                  ? 'Restart automatic mode command queued — ESP32 will sync in ~3 s'
                  : `Command queued: ${cmd.cmd}`,
          );
          void pollServerState();
        } catch (err) {
          if (err instanceof ApiError) {
            if (err.status === 401 || err.status === 429) return;
            if (err.status === 409 || err.code === 'device_offline') {
              showToast('Device is offline — command not sent');
              return;
            }
          }
          showToast('Could not send command — please try again');
        }
      })();
    },
    [demoActive, isViewer, connectionStatus, pushDemoEvent, showToast, pollServerState],
  );

  const activeStage = useMemo(
    () => findActiveStageProfile(settings, customStages),
    [settings, customStages],
  );

  const handleApplyStage = (stage: StageProfile, cmd: CommandPayload) => {
    if (isViewer) {
      showToast('View only — ask the owner for control access');
      return;
    }
    sendCommand(cmd);
    showToast(`Applied ${stage.name}`);
  };

  const handleSaveCustomStage = (name: string) => {
    if (isViewer) return;
    const newStage: StageProfile = {
      id: `custom-${Date.now()}`,
      code: 'CUSTOM',
      name,
      description: 'Custom profile saved from your current climate setpoints.',
      tempRangeLabel: `${settings.tempCloseC}-${settings.tempOpenC} °C`,
      humRangeLabel: `${settings.humClosePct}-${settings.humOpenPct} %`,
      tempMin: settings.tempCloseC,
      tempMax: settings.tempOpenC,
      humMin: settings.humClosePct,
      humMax: settings.humOpenPct,
      isCustom: true,
      values: {
        tempOpenC: settings.tempOpenC,
        tempCloseC: settings.tempCloseC,
        humOpenPct: settings.humOpenPct,
        humClosePct: settings.humClosePct,
        soilDryPct: settings.soilDryPct,
        waterSeconds: settings.waterSeconds,
        fertEveryHours: settings.fertEveryHours,
      },
    };
    setCustomStages((prev) => [...prev, newStage].slice(0, 4));
    showToast(`Saved "${name}" profile`);
  };

  const handleDeleteCustomStage = (id: string) => {
    if (isViewer) return;
    setCustomStages((prev) => prev.filter((s) => s.id !== id));
  };

  const handleApplySuggestedSettings = (
    patch: Partial<Record<EditableSettingKey, number>>,
  ) => {
    if (isViewer) {
      showToast('View only — ask the owner to apply settings');
      return;
    }
    setDraftSettings((prev) => ({ ...prev, ...patch }));
    setActiveTab('controls');
    showToast('Suggested setpoints filled on Controls — press Save to send');
  };

  const handleOpenSettings = (section?: 'profile' | 'device' | 'access') => {
    setSettingsSection(section);
    setSettingsOpen(true);
  };

  const handleEnterDemoFromSignedIn = () => {
    prevFaultRef.current = 'none';
    setDemoActive(true);
    showToast('Switched to Demo mode (you stay signed in)');
  };

  const handleExitDemoToLogin = () => {
    prevFaultRef.current = 'none';
    setDemoActive(false);
    setSettingsOpen(false);
    setBuildGuideOpen(false);
    setAmyOpen(false);
    setTelemetry(null);
    setDeviceStatus(null);
    setLastUpdatedMs(null);
    setEvents([]);
    setDemoReadings([]);
  };

  const handleMarkAllRead = () => {
    const nextIds = new Set(readAlertIds);
    for (const ev of events) {
      nextIds.add(ev.id);
    }
    setReadAlertIds(nextIds);
    saveReadAlertIds(Array.from(nextIds));
    setEvents((prev) => prev.map((e) => ({ ...e, read: true })));
  };

  const handleSimulateDemoFault = (fault: FaultCode) => {
    if (!demoActive) return;
    const { nextState, emittedEvents } = setDemoFault(demoRef.current, fault);
    demoRef.current = nextState;
    setTelemetry({ ...nextState.telemetry });
    setLastUpdatedMs(Date.now());
    for (const ev of emittedEvents) {
      pushDemoEvent(ev, ev.startsWith('ALERT'));
    }
    showToast(
      fault === 'none'
        ? 'Demo fault cleared'
        : `Demo fault active: ${FAULT_INFO[fault].title}`,
    );
  };

  const handleToggleDemoWaterTankEmpty = (empty: boolean) => {
    if (!demoActive) return;
    const { nextState, emittedEvents } = setDemoWaterTankEmpty(
      demoRef.current,
      empty,
    );
    demoRef.current = nextState;
    setTelemetry({ ...nextState.telemetry });
    setLastUpdatedMs(Date.now());
    for (const ev of emittedEvents) {
      pushDemoEvent(ev, ev.startsWith('ALERT'));
    }
    showToast(
      empty
        ? 'Demo water tank set to EMPTY'
        : 'Demo water tank refilled (OK)',
    );
  };

  const visibleEvents = notificationsEnabled
    ? events
    : events.filter((e) => !e.isAlert);

  const disabledAmyWidget = (
    <AmyWidget
      open={false}
      onSetOpen={() => {}}
      disabled
      disabledTooltip="Sign in to chat with Amy"
      plantName={plantName}
      onChangePlantName={setPlantName}
      messages={[]}
      onChangeMessages={() => {}}
      maxPumpSeconds={settings.maxPumpSeconds}
      voiceSettings={voiceSettings}
      onApplySuggestedSettings={() => {}}
      queuedPrompt={null}
      onConsumeQueuedPrompt={() => {}}
    />
  );

  // 1. Auth loading screen (when not in Demo mode)
  if (!demoActive && auth.status === 'loading') {
    return (
      <div className="min-h-screen gg-grid-bg flex items-center justify-center p-6">
        <div className="rounded-[20px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] px-6 py-7 shadow-2xl flex flex-col items-center text-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] flex items-center justify-center font-mono text-base font-bold">
            V
          </div>
          <Loader2 className="w-5 h-5 animate-spin text-emerald-500 dark:text-[#34d399]" />
          <div className="font-mono text-xs text-slate-600 dark:text-[#8d95a8]">
            Checking your greenhouse access...
          </div>
        </div>
        {disabledAmyWidget}
      </div>
    );
  }

  // 2. Signed-out Login screen (never exposes any greenhouse data)
  if (!demoActive && auth.status === 'signed-out') {
    return (
      <>
        <LoginScreen
          onContinueWithGoogle={() => void auth.signInWithGoogle()}
          onStartDemo={() => setDemoActive(true)}
          signingIn={auth.signingIn}
          authError={auth.authError}
        />
        {disabledAmyWidget}
      </>
    );
  }

  // 3. Owner not set up screen (OWNER_EMAIL secret missing on server)
  if (!demoActive && auth.status === 'owner-not-configured') {
    return (
      <>
        <OwnerNotConfiguredScreen
          onStartDemo={() => setDemoActive(true)}
          onSignOut={() => void handleSignOut()}
        />
        {disabledAmyWidget}
      </>
    );
  }

  // 4. Access-pending screen for signed-in users not yet approved by the owner
  if (!demoActive && auth.status === 'pending' && auth.user) {
    return (
      <>
        <AccessPendingScreen
          user={auth.user}
          onStartDemo={() => setDemoActive(true)}
          onSignOut={() => void handleSignOut()}
        />
        {disabledAmyWidget}
      </>
    );
  }

  // 5. Approved user OR Demo mode -> full Green Gardener v3 app
  return (
    <div className="min-h-screen gg-grid-bg text-slate-900 dark:text-[#f3f5f9] flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        status={connectionStatus}
        fault={activeFault}
        rssi={telemetry ? telemetry.rssi : null}
        firstName={activeFirstName}
        photoURL={activePhotoURL}
        isOwner={isOwner}
        events={visibleEvents}
        onMarkAllRead={handleMarkAllRead}
        isDark={isDark}
        onToggleTheme={() =>
          setThemePref((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onOpenSettings={handleOpenSettings}
        onToggleAmy={() => setAmyOpen((prev) => !prev)}
      />

      {!settingsOpen && (
        <FaultLockoutBanner
          fault={activeFault}
          status={connectionStatus}
          isViewer={isViewer}
          onClearFault={() => sendCommand({ cmd: 'clearFault' })}
          onAskAmyFault={() => {
            setSettingsOpen(false);
            setQueuedAmyPrompt({
              id: Date.now(),
              text: 'My greenhouse is locked. Please help me find the problem.',
            });
          }}
        />
      )}

      {demoActive && (
        <div className="border-b border-sky-500/20 bg-sky-500/10 text-sky-800 dark:text-[#38bdf8] px-4 py-1.5 text-center font-mono text-[11px]">
          Demo mode active — simulated ESP32 greenhouse telemetry (no login or
          server access)
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-5 pb-28 md:pb-12">
        {activeTab === 'dashboard' && (
          <DashboardTab
            telemetry={telemetry}
            settings={settings}
            status={connectionStatus}
            lastUpdatedMs={lastUpdatedMs}
            tempUnit={tempUnit}
            onToggleTempUnit={() =>
              setTempUnit((prev) => (prev === 'C' ? 'F' : 'C'))
            }
            activeStage={activeStage}
            customStages={customStages}
            onApplyStage={handleApplyStage}
            onSaveCustomStage={handleSaveCustomStage}
            onDeleteCustomStage={handleDeleteCustomStage}
            onSendCommand={sendCommand}
            pumpCooldownUntilMs={pumpCooldownUntilMs}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onOpenAmy={() => setAmyOpen(true)}
            isViewer={isViewer}
          />
        )}

        {activeTab === 'controls' && (
          <ControlsTab
            telemetry={telemetry}
            settings={settings}
            draftSettings={draftSettings}
            onChangeDraftSettings={setDraftSettings}
            status={connectionStatus}
            tempUnit={tempUnit}
            activeStage={activeStage}
            customStages={customStages}
            onApplyStage={handleApplyStage}
            onSaveCustomStage={handleSaveCustomStage}
            onDeleteCustomStage={handleDeleteCustomStage}
            onSendCommand={sendCommand}
            pumpCooldownUntilMs={pumpCooldownUntilMs}
            isViewer={isViewer}
          />
        )}

        {activeTab === 'health' && (
          <HealthScannerTab
            telemetry={telemetry}
            settings={settings}
            status={connectionStatus}
            lastUpdatedMs={lastUpdatedMs}
            readings={demoReadings}
            activeStage={activeStage}
            isDemo={demoActive}
            plantName={plantName}
            onAskAmyHealth={() =>
              setQueuedAmyPrompt({
                id: Date.now(),
                text: "Please check my plant's health using the latest data.",
              })
            }
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsTab
            isDemo={demoActive}
            readings={demoReadings}
            telemetry={telemetry}
            lastUpdatedMs={lastUpdatedMs}
            settings={settings}
            tempUnit={tempUnit}
            isDark={isDark}
          />
        )}
      </main>

      <NavBar activeTab={activeTab} onSelectTab={setActiveTab} />

      {/* Settings Drawer (opened from user chip or Wifi chip) */}
      <SettingsDrawer
        open={settingsOpen}
        initialSection={settingsSection}
        onClose={() => setSettingsOpen(false)}
        isDemo={demoActive}
        isSignedIn={auth.status === 'approved' && Boolean(auth.user)}
        userPhotoURL={activePhotoURL}
        userDisplayName={
          demoActive
            ? 'Demo Explorer'
            : auth.user?.displayName || activeFirstName
        }
        userEmail={demoActive ? '' : auth.user?.email || ''}
        userRole={demoActive ? null : auth.role}
        isOwner={isOwner}
        onSignOut={() => void handleSignOut()}
        onEnterDemo={handleEnterDemoFromSignedIn}
        onExitDemoToLogin={handleExitDemoToLogin}
        deviceStatus={deviceStatus}
        lastUpdatedMs={lastUpdatedMs}
        tempUnit={tempUnit}
        onChangeTempUnit={setTempUnit}
        themePref={themePref}
        onChangeThemePref={setThemePref}
        voiceSettings={voiceSettings}
        onChangeVoiceSettings={setVoiceSettings}
        notificationsEnabled={notificationsEnabled}
        onChangeNotificationsEnabled={setNotificationsEnabled}
        browserNotifEnabled={browserNotifEnabled}
        onChangeBrowserNotifEnabled={setBrowserNotifEnabled}
        alertSoundEnabled={alertSoundEnabled}
        onChangeAlertSoundEnabled={setAlertSoundEnabled}
        demoFault={activeFault}
        onChangeDemoFault={handleSimulateDemoFault}
        demoWaterTankEmpty={demoActive && telemetry?.waterTank === false}
        onChangeDemoWaterTankEmpty={handleToggleDemoWaterTankEmpty}
        demoReadings={demoReadings}
        onOpenBuildGuide={() => setBuildGuideOpen(true)}
        lockoutBanner={
          <FaultLockoutBanner
            fault={activeFault}
            status={connectionStatus}
            isViewer={isViewer}
            aboveSettings
            onClearFault={() => sendCommand({ cmd: 'clearFault' })}
            onAskAmyFault={() => {
              setSettingsOpen(false);
              setQueuedAmyPrompt({
                id: Date.now(),
                text: 'My greenhouse is locked. Please help me find the problem.',
              });
            }}
          />
        }
      />

      {/* Full-screen Build Guide viewer (inside Settings only, never a tab) */}
      {buildGuideOpen && (
        <BuildGuideViewer onBack={() => setBuildGuideOpen(false)} />
      )}

      {/* Always-visible Floating Amy Widget */}
      <AmyWidget
        open={amyOpen}
        onSetOpen={setAmyOpen}
        isDemo={demoActive}
        isViewer={isViewer}
        userFirstName={activeFirstName}
        plantName={plantName}
        onChangePlantName={setPlantName}
        activeStageName={activeStage?.name ?? null}
        telemetry={telemetry}
        settings={settings}
        messages={chatMessages}
        onChangeMessages={setChatMessages}
        maxPumpSeconds={settings.maxPumpSeconds}
        voiceSettings={voiceSettings}
        onApplySuggestedSettings={handleApplySuggestedSettings}
        queuedPrompt={queuedAmyPrompt}
        onConsumeQueuedPrompt={() => setQueuedAmyPrompt(null)}
      />

      {/* Toast confirmation */}
      {toastMsg && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 md:bottom-6 z-[80] px-4 py-2.5 rounded-xl bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14] font-medium text-xs shadow-2xl border border-slate-700 dark:border-slate-300"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
