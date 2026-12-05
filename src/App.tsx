import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AmySuggestionRecord,
  ChatMessage,
  CommandPayload,
  ConnectionStatus,
  DeviceStatusInfo,
  EventItem,
  FaultCode,
  PumpFlowRates,
  ReservoirConfig,
  ServerStatePayload,
  Settings,
  SettingsPatch,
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
  clampReservoirConfig,
  compactReadingsForStorage,
  computeReservoirEstimates,
  findActiveStageProfile,
  formatVolumeMl,
  parseFaultCode,
  resolveTimestampMs,
} from './utils/greenhouseRules';
import {
  loadAlertSoundEnabled,
  loadAmySuggestions,
  loadBrowserNotificationsEnabled,
  loadChatHistory,
  loadCustomStages,
  loadNotificationsEnabled,
  loadPlantName,
  loadPumpFlowRates,
  loadPumpHoldToConfirm,
  loadReadAlertIds,
  loadReservoirConfig,
  loadTempUnit,
  loadThemePreference,
  loadVoiceSettings,
  purgeLegacyStorage,
  saveAlertSoundEnabled,
  saveAmySuggestions,
  saveBrowserNotificationsEnabled,
  saveChatHistory,
  saveCustomStages,
  saveNotificationsEnabled,
  savePlantName,
  savePumpFlowRates,
  savePumpHoldToConfirm,
  saveReadAlertIds,
  saveReservoirConfig,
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
  saveCloudBackup,
  saveDeviceSettings,
  sendDeviceCommand,
} from './lib/apiClient';
import {
  createAmySuggestionInCloud,
  loadUserPreferences,
  saveReservoirConfigToCloud,
  saveUserPreferences,
  subscribeAmySuggestions,
  subscribeReservoirConfig,
  updateAmySuggestionStatusInCloud,
} from './lib/firestoreData';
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
  return false;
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
  const [pumpFlowRates, setPumpFlowRates] = useState<PumpFlowRates>(() =>
    loadPumpFlowRates(),
  );
  const [pumpHoldToConfirm, setPumpHoldToConfirm] = useState<boolean>(() =>
    loadPumpHoldToConfirm(),
  );
  const [reservoirConfig, setReservoirConfig] = useState<ReservoirConfig>(() =>
    loadReservoirConfig(),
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
  const [amySuggestions, setAmySuggestions] = useState<AmySuggestionRecord[]>(
    () => loadAmySuggestions(),
  );
  const [amyOpen, setAmyOpen] = useState(false);
  const [queuedAmyPrompt, setQueuedAmyPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<
    'preferences' | 'device' | 'access' | undefined
  >(undefined);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [buildGuideOpen, setBuildGuideOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [pumpCooldownUntilMs, setPumpCooldownUntilMs] = useState<number>(0);
  const [activePumpRuns, setActivePumpRuns] = useState<{
    water: { startedAtMs: number; durationMs: number; confirmed: boolean } | null;
    fert: { startedAtMs: number; durationMs: number; confirmed: boolean } | null;
  }>({ water: null, fert: null });
  const [optimisticLid, setOptimisticLid] = useState<{
    state: 'open' | 'closed';
    expiresAtMs: number;
  } | null>(null);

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

  useEffect(() => {
    purgeLegacyStorage();
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3400);
  }, []);

  // Theme management (light editorial default, warm dark mode, or system)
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
    savePumpFlowRates(pumpFlowRates);
  }, [pumpFlowRates]);

  useEffect(() => {
    savePumpHoldToConfirm(pumpHoldToConfirm);
  }, [pumpHoldToConfirm]);

  useEffect(() => {
    saveReservoirConfig(reservoirConfig);
  }, [reservoirConfig]);

  useEffect(() => {
    savePlantName(plantName);
  }, [plantName]);

  useEffect(() => {
    saveChatHistory(chatMessages);
  }, [chatMessages]);

  useEffect(() => {
    saveAmySuggestions(amySuggestions);
  }, [amySuggestions]);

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
        setDiagnosticsOpen(false);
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
          if (cloudPrefs.pumpFlowRates) {
            setPumpFlowRates(cloudPrefs.pumpFlowRates);
          }
          if (typeof cloudPrefs.pumpHoldToConfirm === 'boolean') {
            setPumpHoldToConfirm(cloudPrefs.pumpHoldToConfirm);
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

  // Debounced sync of UI preferences to `users/{uid}`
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
        pumpFlowRates,
        pumpHoldToConfirm,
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
    pumpFlowRates,
    pumpHoldToConfirm,
  ]);

  // Real-time cross-device sync for shared greenhouse reservoir config (`/config/reservoirs`)
  useEffect(() => {
    if (!isApprovedLive) return;
    const unsubscribe = subscribeReservoirConfig((cloudConfig) => {
      if (cloudConfig) {
        setReservoirConfig(cloudConfig);
      }
    });
    return () => unsubscribe();
  }, [isApprovedLive]);

  // Real-time cross-device sync for Amy setpoint recommendation audit log (`/amySuggestions`)
  useEffect(() => {
    if (!isApprovedLive) return;
    const unsubscribe = subscribeAmySuggestions((cloudRecords) => {
      setAmySuggestions(cloudRecords);
    });
    return () => unsubscribe();
  }, [isApprovedLive]);

  // Periodic background cloud backup every 10 minutes (live mode, owner/controller)
  useEffect(() => {
    if (!isApprovedLive || isViewer) return;
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void saveCloudBackup().catch(() => {
        // Silent background snapshot
      });
    }, 10 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [isApprovedLive, isViewer]);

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

  // Live 2-second polling of GET /api/state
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

  // Demo mode loop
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

  // Sync tactile pump progress bars with live ESP32 / demo telemetry
  useEffect(() => {
    const waterOn = Boolean(telemetry?.water);
    const fertOn = Boolean(telemetry?.fert);
    const now = Date.now();

    setActivePumpRuns((prev) => {
      let nextWater = prev.water;
      let nextFert = prev.fert;

      if (waterOn) {
        if (!nextWater) {
          nextWater = {
            startedAtMs: now,
            durationMs: Math.max(1, settings.waterSeconds) * 1000,
            confirmed: true,
          };
        } else if (!nextWater.confirmed) {
          nextWater = { ...nextWater, confirmed: true };
        }
      } else if (nextWater && nextWater.confirmed) {
        nextWater = null;
      }

      if (fertOn) {
        if (!nextFert) {
          nextFert = {
            startedAtMs: now,
            durationMs: Math.max(1, settings.fertSeconds) * 1000,
            confirmed: true,
          };
        } else if (!nextFert.confirmed) {
          nextFert = { ...nextFert, confirmed: true };
        }
      } else if (nextFert && nextFert.confirmed) {
        nextFert = null;
      }

      if (nextWater === prev.water && nextFert === prev.fert) return prev;
      return { water: nextWater, fert: nextFert };
    });
  }, [telemetry?.water, telemetry?.fert, settings.waterSeconds, settings.fertSeconds]);

  // Auto-clear completed pump run bars cleanly once their countdown finishes
  useEffect(() => {
    const timers: number[] = [];
    const now = Date.now();

    if (activePumpRuns.water) {
      const remaining =
        activePumpRuns.water.startedAtMs +
        activePumpRuns.water.durationMs -
        now;
      timers.push(
        window.setTimeout(() => {
          setActivePumpRuns((prev) =>
            prev.water &&
            Date.now() >= prev.water.startedAtMs + prev.water.durationMs
              ? { ...prev, water: null }
              : prev,
          );
        }, Math.max(50, remaining + 120)),
      );
    }

    if (activePumpRuns.fert) {
      const remaining =
        activePumpRuns.fert.startedAtMs +
        activePumpRuns.fert.durationMs -
        now;
      timers.push(
        window.setTimeout(() => {
          setActivePumpRuns((prev) =>
            prev.fert &&
            Date.now() >= prev.fert.startedAtMs + prev.fert.durationMs
              ? { ...prev, fert: null }
              : prev,
          );
        }, Math.max(50, remaining + 120)),
      );
    }

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [activePumpRuns.water, activePumpRuns.fert]);

  // Clear optimistic lid override once telemetry catches up or expires
  useEffect(() => {
    if (!optimisticLid) return;
    if (telemetry?.lid === optimisticLid.state) {
      setOptimisticLid(null);
      return;
    }
    const remaining = optimisticLid.expiresAtMs - Date.now();
    const id = window.setTimeout(
      () => setOptimisticLid(null),
      Math.max(50, remaining),
    );
    return () => window.clearTimeout(id);
  }, [optimisticLid, telemetry?.lid]);

  const effectiveLidState: 'open' | 'closed' =
    optimisticLid && optimisticLid.expiresAtMs > nowTickMs
      ? optimisticLid.state
      : (telemetry?.lid ?? 'closed');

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
        const now = Date.now();
        if (cmd.cmd === 'water') {
          setActivePumpRuns({
            water: {
              startedAtMs: now,
              durationMs: cmd.seconds * 1000,
              confirmed: true,
            },
            fert: null,
          });
        } else if (cmd.cmd === 'fert') {
          setActivePumpRuns({
            water: null,
            fert: {
              startedAtMs: now,
              durationMs: cmd.seconds * 1000,
              confirmed: true,
            },
          });
        } else if (cmd.cmd === 'stop') {
          setActivePumpRuns({ water: null, fert: null });
        } else if (cmd.cmd === 'lid') {
          setOptimisticLid({
            state: cmd.state === 'open' ? 'open' : 'closed',
            expiresAtMs: now + 3000,
          });
        }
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

      if (connectionStatus !== 'online') {
        showToast('Device is offline — command not sent');
        return;
      }

      const cmdStartMs = Date.now();
      if (cmd.cmd === 'water') {
        setActivePumpRuns({
          water: {
            startedAtMs: cmdStartMs,
            durationMs: cmd.seconds * 1000,
            confirmed: false,
          },
          fert: null,
        });
      } else if (cmd.cmd === 'fert') {
        setActivePumpRuns({
          water: null,
          fert: {
            startedAtMs: cmdStartMs,
            durationMs: cmd.seconds * 1000,
            confirmed: false,
          },
        });
      } else if (cmd.cmd === 'stop') {
        setActivePumpRuns({ water: null, fert: null });
      } else if (cmd.cmd === 'lid') {
        setOptimisticLid({
          state: cmd.state === 'open' ? 'open' : 'closed',
          expiresAtMs: cmdStartMs + 6000,
        });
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
          if (cmd.cmd === 'water') {
            setActivePumpRuns((prev) => ({ ...prev, water: null }));
          } else if (cmd.cmd === 'fert') {
            setActivePumpRuns((prev) => ({ ...prev, fert: null }));
          } else if (cmd.cmd === 'lid') {
            setOptimisticLid(null);
          }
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

  const reservoirEstimates = useMemo(
    () =>
      computeReservoirEstimates({
        events,
        config: reservoirConfig,
        flowRates: pumpFlowRates,
        settings,
        waterTankOk: telemetry?.waterTank,
        fertTankOk: telemetry?.fertTank,
        nowMs: nowTickMs,
      }),
    [
      events,
      reservoirConfig,
      pumpFlowRates,
      settings,
      telemetry?.waterTank,
      telemetry?.fertTank,
      nowTickMs,
    ],
  );

  const handleUpdateReservoirConfig = useCallback(
    (next: ReservoirConfig) => {
      if (isViewer) {
        showToast('View only — ask the owner for control access');
        return;
      }
      const clamped = clampReservoirConfig({ ...next, updatedAt: Date.now() });
      setReservoirConfig(clamped);
      if (isApprovedLive) {
        void saveReservoirConfigToCloud(clamped).then((ok) => {
          showToast(
            ok
              ? 'Reservoir capacities synced across devices'
              : 'Saved locally — cloud sync will retry when online',
          );
        });
      } else {
        showToast('Reservoir capacity updated');
      }
    },
    [isViewer, isApprovedLive, showToast],
  );

  const handleMarkReservoirRefilled = useCallback(
    (kind: 'water' | 'fert') => {
      if (isViewer) {
        showToast('View only — ask the owner for control access');
        return;
      }
      const now = Date.now();
      const next = clampReservoirConfig({
        ...reservoirConfig,
        ...(kind === 'water'
          ? { waterRefilledAtMs: now }
          : { fertRefilledAtMs: now }),
        updatedAt: now,
      });
      setReservoirConfig(next);

      if (demoActive) {
        if (kind === 'water' && demoRef.current.telemetry.waterTank === false) {
          const { nextState, emittedEvents } = setDemoWaterTankEmpty(
            demoRef.current,
            false,
          );
          demoRef.current = nextState;
          setTelemetry({ ...nextState.telemetry });
          for (const ev of emittedEvents) {
            pushDemoEvent(ev, false);
          }
        } else {
          pushDemoEvent(
            kind === 'water'
              ? 'Water reservoir marked refilled'
              : 'Fertiliser reservoir marked refilled',
            false,
          );
        }
      }

      const capLabel = formatVolumeMl(
        kind === 'water' ? next.waterCapacityMl : next.fertCapacityMl,
      );
      if (isApprovedLive) {
        void saveReservoirConfigToCloud(next).then((ok) => {
          showToast(
            ok
              ? `${kind === 'water' ? 'Water' : 'Fertiliser'} reservoir refilled (${capLabel}) · synced`
              : `${kind === 'water' ? 'Water' : 'Fertiliser'} reservoir refilled (${capLabel}) · saved locally`,
          );
        });
      } else {
        showToast(
          `${kind === 'water' ? 'Water' : 'Fertiliser'} reservoir marked refilled (${capLabel})`,
        );
      }
    },
    [isViewer, reservoirConfig, demoActive, isApprovedLive, pushDemoEvent, showToast],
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

  const applySettingsPatchNow = useCallback(
    async (patch: SettingsPatch): Promise<boolean> => {
      if (isViewer) {
        showToast('View only — ask the owner for control access');
        return false;
      }

      if (demoActive) {
        const { nextState, emittedEvents } = applyDemoCommand(
          demoRef.current,
          { cmd: 'settings', ...patch },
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
        return true;
      }

      if (connectionStatus !== 'online') {
        showToast('Device is offline — setpoints not applied');
        return false;
      }

      try {
        const res = await saveDeviceSettings(patch);
        lastSettingsRevRef.current = res.rev;
        pendingSettingsAckRevRef.current = res.rev;
        setSettings(res.settings);
        setDraftSettings(res.settings);
        void pollServerState();
        return true;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 429)) {
          return false;
        }
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not save settings right now',
        );
        return false;
      }
    },
    [
      connectionStatus,
      demoActive,
      isViewer,
      pollServerState,
      pushDemoEvent,
      showToast,
    ],
  );

  const handleApplyProposalNow = useCallback(
    async (params: {
      messageId: string;
      proposed: SettingsPatch;
      previous: SettingsPatch;
      summary: string;
    }): Promise<string | null> => {
      const ok = await applySettingsPatchNow(params.proposed);
      if (!ok) return null;

      const now = Date.now();
      const id = `sug_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const actorEmail = demoActive
        ? 'demo@verdant.local'
        : auth.user?.email?.toLowerCase().trim() || '';
      const actorName = demoActive
        ? 'Demo Explorer'
        : auth.user?.displayName?.trim() || activeFirstName || 'Member';

      const record: AmySuggestionRecord = {
        id,
        status: 'applied',
        plantName: plantName.trim().slice(0, 100),
        summary: params.summary.trim().slice(0, 300),
        actorEmail,
        actorName: actorName.slice(0, 100),
        proposed: params.proposed,
        previous: params.previous,
        createdAtMs: now,
        updatedAtMs: now,
      };

      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === params.messageId
            ? {
                ...m,
                suggestionId: id,
                suggestionStatus: 'applied',
                suggestionPrevious: params.previous,
              }
            : m,
        ),
      );
      setAmySuggestions((prev) =>
        [record, ...prev.filter((item) => item.id !== id)].slice(0, 25),
      );

      if (isApprovedLive) {
        const synced = await createAmySuggestionInCloud({
          id,
          status: 'applied',
          plantName: record.plantName,
          summary: record.summary,
          actorEmail: record.actorEmail,
          actorName: record.actorName,
          proposed: record.proposed,
          previous: record.previous,
        });
        showToast(
          synced
            ? 'Amy setpoints applied — synced across devices'
            : 'Amy setpoints applied — saved locally',
        );
      } else {
        showToast('Amy setpoints applied to simulated chamber');
      }

      return id;
    },
    [
      activeFirstName,
      applySettingsPatchNow,
      auth.user,
      demoActive,
      isApprovedLive,
      plantName,
      showToast,
    ],
  );

  const handleReviewProposalInControls = useCallback(
    (patch: SettingsPatch) => {
      if (isViewer) {
        showToast('View only — ask the owner to apply settings');
        return;
      }
      setDraftSettings((prev) => ({ ...prev, ...patch }));
      setActiveTab('controls');
      setAmyOpen(false);
      showToast('Suggested setpoints loaded in Controls — press Save to send');
    },
    [isViewer, showToast],
  );

  const handleDismissProposal = useCallback(
    async (params: {
      messageId: string;
      proposed: SettingsPatch;
      previous: SettingsPatch;
      summary: string;
    }): Promise<void> => {
      if (isViewer) return;
      const now = Date.now();
      const id = `sug_${now}_${Math.random().toString(36).slice(2, 8)}`;
      const actorEmail = demoActive
        ? 'demo@verdant.local'
        : auth.user?.email?.toLowerCase().trim() || '';
      const actorName = demoActive
        ? 'Demo Explorer'
        : auth.user?.displayName?.trim() || activeFirstName || 'Member';

      const record: AmySuggestionRecord = {
        id,
        status: 'dismissed',
        plantName: plantName.trim().slice(0, 100),
        summary: params.summary.trim().slice(0, 300),
        actorEmail,
        actorName: actorName.slice(0, 100),
        proposed: params.proposed,
        previous: params.previous,
        createdAtMs: now,
        updatedAtMs: now,
      };

      setChatMessages((prev) =>
        prev.map((m) =>
          m.id === params.messageId
            ? {
                ...m,
                suggestionId: id,
                suggestionStatus: 'dismissed',
                suggestionPrevious: params.previous,
              }
            : m,
        ),
      );
      setAmySuggestions((prev) =>
        [record, ...prev.filter((item) => item.id !== id)].slice(0, 25),
      );

      if (isApprovedLive) {
        await createAmySuggestionInCloud({
          id,
          status: 'dismissed',
          plantName: record.plantName,
          summary: record.summary,
          actorEmail: record.actorEmail,
          actorName: record.actorName,
          proposed: record.proposed,
          previous: record.previous,
        });
      }
    },
    [activeFirstName, auth.user, demoActive, isApprovedLive, isViewer, plantName],
  );

  const handleRevertSuggestion = useCallback(
    async (record: AmySuggestionRecord): Promise<void> => {
      const ok = await applySettingsPatchNow(record.previous);
      if (!ok) return;

      const now = Date.now();
      setAmySuggestions((prev) =>
        prev.map((item) =>
          item.id === record.id
            ? { ...item, status: 'reverted', updatedAtMs: now }
            : item,
        ),
      );
      setChatMessages((prev) =>
        prev.map((m) =>
          m.suggestionId === record.id
            ? { ...m, suggestionStatus: 'reverted' }
            : m,
        ),
      );

      if (isApprovedLive) {
        const synced = await updateAmySuggestionStatusInCloud(
          record.id,
          'reverted',
        );
        showToast(
          synced
            ? 'Previous setpoints restored — synced across devices'
            : 'Previous setpoints restored',
        );
      } else {
        showToast('Previous setpoints restored');
      }
    },
    [applySettingsPatchNow, isApprovedLive, showToast],
  );

  const handleOpenSettings = (
    section?: 'preferences' | 'device' | 'access',
  ) => {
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
    setDiagnosticsOpen(false);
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
        ? 'Demo water reservoir set to empty'
        : 'Demo water reservoir refilled',
    );
  };

  const visibleEvents = notificationsEnabled
    ? events
    : events.filter((e) => !e.isAlert);

  // 1. Auth loading screen
  if (!demoActive && auth.status === 'loading') {
    return (
      <div className="min-h-screen gg-paper-bg flex items-center justify-center p-6">
        <div className="rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#F6F4EF] dark:bg-[#1C1F1C] px-7 py-7 flex flex-col items-center text-center gap-3">
          <div className="h-10 w-10 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] flex items-center justify-center font-serif-editorial text-lg font-medium">
            V
          </div>
          <Loader2 className="w-4 h-4 animate-spin text-[#5C615B] dark:text-[#8F948C]" />
          <div className="text-xs text-[#686D66] dark:text-[#8F948C]">
            Checking greenhouse access...
          </div>
        </div>
      </div>
    );
  }

  // 2. Signed-out Login screen
  if (!demoActive && auth.status === 'signed-out') {
    return (
      <LoginScreen
        onContinueWithGoogle={() => void auth.signInWithGoogle()}
        onStartDemo={() => setDemoActive(true)}
        signingIn={auth.signingIn}
        authError={auth.authError}
      />
    );
  }

  // 3. Owner not configured screen
  if (!demoActive && auth.status === 'owner-not-configured') {
    return (
      <OwnerNotConfiguredScreen
        onStartDemo={() => setDemoActive(true)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  // 4. Access-pending screen
  if (!demoActive && auth.status === 'pending' && auth.user) {
    return (
      <AccessPendingScreen
        user={auth.user}
        onStartDemo={() => setDemoActive(true)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  // 5. Approved user OR Demo mode -> Verdant calm botanical editorial app
  return (
    <div className="min-h-screen gg-paper-bg text-[#1C1F1C] dark:text-[#EAE6DF] flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        status={connectionStatus}
        fault={activeFault}
        firstName={activeFirstName}
        photoURL={activePhotoURL}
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
        <div className="border-b border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] text-[#686D66] dark:text-[#8F948C] px-4 py-1.5 text-center text-xs">
          Demo mode — simulated ESP32 chamber telemetry (no login or server
          sync)
        </div>
      )}

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-14">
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
            onSendCommand={sendCommand}
            pumpCooldownUntilMs={pumpCooldownUntilMs}
            activePumpRuns={activePumpRuns}
            effectiveLidState={effectiveLidState}
            reservoirEstimates={reservoirEstimates}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onOpenDiagnostics={() => setDiagnosticsOpen(true)}
            isViewer={isViewer}
            pumpHoldToConfirm={pumpHoldToConfirm}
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
            activePumpRuns={activePumpRuns}
            effectiveLidState={effectiveLidState}
            isViewer={isViewer}
            pumpHoldToConfirm={pumpHoldToConfirm}
            pumpFlowRates={pumpFlowRates}
            onChangePumpFlowRates={setPumpFlowRates}
            reservoirConfig={reservoirConfig}
            onUpdateReservoirConfig={handleUpdateReservoirConfig}
            onAskAmyOptimize={() =>
              setQueuedAmyPrompt({
                id: Date.now(),
                text: 'Recommend optimal setpoints for my current plant and live conditions.',
              })
            }
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsTab
            isDemo={demoActive}
            isViewer={isViewer}
            readings={demoReadings}
            events={events}
            telemetry={telemetry}
            lastUpdatedMs={lastUpdatedMs}
            settings={settings}
            tempUnit={tempUnit}
            isDark={isDark}
            pumpFlowRates={pumpFlowRates}
            reservoirEstimates={reservoirEstimates}
            onMarkReservoirRefilled={handleMarkReservoirRefilled}
            onNavigateControls={() => setActiveTab('controls')}
          />
        )}
      </main>

      <NavBar activeTab={activeTab} onSelectTab={setActiveTab} />

      <HealthScannerTab
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        telemetry={telemetry}
        settings={settings}
        status={connectionStatus}
        lastUpdatedMs={lastUpdatedMs}
        readings={demoReadings}
        activeStage={activeStage}
        onAskAmyHealth={() => {
          setDiagnosticsOpen(false);
          setQueuedAmyPrompt({
            id: Date.now(),
            text: "Please check my plant's health using the latest data.",
          });
        }}
      />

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
        pumpHoldToConfirm={pumpHoldToConfirm}
        onChangePumpHoldToConfirm={setPumpHoldToConfirm}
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
        onOpenBuildGuide={() => setBuildGuideOpen(true)}
        onRestoredBackup={() => void pollServerState()}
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

      {buildGuideOpen && (
        <BuildGuideViewer onBack={() => setBuildGuideOpen(false)} />
      )}

      {/* Slide-over Amy Agronomist Drawer (opened exclusively via Ask Amy button) */}
      <AmyWidget
        open={amyOpen}
        onSetOpen={setAmyOpen}
        isDemo={demoActive}
        isViewer={isViewer}
        connectionStatus={connectionStatus}
        tempUnit={tempUnit}
        userFirstName={activeFirstName}
        plantName={plantName}
        onChangePlantName={setPlantName}
        activeStageName={activeStage?.name ?? null}
        telemetry={telemetry}
        settings={settings}
        messages={chatMessages}
        onChangeMessages={setChatMessages}
        suggestions={amySuggestions}
        maxPumpSeconds={settings.maxPumpSeconds}
        voiceSettings={voiceSettings}
        onApplyProposalNow={handleApplyProposalNow}
        onReviewInControls={handleReviewProposalInControls}
        onDismissProposal={handleDismissProposal}
        onRevertSuggestion={handleRevertSuggestion}
        queuedPrompt={queuedAmyPrompt}
        onConsumeQueuedPrompt={() => setQueuedAmyPrompt(null)}
      />

      {/* Toast confirmation */}
      {toastMsg && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 md:bottom-6 z-[80] px-4 py-2.5 rounded-md bg-[#2A4734] text-[#F6F4EF] dark:bg-[#7E9E87] dark:text-[#141614] font-medium text-xs shadow-lg"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
