import fs from 'fs';
import path from 'path';
import type {
  HistoryBackupSnapshot,
  HistoryPoint,
  MemberEntry,
  PersistedServerData,
  ServerEvent,
  ServerSettings,
  UserRole,
} from './types';
import {
  exportPersistedData,
  flushPendingMinuteForShutdown,
  type EngineState,
} from './greenhouseEngine';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'green-gardener-state.json');

let firebaseCfgCache: FirebaseAppletConfig | null = null;

export function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (firebaseCfgCache) return firebaseCfgCache;
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf8');
  firebaseCfgCache = JSON.parse(raw) as FirebaseAppletConfig;
  return firebaseCfgCache;
}

export function loadPersistedDiskState(): Partial<PersistedServerData> {
  try {
    if (!fs.existsSync(STATE_FILE)) return {};
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw) as Partial<PersistedServerData>;
  } catch {
    return {};
  }
}

export function savePersistedDiskStateNow(state: EngineState): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const snapshot = exportPersistedData(state);
    const tmpFile = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot), 'utf8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch {
    // Never crash server on transient disk write issues
  }
}

export class PersistenceScheduler {
  private state: EngineState;
  private eventsTimer: ReturnType<typeof setTimeout> | null = null;
  private historyInterval: ReturnType<typeof setInterval> | null = null;
  private dirtyHistory = false;

  constructor(state: EngineState) {
    this.state = state;
    // Flush history to disk every 5 minutes (Section 9.5)
    this.historyInterval = setInterval(() => {
      if (this.dirtyHistory) {
        this.dirtyHistory = false;
        savePersistedDiskStateNow(this.state);
      }
    }, 5 * 60_000);
  }

  saveImmediate(): void {
    this.dirtyHistory = false;
    if (this.eventsTimer) {
      clearTimeout(this.eventsTimer);
      this.eventsTimer = null;
    }
    savePersistedDiskStateNow(this.state);
  }

  scheduleEventsSave(): void {
    if (this.eventsTimer) return;
    // Debounced at most every 5 seconds (Section 9.5)
    this.eventsTimer = setTimeout(() => {
      this.eventsTimer = null;
      savePersistedDiskStateNow(this.state);
    }, 5_000);
  }

  markHistoryDirty(): void {
    this.dirtyHistory = true;
  }

  flushOnShutdown(): void {
    if (this.eventsTimer) {
      clearTimeout(this.eventsTimer);
      this.eventsTimer = null;
    }
    if (this.historyInterval) {
      clearInterval(this.historyInterval);
      this.historyInterval = null;
    }
    flushPendingMinuteForShutdown(this.state);
    savePersistedDiskStateNow(this.state);
  }
}

/**
 * Firestore REST helpers authenticated strictly with the signed-in caller's own
 * verified Firebase ID token. Cloud Firestore enforces `firestore.rules` for every
 * call — no Admin SDK Firestore IAM is used on Starter Tier projects.
 */
function firestoreDocUrl(docPath: string): string {
  const cfg = loadFirebaseAppletConfig();
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const encodedPath = docPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${encodedPath}`;
}

function readFsString(field: unknown): string {
  if (field && typeof field === 'object' && 'stringValue' in field) {
    return String((field as { stringValue: unknown }).stringValue ?? '');
  }
  return '';
}

function readFsNumber(field: unknown): number | null {
  if (!field || typeof field !== 'object') return null;
  if ('integerValue' in field) {
    const n = Number((field as { integerValue: unknown }).integerValue);
    return Number.isFinite(n) ? n : null;
  }
  if ('doubleValue' in field) {
    const n = Number((field as { doubleValue: unknown }).doubleValue);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export async function fetchMemberFromFirestoreWithUserToken(
  email: string,
  userIdToken: string,
): Promise<MemberEntry | null> {
  try {
    const res = await fetch(firestoreDocUrl(`members/${email}`), {
      headers: { Authorization: `Bearer ${userIdToken}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      fields?: Record<string, unknown>;
    };
    const fields = json.fields;
    if (!fields) return null;
    const roleRaw = readFsString(fields.role);
    if (
      roleRaw !== 'owner' &&
      roleRaw !== 'controller' &&
      roleRaw !== 'viewer'
    ) {
      return null;
    }
    return {
      email,
      name: readFsString(fields.name),
      role: roleRaw as UserRole,
      addedAt: readFsNumber(fields.addedAt) ?? Math.floor(Date.now() / 1000),
    };
  } catch {
    return null;
  }
}

export async function fetchAllMembersFromFirestoreWithOwnerToken(
  ownerIdToken: string,
): Promise<MemberEntry[] | null> {
  try {
    const cfg = loadFirebaseAppletConfig();
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/members?pageSize=100`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${ownerIdToken}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
    };
    const docs = json.documents ?? [];
    const list: MemberEntry[] = [];
    for (const d of docs) {
      const fields = d.fields ?? {};
      const seg = (d.name || '').split('/').pop() || '';
      const email = decodeURIComponent(seg).toLowerCase();
      const roleRaw = readFsString(fields.role);
      if (
        !email ||
        (roleRaw !== 'owner' &&
          roleRaw !== 'controller' &&
          roleRaw !== 'viewer')
      ) {
        continue;
      }
      list.push({
        email,
        name: readFsString(fields.name),
        role: roleRaw as UserRole,
        addedAt: readFsNumber(fields.addedAt) ?? Math.floor(Date.now() / 1000),
      });
    }
    return list;
  } catch {
    return null;
  }
}

export async function upsertMemberInFirestoreWithOwnerToken(
  member: MemberEntry,
  ownerIdToken: string,
): Promise<void> {
  try {
    await fetch(firestoreDocUrl(`members/${member.email}`), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ownerIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          email: { stringValue: member.email },
          name: { stringValue: member.name.slice(0, 100) },
          role: { stringValue: member.role },
          addedAt: { integerValue: String(Math.floor(member.addedAt)) },
        },
      }),
    });
  } catch {
    // Local persistence still retains the member
  }
}

export async function deleteMemberInFirestoreWithOwnerToken(
  email: string,
  ownerIdToken: string,
): Promise<void> {
  try {
    await fetch(firestoreDocUrl(`members/${email}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerIdToken}` },
    });
  } catch {
    // ignore transient network error
  }
}

export async function saveDeviceConfigInFirestoreWithOwnerToken(
  keyHash: string,
  createdAt: number,
  ownerIdToken: string,
): Promise<void> {
  try {
    await fetch(firestoreDocUrl('config/device'), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ownerIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          keyHash: { stringValue: keyHash },
          createdAt: { integerValue: String(Math.floor(createdAt)) },
        },
      }),
    });
  } catch {
    // ignore
  }
}

export async function loadDeviceConfigFromFirestoreWithOwnerToken(
  ownerIdToken: string,
): Promise<{ keyHash: string; createdAt: number } | null> {
  try {
    const res = await fetch(firestoreDocUrl('config/device'), {
      headers: { Authorization: `Bearer ${ownerIdToken}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    const keyHash = readFsString(json.fields?.keyHash);
    const createdAt = readFsNumber(json.fields?.createdAt);
    if (keyHash.length === 64 && createdAt !== null) {
      return { keyHash, createdAt };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveSettingsInFirestoreWithUserToken(
  rev: number,
  values: ServerSettings,
  userIdToken: string,
): Promise<void> {
  try {
    await fetch(firestoreDocUrl('config/settings'), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${userIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          rev: { integerValue: String(Math.floor(rev)) },
          values: {
            mapValue: {
              fields: {
                soilDryPct: { integerValue: String(values.soilDryPct) },
                waterSeconds: { integerValue: String(values.waterSeconds) },
                fertSeconds: { integerValue: String(values.fertSeconds) },
                fertEveryHours: { integerValue: String(values.fertEveryHours) },
                tempOpenC: { doubleValue: values.tempOpenC },
                tempCloseC: { doubleValue: values.tempCloseC },
                humOpenPct: { integerValue: String(values.humOpenPct) },
                humClosePct: { integerValue: String(values.humClosePct) },
                growMode: { integerValue: String(values.growMode) },
                growBright: { integerValue: String(values.growBright) },
                growOnBelowPct: { integerValue: String(values.growOnBelowPct) },
                growStartHour: { integerValue: String(values.growStartHour) },
                growEndHour: { integerValue: String(values.growEndHour) },
                growColor: { integerValue: String(values.growColor) },
              },
            },
          },
        },
      }),
    });
  } catch {
    // ignore
  }
}

export async function loadSettingsFromFirestoreWithUserToken(
  userIdToken: string,
): Promise<{
  rev: number;
  values: Partial<Omit<ServerSettings, 'maxPumpSeconds'>>;
} | null> {
  try {
    const res = await fetch(firestoreDocUrl('config/settings'), {
      headers: { Authorization: `Bearer ${userIdToken}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    const rev = readFsNumber(json.fields?.rev);
    const valuesField = json.fields?.values as
      | { mapValue?: { fields?: Record<string, unknown> } }
      | undefined;
    const vFields = valuesField?.mapValue?.fields;
    if (rev === null || !vFields) return null;

    const values: Partial<Omit<ServerSettings, 'maxPumpSeconds'>> = {};
    const assignNum = (
      key: keyof Omit<ServerSettings, 'maxPumpSeconds'>,
    ) => {
      const n = readFsNumber(vFields[key]);
      if (n !== null) values[key] = n;
    };
    assignNum('soilDryPct');
    assignNum('waterSeconds');
    assignNum('fertSeconds');
    assignNum('fertEveryHours');
    assignNum('tempOpenC');
    assignNum('tempCloseC');
    assignNum('humOpenPct');
    assignNum('humClosePct');
    assignNum('growMode');
    assignNum('growBright');
    assignNum('growOnBelowPct');
    assignNum('growStartHour');
    assignNum('growEndHour');
    assignNum('growColor');

    return { rev: Math.floor(rev), values };
  } catch {
    return null;
  }
}

function encodeHistoryPointFs(p: HistoryPoint): Record<string, unknown> {
  return {
    mapValue: {
      fields: {
        t: { integerValue: String(Math.floor(p.t)) },
        temp: p.temp === null ? { nullValue: null } : { doubleValue: p.temp },
        hum: p.hum === null ? { nullValue: null } : { doubleValue: p.hum },
        soil: { integerValue: String(Math.round(p.soil)) },
        light: { integerValue: String(Math.round(p.light)) },
      },
    },
  };
}

function encodeServerEventFs(e: ServerEvent): Record<string, unknown> {
  return {
    mapValue: {
      fields: {
        id: { stringValue: e.id.slice(0, 64) },
        t: { integerValue: String(Math.floor(e.t)) },
        level: { stringValue: e.level === 'alert' ? 'alert' : 'info' },
        text: { stringValue: e.text.slice(0, 140) },
      },
    },
  };
}

export async function saveHistoryBackupInFirestoreWithUserToken(
  snapshot: HistoryBackupSnapshot,
  userIdToken: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(firestoreDocUrl('config/backup'), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${userIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          savedAt: { integerValue: String(Math.floor(snapshot.savedAt)) },
          settingsRev: {
            integerValue: String(Math.floor(snapshot.settingsRev)),
          },
          history: {
            arrayValue: {
              values: snapshot.history.slice(-1200).map(encodeHistoryPointFs),
            },
          },
          events: {
            arrayValue: {
              values: snapshot.events.slice(0, 100).map(encodeServerEventFs),
            },
          },
        },
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: `Cloud backup failed (HTTP ${res.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Could not reach Cloud Firestore to save backup.',
    };
  }
}

export async function loadHistoryBackupFromFirestoreWithUserToken(
  userIdToken: string,
): Promise<HistoryBackupSnapshot | null> {
  try {
    const res = await fetch(firestoreDocUrl('config/backup'), {
      headers: { Authorization: `Bearer ${userIdToken}` },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, unknown> };
    const fields = json.fields;
    if (!fields) return null;

    const savedAt = readFsNumber(fields.savedAt);
    const settingsRev = readFsNumber(fields.settingsRev) ?? 0;
    if (savedAt === null) return null;

    const rawHistoryArr = (
      fields.history as { arrayValue?: { values?: unknown[] } } | undefined
    )?.arrayValue?.values;
    const history: HistoryPoint[] = [];
    if (Array.isArray(rawHistoryArr)) {
      for (const item of rawHistoryArr) {
        const mf = (
          item as { mapValue?: { fields?: Record<string, unknown> } } | null
        )?.mapValue?.fields;
        if (!mf) continue;
        const t = readFsNumber(mf.t);
        const soil = readFsNumber(mf.soil);
        const light = readFsNumber(mf.light);
        if (t === null || soil === null || light === null) continue;
        history.push({
          t: Math.floor(t),
          temp: readFsNumber(mf.temp),
          hum: readFsNumber(mf.hum),
          soil: Math.round(soil),
          light: Math.round(light),
        });
      }
    }

    const rawEventsArr = (
      fields.events as { arrayValue?: { values?: unknown[] } } | undefined
    )?.arrayValue?.values;
    const events: ServerEvent[] = [];
    if (Array.isArray(rawEventsArr)) {
      for (const item of rawEventsArr) {
        const mf = (
          item as { mapValue?: { fields?: Record<string, unknown> } } | null
        )?.mapValue?.fields;
        if (!mf) continue;
        const id = readFsString(mf.id);
        const t = readFsNumber(mf.t);
        const text = readFsString(mf.text);
        const levelRaw = readFsString(mf.level);
        if (!text || t === null) continue;
        events.push({
          id: id || `cloud-${Math.floor(t)}-${events.length + 1}`,
          t: Math.floor(t),
          level: levelRaw === 'alert' ? 'alert' : 'info',
          text,
        });
      }
    }

    return {
      savedAt: Math.floor(savedAt),
      settingsRev: Math.floor(settingsRev),
      history,
      events,
    };
  } catch {
    return null;
  }
}
