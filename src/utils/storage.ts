import type {
  ChatMessage,
  StageProfile,
  TempUnit,
  ThemePreference,
  VoiceSettings,
} from '../types/greenhouse';

const KEYS = {
  legacyConn: 'gg_v2_conn',
  legacyMode: 'gg_v2_mode',
  legacyReadings: 'gg_v2_readings',
  legacyEvents: 'gg_v2_events',
  readAlertIds: 'gg_v3_read_alert_ids',
  plant: 'gg_v2_plant',
  chat: 'gg_v2_chat',
  theme: 'gg_v2_theme_pref',
  unit: 'gg_v2_unit',
  customStages: 'gg_v2_custom_stages',
  voice: 'gg_v2_voice',
  notifications: 'gg_v2_notifications',
  browserNotifications: 'gg_v3_browser_notifications',
  alertSound: 'gg_v3_alert_sound',
} as const;

const MAX_CHAT = 10;
const MAX_READ_ALERT_IDS = 150;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/**
 * Ensures any legacy per-device MQTT credentials or stale v2 caches are removed.
 */
export function purgeLegacyStorage(): void {
  const toRemove = [
    KEYS.legacyConn,
    KEYS.legacyMode,
    KEYS.legacyReadings,
    KEYS.legacyEvents,
  ];
  for (const k of toRemove) {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
    try {
      sessionStorage.removeItem(k);
    } catch {
      // ignore
    }
  }
}

export function loadReadAlertIds(): string[] {
  const list = readJson<unknown>(KEYS.readAlertIds, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .slice(-MAX_READ_ALERT_IDS);
}

export function saveReadAlertIds(ids: string[]): void {
  writeJson(KEYS.readAlertIds, ids.slice(-MAX_READ_ALERT_IDS));
}

export function loadPlantName(): string {
  try {
    return localStorage.getItem(KEYS.plant) ?? '';
  } catch {
    return '';
  }
}

export function savePlantName(plant: string): void {
  try {
    localStorage.setItem(KEYS.plant, plant);
  } catch {
    // ignore
  }
}

export function loadChatHistory(): ChatMessage[] {
  const list = readJson<ChatMessage[]>(KEYS.chat, []);
  if (!Array.isArray(list)) return [];
  return list.slice(-MAX_CHAT);
}

export function saveChatHistory(messages: ChatMessage[]): void {
  writeJson(KEYS.chat, messages.slice(-MAX_CHAT));
}

export function loadThemePreference(): ThemePreference {
  try {
    const val = localStorage.getItem(KEYS.theme);
    if (val === 'dark' || val === 'light' || val === 'system') return val;
    return 'dark';
  } catch {
    return 'dark';
  }
}

export function saveThemePreference(theme: ThemePreference): void {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // ignore
  }
}

export function loadTempUnit(): TempUnit {
  try {
    const val = localStorage.getItem(KEYS.unit);
    return val === 'F' ? 'F' : 'C';
  } catch {
    return 'C';
  }
}

export function saveTempUnit(unit: TempUnit): void {
  try {
    localStorage.setItem(KEYS.unit, unit);
  } catch {
    // ignore
  }
}

export function loadCustomStages(): StageProfile[] {
  const list = readJson<StageProfile[]>(KEYS.customStages, []);
  if (!Array.isArray(list)) return [];
  return list.slice(0, 4);
}

export function saveCustomStages(stages: StageProfile[]): void {
  writeJson(KEYS.customStages, stages.slice(0, 4));
}

export function loadVoiceSettings(): VoiceSettings {
  const defaultLang =
    typeof navigator !== 'undefined' && navigator.language
      ? navigator.language
      : 'en-US';
  const parsed = readJson<Partial<VoiceSettings>>(KEYS.voice, {});
  return {
    speakReplies:
      typeof parsed.speakReplies === 'boolean' ? parsed.speakReplies : true,
    voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
    rate:
      typeof parsed.rate === 'number' && parsed.rate >= 0.6 && parsed.rate <= 1.6
        ? parsed.rate
        : 1.0,
    lang:
      typeof parsed.lang === 'string' && parsed.lang.trim()
        ? parsed.lang
        : defaultLang,
  };
}

export function saveVoiceSettings(voice: VoiceSettings): void {
  writeJson(KEYS.voice, voice);
}

export function loadNotificationsEnabled(): boolean {
  try {
    const val = localStorage.getItem(KEYS.notifications);
    return val === 'false' ? false : true;
  } catch {
    return true;
  }
}

export function saveNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.notifications, String(enabled));
  } catch {
    // ignore
  }
}

export function loadBrowserNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(KEYS.browserNotifications) === 'true';
  } catch {
    return false;
  }
}

export function saveBrowserNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.browserNotifications, String(enabled));
  } catch {
    // ignore
  }
}

export function loadAlertSoundEnabled(): boolean {
  try {
    return localStorage.getItem(KEYS.alertSound) === 'true';
  } catch {
    return false;
  }
}

export function saveAlertSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.alertSound, String(enabled));
  } catch {
    // ignore
  }
}
