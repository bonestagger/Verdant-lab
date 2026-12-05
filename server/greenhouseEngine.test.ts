import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_COOLDOWN_MS,
  COMMAND_MAX_AGE_MS,
  DEVICE_ONLINE_TIMEOUT_MS,
  applyClientSettingsUpdate,
  buildCompactedCloudBackup,
  buildFullJsonBackup,
  buildStateResponse,
  checkOfflineTransition,
  createEngineState,
  enqueueCommand,
  generateDeviceKey,
  handleDeviceSync,
  hashDeviceKey,
  isDeviceOnline,
  mergeImportedHistoryAndEvents,
  queryHistory,
  validateCommandInput,
  validateDeviceSyncBody,
  verifyDeviceKey,
} from './greenhouseEngine';

function makeValidSync(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ESP32-GG-1A2B',
    fw: '3.3.3',
    ip: '192.168.1.42',
    rssi: -58,
    uptime: 1200,
    temp: 25.4,
    hum: 62.0,
    soil: 48,
    soilRaw: 2150,
    soilOk: true,
    light: 66,
    vpd: 1.05,
    waterTank: true,
    fertTank: true,
    calDry: 3200,
    calWet: 1400,
    lid: 'closed',
    water: false,
    fert: false,
    grow: false,
    mode: 'auto',
    cmdAck: 0,
    settingsRev: 0,
    events: [],
    ...overrides,
  };
}

test('device key hashing and timing-safe verification + key rotation', () => {
  const first = generateDeviceKey();
  assert.ok(first.rawKey.length >= 30);
  assert.equal(first.keyHash, hashDeviceKey(first.rawKey));
  assert.equal(verifyDeviceKey(first.rawKey, first.keyHash), true);
  assert.equal(verifyDeviceKey('wrong-key', first.keyHash), false);
  assert.equal(verifyDeviceKey(undefined, first.keyHash), false);
  assert.equal(verifyDeviceKey(first.rawKey, null), false);

  const rotated = generateDeviceKey();
  assert.equal(verifyDeviceKey(first.rawKey, rotated.keyHash), false);
  assert.equal(verifyDeviceKey(rotated.rawKey, rotated.keyHash), true);
});

test('validateDeviceSyncBody validates ranges, allows null temp/hum, truncates strings', () => {
  const okRes = validateDeviceSyncBody(
    makeValidSync({
      temp: null,
      hum: null,
      id: 'A'.repeat(60),
      events: ['  Watering 5 s  ', 'B'.repeat(200)],
    }),
  );
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.data.temp, null);
    assert.equal(okRes.data.hum, null);
    assert.equal(okRes.data.id.length, 32);
    assert.equal(okRes.data.events.length, 2);
    assert.equal(okRes.data.events[1].length, 120);
  }

  assert.equal(validateDeviceSyncBody(makeValidSync({ temp: 120 })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ soil: 105 })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ lid: 'half' })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ mode: 'turbo' })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ vpd: -1 })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ waterTank: 'yes' })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ calDry: 5000 })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ calWet: 1200.5 })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ grow: 'yes' })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ grow: 1 })).ok, false);
  assert.equal(validateDeviceSyncBody('not-an-object').ok, false);

  // Null vpd, false tank flags, grow boolean, and unknown extra fields (including legacy soilTemp) are accepted & ignored
  const v331Sync = validateDeviceSyncBody(
    makeValidSync({
      soilTemp: 999,
      unknownExtra: 'ignored',
      vpd: null,
      waterTank: false,
      fertTank: false,
      grow: true,
    }),
  );
  assert.equal(v331Sync.ok, true);
  if (v331Sync.ok) {
    assert.equal('soilTemp' in v331Sync.data, false);
    assert.equal(v331Sync.data.vpd, null);
    assert.equal(v331Sync.data.waterTank, false);
    assert.equal(v331Sync.data.fertTank, false);
    assert.equal(v331Sync.data.grow, true);
  }
});

test('15-second offline timeout, single offline alert, and back-online info event', () => {
  const state = createEngineState();
  const t0 = 1_790_000_000_000;
  const parsed = validateDeviceSyncBody(makeValidSync());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  handleDeviceSync(state, parsed.data, t0);
  assert.equal(isDeviceOnline(state.lastSeenMs, t0 + 14_000), true);
  assert.equal(checkOfflineTransition(state, t0 + 14_000), false);

  assert.equal(isDeviceOnline(state.lastSeenMs, t0 + DEVICE_ONLINE_TIMEOUT_MS + 1000), false);
  assert.equal(checkOfflineTransition(state, t0 + DEVICE_ONLINE_TIMEOUT_MS + 1000), true);
  // Second check does not duplicate the offline alert
  assert.equal(checkOfflineTransition(state, t0 + DEVICE_ONLINE_TIMEOUT_MS + 5000), false);
  assert.equal(
    state.events.filter((e) => e.level === 'alert' && e.text.includes('offline')).length,
    1,
  );

  // Syncing again clears offline alert and records back-online info event
  handleDeviceSync(state, parsed.data, t0 + 30_000);
  assert.equal(state.offlineAlertActive, false);
  assert.equal(state.events[0].level, 'info');
  assert.ok(state.events[0].text.toLowerCase().includes('back online'));
});

test('enqueueCommand enforces offline 409, pump 2s cooldown 429, stop purge, and seq order', () => {
  const state = createEngineState();
  const t0 = 1_790_000_000_000;

  // Offline rejects with 409 and does not queue
  const offlineRes = enqueueCommand(state, { cmd: 'water', seconds: 5 }, 'Alex', 'alex@example.com', t0);
  assert.equal(offlineRes.ok, false);
  if (!offlineRes.ok) {
    assert.equal(offlineRes.status, 409);
    assert.equal(offlineRes.error, 'device_offline');
  }
  assert.equal(state.commandQueue.length, 0);

  // Bring device online
  const parsed = validateDeviceSyncBody(makeValidSync());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  handleDeviceSync(state, parsed.data, t0);

  // Queue water command
  const q1 = enqueueCommand(state, { cmd: 'water', seconds: 4 }, 'Alex', 'alex@example.com', t0 + 500);
  assert.equal(q1.ok, true);

  // Immediate second pump command from same user rejected with 429
  const q2 = enqueueCommand(state, { cmd: 'fert', seconds: 2 }, 'Alex', 'alex@example.com', t0 + 1000);
  assert.equal(q2.ok, false);
  if (!q2.ok) assert.equal(q2.status, 429);

  // After 2s cooldown, fert succeeds
  const q3 = enqueueCommand(state, { cmd: 'fert', seconds: 2 }, 'Alex', 'alex@example.com', t0 + 2600);
  assert.equal(q3.ok, true);

  // Lid command is also queued
  const q4 = enqueueCommand(state, { cmd: 'lid', state: 'open' }, 'Alex', 'alex@example.com', t0 + 2700);
  assert.equal(q4.ok, true);
  assert.equal(state.commandQueue.length, 3);

  // Stop command removes undelivered water/fert but keeps lid and appends stop with strictly greater seq
  const qStop = enqueueCommand(state, { cmd: 'stop' }, 'Alex', 'alex@example.com', t0 + 2800);
  assert.equal(qStop.ok, true);
  assert.deepEqual(
    state.commandQueue.map((c) => c.cmd),
    ['lid', 'stop'],
  );
  if (q4.ok && qStop.ok) {
    assert.ok(qStop.command.seq > q4.command.seq);
  }

  // Device sync delivers commands with ageMs, and cmdAck clears them; expired commands (>30s) are dropped
  const sync1 = handleDeviceSync(state, parsed.data, t0 + 3000);
  assert.equal(sync1.reply.commands.length, 2);
  assert.equal(sync1.reply.commands[0].ageMs, 300);

  const ackSeq = sync1.reply.commands[1].seq;
  const parsedAck = validateDeviceSyncBody(makeValidSync({ cmdAck: ackSeq }));
  assert.equal(parsedAck.ok, true);
  if (!parsedAck.ok) return;
  const sync2 = handleDeviceSync(state, parsedAck.data, t0 + 4000);
  assert.equal(sync2.reply.commands.length, 0);

  // Command older than 30s is dropped
  enqueueCommand(state, { cmd: 'lid', state: 'close' }, 'Alex', 'alex@example.com', t0 + 5000);
  const stateResp = buildStateResponse(state, t0 + 5000 + COMMAND_MAX_AGE_MS + 1000);
  assert.equal(stateResp.pending, 0);
});

test('validateCommandInput rejects bad seconds, states, modes, and calibrate targets', () => {
  assert.equal(validateCommandInput({ cmd: 'water', seconds: 16 }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'water', seconds: 2.5 }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'lid', state: 'half' }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'mode', value: 'off' }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'growlight' }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'calibrate', target: 'soilDry' }).ok, true);
  assert.equal(validateCommandInput({ cmd: 'calibrate', target: 'soilWet' }).ok, true);
  assert.equal(
    validateCommandInput({ cmd: 'calibrate', target: 'soilDry', extra: 1 }).ok,
    false,
  );
  assert.equal(validateCommandInput({ cmd: 'calibrate', target: 'ldrDark' }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'calibrate' }).ok, false);
  assert.equal(validateCommandInput({ cmd: 'stop' }).ok, true);
});

test('applyClientSettingsUpdate rejects invalid values (400, no clamping) and syncs via settingsRev', () => {
  const state = createEngineState();
  const t0 = 1_790_000_000_000;

  // Out of range rejected with 400
  const badRange = applyClientSettingsUpdate(state, { soilDryPct: 95 }, 'Sam', t0);
  assert.equal(badRange.ok, false);
  assert.equal(state.settingsRev, 0);

  // Bad open/close gap rejected with 400
  const badGap = applyClientSettingsUpdate(
    state,
    { tempOpenC: 28, tempCloseC: 28 },
    'Sam',
    t0,
  );
  assert.equal(badGap.ok, false);

  const badHumGap = applyClientSettingsUpdate(
    state,
    { humOpenPct: 75, humClosePct: 72 },
    'Sam',
    t0,
  );
  assert.equal(badHumGap.ok, false);

  // Valid patch increments settingsRev
  const okPatch = applyClientSettingsUpdate(
    state,
    { soilDryPct: 45, waterSeconds: 6 },
    'Sam',
    t0,
  );
  assert.equal(okPatch.ok, true);
  assert.equal(state.settingsRev, 1);

  // Device with older settingsRev (0) receives server settings + rev 1
  const devOld = validateDeviceSyncBody(makeValidSync({ settingsRev: 0 }));
  assert.equal(devOld.ok, true);
  if (!devOld.ok) return;
  const repOld = handleDeviceSync(state, devOld.data, t0 + 1000);
  assert.equal(repOld.reply.settingsRev, 1);
  assert.equal(repOld.reply.settings?.soilDryPct, 45);

  // Device with newer settingsRev (2) adopts clamped device settings on server
  const devNew = validateDeviceSyncBody(
    makeValidSync({
      settingsRev: 2,
      settings: { soilDryPct: 999, waterSeconds: 7 },
    }),
  );
  assert.equal(devNew.ok, true);
  if (!devNew.ok) return;
  const repNew = handleDeviceSync(state, devNew.data, t0 + 2000);
  assert.equal(repNew.reply.settings, undefined);
  assert.equal(state.settingsRev, 2);
  assert.equal(state.settings.soilDryPct, 90);
  assert.equal(state.settings.waterSeconds, 7);
});

test('v3.3.3 grow light settings validate integer ranges, midnight wrap, and sync with ESP32', () => {
  const state = createEngineState();
  const t0 = 1_790_000_000_000;

  // Reject out-of-range and non-integer grow light values with 400
  const invalidPatches: Array<Record<string, unknown>> = [
    { growMode: -1 },
    { growMode: 3 },
    { growMode: 1.5 },
    { growMode: 'auto' },
    { growBright: 4 },
    { growBright: 101 },
    { growBright: 50.5 },
    { growOnBelowPct: 4 },
    { growOnBelowPct: 81 },
    { growStartHour: -1 },
    { growStartHour: 24 },
    { growEndHour: 24 },
    { growEndHour: 12.2 },
    { growColor: -1 },
    { growColor: 3 },
  ];
  for (const patch of invalidPatches) {
    const res = applyClientSettingsUpdate(state, patch, 'Owner', t0);
    assert.equal(res.ok, false, `Expected invalid patch ${JSON.stringify(patch)} to be rejected`);
  }
  assert.equal(state.settingsRev, 0);

  // Valid patch including midnight-wrapping hours (start 22 -> end 6) succeeds and increments settingsRev
  const okPatch = applyClientSettingsUpdate(
    state,
    {
      growMode: 2,
      growBright: 85,
      growOnBelowPct: 45,
      growStartHour: 22,
      growEndHour: 6,
      growColor: 2,
    },
    'Owner',
    t0,
  );
  assert.equal(okPatch.ok, true);
  assert.equal(state.settingsRev, 1);
  assert.equal(state.settings.growMode, 2);
  assert.equal(state.settings.growBright, 85);
  assert.equal(state.settings.growOnBelowPct, 45);
  assert.equal(state.settings.growStartHour, 22);
  assert.equal(state.settings.growEndHour, 6);
  assert.equal(state.settings.growColor, 2);

  // ESP32 at older rev receives grow light settings; grow telemetry returned in GET /api/state
  const devOld = validateDeviceSyncBody(makeValidSync({ settingsRev: 0, grow: true }));
  assert.equal(devOld.ok, true);
  if (!devOld.ok) return;
  const rep = handleDeviceSync(state, devOld.data, t0 + 1000);
  assert.equal(rep.reply.settingsRev, 1);
  assert.equal(rep.reply.settings?.growMode, 2);
  assert.equal(rep.reply.settings?.growBright, 85);
  assert.equal(rep.reply.settings?.growStartHour, 22);
  assert.equal(rep.reply.settings?.growEndHour, 6);
  assert.equal(rep.reply.settings?.growColor, 2);

  const apiState = buildStateResponse(state, t0 + 1500);
  assert.equal(apiState.telemetry?.grow, true);
  assert.equal(apiState.settings.growMode, 2);

  // ESP32 with newer rev adopts clamped grow light settings on server
  const devNew = validateDeviceSyncBody(
    makeValidSync({
      settingsRev: 2,
      grow: false,
      settings: {
        growMode: 1,
        growBright: 200,
        growOnBelowPct: 1,
        growStartHour: 7,
        growEndHour: 21,
        growColor: 1,
      },
    }),
  );
  assert.equal(devNew.ok, true);
  if (!devNew.ok) return;
  handleDeviceSync(state, devNew.data, t0 + 2000);
  assert.equal(state.settingsRev, 2);
  assert.equal(state.settings.growBright, 100);
  assert.equal(state.settings.growOnBelowPct, 5);
  assert.equal(state.settings.growColor, 1);
  assert.equal(state.telemetry?.grow, false);
});

test('server-side alerts respect 30-min cooldown and once-per-outage soilOk rule', () => {
  const state = createEngineState();
  const t0 = 1_790_000_000_000;

  const dryHigh = validateDeviceSyncBody(
    makeValidSync({ soil: 20, soilOk: true, temp: 37.5, hum: 94 }),
  );
  assert.equal(dryHigh.ok, true);
  if (!dryHigh.ok) return;

  handleDeviceSync(state, dryHigh.data, t0);
  assert.equal(state.events.filter((e) => e.level === 'alert').length, 3);

  // Within 30 min cooldown -> no duplicate alerts
  handleDeviceSync(state, dryHigh.data, t0 + 5 * 60_000);
  assert.equal(state.events.filter((e) => e.level === 'alert').length, 3);

  // After 30 min cooldown -> alerts fire again
  handleDeviceSync(state, dryHigh.data, t0 + ALERT_COOLDOWN_MS + 1000);
  assert.equal(state.events.filter((e) => e.level === 'alert').length, 6);

  // soilOk false fires once per episode until restored
  const unplugged = validateDeviceSyncBody(makeValidSync({ soilOk: false, soil: 0 }));
  assert.equal(unplugged.ok, true);
  if (!unplugged.ok) return;
  handleDeviceSync(state, unplugged.data, t0 + ALERT_COOLDOWN_MS + 2000);
  handleDeviceSync(state, unplugged.data, t0 + ALERT_COOLDOWN_MS + 5000);
  assert.equal(
    state.events.filter((e) => e.text.includes('unplugged')).length,
    1,
  );
});

test('minute-averaged history and 7d 10-minute server downsampling + 60s cache', () => {
  const state = createEngineState();
  // Aligned to exact 10-minute boundary
  const baseMs = Math.floor(1_790_000_000_000 / 600_000) * 600_000;

  const s1 = validateDeviceSyncBody(makeValidSync({ temp: 20, hum: 50, soil: 40, light: 60 }));
  const s2 = validateDeviceSyncBody(makeValidSync({ temp: 24, hum: 60, soil: 50, light: 70 }));
  const s3 = validateDeviceSyncBody(makeValidSync({ temp: 28, hum: 70, soil: 60, light: 80 }));
  assert.ok(s1.ok && s2.ok && s3.ok);
  if (!s1.ok || !s2.ok || !s3.ok) return;

  // Minute 0: two samples averaged -> temp 22, hum 55, soil 45, light 65
  handleDeviceSync(state, s1.data, baseMs + 5_000);
  handleDeviceSync(state, s2.data, baseMs + 25_000);
  // Minute 2 (same 10-minute bucket): flushes minute 0, accumulates minute 2 -> temp 28
  handleDeviceSync(state, s3.data, baseMs + 125_000);

  const pts1h = queryHistory(state, '1h', baseMs + 130_000);
  assert.equal(pts1h.length, 2);
  assert.equal(pts1h[0].temp, 22);
  assert.equal(pts1h[1].temp, 28);

  // 7d averages minute 0 (22) and minute 2 (28) into one 10-minute point -> temp 25
  const pts7d = queryHistory(state, '7d', baseMs + 130_000);
  assert.equal(pts7d.length, 1);
  assert.equal(pts7d[0].temp, 25);
  assert.ok(state.sevenDayCache !== null);

  // Cached return within 60s returns same array reference
  const pts7dCached = queryHistory(state, '7d', baseMs + 150_000);
  assert.equal(pts7dCached, pts7d);
});

test('v3.2.1 fault validation, strict clearFault command, and lockout transitions', () => {
  // All 6 valid fault values accepted
  for (const f of [
    'none',
    'soil_sensor',
    'dht_sensor',
    'no_effect',
    'water_limit',
    'crash_loop',
  ]) {
    const res = validateDeviceSyncBody(makeValidSync({ fault: f }));
    assert.equal(res.ok, true, `Expected fault=${f} to be valid`);
    if (res.ok) assert.equal(res.data.fault, f);
  }
  // Missing fault defaults to 'none' (backward compat); invalid string rejected with 400
  const missingFault = validateDeviceSyncBody(makeValidSync());
  assert.equal(missingFault.ok, true);
  if (missingFault.ok) assert.equal(missingFault.data.fault, 'none');
  assert.equal(validateDeviceSyncBody(makeValidSync({ fault: 'unknown_fault' })).ok, false);
  assert.equal(validateDeviceSyncBody(makeValidSync({ fault: 123 })).ok, false);

  // clearFault command validation (strict: no extra fields allowed)
  assert.equal(validateCommandInput({ cmd: 'clearFault' }).ok, true);
  assert.equal(validateCommandInput({ cmd: 'clearFault', extra: true }).ok, false);

  const state = createEngineState();
  const t0 = 1_790_000_000_000;

  // clearFault when offline returns 409
  const offlineClear = enqueueCommand(state, { cmd: 'clearFault' }, 'Owner', 'owner@example.com', t0);
  assert.equal(offlineClear.ok, false);
  if (!offlineClear.ok) assert.equal(offlineClear.status, 409);

  // Sync normal -> sync locked -> emits faultTransition none -> no_effect without duplicating server alert
  const sNormal = validateDeviceSyncBody(makeValidSync({ fault: 'none' }));
  const sLocked = validateDeviceSyncBody(makeValidSync({ fault: 'no_effect' }));
  assert.ok(sNormal.ok && sLocked.ok);
  if (!sNormal.ok || !sLocked.ok) return;

  const r1 = handleDeviceSync(state, sNormal.data, t0);
  assert.equal(r1.faultTransition, null);

  const r2 = handleDeviceSync(state, sLocked.data, t0 + 3000);
  assert.deepEqual(r2.faultTransition, { prev: 'none', next: 'no_effect' });
  assert.equal(state.telemetry?.fault, 'no_effect');
  assert.equal(state.events.filter((e) => e.level === 'alert').length, 0);

  // Repeating same fault does not re-emit faultTransition
  const r3 = handleDeviceSync(state, sLocked.data, t0 + 6000);
  assert.equal(r3.faultTransition, null);

  // Queue calibrate and clearFault while online, then verify stop does NOT remove them
  const qCal = enqueueCommand(state, { cmd: 'calibrate', target: 'soilDry' }, 'Owner', 'owner@example.com', t0 + 6500);
  assert.equal(qCal.ok, true);
  const queued = enqueueCommand(state, { cmd: 'clearFault' }, 'Owner', 'owner@example.com', t0 + 7000);
  assert.equal(queued.ok, true);
  assert.equal(state.commandQueue.at(-1)?.cmd, 'clearFault');
  assert.ok(state.events[0].text.includes('Clear safety lockout'));

  const qWater = enqueueCommand(state, { cmd: 'water', seconds: 4 }, 'Owner', 'owner@example.com', t0 + 7200);
  assert.equal(qWater.ok, true);
  const qStop = enqueueCommand(state, { cmd: 'stop' }, 'Owner', 'owner@example.com', t0 + 7500);
  assert.equal(qStop.ok, true);
  assert.deepEqual(
    state.commandQueue.map((c) => c.cmd),
    ['calibrate', 'clearFault', 'stop'],
  );

  // Sync back to none -> emits faultTransition no_effect -> none
  const r4 = handleDeviceSync(state, sNormal.data, t0 + 9000);
  assert.deepEqual(r4.faultTransition, { prev: 'no_effect', next: 'none' });
  assert.equal(state.telemetry?.fault, 'none');
});

test('buildCompactedCloudBackup, buildFullJsonBackup, and mergeImportedHistoryAndEvents preserve and deduplicate data', () => {
  const state = createEngineState();
  const nowMs = 1_790_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  // Add older history (>8h ago) across two timestamps in the same 15-min bucket
  const oldBucketBase = Math.floor((nowSec - 12 * 3600) / 900) * 900;
  const recentT1 = nowSec - 300;
  const recentT2 = nowSec - 120;

  const seed = mergeImportedHistoryAndEvents(
    state,
    {
      history: [
        { t: oldBucketBase + 60, temp: 22.0, hum: 60.0, soil: 40, light: 50 },
        { t: oldBucketBase + 180, temp: 26.0, hum: 70.0, soil: 50, light: 70 },
        { t: recentT1, temp: 25.5, hum: 64.0, soil: 48, light: 65 },
        { t: recentT2, temp: 26.1, hum: 63.0, soil: 47, light: 68 },
        // Out-of-range / invalid points should be ignored
        { t: nowSec - 10 * 24 * 3600, temp: 20, hum: 50, soil: 50, light: 50 },
        { t: recentT2 + 10, temp: 20, hum: 50, soil: 150, light: 50 },
      ],
      events: [
        { id: 'ev-1', t: nowSec - 600, level: 'info', text: 'Watering 5 s (soil 32%)' },
        { id: 'ev-2', t: nowSec - 100, level: 'alert', text: 'ALERT: Air temperature high' },
      ],
    },
    nowMs,
  );
  assert.equal(seed.ok, true);
  if (!seed.ok) return;
  assert.equal(seed.addedHistory, 4);
  assert.equal(seed.addedEvents, 2);

  // Full JSON backup retains all 4 fine points and both events
  const full = buildFullJsonBackup(state, nowMs);
  assert.equal(full.version, 1);
  assert.equal(full.history.length, 4);
  assert.equal(full.events.length, 2);
  assert.equal(full.events[0].id, 'ev-2'); // newest first

  // Compacted cloud backup averages the two >8h points into one 15-min bucket and keeps the 2 recent fine points
  const cloud = buildCompactedCloudBackup(state, nowMs);
  assert.equal(cloud.history.length, 3);
  assert.equal(cloud.history[0].t, oldBucketBase);
  assert.equal(cloud.history[0].temp, 24);
  assert.equal(cloud.history[0].hum, 65);
  assert.equal(cloud.history[0].soil, 45);
  assert.equal(cloud.history[0].light, 60);
  assert.equal(cloud.history[1].t, recentT1);
  assert.equal(cloud.history[2].t, recentT2);

  // Re-importing the exact same backup into the same state deduplicates everything
  const dup = mergeImportedHistoryAndEvents(state, full, nowMs);
  assert.equal(dup.ok, true);
  if (dup.ok) {
    assert.equal(dup.addedHistory, 0);
    assert.equal(dup.addedEvents, 0);
  }

  // Invalid payload rejected cleanly
  assert.equal(mergeImportedHistoryAndEvents(state, 'not-an-object', nowMs).ok, false);
  assert.equal(mergeImportedHistoryAndEvents(state, { foo: 'bar' }, nowMs).ok, false);
});
