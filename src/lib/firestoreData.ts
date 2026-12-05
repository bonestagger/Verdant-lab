import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AmySuggestionRecord,
  AmySuggestionStatus,
  PumpFlowRates,
  ReservoirConfig,
  SettingsPatch,
  StageProfile,
  TempUnit,
  ThemePreference,
  VoiceSettings,
} from '../types/greenhouse';
import {
  clampReservoirConfig,
  sanitizeSettingsPatch,
} from '../utils/greenhouseRules';
import { auth, db } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
  };
}

function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): void {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
    },
  };
  console.warn('Firestore Error:', JSON.stringify(errInfo));
}

export interface CloudUserPreferences {
  tempUnit?: TempUnit;
  themePref?: ThemePreference;
  plantName?: string;
  voiceSettings?: VoiceSettings;
  customStages?: StageProfile[];
  pumpFlowRates?: PumpFlowRates;
  pumpHoldToConfirm?: boolean;
}

export async function loadUserPreferences(
  uid: string,
): Promise<CloudUserPreferences | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const prefs: CloudUserPreferences = {};
    if (data.tempUnit === 'C' || data.tempUnit === 'F') {
      prefs.tempUnit = data.tempUnit;
    }
    if (
      data.themePref === 'dark' ||
      data.themePref === 'light' ||
      data.themePref === 'system'
    ) {
      prefs.themePref = data.themePref;
    }
    if (typeof data.plantName === 'string') {
      prefs.plantName = data.plantName.slice(0, 100);
    }
    if (data.voiceSettings && typeof data.voiceSettings === 'object') {
      const vs = data.voiceSettings as Record<string, unknown>;
      prefs.voiceSettings = {
        speakReplies:
          typeof vs.speakReplies === 'boolean' ? vs.speakReplies : true,
        voiceURI: typeof vs.voiceURI === 'string' ? vs.voiceURI : '',
        rate:
          typeof vs.rate === 'number' && vs.rate >= 0.6 && vs.rate <= 1.6
            ? vs.rate
            : 1.0,
        lang:
          typeof vs.lang === 'string' && vs.lang.trim() ? vs.lang : 'en-US',
      };
    }
    if (Array.isArray(data.customStages)) {
      prefs.customStages = (data.customStages as StageProfile[]).slice(0, 4);
    }
    if (data.pumpFlowRates && typeof data.pumpFlowRates === 'object') {
      const pf = data.pumpFlowRates as Record<string, unknown>;
      const waterMlPerSec =
        typeof pf.waterMlPerSec === 'number' &&
        Number.isFinite(pf.waterMlPerSec) &&
        pf.waterMlPerSec >= 1 &&
        pf.waterMlPerSec <= 500
          ? Number(pf.waterMlPerSec.toFixed(1))
          : 20;
      const fertMlPerSec =
        typeof pf.fertMlPerSec === 'number' &&
        Number.isFinite(pf.fertMlPerSec) &&
        pf.fertMlPerSec >= 0.5 &&
        pf.fertMlPerSec <= 200
          ? Number(pf.fertMlPerSec.toFixed(1))
          : 5;
      prefs.pumpFlowRates = { waterMlPerSec, fertMlPerSec };
    }
    if (typeof data.pumpHoldToConfirm === 'boolean') {
      prefs.pumpHoldToConfirm = data.pumpHoldToConfirm;
    }
    return prefs;
  } catch (error) {
    logFirestoreError(error, OperationType.GET, `users/${uid}`);
    return null;
  }
}

export async function saveUserPreferences(
  uid: string,
  prefs: CloudUserPreferences,
): Promise<void> {
  const payload: Record<string, unknown> = {
    tempUnit: prefs.tempUnit,
    themePref: prefs.themePref,
    plantName: (prefs.plantName ?? '').slice(0, 100),
    voiceSettings: prefs.voiceSettings,
    customStages: (prefs.customStages ?? []).slice(0, 4),
    updatedAt: serverTimestamp(),
  };
  if (prefs.pumpFlowRates) {
    payload.pumpFlowRates = {
      waterMlPerSec: Math.min(
        500,
        Math.max(1, Number(prefs.pumpFlowRates.waterMlPerSec.toFixed(1))),
      ),
      fertMlPerSec: Math.min(
        200,
        Math.max(0.5, Number(prefs.pumpFlowRates.fertMlPerSec.toFixed(1))),
      ),
    };
  }
  if (typeof prefs.pumpHoldToConfirm === 'boolean') {
    payload.pumpHoldToConfirm = prefs.pumpHoldToConfirm;
  }
  try {
    await setDoc(doc(db, 'users', uid), payload, { merge: true });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export function subscribeReservoirConfig(
  onUpdate: (config: ReservoirConfig | null) => void,
): Unsubscribe {
  const ref = doc(db, 'config', 'reservoirs');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as Partial<ReservoirConfig>;
      onUpdate(clampReservoirConfig(data));
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, 'config/reservoirs');
    },
  );
}

export async function saveReservoirConfigToCloud(
  config: ReservoirConfig,
): Promise<boolean> {
  const clamped = clampReservoirConfig(config);
  const payload = {
    waterCapacityMl: clamped.waterCapacityMl,
    fertCapacityMl: clamped.fertCapacityMl,
    waterRefilledAtMs: clamped.waterRefilledAtMs,
    fertRefilledAtMs: clamped.fertRefilledAtMs,
    updatedAt: Date.now(),
  };
  try {
    await setDoc(doc(db, 'config', 'reservoirs'), payload);
    return true;
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, 'config/reservoirs');
    return false;
  }
}

function toEpochMs(value: unknown, fallbackMs: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as Timestamp).toMillis === 'function'
  ) {
    return (value as Timestamp).toMillis();
  }
  return fallbackMs;
}

function parseAmySuggestionDoc(
  id: string,
  data: Record<string, unknown>,
): AmySuggestionRecord | null {
  const status = data.status;
  if (status !== 'applied' && status !== 'reverted' && status !== 'dismissed') {
    return null;
  }
  const proposed = sanitizeSettingsPatch(data.proposed);
  const previous = sanitizeSettingsPatch(data.previous);
  if (Object.keys(proposed).length === 0 || Object.keys(previous).length === 0) {
    return null;
  }
  const now = Date.now();
  return {
    id,
    status: status as AmySuggestionStatus,
    plantName: typeof data.plantName === 'string' ? data.plantName.slice(0, 100) : '',
    summary: typeof data.summary === 'string' ? data.summary.slice(0, 300) : '',
    actorEmail:
      typeof data.actorEmail === 'string' ? data.actorEmail.slice(0, 254) : '',
    actorName: typeof data.actorName === 'string' ? data.actorName.slice(0, 100) : '',
    proposed,
    previous,
    createdAtMs: toEpochMs(data.createdAt, now),
    updatedAtMs: toEpochMs(data.updatedAt, now),
  };
}

export function subscribeAmySuggestions(
  onUpdate: (records: AmySuggestionRecord[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'amySuggestions'),
    orderBy('createdAt', 'desc'),
    limit(25),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const parsed: AmySuggestionRecord[] = [];
      for (const docSnap of snapshot.docs) {
        const record = parseAmySuggestionDoc(
          docSnap.id,
          docSnap.data() as Record<string, unknown>,
        );
        if (record) parsed.push(record);
      }
      onUpdate(parsed);
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, 'amySuggestions');
    },
  );
}

export async function createAmySuggestionInCloud(params: {
  id: string;
  status: 'applied' | 'dismissed';
  plantName: string;
  summary: string;
  actorEmail: string;
  actorName: string;
  proposed: SettingsPatch;
  previous: SettingsPatch;
}): Promise<boolean> {
  const proposed = sanitizeSettingsPatch(params.proposed);
  const previous = sanitizeSettingsPatch(params.previous);
  if (Object.keys(proposed).length === 0 || Object.keys(previous).length === 0) {
    return false;
  }
  const signedInEmail = auth.currentUser?.email?.toLowerCase().trim() ?? '';
  const actorEmail = (signedInEmail || params.actorEmail.toLowerCase().trim()).slice(
    0,
    254,
  );
  if (actorEmail.length < 3) return false;

  const payload = {
    status: params.status,
    plantName: params.plantName.trim().slice(0, 100),
    summary: params.summary.trim().slice(0, 300),
    actorEmail,
    actorName: params.actorName.trim().slice(0, 100),
    proposed,
    previous,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'amySuggestions', params.id), payload);
    return true;
  } catch (error) {
    logFirestoreError(
      error,
      OperationType.CREATE,
      `amySuggestions/${params.id}`,
    );
    return false;
  }
}

export async function updateAmySuggestionStatusInCloud(
  id: string,
  status: 'reverted',
): Promise<boolean> {
  try {
    await updateDoc(doc(db, 'amySuggestions', id), {
      status,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, `amySuggestions/${id}`);
    return false;
  }
}
