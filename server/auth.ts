import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';
import type {
  AuthenticatedMember,
  MemberEntry,
  UserRole,
  VerifiedUser,
} from './types';
import {
  mergeImportedHistoryAndEvents,
  validateSettingsPatch,
  type EngineState,
} from './greenhouseEngine';
import {
  fetchAllMembersFromFirestoreWithOwnerToken,
  fetchMemberFromFirestoreWithUserToken,
  loadDeviceConfigFromFirestoreWithOwnerToken,
  loadFirebaseAppletConfig,
  loadHistoryBackupFromFirestoreWithUserToken,
  loadSettingsFromFirestoreWithUserToken,
  upsertMemberInFirestoreWithOwnerToken,
  type PersistenceScheduler,
} from './storage';

/**
 * Initialize Firebase Admin App ONLY with `projectId` for `verifyIdToken(token)`.
 * Per Firebase Admin SDK guidance, verifying ID tokens needs NO IAM and works
 * on Google-hosted (Starter Tier) projects. We never call Admin Firestore APIs.
 */
const firebaseConfig = loadFirebaseAppletConfig();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

export function getConfiguredOwnerEmail(): string | null {
  const raw = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!raw || !raw.includes('@')) return null;
  return raw;
}

export function extractFirstName(name: string, email: string): string {
  const trimmed = name.trim();
  if (trimmed) {
    return trimmed.split(/\s+/)[0] || trimmed;
  }
  if (email.includes('@')) {
    return email.split('@')[0];
  }
  return 'Member';
}

export async function verifyRequestBearerToken(
  req: Request,
): Promise<VerifiedUser | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email || decoded.email_verified !== true) {
      return null;
    }
    const email = decoded.email.trim().toLowerCase();
    const name = typeof decoded.name === 'string' ? decoded.name.trim() : email;
    const photoUrl =
      typeof decoded.picture === 'string' ? decoded.picture : null;

    return {
      uid: decoded.uid,
      email,
      name,
      firstName: extractFirstName(name, email),
      photoUrl,
      token,
    };
  } catch {
    return null;
  }
}

export class SlidingWindowLimiter {
  private buckets = new Map<string, number[]>();
  private maxRequests: number;
  private windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  allow(key: string, nowMs = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    const arr = this.buckets.get(key) ?? [];
    const recent = arr.filter((t) => t > cutoff);
    if (recent.length >= this.maxRequests) {
      this.buckets.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.buckets.set(key, recent);
    if (this.buckets.size > 2000) {
      // Bound memory
      for (const [k, v] of this.buckets) {
        if (v.length === 0 || v[v.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }
    return true;
  }
}

export interface AuthedRequest extends Request {
  verifiedUser?: VerifiedUser;
  member?: AuthenticatedMember;
}

const memberCacheFetchedAt = new Map<string, number>();
let ownerHydratedFromFirestore = false;

export async function resolveMemberRole(
  user: VerifiedUser,
  state: EngineState,
  persistence: PersistenceScheduler,
): Promise<
  | { status: 'owner_not_configured' }
  | { status: 'not_approved' }
  | { status: 'approved'; member: AuthenticatedMember }
> {
  const ownerEmail = getConfiguredOwnerEmail();
  if (!ownerEmail) {
    return { status: 'owner_not_configured' };
  }

  if (user.email === ownerEmail) {
    const existing = state.members[user.email];
    const ownerEntry: MemberEntry = {
      email: user.email,
      name: user.name.slice(0, 100),
      role: 'owner',
      addedAt: existing?.addedAt ?? Math.floor(Date.now() / 1000),
    };
    if (!existing || existing.name !== ownerEntry.name || existing.role !== 'owner') {
      state.members[user.email] = ownerEntry;
      persistence.saveImmediate();
      void upsertMemberInFirestoreWithOwnerToken(ownerEntry, user.token);
    }

    // Hydrate existing cloud members, device key, settings & history backup once when owner connects after a fresh restart
    if (!ownerHydratedFromFirestore) {
      ownerHydratedFromFirestore = true;
      void (async () => {
        const cloudMembers = await fetchAllMembersFromFirestoreWithOwnerToken(
          user.token,
        );
        if (cloudMembers) {
          let changed = false;
          for (const m of cloudMembers) {
            if (!state.members[m.email]) {
              state.members[m.email] = m;
              changed = true;
            }
          }
          if (changed) persistence.saveImmediate();
        }
        if (!state.deviceKeyHash) {
          const cloudDevice = await loadDeviceConfigFromFirestoreWithOwnerToken(
            user.token,
          );
          if (cloudDevice && !state.deviceKeyHash) {
            state.deviceKeyHash = cloudDevice.keyHash;
            state.deviceKeyCreatedAt = cloudDevice.createdAt;
            persistence.saveImmediate();
          }
        }
        if (state.settingsRev === 0) {
          const cloudSettings = await loadSettingsFromFirestoreWithUserToken(
            user.token,
          );
          if (cloudSettings && cloudSettings.rev > state.settingsRev) {
            const validated = validateSettingsPatch(
              cloudSettings.values,
              state.settings,
            );
            if (validated.ok) {
              state.settings = validated.merged;
              state.settingsRev = cloudSettings.rev;
              persistence.saveImmediate();
            }
          }
        }
        const cloudBackup = await loadHistoryBackupFromFirestoreWithUserToken(
          user.token,
        );
        if (cloudBackup) {
          state.lastCloudBackupAt = cloudBackup.savedAt;
          const merged = mergeImportedHistoryAndEvents(
            state,
            cloudBackup,
            Date.now(),
          );
          if (merged.ok && (merged.addedHistory > 0 || merged.addedEvents > 0)) {
            persistence.saveImmediate();
          }
        }
      })();
    }

    return {
      status: 'approved',
      member: { ...user, role: 'owner' },
    };
  }

  // Non-owner: check in-memory members cache (60s TTL) + user-token Firestore check
  const nowMs = Date.now();
  const cachedEntry = state.members[user.email];
  const lastFetched = memberCacheFetchedAt.get(user.email) ?? 0;

  if (cachedEntry && nowMs - lastFetched < 60_000) {
    return {
      status: 'approved',
      member: { ...user, role: cachedEntry.role },
    };
  }

  // Verify against Firestore using the user's own verified ID token (allowed by firestore.rules)
  const cloudEntry = await fetchMemberFromFirestoreWithUserToken(
    user.email,
    user.token,
  );
  memberCacheFetchedAt.set(user.email, nowMs);

  if (cloudEntry) {
    state.members[user.email] = {
      ...cloudEntry,
      name: cloudEntry.name || user.name.slice(0, 100),
    };
    persistence.saveImmediate();
    return {
      status: 'approved',
      member: { ...user, role: cloudEntry.role },
    };
  }

  if (cachedEntry) {
    // Still present in local owner-managed table (e.g. if Firestore REST was briefly unreachable)
    return {
      status: 'approved',
      member: { ...user, role: cachedEntry.role },
    };
  }

  return { status: 'not_approved' };
}

export function createAuthMiddleware(
  state: EngineState,
  persistence: PersistenceScheduler,
  apiLimiter: SlidingWindowLimiter,
  allowedRoles: UserRole[] | 'any-signed-in',
) {
  return async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const verified = await verifyRequestBearerToken(req);
    if (!verified) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    if (!apiLimiter.allow(verified.email)) {
      res.status(429).json({ error: 'Too many requests. Slow down a little.' });
      return;
    }

    req.verifiedUser = verified;
    if (allowedRoles === 'any-signed-in') {
      next();
      return;
    }

    const resolved = await resolveMemberRole(verified, state, persistence);
    if (resolved.status === 'owner_not_configured') {
      res.status(503).json({ error: 'owner_not_configured' });
      return;
    }
    if (resolved.status === 'not_approved') {
      res.status(403).json({ error: 'not_approved' });
      return;
    }

    if (!allowedRoles.includes(resolved.member.role)) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }

    req.member = resolved.member;
    next();
  };
}
