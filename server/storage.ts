import fs from 'fs';
import path from 'path';
import type {
  MemberEntry,
  PersistedServerData,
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
