import { auth } from './firebase';
import type {
  AnalyticsRange,
  BackupStatusResponse,
  DeviceKeyMeta,
  EditableSettingKey,
  FullBackupPayload,
  HistoryPoint,
  MemberRecord,
  ServerStatePayload,
  Settings,
  UserRole,
} from '../types/greenhouse';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type UnauthorizedHandler = () => void;
type RateLimitHandler = () => void;

let onUnauthorizedCallback: UnauthorizedHandler | null = null;
let onRateLimitCallback: RateLimitHandler | null = null;

export function registerApiHandlers(handlers: {
  onUnauthorized?: UnauthorizedHandler;
  onRateLimit?: RateLimitHandler;
}): () => void {
  onUnauthorizedCallback = handlers.onUnauthorized ?? null;
  onRateLimitCallback = handlers.onRateLimit ?? null;
  return () => {
    onUnauthorizedCallback = null;
    onRateLimitCallback = null;
  };
}

async function getFreshIdToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiError(401, 'Not signed in.', 'unauthorized');
  }
  return user.getIdToken(forceRefresh);
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    skipUnauthorizedTrigger?: boolean;
  } = {},
): Promise<T> {
  const makeRequest = async (forceRefresh: boolean): Promise<Response> => {
    const token = await getFreshIdToken(forceRefresh);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  };

  let res = await makeRequest(false);

  // Automatic token refresh retry once on 401
  if (res.status === 401 && auth.currentUser) {
    try {
      res = await makeRequest(true);
    } catch {
      // fall through to 401 handling
    }
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (res.status === 401) {
    if (!options.skipUnauthorizedTrigger) {
      onUnauthorizedCallback?.();
    }
    throw new ApiError(
      401,
      'Your sign-in session expired. Please sign in again.',
      'unauthorized',
    );
  }

  if (res.status === 429) {
    onRateLimitCallback?.();
    const errText =
      typeof data.error === 'string' ? data.error : 'Slow down a little.';
    throw new ApiError(429, errText, 'rate_limited');
  }

  if (!res.ok) {
    const errCode = typeof data.error === 'string' ? data.error : undefined;
    throw new ApiError(
      res.status,
      errCode || `Request failed (${res.status})`,
      errCode,
    );
  }

  return data as T;
}

export interface MeResponse {
  role: UserRole;
  name: string;
  firstName: string;
  email: string;
  photoUrl: string | null;
}

export function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/me', { skipUnauthorizedTrigger: true });
}

export function fetchState(): Promise<ServerStatePayload> {
  return apiFetch<ServerStatePayload>('/api/state');
}

export function sendDeviceCommand(
  cmd:
    | { cmd: 'water'; seconds: number }
    | { cmd: 'fert'; seconds: number }
    | { cmd: 'lid'; state: 'open' | 'close' }
    | { cmd: 'mode'; value: 'auto' | 'manual' }
    | { cmd: 'stop' }
    | { cmd: 'calibrate'; target: 'soilDry' | 'soilWet' }
    | { cmd: 'clearFault' },
): Promise<{ ok: true; seq: number; pending: number }> {
  return apiFetch('/api/command', { method: 'POST', body: cmd });
}

export function saveDeviceSettings(
  patch: Partial<Record<EditableSettingKey, number>>,
): Promise<{ settings: Settings; rev: number }> {
  return apiFetch('/api/settings', { method: 'POST', body: patch });
}

export function fetchHistory(
  range: AnalyticsRange,
): Promise<{ points: HistoryPoint[] }> {
  return apiFetch(`/api/history?range=${encodeURIComponent(range)}`);
}

export function fetchMembers(): Promise<{ members: MemberRecord[] }> {
  return apiFetch('/api/members');
}

export function upsertMember(
  email: string,
  role: 'controller' | 'viewer',
  name?: string,
): Promise<{ member: MemberRecord }> {
  return apiFetch('/api/members', {
    method: 'POST',
    body: { email, role, name },
  });
}

export function deleteMember(email: string): Promise<{ ok: true }> {
  return apiFetch(`/api/members/${encodeURIComponent(email)}`, {
    method: 'DELETE',
  });
}

export function fetchDeviceMeta(): Promise<DeviceKeyMeta> {
  return apiFetch('/api/device');
}

export function generateNewDeviceKey(): Promise<{
  key: string;
  createdAt: number;
}> {
  return apiFetch('/api/device/key', { method: 'POST' });
}

export function fetchBackupStatus(): Promise<BackupStatusResponse> {
  return apiFetch('/api/backup/status');
}

export function downloadFullBackup(): Promise<FullBackupPayload> {
  return apiFetch('/api/backup');
}

export function importJsonBackup(payload: unknown): Promise<{
  ok: true;
  addedHistory: number;
  addedEvents: number;
  totalHistory: number;
  totalEvents: number;
}> {
  return apiFetch('/api/backup/import', { method: 'POST', body: payload });
}

export function saveCloudBackup(): Promise<{
  ok: true;
  savedAt: number;
  historyCount: number;
  eventCount: number;
}> {
  return apiFetch('/api/backup/cloud', { method: 'POST' });
}

export function restoreCloudBackup(): Promise<{
  ok: true;
  savedAt: number;
  addedHistory: number;
  addedEvents: number;
  totalHistory: number;
  totalEvents: number;
}> {
  return apiFetch('/api/backup/cloud/restore', { method: 'POST' });
}

export function sendAmyChat(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  plantName: string;
  activeStageName: string | null;
  voiceMode: boolean;
  language?: string;
}): Promise<{ text: string }> {
  return apiFetch('/api/ai/chat', { method: 'POST', body: params });
}
