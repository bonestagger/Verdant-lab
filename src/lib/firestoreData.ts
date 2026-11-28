import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import type {
  StageProfile,
  TempUnit,
  ThemePreference,
  VoiceSettings,
} from '../types/greenhouse';
import { db } from './firebase';

export interface CloudUserPreferences {
  tempUnit?: TempUnit;
  themePref?: ThemePreference;
  plantName?: string;
  voiceSettings?: VoiceSettings;
  customStages?: StageProfile[];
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
    return prefs;
  } catch {
    // Graceful fallback to localStorage when Firestore is unavailable
    return null;
  }
}

export async function saveUserPreferences(
  uid: string,
  prefs: CloudUserPreferences,
): Promise<void> {
  const payload = {
    tempUnit: prefs.tempUnit,
    themePref: prefs.themePref,
    plantName: (prefs.plantName ?? '').slice(0, 100),
    voiceSettings: prefs.voiceSettings,
    customStages: (prefs.customStages ?? []).slice(0, 4),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid), payload, { merge: true });
  } catch {
    // Graceful fallback: localStorage still persists preferences when Firestore is offline
  }
}
