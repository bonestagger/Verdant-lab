import crypto from 'crypto';
import type {
  CommandInput,
  DeviceInfo,
  DeviceSyncReply,
  FaultCode,
  HistoryBackupSnapshot,
  HistoryPoint,
  MemberEntry,
  PersistedServerData,
  QueuedCommand,
  ServerEvent,
  ServerSettings,
  ServerStateResponse,
  ServerTelemetry,
  ValidatedDeviceSyncBody,
} from './types';

export const MAX_PUMP_SECONDS = 15;
export const DEVICE_ONLINE_TIMEOUT_MS = 15_000;
export const COMMAND_MAX_AGE_MS = 30_000;
export const ALERT_COOLDOWN_MS = 30 * 60_000;
export const PUMP_USER_COOLDOWN_MS = 2_000;
export const MAX_EVENTS = 100;
export const MAX_CLOUD_BACKUP_HISTORY = 1200;

export const VALID_FAULTS: ReadonlySet<FaultCode> = new Set<FaultCode>([
  'none',
  'soil_sensor',
  'dht_sensor',
  'no_effect',
  'water_limit',
  'crash_loop',
]);

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
  soilDryPct: 35,
  waterSeconds: 5,
  fertSeconds: 2,
  fertEveryHours: 168,
  tempOpenC: 30,
  tempCloseC: 27,
  humOpenPct: 80,
  humClosePct: 70,
  growMode: 1,
  growBright: 60,
  growOnBelowPct: 30,
  growStartHour: 6,
  growEndHour: 20,
  growColor: 0,
  maxPumpSeconds: MAX_PUMP_SECONDS,
};

interface MinuteAccumulator {
  minuteKey: number; // Math.floor(nowMs / 60000)
  hourKey: string;
  tempSum: number;
  tempCount: number;
  humSum: number;
  humCount: number;
  soilSum: number;
  lightSum: number;
  count: number;
}

export interface EngineState {
  deviceKeyHash: string | null;
  deviceKeyCreatedAt: number | null; // unix seconds
  lastSeenMs: number | null;
  wasEverOnline: boolean;
  offlineAlertActive: boolean;
  lastFault: FaultCode;
  soilFaultAlertActive: boolean;
  lastAlertCooldownMs: Record<string, number>;
  lastPumpCmdByUserMs: Record<string, number>;
  deviceInfo: DeviceInfo;
  telemetry: ServerTelemetry | null;
  settings: ServerSettings;
  settingsRev: number;
  commandQueue: QueuedCommand[];
  lastCmdSeq: number;
  events: ServerEvent[];
  eventCounter: number;
  members: Record<string, MemberEntry>;
  historyByHour: Record<string, HistoryPoint[]>;
  minuteAcc: MinuteAccumulator | null;
  sevenDayCache: { computedAtMs: number; points: HistoryPoint[] } | null;
  pumpRunsLog: Array<{ tsMs: number; kind: 'water' | 'fert' }>;
  lastCloudBackupAt: number | null; // unix seconds
}

export function hashDeviceKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function generateDeviceKey(): { rawKey: string; keyHash: string } {
  const rawKey = crypto.randomBytes(24).toString('base64url');
  return { rawKey, keyHash: hashDeviceKey(rawKey) };
}

export function verifyDeviceKey(
  rawKey: string | undefined,
  storedHash: string | null,
): boolean {
  if (!rawKey || !storedHash || typeof rawKey !== 'string') return false;
  const candidateHex = hashDeviceKey(rawKey);
  const a = Buffer.from(candidateHex, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isDeviceOnline(
  lastSeenMs: number | null,
  nowMs = Date.now(),
): boolean {
  return lastSeenMs !== null && nowMs - lastSeenMs <= DEVICE_ONLINE_TIMEOUT_MS;
}

export function getUtcHourKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const h = String(d.getUTCHours()).padStart(2, '0');
  return `${y}${m}${day}${h}`;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function truncateStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

export function createEngineState(
  persisted?: Partial<PersistedServerData>,
): EngineState {
  const mergedSettings: ServerSettings = {
    ...DEFAULT_SERVER_SETTINGS,
    ...(persisted?.settings ?? {}),
    maxPumpSeconds: MAX_PUMP_SECONDS,
  };

  return {
    deviceKeyHash: persisted?.deviceKeyHash ?? null,
    deviceKeyCreatedAt: persisted?.deviceKeyCreatedAt ?? null,
    lastSeenMs: null,
    wasEverOnline: false,
    offlineAlertActive: false,
    lastFault: 'none',
    soilFaultAlertActive: false,
    lastAlertCooldownMs: {},
    lastPumpCmdByUserMs: {},
    deviceInfo: {
      id: '',
      ip: '',
      fw: '',
      rssi: null,
      uptime: null,
    },
    telemetry: null,
    settings: mergedSettings,
    settingsRev:
      typeof persisted?.settingsRev === 'number' && persisted.settingsRev >= 0
        ? Math.floor(persisted.settingsRev)
        : 0,
    commandQueue: [],
    lastCmdSeq: 0,
    events: Array.isArray(persisted?.events)
      ? persisted.events.slice(0, MAX_EVENTS)
      : [],
    eventCounter: Array.isArray(persisted?.events) ? persisted.events.length : 0,
    members:
      persisted?.members && typeof persisted.members === 'object'
        ? { ...persisted.members }
        : {},
    historyByHour:
      persisted?.historyByHour && typeof persisted.historyByHour === 'object'
        ? { ...persisted.historyByHour }
        : {},
    minuteAcc: null,
    sevenDayCache: null,
    pumpRunsLog: [],
    lastCloudBackupAt: null,
  };
}

export function exportPersistedData(state: EngineState): PersistedServerData {
  // Flush any in-progress minute bucket snapshot safely without mutating state
  pruneOldHistoryHours(state, Date.now());
  return {
    deviceKeyHash: state.deviceKeyHash,
    deviceKeyCreatedAt: state.deviceKeyCreatedAt,
    settingsRev: state.settingsRev,
    settings: { ...state.settings },
    members: { ...state.members },
    events: state.events.slice(0, MAX_EVENTS),
    historyByHour: state.historyByHour,
  };
}

export function pushServerEvent(
  state: EngineState,
  level: 'info' | 'alert',
  text: string,
  nowMs = Date.now(),
): ServerEvent {
  state.eventCounter += 1;
  const item: ServerEvent = {
    id: `e-${nowMs}-${state.eventCounter}`,
    t: Math.floor(nowMs / 1000),
    level,
    text: text.trim().slice(0, 140),
  };
  state.events = [item, ...state.events].slice(0, MAX_EVENTS);
  return item;
}

export function validateDeviceSyncBody(
  raw: unknown,
): { ok: true; data: ValidatedDeviceSyncBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Body must be a JSON object' };
  }
  const obj = raw as Record<string, unknown>;

  if (
    obj.temp !== null &&
    (!isFiniteNum(obj.temp) || obj.temp < -40 || obj.temp > 85)
  ) {
    return { ok: false, error: 'Invalid temp value' };
  }
  if (
    obj.hum !== null &&
    (!isFiniteNum(obj.hum) || obj.hum < 0 || obj.hum > 100)
  ) {
    return { ok: false, error: 'Invalid hum value' };
  }
  if (!isFiniteNum(obj.soil) || obj.soil < 0 || obj.soil > 100) {
    return { ok: false, error: 'Invalid soil value' };
  }
  const soilRaw =
    obj.soilRaw === undefined
      ? 0
      : isFiniteNum(obj.soilRaw) && obj.soilRaw >= 0 && obj.soilRaw <= 4095
        ? Math.round(obj.soilRaw)
        : null;
  if (soilRaw === null) {
    return { ok: false, error: 'Invalid soilRaw value' };
  }
  if (typeof obj.soilOk !== 'boolean') {
    return { ok: false, error: 'Invalid soilOk value' };
  }
  if (!isFiniteNum(obj.light) || obj.light < 0 || obj.light > 100) {
    return { ok: false, error: 'Invalid light value' };
  }

  let vpd: number | null = null;
  if (obj.vpd !== undefined && obj.vpd !== null) {
    if (!isFiniteNum(obj.vpd) || obj.vpd < 0 || obj.vpd > 15) {
      return { ok: false, error: 'Invalid vpd value' };
    }
    vpd = Number(obj.vpd.toFixed(2));
  }

  let waterTank = true;
  if (obj.waterTank !== undefined) {
    if (typeof obj.waterTank !== 'boolean') {
      return { ok: false, error: 'Invalid waterTank value' };
    }
    waterTank = obj.waterTank;
  }

  let fertTank = true;
  if (obj.fertTank !== undefined) {
    if (typeof obj.fertTank !== 'boolean') {
      return { ok: false, error: 'Invalid fertTank value' };
    }
    fertTank = obj.fertTank;
  }

  const calDry =
    obj.calDry === undefined
      ? 3200
      : isFiniteNum(obj.calDry) &&
          Number.isInteger(obj.calDry) &&
          obj.calDry >= 0 &&
          obj.calDry <= 4095
        ? obj.calDry
        : null;
  if (calDry === null) {
    return { ok: false, error: 'Invalid calDry value' };
  }

  const calWet =
    obj.calWet === undefined
      ? 1400
      : isFiniteNum(obj.calWet) &&
          Number.isInteger(obj.calWet) &&
          obj.calWet >= 0 &&
          obj.calWet <= 4095
        ? obj.calWet
        : null;
  if (calWet === null) {
    return { ok: false, error: 'Invalid calWet value' };
  }

  let fault: FaultCode = 'none';
  if (obj.fault !== undefined) {
    if (
      typeof obj.fault !== 'string' ||
      !VALID_FAULTS.has(obj.fault as FaultCode)
    ) {
      return { ok: false, error: 'Invalid fault value' };
    }
    fault = obj.fault as FaultCode;
  }

  if (obj.lid !== 'open' && obj.lid !== 'closed') {
    return { ok: false, error: 'Invalid lid value' };
  }
  if (typeof obj.water !== 'boolean' || typeof obj.fert !== 'boolean') {
    return { ok: false, error: 'Invalid pump flags' };
  }
  let grow = false;
  if (obj.grow !== undefined) {
    if (typeof obj.grow !== 'boolean') {
      return { ok: false, error: 'Invalid grow value' };
    }
    grow = obj.grow;
  }
  if (obj.mode !== 'auto' && obj.mode !== 'manual') {
    return { ok: false, error: 'Invalid mode value' };
  }
  if (!isFiniteNum(obj.rssi) || obj.rssi < -120 || obj.rssi > 0) {
    return { ok: false, error: 'Invalid rssi value' };
  }
  if (!isFiniteNum(obj.uptime) || obj.uptime < 0 || obj.uptime > 1e10) {
    return { ok: false, error: 'Invalid uptime value' };
  }

  const cmdAck =
    obj.cmdAck === undefined
      ? 0
      : isFiniteNum(obj.cmdAck) && obj.cmdAck >= 0
        ? Math.floor(obj.cmdAck)
        : null;
  if (cmdAck === null) {
    return { ok: false, error: 'Invalid cmdAck value' };
  }

  const settingsRev =
    obj.settingsRev === undefined
      ? 0
      : isFiniteNum(obj.settingsRev) && obj.settingsRev >= 0
        ? Math.floor(obj.settingsRev)
        : null;
  if (settingsRev === null) {
    return { ok: false, error: 'Invalid settingsRev value' };
  }

  const events: string[] = [];
  if (obj.events !== undefined) {
    if (!Array.isArray(obj.events)) {
      return { ok: false, error: 'Invalid events array' };
    }
    for (const item of obj.events.slice(0, 8)) {
      if (typeof item === 'string' && item.trim()) {
        events.push(item.trim().slice(0, 120));
      }
    }
  }

  let settingsPatch: Partial<Omit<ServerSettings, 'maxPumpSeconds'>> | undefined;
  if (
    obj.settings &&
    typeof obj.settings === 'object' &&
    !Array.isArray(obj.settings)
  ) {
    const s = obj.settings as Record<string, unknown>;
    settingsPatch = {};
    if (isFiniteNum(s.soilDryPct)) settingsPatch.soilDryPct = s.soilDryPct;
    if (isFiniteNum(s.waterSeconds)) settingsPatch.waterSeconds = s.waterSeconds;
    if (isFiniteNum(s.fertSeconds)) settingsPatch.fertSeconds = s.fertSeconds;
    if (isFiniteNum(s.fertEveryHours))
      settingsPatch.fertEveryHours = s.fertEveryHours;
    if (isFiniteNum(s.tempOpenC)) settingsPatch.tempOpenC = s.tempOpenC;
    if (isFiniteNum(s.tempCloseC)) settingsPatch.tempCloseC = s.tempCloseC;
    if (isFiniteNum(s.humOpenPct)) settingsPatch.humOpenPct = s.humOpenPct;
    if (isFiniteNum(s.humClosePct)) settingsPatch.humClosePct = s.humClosePct;
    if (isFiniteNum(s.growMode)) settingsPatch.growMode = s.growMode;
    if (isFiniteNum(s.growBright)) settingsPatch.growBright = s.growBright;
    if (isFiniteNum(s.growOnBelowPct))
      settingsPatch.growOnBelowPct = s.growOnBelowPct;
    if (isFiniteNum(s.growStartHour))
      settingsPatch.growStartHour = s.growStartHour;
    if (isFiniteNum(s.growEndHour)) settingsPatch.growEndHour = s.growEndHour;
    if (isFiniteNum(s.growColor)) settingsPatch.growColor = s.growColor;
  }

  return {
    ok: true,
    data: {
      id: truncateStr(obj.id, 32) || 'ESP32-GG',
      fw: truncateStr(obj.fw, 16) || '3.3.3',
      ip: truncateStr(obj.ip, 45),
      rssi: Math.round(obj.rssi),
      uptime: Math.floor(obj.uptime),
      temp: obj.temp === null ? null : Number((obj.temp as number).toFixed(1)),
      hum: obj.hum === null ? null : Number((obj.hum as number).toFixed(1)),
      soil: Math.round(obj.soil),
      soilRaw,
      soilOk: obj.soilOk,
      light: Math.round(obj.light),
      vpd,
      waterTank,
      fertTank,
      calDry,
      calWet,
      fault,
      lid: obj.lid,
      water: obj.water,
      fert: obj.fert,
      grow,
      mode: obj.mode,
      cmdAck,
      settingsRev,
      settings: settingsPatch,
      events,
    },
  };
}

export function validateCommandInput(
  raw: unknown,
  maxPumpSeconds = MAX_PUMP_SECONDS,
): { ok: true; data: CommandInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Command body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const cmd = obj.cmd;

  if (cmd === 'water' || cmd === 'fert') {
    const secs = obj.seconds;
    if (
      typeof secs !== 'number' ||
      !Number.isInteger(secs) ||
      secs < 1 ||
      secs > maxPumpSeconds
    ) {
      return {
        ok: false,
        error: `seconds must be a whole number between 1 and ${maxPumpSeconds}.`,
      };
    }
    return { ok: true, data: { cmd, seconds: secs } };
  }

  if (cmd === 'lid') {
    if (obj.state !== 'open' && obj.state !== 'close') {
      return { ok: false, error: 'state must be "open" or "close".' };
    }
    return { ok: true, data: { cmd: 'lid', state: obj.state } };
  }

  if (cmd === 'mode') {
    if (obj.value !== 'auto' && obj.value !== 'manual') {
      return { ok: false, error: 'value must be "auto" or "manual".' };
    }
    return { ok: true, data: { cmd: 'mode', value: obj.value } };
  }

  if (cmd === 'stop') {
    return { ok: true, data: { cmd: 'stop' } };
  }

  if (cmd === 'calibrate') {
    const keys = Object.keys(obj);
    if (
      keys.length !== 2 ||
      (obj.target !== 'soilDry' && obj.target !== 'soilWet')
    ) {
      return { ok: false, error: 'target must be "soilDry" or "soilWet".' };
    }
    return { ok: true, data: { cmd: 'calibrate', target: obj.target } };
  }

  if (cmd === 'clearFault') {
    const keys = Object.keys(obj);
    if (keys.length !== 1) {
      return { ok: false, error: 'clearFault takes no other fields.' };
    }
    return { ok: true, data: { cmd: 'clearFault' } };
  }

  return { ok: false, error: 'Unknown command.' };
}

const ALLOWED_SETTING_KEYS = new Set([
  'soilDryPct',
  'waterSeconds',
  'fertSeconds',
  'fertEveryHours',
  'tempOpenC',
  'tempCloseC',
  'humOpenPct',
  'humClosePct',
  'growMode',
  'growBright',
  'growOnBelowPct',
  'growStartHour',
  'growEndHour',
  'growColor',
]);

export function validateSettingsPatch(
  raw: unknown,
  current: ServerSettings,
):
  | { ok: true; merged: ServerSettings; changedKeys: string[] }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Settings body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0) {
    return { ok: false, error: 'No settings keys provided.' };
  }

  const maxPump = current.maxPumpSeconds || MAX_PUMP_SECONDS;
  const next: ServerSettings = { ...current };
  const changedKeys: string[] = [];

  for (const key of keys) {
    if (!ALLOWED_SETTING_KEYS.has(key)) {
      return { ok: false, error: `Unknown setting "${key}".` };
    }
    const val = obj[key];
    if (!isFiniteNum(val)) {
      return { ok: false, error: `Setting "${key}" must be a valid number.` };
    }

    switch (key) {
      case 'soilDryPct':
        if (val < 5 || val > 90) {
          return { ok: false, error: 'soilDryPct must be between 5 and 90.' };
        }
        next.soilDryPct = Math.round(val);
        break;
      case 'waterSeconds':
        if (val < 1 || val > maxPump) {
          return {
            ok: false,
            error: `waterSeconds must be between 1 and ${maxPump}.`,
          };
        }
        next.waterSeconds = Math.round(val);
        break;
      case 'fertSeconds':
        if (val < 1 || val > maxPump) {
          return {
            ok: false,
            error: `fertSeconds must be between 1 and ${maxPump}.`,
          };
        }
        next.fertSeconds = Math.round(val);
        break;
      case 'fertEveryHours':
        if (val < 24 || val > 1440) {
          return {
            ok: false,
            error: 'fertEveryHours must be between 24 and 1440 (1 to 60 days).',
          };
        }
        next.fertEveryHours = Math.round(val);
        break;
      case 'tempOpenC':
        if (val < 15 || val > 45) {
          return { ok: false, error: 'tempOpenC must be between 15 and 45 °C.' };
        }
        next.tempOpenC = Number(val.toFixed(1));
        break;
      case 'tempCloseC':
        if (val < 10 || val > 44) {
          return {
            ok: false,
            error: 'tempCloseC must be between 10 and 44 °C.',
          };
        }
        next.tempCloseC = Number(val.toFixed(1));
        break;
      case 'humOpenPct':
        if (val < 30 || val > 100) {
          return {
            ok: false,
            error: 'humOpenPct must be between 30 and 100%.',
          };
        }
        next.humOpenPct = Math.round(val);
        break;
      case 'humClosePct':
        if (val < 20 || val > 99) {
          return {
            ok: false,
            error: 'humClosePct must be between 20 and 99%.',
          };
        }
        next.humClosePct = Math.round(val);
        break;
      case 'growMode':
        if (!Number.isInteger(val) || val < 0 || val > 2) {
          return {
            ok: false,
            error: 'growMode must be an integer between 0 and 2.',
          };
        }
        next.growMode = val;
        break;
      case 'growBright':
        if (!Number.isInteger(val) || val < 5 || val > 100) {
          return {
            ok: false,
            error: 'growBright must be an integer between 5 and 100.',
          };
        }
        next.growBright = val;
        break;
      case 'growOnBelowPct':
        if (!Number.isInteger(val) || val < 5 || val > 80) {
          return {
            ok: false,
            error: 'growOnBelowPct must be an integer between 5 and 80.',
          };
        }
        next.growOnBelowPct = val;
        break;
      case 'growStartHour':
        if (!Number.isInteger(val) || val < 0 || val > 23) {
          return {
            ok: false,
            error: 'growStartHour must be an integer between 0 and 23.',
          };
        }
        next.growStartHour = val;
        break;
      case 'growEndHour':
        if (!Number.isInteger(val) || val < 0 || val > 23) {
          return {
            ok: false,
            error: 'growEndHour must be an integer between 0 and 23.',
          };
        }
        next.growEndHour = val;
        break;
      case 'growColor':
        if (!Number.isInteger(val) || val < 0 || val > 2) {
          return {
            ok: false,
            error: 'growColor must be an integer between 0 and 2.',
          };
        }
        next.growColor = val;
        break;
    }

    if (next[key as keyof ServerSettings] !== current[key as keyof ServerSettings]) {
      changedKeys.push(key);
    }
  }

  if (next.tempCloseC > next.tempOpenC - 1) {
    return {
      ok: false,
      error:
        'Close lid temperature must be at least 1 °C lower than Open lid temperature.',
    };
  }
  if (next.humClosePct > next.humOpenPct - 5) {
    return {
      ok: false,
      error:
        'Close lid humidity must be at least 5 points lower than Open lid humidity.',
    };
  }

  return { ok: true, merged: next, changedKeys };
}

function clampDeviceSettings(
  patch: Partial<Omit<ServerSettings, 'maxPumpSeconds'>>,
  current: ServerSettings,
): ServerSettings {
  const maxPump = current.maxPumpSeconds || MAX_PUMP_SECONDS;
  const next: ServerSettings = {
    soilDryPct:
      patch.soilDryPct !== undefined
        ? Math.round(clamp(patch.soilDryPct, 5, 90))
        : current.soilDryPct,
    waterSeconds:
      patch.waterSeconds !== undefined
        ? Math.round(clamp(patch.waterSeconds, 1, maxPump))
        : current.waterSeconds,
    fertSeconds:
      patch.fertSeconds !== undefined
        ? Math.round(clamp(patch.fertSeconds, 1, maxPump))
        : current.fertSeconds,
    fertEveryHours:
      patch.fertEveryHours !== undefined
        ? Math.round(clamp(patch.fertEveryHours, 24, 1440))
        : current.fertEveryHours,
    tempOpenC:
      patch.tempOpenC !== undefined
        ? Number(clamp(patch.tempOpenC, 15, 45).toFixed(1))
        : current.tempOpenC,
    tempCloseC:
      patch.tempCloseC !== undefined
        ? Number(clamp(patch.tempCloseC, 10, 44).toFixed(1))
        : current.tempCloseC,
    humOpenPct:
      patch.humOpenPct !== undefined
        ? Math.round(clamp(patch.humOpenPct, 30, 100))
        : current.humOpenPct,
    humClosePct:
      patch.humClosePct !== undefined
        ? Math.round(clamp(patch.humClosePct, 20, 99))
        : current.humClosePct,
    growMode:
      patch.growMode !== undefined
        ? Math.round(clamp(patch.growMode, 0, 2))
        : current.growMode,
    growBright:
      patch.growBright !== undefined
        ? Math.round(clamp(patch.growBright, 5, 100))
        : current.growBright,
    growOnBelowPct:
      patch.growOnBelowPct !== undefined
        ? Math.round(clamp(patch.growOnBelowPct, 5, 80))
        : current.growOnBelowPct,
    growStartHour:
      patch.growStartHour !== undefined
        ? Math.round(clamp(patch.growStartHour, 0, 23))
        : current.growStartHour,
    growEndHour:
      patch.growEndHour !== undefined
        ? Math.round(clamp(patch.growEndHour, 0, 23))
        : current.growEndHour,
    growColor:
      patch.growColor !== undefined
        ? Math.round(clamp(patch.growColor, 0, 2))
        : current.growColor,
    maxPumpSeconds: maxPump,
  };
  if (next.tempCloseC >= next.tempOpenC) next.tempCloseC = next.tempOpenC - 1;
  if (next.humClosePct >= next.humOpenPct) next.humClosePct = next.humOpenPct - 5;
  return next;
}

function flushMinuteBucket(state: EngineState): boolean {
  const acc = state.minuteAcc;
  if (!acc || acc.count === 0) return false;
  const point: HistoryPoint = {
    t: acc.minuteKey * 60,
    temp:
      acc.tempCount > 0
        ? Number((acc.tempSum / acc.tempCount).toFixed(1))
        : null,
    hum:
      acc.humCount > 0 ? Number((acc.humSum / acc.humCount).toFixed(1)) : null,
    soil: Math.round(acc.soilSum / acc.count),
    light: Math.round(acc.lightSum / acc.count),
  };
  const arr = state.historyByHour[acc.hourKey] ?? [];
  const existingIdx = arr.findIndex((p) => p.t === point.t);
  if (existingIdx >= 0) {
    arr[existingIdx] = point;
  } else {
    arr.push(point);
    arr.sort((a, b) => a.t - b.t);
  }
  state.historyByHour[acc.hourKey] = arr;
  state.sevenDayCache = null;
  state.minuteAcc = null;
  return true;
}

export function flushPendingMinuteForShutdown(state: EngineState): void {
  flushMinuteBucket(state);
}

function recordTelemetryIntoHistory(
  state: EngineState,
  tel: ServerTelemetry,
  nowMs: number,
): boolean {
  const minuteKey = Math.floor(nowMs / 60_000);
  const hourKey = getUtcHourKey(minuteKey * 60_000);
  let flushed = false;

  if (state.minuteAcc && state.minuteAcc.minuteKey !== minuteKey) {
    flushed = flushMinuteBucket(state);
  }

  if (!state.minuteAcc) {
    state.minuteAcc = {
      minuteKey,
      hourKey,
      tempSum: 0,
      tempCount: 0,
      humSum: 0,
      humCount: 0,
      soilSum: 0,
      lightSum: 0,
      count: 0,
    };
  }

  if (tel.temp !== null) {
    state.minuteAcc.tempSum += tel.temp;
    state.minuteAcc.tempCount += 1;
  }
  if (tel.hum !== null) {
    state.minuteAcc.humSum += tel.hum;
    state.minuteAcc.humCount += 1;
  }
  state.minuteAcc.soilSum += tel.soil;
  state.minuteAcc.lightSum += tel.light;
  state.minuteAcc.count += 1;

  if (flushed) {
    pruneOldHistoryHours(state, nowMs);
  }
  return flushed;
}

export function pruneOldHistoryHours(
  state: EngineState,
  nowMs = Date.now(),
): void {
  const cutoffMs = nowMs - 8 * 24 * 3600_000;
  const cutoffKey = getUtcHourKey(cutoffMs);
  for (const key of Object.keys(state.historyByHour)) {
    if (key < cutoffKey) {
      delete state.historyByHour[key];
    }
  }
}

function maybeEmitCooldownAlert(
  state: EngineState,
  alertKey: string,
  condition: boolean,
  message: string,
  nowMs: number,
): boolean {
  if (!condition) return false;
  const lastMs = state.lastAlertCooldownMs[alertKey] ?? 0;
  if (nowMs - lastMs >= ALERT_COOLDOWN_MS) {
    state.lastAlertCooldownMs[alertKey] = nowMs;
    pushServerEvent(state, 'alert', message, nowMs);
    return true;
  }
  return false;
}

export function checkOfflineTransition(
  state: EngineState,
  nowMs = Date.now(),
): boolean {
  if (!state.wasEverOnline) return false;
  const online = isDeviceOnline(state.lastSeenMs, nowMs);
  if (!online && !state.offlineAlertActive) {
    state.offlineAlertActive = true;
    pushServerEvent(
      state,
      'alert',
      'ALERT: Device went offline (no sync for 15 s)',
      nowMs,
    );
    return true;
  }
  return false;
}

/**
 * Exact Section 9.3 sync protocol step-by-step.
 */
export function handleDeviceSync(
  state: EngineState,
  body: ValidatedDeviceSyncBody,
  nowMs = Date.now(),
): {
  reply: DeviceSyncReply;
  settingsChanged: boolean;
  eventsChanged: boolean;
  historyFlushed: boolean;
  faultTransition: { prev: FaultCode; next: FaultCode } | null;
} {
  let settingsChanged = false;
  let eventsChanged = false;

  // Check if device is coming back online after an outage
  if (state.offlineAlertActive) {
    state.offlineAlertActive = false;
    pushServerEvent(state, 'info', 'Device is back online', nowMs);
    eventsChanged = true;
  }

  const prevFault = state.lastFault;
  const faultTransition =
    prevFault !== body.fault ? { prev: prevFault, next: body.fault } : null;
  state.lastFault = body.fault;

  const prevWater = state.telemetry?.water ?? false;
  const prevFert = state.telemetry?.fert ?? false;

  // Step 3: Update in-memory telemetry & device info + lastSeen
  state.lastSeenMs = nowMs;
  state.wasEverOnline = true;
  state.deviceInfo = {
    id: body.id,
    ip: body.ip,
    fw: body.fw,
    rssi: body.rssi,
    uptime: body.uptime,
  };
  state.telemetry = {
    temp: body.temp,
    hum: body.hum,
    soil: body.soil,
    soilRaw: body.soilRaw,
    soilOk: body.soilOk,
    light: body.light,
    vpd: body.vpd,
    waterTank: body.waterTank,
    fertTank: body.fertTank,
    calDry: body.calDry,
    calWet: body.calWet,
    fault: body.fault,
    lid: body.lid,
    water: body.water,
    fert: body.fert,
    grow: body.grow,
    mode: body.mode,
  };

  if (body.water && !prevWater) {
    state.pumpRunsLog.push({ tsMs: nowMs, kind: 'water' });
  }
  if (body.fert && !prevFert) {
    state.pumpRunsLog.push({ tsMs: nowMs, kind: 'fert' });
  }
  const sixHoursAgo = nowMs - 6 * 3600_000;
  if (state.pumpRunsLog.length > 0) {
    state.pumpRunsLog = state.pumpRunsLog.filter((r) => r.tsMs >= sixHoursAgo);
  }

  // Record into minute-averaged history
  const historyFlushed = recordTelemetryIntoHistory(state, state.telemetry, nowMs);

  // Step 4: Remove acknowledged commands (seq <= cmdAck) and drop commands older than 30s
  state.commandQueue = state.commandQueue.filter(
    (c) => c.seq > body.cmdAck && nowMs - c.queuedAtMs <= COMMAND_MAX_AGE_MS,
  );

  const replyCommands = state.commandQueue.map((c) => {
    const ageMs = Math.max(0, nowMs - c.queuedAtMs);
    const { queuedAtMs: _q, ...rest } = c;
    return { ...rest, ageMs };
  });

  // Step 5: Settings synchronization
  let replySettings: Omit<ServerSettings, 'maxPumpSeconds'> | undefined;
  let replySettingsRev: number | undefined;

  if (state.settingsRev > body.settingsRev) {
    const { maxPumpSeconds: _max, ...valuesOnly } = state.settings;
    replySettings = valuesOnly;
    replySettingsRev = state.settingsRev;
  } else if (body.settings) {
    const adopted = clampDeviceSettings(body.settings, state.settings);
    const changed =
      body.settingsRev !== state.settingsRev ||
      JSON.stringify(adopted) !== JSON.stringify(state.settings);
    if (changed) {
      state.settings = adopted;
      state.settingsRev = body.settingsRev;
      settingsChanged = true;
    }
  }

  // Step 6: Device events
  for (const text of body.events) {
    const level: 'info' | 'alert' = text.startsWith('ALERT') ? 'alert' : 'info';
    pushServerEvent(state, level, text, nowMs);
    eventsChanged = true;
  }

  // Step 7: Server-side alert rules (Section 9.4)
  if (!body.soilOk && !state.soilFaultAlertActive) {
    state.soilFaultAlertActive = true;
    pushServerEvent(
      state,
      'alert',
      'ALERT: Soil moisture sensor looks unplugged (check GPIO 34)',
      nowMs,
    );
    eventsChanged = true;
  } else if (body.soilOk && state.soilFaultAlertActive) {
    state.soilFaultAlertActive = false;
  }

  if (
    maybeEmitCooldownAlert(
      state,
      'soilDry',
      body.soilOk && body.soil < state.settings.soilDryPct,
      `ALERT: Soil moisture dropped to ${body.soil}% (below ${state.settings.soilDryPct}%)`,
      nowMs,
    )
  ) {
    eventsChanged = true;
  }

  if (
    maybeEmitCooldownAlert(
      state,
      'highTemp',
      body.temp !== null && body.temp > 35,
      `ALERT: Air temperature high (${body.temp?.toFixed(1)} °C > 35 °C)`,
      nowMs,
    )
  ) {
    eventsChanged = true;
  }

  if (
    maybeEmitCooldownAlert(
      state,
      'highHum',
      body.hum !== null && body.hum > 90,
      `ALERT: Humidity high (${Math.round(body.hum ?? 0)}% > 90%)`,
      nowMs,
    )
  ) {
    eventsChanged = true;
  }

  const reply: DeviceSyncReply = {
    ok: true,
    serverTime: Math.floor(nowMs / 1000),
    commands: replyCommands,
    ...(replySettings !== undefined
      ? { settings: replySettings, settingsRev: replySettingsRev }
      : {}),
  };

  return {
    reply,
    settingsChanged,
    eventsChanged,
    historyFlushed,
    faultTransition,
  };
}

export function enqueueCommand(
  state: EngineState,
  rawCmd: unknown,
  actorFirstName: string,
  actorEmail: string,
  nowMs = Date.now(),
):
  | { ok: true; command: QueuedCommand }
  | { ok: false; status: 400 | 409 | 429; error: string } {
  const validated = validateCommandInput(rawCmd, state.settings.maxPumpSeconds);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  if (!isDeviceOnline(state.lastSeenMs, nowMs)) {
    return { ok: false, status: 409, error: 'device_offline' };
  }

  const cmd = validated.data;
  if (cmd.cmd === 'water' || cmd.cmd === 'fert') {
    const lastPump = state.lastPumpCmdByUserMs[actorEmail] ?? 0;
    if (nowMs - lastPump < PUMP_USER_COOLDOWN_MS) {
      return {
        ok: false,
        status: 429,
        error: 'Please wait 2 seconds between pump commands.',
      };
    }
    state.lastPumpCmdByUserMs[actorEmail] = nowMs;
  }

  if (cmd.cmd === 'stop') {
    // Remove any undelivered water or fertiliser commands
    state.commandQueue = state.commandQueue.filter(
      (c) => c.cmd !== 'water' && c.cmd !== 'fert',
    );
  }

  const seq = Math.max(state.lastCmdSeq + 1, nowMs);
  state.lastCmdSeq = seq;
  const queued: QueuedCommand = { ...cmd, seq, queuedAtMs: nowMs };
  state.commandQueue.push(queued);

  const label =
    cmd.cmd === 'water'
      ? `Water ${cmd.seconds} s`
      : cmd.cmd === 'fert'
        ? `Fertiliser ${cmd.seconds} s`
        : cmd.cmd === 'lid'
          ? `Lid ${cmd.state}`
          : cmd.cmd === 'mode'
            ? `Mode ${cmd.value.toUpperCase()}`
            : cmd.cmd === 'calibrate'
              ? `Soil ${cmd.target === 'soilDry' ? 'DRY' : 'WET'} calibration`
              : cmd.cmd === 'clearFault'
                ? 'Clear safety lockout'
                : 'STOP PUMPS';

  pushServerEvent(
    state,
    'info',
    `${label} sent by ${actorFirstName || 'member'}`,
    nowMs,
  );

  return { ok: true, command: queued };
}

export function applyClientSettingsUpdate(
  state: EngineState,
  rawPatch: unknown,
  actorFirstName: string,
  nowMs = Date.now(),
):
  | { ok: true; settings: ServerSettings; rev: number }
  | { ok: false; status: 400; error: string } {
  const validated = validateSettingsPatch(rawPatch, state.settings);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  state.settings = validated.merged;
  state.settingsRev += 1;
  pushServerEvent(
    state,
    'info',
    `Settings updated (v${state.settingsRev}) by ${actorFirstName || 'member'}`,
    nowMs,
  );
  return {
    ok: true,
    settings: { ...state.settings },
    rev: state.settingsRev,
  };
}

export function buildStateResponse(
  state: EngineState,
  nowMs = Date.now(),
): ServerStateResponse {
  checkOfflineTransition(state, nowMs);
  // Drop expired queued commands before counting pending
  state.commandQueue = state.commandQueue.filter(
    (c) => nowMs - c.queuedAtMs <= COMMAND_MAX_AGE_MS,
  );
  const online = isDeviceOnline(state.lastSeenMs, nowMs);

  return {
    serverTime: Math.floor(nowMs / 1000),
    device: {
      online,
      lastSeen: state.lastSeenMs ? Math.floor(state.lastSeenMs / 1000) : null,
      id: state.deviceInfo.id,
      ip: state.deviceInfo.ip,
      fw: state.deviceInfo.fw,
      rssi: state.deviceInfo.rssi,
      uptime: state.deviceInfo.uptime,
    },
    telemetry: state.telemetry ? { ...state.telemetry } : null,
    settings: {
      ...state.settings,
      rev: state.settingsRev,
    },
    events: state.events.slice(0, MAX_EVENTS),
    pending: state.commandQueue.length,
  };
}

export function queryHistory(
  state: EngineState,
  range: '1h' | '24h' | '7d',
  nowMs = Date.now(),
): HistoryPoint[] {
  if (
    range === '7d' &&
    state.sevenDayCache &&
    nowMs - state.sevenDayCache.computedAtMs < 60_000
  ) {
    return state.sevenDayCache.points;
  }

  const windowSec =
    range === '1h' ? 3600 : range === '24h' ? 24 * 3600 : 7 * 24 * 3600;
  const cutoffSec = Math.floor(nowMs / 1000) - windowSec;

  const collected: HistoryPoint[] = [];
  for (const pts of Object.values(state.historyByHour)) {
    for (const p of pts) {
      if (p.t >= cutoffSec) {
        collected.push(p);
      }
    }
  }

  // Include current in-progress minute bucket for live responsiveness
  if (state.minuteAcc && state.minuteAcc.count > 0) {
    const curT = state.minuteAcc.minuteKey * 60;
    if (curT >= cutoffSec) {
      collected.push({
        t: curT,
        temp:
          state.minuteAcc.tempCount > 0
            ? Number(
                (state.minuteAcc.tempSum / state.minuteAcc.tempCount).toFixed(1),
              )
            : null,
        hum:
          state.minuteAcc.humCount > 0
            ? Number(
                (state.minuteAcc.humSum / state.minuteAcc.humCount).toFixed(1),
              )
            : null,
        soil: Math.round(state.minuteAcc.soilSum / state.minuteAcc.count),
        light: Math.round(state.minuteAcc.lightSum / state.minuteAcc.count),
      });
    }
  }

  collected.sort((a, b) => a.t - b.t);

  if (range !== '7d') {
    return collected;
  }

  // 7d: compute 10-minute averages on the server and cache for 60s
  const buckets = new Map<
    number,
    {
      tempSum: number;
      tempCount: number;
      humSum: number;
      humCount: number;
      soilSum: number;
      lightSum: number;
      count: number;
    }
  >();

  for (const p of collected) {
    const key = Math.floor(p.t / 600) * 600;
    const b = buckets.get(key) ?? {
      tempSum: 0,
      tempCount: 0,
      humSum: 0,
      humCount: 0,
      soilSum: 0,
      lightSum: 0,
      count: 0,
    };
    if (p.temp !== null) {
      b.tempSum += p.temp;
      b.tempCount += 1;
    }
    if (p.hum !== null) {
      b.humSum += p.hum;
      b.humCount += 1;
    }
    b.soilSum += p.soil;
    b.lightSum += p.light;
    b.count += 1;
    buckets.set(key, b);
  }

  const averaged: HistoryPoint[] = [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, b]) => ({
      t,
      temp:
        b.tempCount > 0 ? Number((b.tempSum / b.tempCount).toFixed(1)) : null,
      hum: b.humCount > 0 ? Number((b.humSum / b.humCount).toFixed(1)) : null,
      soil: Math.round(b.soilSum / b.count),
      light: Math.round(b.lightSum / b.count),
    }));

  state.sevenDayCache = { computedAtMs: nowMs, points: averaged };
  return averaged;
}

export function computeSixHourServerSummary(
  state: EngineState,
  nowMs = Date.now(),
): {
  count: number;
  tempMin: number | null;
  tempMax: number | null;
  tempAvg: number | null;
  humMin: number | null;
  humMax: number | null;
  humAvg: number | null;
  soilMin: number | null;
  soilMax: number | null;
  soilAvg: number | null;
  lightMin: number | null;
  lightMax: number | null;
  lightAvg: number | null;
  waterRuns: number;
  fertRuns: number;
} {
  const pts24 = queryHistory(state, '24h', nowMs);
  const cutoffSec = Math.floor((nowMs - 6 * 3600_000) / 1000);
  const recent = pts24.filter((p) => p.t >= cutoffSec);

  const stat = (vals: number[], decimals: number) => {
    if (vals.length === 0) return { min: null, max: null, avg: null };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    return {
      min: Number(min.toFixed(decimals)),
      max: Number(max.toFixed(decimals)),
      avg: Number(avg.toFixed(decimals)),
    };
  };

  const tStat = stat(
    recent.map((r) => r.temp).filter((v): v is number => v !== null),
    1,
  );
  const hStat = stat(
    recent.map((r) => r.hum).filter((v): v is number => v !== null),
    1,
  );
  const sStat = stat(
    recent.map((r) => r.soil),
    0,
  );
  const lStat = stat(
    recent.map((r) => r.light),
    0,
  );

  const sixHoursAgoMs = nowMs - 6 * 3600_000;
  const waterRuns = state.pumpRunsLog.filter(
    (r) => r.tsMs >= sixHoursAgoMs && r.kind === 'water',
  ).length;
  const fertRuns = state.pumpRunsLog.filter(
    (r) => r.tsMs >= sixHoursAgoMs && r.kind === 'fert',
  ).length;

  return {
    count: recent.length,
    tempMin: tStat.min,
    tempMax: tStat.max,
    tempAvg: tStat.avg,
    humMin: hStat.min,
    humMax: hStat.max,
    humAvg: hStat.avg,
    soilMin: sStat.min,
    soilMax: sStat.max,
    soilAvg: sStat.avg,
    lightMin: lStat.min,
    lightMax: lStat.max,
    lightAvg: lStat.avg,
    waterRuns,
    fertRuns,
  };
}

export function countHistoryPoints(state: EngineState): number {
  let total = 0;
  for (const pts of Object.values(state.historyByHour)) {
    total += pts.length;
  }
  if (state.minuteAcc && state.minuteAcc.count > 0) {
    total += 1;
  }
  return total;
}

export function collectAllHistoryPoints(
  state: EngineState,
  nowMs = Date.now(),
): HistoryPoint[] {
  const cutoffSec = Math.floor(nowMs / 1000) - 8 * 24 * 3600;
  const byTs = new Map<number, HistoryPoint>();

  for (const pts of Object.values(state.historyByHour)) {
    for (const p of pts) {
      if (p.t >= cutoffSec) {
        byTs.set(p.t, p);
      }
    }
  }

  if (state.minuteAcc && state.minuteAcc.count > 0) {
    const curT = state.minuteAcc.minuteKey * 60;
    if (curT >= cutoffSec) {
      byTs.set(curT, {
        t: curT,
        temp:
          state.minuteAcc.tempCount > 0
            ? Number(
                (state.minuteAcc.tempSum / state.minuteAcc.tempCount).toFixed(1),
              )
            : null,
        hum:
          state.minuteAcc.humCount > 0
            ? Number(
                (state.minuteAcc.humSum / state.minuteAcc.humCount).toFixed(1),
              )
            : null,
        soil: Math.round(state.minuteAcc.soilSum / state.minuteAcc.count),
        light: Math.round(state.minuteAcc.lightSum / state.minuteAcc.count),
      });
    }
  }

  return Array.from(byTs.values()).sort((a, b) => a.t - b.t);
}

/**
 * Compact sensor history so a Firestore backup document always stays safely
 * under the 1 MB document limit (<= 1200 points: 1-min resolution for the
 * latest 8 hours + 15-min averages for 8 h – 7 d) and <= 100 events.
 */
export function buildCompactedCloudBackup(
  state: EngineState,
  nowMs = Date.now(),
): HistoryBackupSnapshot {
  const all = collectAllHistoryPoints(state, nowMs);
  const nowSec = Math.floor(nowMs / 1000);
  const eightHoursAgoSec = nowSec - 8 * 3600;
  const sevenDaysAgoSec = nowSec - 7 * 24 * 3600;

  const recentFine: HistoryPoint[] = [];
  const olderBuckets = new Map<
    number,
    {
      tempSum: number;
      tempCount: number;
      humSum: number;
      humCount: number;
      soilSum: number;
      lightSum: number;
      count: number;
    }
  >();

  for (const p of all) {
    if (p.t < sevenDaysAgoSec) continue;
    if (p.t >= eightHoursAgoSec) {
      recentFine.push(p);
    } else {
      const bucketT = Math.floor(p.t / 900) * 900; // 15-minute buckets
      const b = olderBuckets.get(bucketT) ?? {
        tempSum: 0,
        tempCount: 0,
        humSum: 0,
        humCount: 0,
        soilSum: 0,
        lightSum: 0,
        count: 0,
      };
      if (p.temp !== null) {
        b.tempSum += p.temp;
        b.tempCount += 1;
      }
      if (p.hum !== null) {
        b.humSum += p.hum;
        b.humCount += 1;
      }
      b.soilSum += p.soil;
      b.lightSum += p.light;
      b.count += 1;
      olderBuckets.set(bucketT, b);
    }
  }

  const olderAveraged: HistoryPoint[] = [...olderBuckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, b]) => ({
      t,
      temp:
        b.tempCount > 0 ? Number((b.tempSum / b.tempCount).toFixed(1)) : null,
      hum: b.humCount > 0 ? Number((b.humSum / b.humCount).toFixed(1)) : null,
      soil: Math.round(b.soilSum / b.count),
      light: Math.round(b.lightSum / b.count),
    }));

  const combined = [...olderAveraged, ...recentFine]
    .sort((a, b) => a.t - b.t)
    .slice(-MAX_CLOUD_BACKUP_HISTORY);

  return {
    savedAt: nowSec,
    settingsRev: state.settingsRev,
    history: combined,
    events: state.events.slice(0, MAX_EVENTS),
  };
}

export function buildFullJsonBackup(
  state: EngineState,
  nowMs = Date.now(),
): {
  version: 1;
  exportedAt: number;
  settingsRev: number;
  settings: ServerSettings;
  history: HistoryPoint[];
  events: ServerEvent[];
} {
  return {
    version: 1,
    exportedAt: Math.floor(nowMs / 1000),
    settingsRev: state.settingsRev,
    settings: { ...state.settings },
    history: collectAllHistoryPoints(state, nowMs),
    events: state.events.slice(0, MAX_EVENTS),
  };
}

export function mergeImportedHistoryAndEvents(
  state: EngineState,
  raw: unknown,
  nowMs = Date.now(),
):
  | {
      ok: true;
      addedHistory: number;
      addedEvents: number;
      totalHistory: number;
      totalEvents: number;
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Backup must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const rawHistory = Array.isArray(obj.history) ? obj.history : null;
  const rawEvents = Array.isArray(obj.events) ? obj.events : null;

  if (!rawHistory && !rawEvents) {
    return {
      ok: false,
      error: 'Backup file must contain a "history" or "events" array.',
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  const cutoffSec = nowSec - 8 * 24 * 3600;
  let addedHistory = 0;

  if (rawHistory) {
    const capped = rawHistory.slice(-12_000);
    for (const item of capped) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const p = item as Record<string, unknown>;
      if (!isFiniteNum(p.t) || p.t < cutoffSec || p.t > nowSec + 300) continue;
      if (!isFiniteNum(p.soil) || p.soil < 0 || p.soil > 100) continue;
      if (!isFiniteNum(p.light) || p.light < 0 || p.light > 100) continue;

      const temp =
        p.temp === null || p.temp === undefined
          ? null
          : isFiniteNum(p.temp) && p.temp >= -40 && p.temp <= 85
            ? Number(p.temp.toFixed(1))
            : null;
      const hum =
        p.hum === null || p.hum === undefined
          ? null
          : isFiniteNum(p.hum) && p.hum >= 0 && p.hum <= 100
            ? Number(p.hum.toFixed(1))
            : null;

      const point: HistoryPoint = {
        t: Math.floor(p.t),
        temp,
        hum,
        soil: Math.round(p.soil),
        light: Math.round(p.light),
      };

      const hourKey = getUtcHourKey(point.t * 1000);
      const arr = state.historyByHour[hourKey] ?? [];
      if (!arr.some((existing) => existing.t === point.t)) {
        arr.push(point);
        arr.sort((a, b) => a.t - b.t);
        state.historyByHour[hourKey] = arr;
        addedHistory += 1;
      }
    }
    if (addedHistory > 0) {
      state.sevenDayCache = null;
      pruneOldHistoryHours(state, nowMs);
    }
  }

  let addedEvents = 0;
  if (rawEvents) {
    const existingKeys = new Set(
      state.events.map((e) => `${e.id}|${e.t}|${e.text}`),
    );
    const existingContentKeys = new Set(
      state.events.map((e) => `${e.t}|${e.text}`),
    );
    const merged: ServerEvent[] = [...state.events];

    for (const item of rawEvents.slice(0, MAX_EVENTS)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const e = item as Record<string, unknown>;
      const text = truncateStr(e.text, 140);
      if (!text || !isFiniteNum(e.t) || e.t <= 0) continue;
      const t = Math.floor(e.t);
      const level: 'info' | 'alert' = e.level === 'alert' ? 'alert' : 'info';
      const id =
        truncateStr(e.id, 64) ||
        `imp-${t}-${(state.eventCounter += 1)}`;
      const exactKey = `${id}|${t}|${text}`;
      const contentKey = `${t}|${text}`;
      if (existingKeys.has(exactKey) || existingContentKeys.has(contentKey)) {
        continue;
      }
      existingKeys.add(exactKey);
      existingContentKeys.add(contentKey);
      merged.push({ id, t, level, text });
      addedEvents += 1;
    }

    if (addedEvents > 0) {
      merged.sort((a, b) => b.t - a.t);
      state.events = merged.slice(0, MAX_EVENTS);
    }
  }

  return {
    ok: true,
    addedHistory,
    addedEvents,
    totalHistory: countHistoryPoints(state),
    totalEvents: state.events.length,
  };
}
