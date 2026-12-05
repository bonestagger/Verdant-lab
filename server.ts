import 'dotenv/config';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  applyClientSettingsUpdate,
  buildCompactedCloudBackup,
  buildFullJsonBackup,
  buildStateResponse,
  checkOfflineTransition,
  countHistoryPoints,
  createEngineState,
  enqueueCommand,
  generateDeviceKey,
  handleDeviceSync,
  mergeImportedHistoryAndEvents,
  queryHistory,
  validateDeviceSyncBody,
  verifyDeviceKey,
} from './server/greenhouseEngine';
import {
  PersistenceScheduler,
  deleteMemberInFirestoreWithOwnerToken,
  loadHistoryBackupFromFirestoreWithUserToken,
  loadPersistedDiskState,
  saveDeviceConfigInFirestoreWithOwnerToken,
  saveHistoryBackupInFirestoreWithUserToken,
  saveSettingsInFirestoreWithUserToken,
  upsertMemberInFirestoreWithOwnerToken,
} from './server/storage';
import {
  type AuthedRequest,
  SlidingWindowLimiter,
  createAuthMiddleware,
  getConfiguredOwnerEmail,
  resolveMemberRole,
} from './server/auth';
import { runAmyChat } from './server/amy';
import type { MemberEntry } from './server/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function startServer(): Promise<void> {
  const app = express();

  // Required by Section 9.1 (Cloud Run / reverse proxy IP extraction)
  app.set('trust proxy', 1);

  // Standard security headers (allow AI Studio iframe preview & Google Sign-In popups)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );

  // Hydrate persisted state from disk into single-instance memory
  const persisted = loadPersistedDiskState();
  const state = createEngineState(persisted);
  const persistence = new PersistenceScheduler(state);

  // Rate limiters (Section 9.6)
  const deviceSyncLimiter = new SlidingWindowLimiter(5, 1_000); // 5 req/s per IP
  const apiLimiter = new SlidingWindowLimiter(20, 1_000); // 20 req/s per user
  const aiLimiter = new SlidingWindowLimiter(10, 60_000); // 10 req/min per user

  const requireSignedIn = createAuthMiddleware(
    state,
    persistence,
    apiLimiter,
    'any-signed-in',
  );
  const requireMember = createAuthMiddleware(state, persistence, apiLimiter, [
    'owner',
    'controller',
    'viewer',
  ]);
  const requireController = createAuthMiddleware(
    state,
    persistence,
    apiLimiter,
    ['owner', 'controller'],
  );
  const requireOwner = createAuthMiddleware(state, persistence, apiLimiter, [
    'owner',
  ]);

  const json8kb = express.json({ limit: '8kb' });
  const json100kb = express.json({ limit: '100kb' });
  const json2mb = express.json({ limit: '2mb' });

  // 1. Public health check (no auth, reveals only ok + unix seconds)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, time: Math.floor(Date.now() / 1000) });
  });

  // 2. ESP32 HTTPS sync (every 3s, authenticated with X-Device-Key header)
  app.post(
    '/api/device/sync',
    (req: Request, res: Response, next: NextFunction) => {
      const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
      if (!deviceSyncLimiter.allow(ipKey)) {
        res.status(429).json({ ok: false });
        return;
      }
      const rawKey = req.header('X-Device-Key');
      if (!verifyDeviceKey(rawKey, state.deviceKeyHash)) {
        res.status(401).json({ ok: false });
        return;
      }
      next();
    },
    json8kb,
    (req: Request, res: Response) => {
      const validated = validateDeviceSyncBody(req.body);
      if (!validated.ok) {
        res.status(400).json({ ok: false });
        return;
      }

      const syncNowMs = Date.now();
      const result = handleDeviceSync(state, validated.data, syncNowMs);
      if (result.settingsChanged) {
        persistence.saveImmediate();
      } else if (result.eventsChanged) {
        persistence.scheduleEventsSave();
      }
      if (result.historyFlushed) {
        persistence.markHistoryDirty();
      }

      res.json(result.reply);
    },
  );

  // 3. Current signed-in user role resolution
  app.get(
    '/api/me',
    requireSignedIn,
    async (req: AuthedRequest, res: Response) => {
      const verified = req.verifiedUser!;
      const resolved = await resolveMemberRole(verified, state, persistence);
      if (resolved.status === 'owner_not_configured') {
        res.status(503).json({ error: 'owner_not_configured' });
        return;
      }
      if (resolved.status === 'not_approved') {
        res.status(403).json({ error: 'not_approved' });
        return;
      }
      res.json({
        role: resolved.member.role,
        name: resolved.member.name,
        firstName: resolved.member.firstName,
        email: resolved.member.email,
        photoUrl: resolved.member.photoUrl,
      });
    },
  );

  // 4. Live greenhouse state (polled every 2s by approved members)
  app.get('/api/state', requireMember, (_req: AuthedRequest, res: Response) => {
    const beforeCount = state.events.length;
    const payload = buildStateResponse(state, Date.now());
    if (state.events.length !== beforeCount) {
      persistence.scheduleEventsSave();
    }
    res.json(payload);
  });

  // 5. Queue a command for the ESP32 (owner, controller)
  app.post(
    '/api/command',
    requireController,
    json100kb,
    (req: AuthedRequest, res: Response) => {
      const member = req.member!;
      const result = enqueueCommand(
        state,
        req.body,
        member.firstName,
        member.email,
        Date.now(),
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      persistence.scheduleEventsSave();
      res.json({
        ok: true,
        seq: result.command.seq,
        pending: state.commandQueue.length,
      });
    },
  );

  // 6. Update greenhouse settings (owner, controller)
  app.post(
    '/api/settings',
    requireController,
    json100kb,
    async (req: AuthedRequest, res: Response) => {
      const member = req.member!;
      const result = applyClientSettingsUpdate(
        state,
        req.body,
        member.firstName,
        Date.now(),
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      persistence.saveImmediate();
      void saveSettingsInFirestoreWithUserToken(
        result.rev,
        result.settings,
        member.token,
      );
      res.json({
        settings: result.settings,
        rev: result.rev,
      });
    },
  );

  // 7. Historical chart points (1h / 24h / 7d)
  app.get('/api/history', requireMember, (req: AuthedRequest, res: Response) => {
    const range = String(req.query.range || '24h');
    if (range !== '1h' && range !== '24h' && range !== '7d') {
      res.status(400).json({ error: 'range must be 1h, 24h, or 7d.' });
      return;
    }
    const points = queryHistory(state, range, Date.now());
    res.json({ points });
  });

  // 8. Members management (owner only)
  app.get('/api/members', requireOwner, (_req: AuthedRequest, res: Response) => {
    const ownerEmail = getConfiguredOwnerEmail();
    const list = Object.values(state.members).sort((a, b) => {
      if (a.role === 'owner' || a.email === ownerEmail) return -1;
      if (b.role === 'owner' || b.email === ownerEmail) return 1;
      return a.email.localeCompare(b.email);
    });
    res.json({ members: list });
  });

  app.post(
    '/api/members',
    requireOwner,
    json100kb,
    async (req: AuthedRequest, res: Response) => {
      const owner = req.member!;
      const ownerEmail = getConfiguredOwnerEmail();
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null;
      if (!body) {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }

      const rawEmail =
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const role = body.role;
      const name =
        typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';

      if (!rawEmail || rawEmail.length > 254 || !EMAIL_RE.test(rawEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (role !== 'controller' && role !== 'viewer') {
        res
          .status(400)
          .json({ error: 'Role must be "controller" or "viewer".' });
        return;
      }
      if (ownerEmail && rawEmail === ownerEmail) {
        res
          .status(400)
          .json({ error: 'The owner account cannot be modified or demoted.' });
        return;
      }

      const existing = state.members[rawEmail];
      const entry: MemberEntry = {
        email: rawEmail,
        name: name || existing?.name || '',
        role,
        addedAt: existing?.addedAt ?? Math.floor(Date.now() / 1000),
      };
      state.members[rawEmail] = entry;
      persistence.saveImmediate();
      await upsertMemberInFirestoreWithOwnerToken(entry, owner.token);
      res.json({ member: entry });
    },
  );

  const handleDeleteMember = async (
    req: AuthedRequest,
    res: Response,
  ): Promise<void> => {
    const owner = req.member!;
    const ownerEmail = getConfiguredOwnerEmail();
    const rawEmail =
      (typeof req.params.email === 'string' && req.params.email) ||
      (typeof req.query.email === 'string' && req.query.email) ||
      (req.body &&
      typeof req.body === 'object' &&
      typeof (req.body as Record<string, unknown>).email === 'string'
        ? String((req.body as Record<string, unknown>).email)
        : '');

    const normalized = decodeURIComponent(rawEmail).trim().toLowerCase();
    if (!normalized || !EMAIL_RE.test(normalized)) {
      res.status(400).json({ error: 'Please specify a valid member email.' });
      return;
    }
    if (ownerEmail && normalized === ownerEmail) {
      res.status(400).json({ error: 'The owner cannot be removed.' });
      return;
    }

    delete state.members[normalized];
    persistence.saveImmediate();
    await deleteMemberInFirestoreWithOwnerToken(normalized, owner.token);
    res.json({ ok: true });
  };

  app.delete('/api/members', requireOwner, json100kb, (req, res) => {
    void handleDeleteMember(req as AuthedRequest, res);
  });
  app.delete('/api/members/:email', requireOwner, (req, res) => {
    void handleDeleteMember(req as AuthedRequest, res);
  });

  // 9. Device key status & one-time generation (owner only)
  app.get('/api/device', requireOwner, (_req: AuthedRequest, res: Response) => {
    res.json({
      hasKey: Boolean(state.deviceKeyHash),
      createdAt: state.deviceKeyCreatedAt,
    });
  });

  app.post(
    '/api/device/key',
    requireOwner,
    async (req: AuthedRequest, res: Response) => {
      const owner = req.member!;
      const { rawKey, keyHash } = generateDeviceKey();
      const createdAt = Math.floor(Date.now() / 1000);
      state.deviceKeyHash = keyHash;
      state.deviceKeyCreatedAt = createdAt;
      persistence.saveImmediate();
      await saveDeviceConfigInFirestoreWithOwnerToken(
        keyHash,
        createdAt,
        owner.token,
      );
      // Returned ONCE; never logged anywhere
      res.json({ key: rawKey, createdAt });
    },
  );

  // 9b. Cloud & JSON Backup / Restore (keeps history & events safe across ephemeral restarts)
  app.get(
    '/api/backup/status',
    requireMember,
    (_req: AuthedRequest, res: Response) => {
      res.json({
        historyPointsCount: countHistoryPoints(state),
        eventsCount: state.events.length,
        lastCloudBackupAt: state.lastCloudBackupAt,
      });
    },
  );

  app.get('/api/backup', requireOwner, (_req: AuthedRequest, res: Response) => {
    res.json(buildFullJsonBackup(state, Date.now()));
  });

  app.post(
    '/api/backup/import',
    requireOwner,
    json2mb,
    (req: AuthedRequest, res: Response) => {
      const merged = mergeImportedHistoryAndEvents(state, req.body, Date.now());
      if (!merged.ok) {
        res.status(400).json({ error: merged.error });
        return;
      }
      persistence.saveImmediate();
      res.json(merged);
    },
  );

  app.post(
    '/api/backup/cloud',
    requireController,
    async (req: AuthedRequest, res: Response) => {
      const member = req.member!;
      const snapshot = buildCompactedCloudBackup(state, Date.now());
      const result = await saveHistoryBackupInFirestoreWithUserToken(
        snapshot,
        member.token,
      );
      if (!result.ok) {
        res.status(502).json({ error: result.error });
        return;
      }
      state.lastCloudBackupAt = snapshot.savedAt;
      res.json({
        ok: true,
        savedAt: snapshot.savedAt,
        historyCount: snapshot.history.length,
        eventCount: snapshot.events.length,
      });
    },
  );

  app.post(
    '/api/backup/cloud/restore',
    requireOwner,
    async (req: AuthedRequest, res: Response) => {
      const owner = req.member!;
      const cloudBackup = await loadHistoryBackupFromFirestoreWithUserToken(
        owner.token,
      );
      if (!cloudBackup) {
        res
          .status(404)
          .json({ error: 'No cloud backup found in Firestore yet.' });
        return;
      }
      const merged = mergeImportedHistoryAndEvents(
        state,
        cloudBackup,
        Date.now(),
      );
      if (!merged.ok) {
        res.status(400).json({ error: merged.error });
        return;
      }
      state.lastCloudBackupAt = cloudBackup.savedAt;
      persistence.saveImmediate();
      res.json({
        ok: true,
        savedAt: cloudBackup.savedAt,
        addedHistory: merged.addedHistory,
        addedEvents: merged.addedEvents,
        totalHistory: merged.totalHistory,
        totalEvents: merged.totalEvents,
      });
    },
  );

  // 10. Amy AI chat (server-side context + Gemini Flash, 10 req/min per person)
  app.post(
    '/api/ai/chat',
    requireMember,
    json100kb,
    async (req: AuthedRequest, res: Response) => {
      const member = req.member!;
      if (!aiLimiter.allow(member.email)) {
        res
          .status(429)
          .json({ error: 'Too many questions at once. Slow down a little.' });
        return;
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null;
      if (!body || typeof body.message !== 'string' || !body.message.trim()) {
        res.status(400).json({ error: 'Please type or say a question first.' });
        return;
      }

      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const history = rawHistory
        .slice(-10)
        .filter(
          (item): item is { role: 'user' | 'assistant'; text: string } =>
            Boolean(
              item &&
                typeof item === 'object' &&
                ((item as { role?: unknown }).role === 'user' ||
                  (item as { role?: unknown }).role === 'assistant') &&
                typeof (item as { text?: unknown }).text === 'string',
            ),
        );

      const plantName =
        typeof body.plantName === 'string' ? body.plantName.slice(0, 100) : '';
      const activeStageName =
        typeof body.activeStageName === 'string'
          ? body.activeStageName.slice(0, 60)
          : null;
      const voiceMode = body.voiceMode === true;
      const language =
        typeof body.language === 'string'
          ? body.language.slice(0, 24)
          : undefined;

      const result = await runAmyChat({
        state,
        member,
        message: body.message,
        history,
        plantName,
        activeStageName,
        voiceMode,
        language,
      });

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ text: result.text });
    },
  );

  // 11. Anything else under /api/* is 404 (Section 9.1)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Clean JSON / body-too-large error handler (never logs body or crashes)
  app.use(
    (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
      const errObj = err as { status?: number; type?: string } | null;
      const isPayloadTooLarge =
        errObj?.status === 413 || errObj?.type === 'entity.too.large';
      const isBadJson =
        errObj?.status === 400 || errObj?.type === 'entity.parse.failed';

      if (req.path === '/api/device/sync') {
        res.status(isPayloadTooLarge ? 413 : 400).json({ ok: false });
        return;
      }
      if (isPayloadTooLarge) {
        res.status(413).json({ error: 'Request payload is too large.' });
        return;
      }
      if (isBadJson) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      res.status(500).json({ error: 'Internal server error.' });
    },
  );

  // Monitor 15-second device offline transitions proactively
  const offlineCheckTimer = setInterval(() => {
    if (checkOfflineTransition(state, Date.now())) {
      persistence.scheduleEventsSave();
    }
  }, 1_000);

  // Serve built React app in production or Vite middleware in dev
  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verdant v3 server listening on http://localhost:${PORT}`);
  });

  // Flush history and events cleanly on shutdown (Section 12)
  const shutdown = () => {
    clearInterval(offlineCheckTimer);
    persistence.flushOnShutdown();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2_000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'unknown error');
  process.exit(1);
});
