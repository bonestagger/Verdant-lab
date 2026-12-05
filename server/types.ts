export type UserRole = 'owner' | 'controller' | 'viewer';

export interface MemberEntry {
  email: string;
  name: string;
  role: UserRole;
  addedAt: number; // unix seconds
}

export interface ServerSettings {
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

export type FaultCode =
  | 'none'
  | 'soil_sensor'
  | 'dht_sensor'
  | 'no_effect'
  | 'water_limit'
  | 'crash_loop';

export interface ServerTelemetry {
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
}

export interface DeviceInfo {
  id: string;
  ip: string;
  fw: string;
  rssi: number | null;
  uptime: number | null;
}

export type CommandInput =
  | { cmd: 'water'; seconds: number }
  | { cmd: 'fert'; seconds: number }
  | { cmd: 'lid'; state: 'open' | 'close' }
  | { cmd: 'mode'; value: 'auto' | 'manual' }
  | { cmd: 'stop' }
  | { cmd: 'calibrate'; target: 'soilDry' | 'soilWet' }
  | { cmd: 'clearFault' };

export type QueuedCommand = CommandInput & {
  seq: number;
  queuedAtMs: number;
};

export interface ServerEvent {
  id: string;
  t: number; // unix seconds
  level: 'info' | 'alert';
  text: string;
}

export interface HistoryPoint {
  t: number; // unix seconds
  temp: number | null;
  hum: number | null;
  soil: number;
  light: number;
}

export interface ValidatedDeviceSyncBody {
  id: string;
  fw: string;
  ip: string;
  rssi: number;
  uptime: number;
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
  cmdAck: number;
  settingsRev: number;
  settings?: Partial<Omit<ServerSettings, 'maxPumpSeconds'>>;
  events: string[];
}

export interface DeviceSyncReply {
  ok: true;
  serverTime: number;
  commands: Array<
    CommandInput & {
      seq: number;
      ageMs: number;
    }
  >;
  settings?: Omit<ServerSettings, 'maxPumpSeconds'>;
  settingsRev?: number;
}

export interface ServerStateResponse {
  serverTime: number;
  device: {
    online: boolean;
    lastSeen: number | null;
    id: string;
    ip: string;
    fw: string;
    rssi: number | null;
    uptime: number | null;
  };
  telemetry: ServerTelemetry | null;
  settings: ServerSettings & { rev: number };
  events: ServerEvent[];
  pending: number;
}

export interface PersistedServerData {
  deviceKeyHash: string | null;
  deviceKeyCreatedAt: number | null; // unix seconds
  settingsRev: number;
  settings: ServerSettings;
  members: Record<string, MemberEntry>;
  events: ServerEvent[];
  historyByHour: Record<string, HistoryPoint[]>;
}

export interface HistoryBackupSnapshot {
  savedAt: number; // unix seconds
  settingsRev: number;
  history: HistoryPoint[];
  events: ServerEvent[];
}

export interface VerifiedUser {
  uid: string;
  email: string;
  name: string;
  firstName: string;
  photoUrl: string | null;
  token: string;
}

export interface AuthenticatedMember extends VerifiedUser {
  role: UserRole;
}
