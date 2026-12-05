export type TabId = 'dashboard' | 'controls' | 'analytics';

export type ConnectionStatus =
  | 'online'
  | 'offline'
  | 'connecting'
  | 'demo'
  | 'not-configured';

export type UserRole = 'owner' | 'controller' | 'viewer';

export type AuthStatus =
  | 'loading'
  | 'signed-out'
  | 'owner-not-configured'
  | 'pending'
  | 'approved';

export interface MemberRecord {
  email: string;
  name: string;
  role: UserRole;
  addedAt: number; // unix seconds
}

export interface DeviceKeyMeta {
  hasKey: boolean;
  createdAt: number | null; // unix seconds
}

export interface DeviceStatusInfo {
  online: boolean;
  lastSeen: number | null; // unix seconds
  id: string;
  ip: string;
  fw: string;
  rssi: number | null;
  uptime: number | null;
}

export interface HistoryPoint {
  t: number; // unix seconds
  temp: number | null;
  hum: number | null;
  soil: number;
  light: number;
}

export interface ServerEventPayload {
  id: string;
  t: number; // unix seconds
  level: 'info' | 'alert';
  text: string;
}

export type FaultCode =
  | 'none'
  | 'soil_sensor'
  | 'dht_sensor'
  | 'no_effect'
  | 'water_limit'
  | 'crash_loop';

export interface BackupStatusResponse {
  historyPointsCount: number;
  eventsCount: number;
  lastCloudBackupAt: number | null;
}

export interface FullBackupPayload {
  version: 1;
  exportedAt: number;
  settingsRev: number;
  settings: Settings;
  history: HistoryPoint[];
  events: ServerEventPayload[];
}

export interface PumpFlowRates {
  waterMlPerSec: number;
  fertMlPerSec: number;
}

export interface ReservoirConfig {
  waterCapacityMl: number;
  fertCapacityMl: number;
  waterRefilledAtMs: number;
  fertRefilledAtMs: number;
  updatedAt?: number;
}

export type EventCategory = 'water' | 'fert' | 'vent' | 'alert' | 'system';

export type MarkerEventCategory = Exclude<EventCategory, 'system'>;

export interface ChartEventMarker {
  index: number;
  tsMs: number;
  primaryCategory: MarkerEventCategory;
  events: Array<{
    id: string;
    tsMs: number;
    text: string;
    category: MarkerEventCategory;
  }>;
}

export interface ReservoirTankEstimate {
  kind: 'water' | 'fert';
  capacityMl: number;
  refilledAtMs: number;
  usedSinceRefillMl: number;
  remainingMl: number;
  remainingPct: number;
  dailyBurnMl: number;
  daysRemaining: number | null;
  burnSource: 'history' | 'schedule' | 'idle';
  status: 'ok' | 'low' | 'empty-estimate' | 'empty-sensor';
}

export interface ReservoirEstimates {
  water: ReservoirTankEstimate;
  fert: ReservoirTankEstimate;
}

export interface ServerStatePayload {
  serverTime: number;
  device: DeviceStatusInfo;
  telemetry: {
    temp: number | null;
    hum: number | null;
    soil: number;
    soilRaw: number;
    soilOk: boolean;
    light: number;
    vpd: number | null;
    waterTank: boolean;
    fertTank: boolean;
    calDry: number;
    calWet: number;
    fault?: FaultCode;
    lid: 'open' | 'closed';
    water: boolean;
    fert: boolean;
    grow?: boolean;
    mode: 'auto' | 'manual';
  } | null;
  settings: Settings & { rev: number };
  events: ServerEventPayload[];
  pending: number;
}

export type AnalyticsRange = '1h' | '24h' | '7d';

export type AnalyticsMetric = 'temp' | 'hum' | 'soil' | 'light';

export type TempUnit = 'C' | 'F';

export type ThemePreference = 'dark' | 'light' | 'system';

export interface Telemetry {
  temp: number | null;
  hum: number | null;
  soil: number;
  soilRaw: number;
  soilOk: boolean;
  light: number;
  vpd: number | null;
  waterTank: boolean;
  fertTank: boolean;
  calDry: number;
  calWet: number;
  fault: FaultCode;
  lid: 'open' | 'closed';
  water: boolean;
  fert: boolean;
  grow: boolean;
  mode: 'auto' | 'manual';
  rssi: number;
  uptime: number;
  fw: string;
  ip: string;
  id: string;
  ts: number;
}

export interface StoredReading {
  tsMs: number;
  temp: number | null;
  hum: number | null;
  soil: number;
  light: number;
  lid: 'open' | 'closed';
  water: boolean;
  fert: boolean;
  mode: 'auto' | 'manual';
}

export interface Settings {
  soilDryPct: number;
  waterSeconds: number;
  fertSeconds: number;
  fertEveryHours: number;
  tempOpenC: number;
  tempCloseC: number;
  humOpenPct: number;
  humClosePct: number;
  growMode: number;
  growBright: number;
  growOnBelowPct: number;
  growStartHour: number;
  growEndHour: number;
  growColor: number;
  maxPumpSeconds: number;
}

export type EditableSettingKey =
  | 'soilDryPct'
  | 'waterSeconds'
  | 'fertSeconds'
  | 'fertEveryHours'
  | 'tempOpenC'
  | 'tempCloseC'
  | 'humOpenPct'
  | 'humClosePct'
  | 'growMode'
  | 'growBright'
  | 'growOnBelowPct'
  | 'growStartHour'
  | 'growEndHour'
  | 'growColor';

export type CommandPayload =
  | { cmd: 'water'; seconds: number }
  | { cmd: 'fert'; seconds: number }
  | { cmd: 'lid'; state: 'open' | 'close' }
  | { cmd: 'mode'; value: 'auto' | 'manual' }
  | { cmd: 'stop' }
  | { cmd: 'calibrate'; target: 'soilDry' | 'soilWet' }
  | { cmd: 'clearFault' }
  | ({ cmd: 'settings' } & Partial<Record<EditableSettingKey, number>>);

export interface EventItem {
  id: string;
  tsMs: number;
  text: string;
  isAlert: boolean;
  read: boolean;
  source: 'device' | 'app' | 'demo';
}

export interface StageProfile {
  id: string;
  code: string;
  name: string;
  description: string;
  tempRangeLabel: string;
  humRangeLabel: string;
  tempMin: number;
  tempMax: number;
  humMin: number;
  humMax: number;
  isCustom?: boolean;
  values: {
    tempOpenC: number;
    tempCloseC: number;
    humOpenPct: number;
    humClosePct: number;
    soilDryPct: number;
    waterSeconds: number;
    fertEveryHours: number;
  };
}

export type SettingsPatch = Partial<Record<EditableSettingKey, number>>;

export type AmySuggestionStatus = 'applied' | 'reverted' | 'dismissed';

export interface SetpointDiffRow {
  key: EditableSettingKey;
  label: string;
  currentValue: number;
  proposedValue: number;
  currentFormatted: string;
  proposedFormatted: string;
  deltaFormatted: string;
}

export interface PreparedSetpointProposal {
  proposed: SettingsPatch;
  previous: SettingsPatch;
  rows: SetpointDiffRow[];
  validationErrors: string[];
  isValid: boolean;
  autoAdjustedHysteresis: boolean;
}

export interface AmySuggestionRecord {
  id: string;
  status: AmySuggestionStatus;
  plantName: string;
  summary: string;
  actorEmail: string;
  actorName: string;
  proposed: SettingsPatch;
  previous: SettingsPatch;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tsMs: number;
  suggestedSettings?: SettingsPatch;
  suggestionId?: string;
  suggestionStatus?: AmySuggestionStatus;
  suggestionPrevious?: SettingsPatch;
}

export interface SixHourSummary {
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
  pumpRuns: number;
}

export interface VoiceSettings {
  speakReplies: boolean;
  voiceURI: string;
  rate: number;
  lang: string;
}

export interface HealthScoreResult {
  score: number;
  label: 'Excellent' | 'Good' | 'Needs attention' | 'Critical';
  issues: Array<{
    id: string;
    severity: 'warning' | 'fault';
    message: string;
  }>;
}
