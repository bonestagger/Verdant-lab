import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RESERVOIR_CONFIG,
  DEFAULT_SETTINGS,
  STAGE_PROFILES,
  clampReservoirConfig,
  classifyEventCategory,
  compactReadingsForStorage,
  computeHealthScore,
  computePumpUsage,
  computeReservoirEstimates,
  computeSixHourSummary,
  evaluateCalibrationDelta,
  extractSuggestedSettings,
  findActiveStageProfile,
  formatDaysRemaining,
  formatSettingDelta,
  formatSettingValue,
  formatSoilLabel,
  formatTempValue,
  formatUptime,
  formatVolumeMl,
  getChangedSettingsKeys,
  historyPointsToCsv,
  isLightSensorStuck,
  mapEventsToChartMarkers,
  parsePumpRunFromEventText,
  parseSettingsJson,
  parseTelemetryJson,
  prepareSetpointProposal,
  readingsToCsv,
  sanitizeSettingsPatch,
  summarizeProposalRationale,
  validateSettings,
} from './greenhouseRules';

test('validateSettings enforces allowed ranges and open/close gaps', () => {
  assert.deepEqual(validateSettings(DEFAULT_SETTINGS), []);

  const badTempGap = { ...DEFAULT_SETTINGS, tempOpenC: 28, tempCloseC: 28 };
  assert.ok(
    validateSettings(badTempGap).some((msg) =>
      msg.includes('Close lid temperature'),
    ),
  );

  const badHumGap = { ...DEFAULT_SETTINGS, humOpenPct: 75, humClosePct: 72 };
  assert.ok(
    validateSettings(badHumGap).some((msg) =>
      msg.includes('Close lid humidity'),
    ),
  );

  const outOfRange = { ...DEFAULT_SETTINGS, soilDryPct: 95 };
  assert.ok(validateSettings(outOfRange).length > 0);

  // Grow light range and integer validation (including midnight wrap allowed)
  assert.deepEqual(
    validateSettings({
      ...DEFAULT_SETTINGS,
      growMode: 1,
      growBright: 75,
      growOnBelowPct: 35,
      growStartHour: 21,
      growEndHour: 5,
      growColor: 2,
    }),
    [],
  );
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, growMode: 3 }).length > 0);
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, growBright: 4 }).length > 0);
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, growOnBelowPct: 85 }).length > 0);
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, growStartHour: 24 }).length > 0);
  assert.ok(validateSettings({ ...DEFAULT_SETTINGS, growColor: 3 }).length > 0);
});

test('findActiveStageProfile matches exact stage setpoints and ignores fertSeconds', () => {
  const germ = STAGE_PROFILES.find((s) => s.id === 'germination')!;
  const settings = {
    ...DEFAULT_SETTINGS,
    ...germ.values,
    fertSeconds: 9,
  };
  assert.equal(findActiveStageProfile(settings)?.id, 'germination');
  assert.equal(
    findActiveStageProfile({ ...settings, soilDryPct: 54 }),
    null,
  );
});

test('getChangedSettingsKeys returns only modified keys', () => {
  const draft = {
    ...DEFAULT_SETTINGS,
    soilDryPct: 42,
    tempOpenC: 29,
    growBright: 80,
    growColor: 1,
  };
  assert.deepEqual(getChangedSettingsKeys(DEFAULT_SETTINGS, draft), {
    soilDryPct: 42,
    tempOpenC: 29,
    growBright: 80,
    growColor: 1,
  });
});

test('parseTelemetryJson handles valid v3.3.3 fields, grow boolean, fault codes, null DHT22/vpd, and malformed payloads', () => {
  const valid = parseTelemetryJson(
    '{"temp":null,"hum":null,"soil":41,"soilRaw":2450,"soilOk":false,"light":72,"vpd":null,"waterTank":false,"fertTank":true,"calDry":3150,"calWet":1380,"fault":"no_effect","lid":"closed","water":false,"fert":false,"grow":true,"mode":"auto","rssi":-58,"uptime":3600,"fw":"3.3.3","ip":"192.168.1.142","id":"ESP32-GG-1A2B3C4D","ts":1790000000}',
  );
  assert.ok(valid);
  assert.equal(valid.temp, null);
  assert.equal(valid.hum, null);
  assert.equal(valid.soilOk, false);
  assert.equal(valid.vpd, null);
  assert.equal(valid.waterTank, false);
  assert.equal(valid.fertTank, true);
  assert.equal(valid.calDry, 3150);
  assert.equal(valid.calWet, 1380);
  assert.equal(valid.fault, 'no_effect');
  assert.equal(valid.grow, true);
  assert.equal(valid.fw, '3.3.3');
  assert.equal(valid.ip, '192.168.1.142');
  assert.equal(valid.id, 'ESP32-GG-1A2B3C4D');

  const fallbackFault = parseTelemetryJson(
    '{"temp":24,"hum":60,"soil":50,"soilRaw":2100,"soilOk":true,"light":70,"fault":"bogus_code","lid":"closed","water":false,"fert":false,"grow":false,"mode":"auto","rssi":-58,"uptime":100,"fw":"3.3.3","ts":1790000000}',
  );
  assert.ok(fallbackFault);
  assert.equal(fallbackFault.fault, 'none');
  assert.equal(fallbackFault.grow, false);

  assert.equal(parseTelemetryJson('not-json'), null);
  assert.equal(parseTelemetryJson('{}'), null);
});

test('parseSettingsJson clamps settings safely and ignores bad JSON', () => {
  const parsed = parseSettingsJson(
    '{"soilDryPct":999,"waterSeconds":5,"fertSeconds":2,"fertEveryHours":168,"tempOpenC":30,"tempCloseC":27,"humOpenPct":80,"humClosePct":70,"growMode":2,"growBright":150,"growOnBelowPct":3,"growStartHour":22,"growEndHour":6,"growColor":2,"maxPumpSeconds":15}',
  );
  assert.ok(parsed);
  assert.equal(parsed.soilDryPct, 90);
  assert.equal(parsed.growMode, 2);
  assert.equal(parsed.growBright, 100);
  assert.equal(parsed.growOnBelowPct, 5);
  assert.equal(parsed.growStartHour, 22);
  assert.equal(parsed.growEndHour, 6);
  assert.equal(parsed.growColor, 2);
  assert.equal(parseSettingsJson('{bad'), null);
});


test('extractSuggestedSettings extracts valid JSON block and filters out-of-range keys', () => {
  const reply = `Try lowering the dry threshold slightly.

\`\`\`settings
{"soilDryPct": 45, "tempOpenC": 100, "waterSeconds": 6, "unknownKey": 12}
\`\`\`

Let me know how it goes!`;

  const parsed = extractSuggestedSettings(reply, 15);
  assert.deepEqual(parsed.suggestedSettings, {
    soilDryPct: 45,
    waterSeconds: 6,
  });
  assert.ok(!parsed.cleanText.includes('soilDryPct'));
  assert.ok(parsed.cleanText.includes('Try lowering'));
});

test('compactReadingsForStorage keeps raw last 1h and downsamples older buckets', () => {
  const now = 1790000000000;
  const list = [
    {
      tsMs: now - 30 * 60_000,
      temp: 25,
      hum: 60,
      soil: 40,
      light: 50,
      lid: 'closed' as const,
      water: false,
      fert: false,
      mode: 'auto' as const,
    },
    {
      tsMs: now - 2 * 3600_000,
      temp: 24,
      hum: 60,
      soil: 40,
      light: 50,
      lid: 'closed' as const,
      water: false,
      fert: false,
      mode: 'auto' as const,
    },
    {
      tsMs: now - 2 * 3600_000 + 15_000,
      temp: 26,
      hum: 62,
      soil: 42,
      light: 52,
      lid: 'closed' as const,
      water: false,
      fert: false,
      mode: 'auto' as const,
    },
  ];
  const compacted = compactReadingsForStorage(list, now);
  assert.equal(compacted.length, 2);
  assert.equal(compacted[0].temp, 25);
});

test('computeHealthScore & isLightSensorStuck calculate expected diagnostics including empty tanks', () => {
  const baseTelemetry = {
    temp: 25,
    hum: 60,
    soil: 50,
    soilRaw: 2100,
    soilOk: true,
    light: 70,
    vpd: 1.05,
    waterTank: true,
    fertTank: true,
    calDry: 3200,
    calWet: 1400,
    fault: 'none' as const,
    lid: 'closed' as const,
    water: false,
    fert: false,
    grow: false,
    mode: 'auto' as const,
    rssi: -58,
    uptime: 3600,
    fw: '3.3.3',
    ip: '192.168.1.142',
    id: 'ESP32-GG-1A2B3C4D',
    ts: 1790000000,
  };

  const scoreOk = computeHealthScore({
    telemetry: baseTelemetry,
    settings: DEFAULT_SETTINGS,
    isOnlineOrDemo: true,
    activeStage: STAGE_PROFILES[1],
  });
  assert.equal(scoreOk.score, 100);
  assert.equal(scoreOk.label, 'Excellent');

  const scoreEmptyTanks = computeHealthScore({
    telemetry: { ...baseTelemetry, waterTank: false, fertTank: false },
    settings: DEFAULT_SETTINGS,
    isOnlineOrDemo: true,
    activeStage: STAGE_PROFILES[1],
  });
  assert.ok(scoreEmptyTanks.score < 75);
  assert.ok(
    scoreEmptyTanks.issues.some((i) => i.id === 'water-tank-empty' && i.severity === 'fault'),
  );
  assert.ok(
    scoreEmptyTanks.issues.some((i) => i.id === 'fert-tank-empty' && i.severity === 'fault'),
  );

  for (const faultCode of [
    'soil_sensor',
    'dht_sensor',
    'no_effect',
    'water_limit',
    'crash_loop',
  ] as const) {
    const lockedScore = computeHealthScore({
      telemetry: { ...baseTelemetry, fault: faultCode },
      settings: DEFAULT_SETTINGS,
      isOnlineOrDemo: true,
      activeStage: STAGE_PROFILES[1],
    });
    assert.ok(
      lockedScore.score <= 40,
      `Expected score <= 40 for ${faultCode}, got ${lockedScore.score}`,
    );
    assert.equal(lockedScore.label, 'Critical');
    assert.ok(
      lockedScore.issues.some(
        (i) => i.id === `safety-lockout-${faultCode}` && i.severity === 'fault',
      ),
    );
  }

  const now = 1790000000000;
  const stuckReadings = Array.from({ length: 6 }, (_, idx) => ({
    tsMs: now - (5 - idx) * 10 * 60_000,
    temp: 25,
    hum: 60,
    soil: 50,
    light: 0,
    lid: 'closed' as const,
    water: false,
    fert: false,
    mode: 'auto' as const,
  }));
  assert.equal(isLightSensorStuck(stuckReadings, now), true);
});

test('computeSixHourSummary, formatters, temperature conversion, and CSV export', () => {
  assert.equal(formatTempValue(25, 'F', 1), '77.0');
  assert.equal(formatUptime(8100), '2 h 15 min');
  assert.equal(formatSoilLabel(25, true, 35), 'Dry (Water)');
  assert.equal(formatSoilLabel(50, true, 35), 'Optimal');
  assert.equal(formatSoilLabel(85, true, 35), 'Wet');

  const now = 1790000000000;
  const summary = computeSixHourSummary(
    [
      {
        tsMs: now - 1800_000,
        temp: 30,
        hum: 70,
        soil: 50,
        light: 90,
        lid: 'open',
        water: true,
        fert: false,
        mode: 'auto',
      },
    ],
    [
      {
        id: '1',
        tsMs: now - 1800_000,
        text: 'Watering 5 s (soil 30%)',
        isAlert: false,
        read: false,
        source: 'demo',
      },
    ],
    now,
  );
  assert.equal(summary.pumpRuns, 1);

  const csv = readingsToCsv([
    {
      tsMs: now,
      temp: 26.5,
      hum: 65.0,
      soil: 40,
      light: 70,
      lid: 'closed',
      water: false,
      fert: false,
      mode: 'auto',
    },
  ]);
  assert.ok(csv.startsWith('time,temp,hum,soil,light\n'));

  const histCsv = historyPointsToCsv([
    { t: Math.floor(now / 1000), temp: 24.2, hum: 61.5, soil: 44, light: 58 },
  ]);
  assert.ok(histCsv.startsWith('time,temp,hum,soil,light\n'));
  assert.ok(histCsv.includes(',24.2,61.5,44,58'));
});

test('parsePumpRunFromEventText, computePumpUsage, formatVolumeMl, and evaluateCalibrationDelta', () => {
  assert.deepEqual(parsePumpRunFromEventText('Watering 5 s (soil 31%)'), {
    kind: 'water',
    seconds: 5,
    isCommandEcho: false,
  });
  assert.deepEqual(parsePumpRunFromEventText('Manual watering for 4 s'), {
    kind: 'water',
    seconds: 4,
    isCommandEcho: false,
  });
  assert.deepEqual(parsePumpRunFromEventText('Water 4 s sent by Sidhant'), {
    kind: 'water',
    seconds: 4,
    isCommandEcho: true,
  });
  assert.deepEqual(parsePumpRunFromEventText('Fertiliser given for 2 s'), {
    kind: 'fert',
    seconds: 2,
    isCommandEcho: false,
  });
  assert.deepEqual(parsePumpRunFromEventText('Fertiliser 3 s sent by Sidhant'), {
    kind: 'fert',
    seconds: 3,
    isCommandEcho: true,
  });
  assert.equal(parsePumpRunFromEventText('Lid opened (temp 31 C)'), null);

  const now = 1_790_000_000_000;
  const usage = computePumpUsage(
    [
      // Paired command echo + ESP32 execution within 20 s -> should count once (4 s)
      {
        id: 'c1',
        tsMs: now - 60_000,
        text: 'Water 4 s sent by Sidhant',
        isAlert: false,
        read: true,
        source: 'app',
      },
      {
        id: 'e1',
        tsMs: now - 55_000,
        text: 'Manual watering for 4 s',
        isAlert: false,
        read: true,
        source: 'device',
      },
      // Auto watering today (5 s)
      {
        id: 'e2',
        tsMs: now - 2 * 3600_000,
        text: 'Watering 5 s (soil 32%)',
        isAlert: false,
        read: true,
        source: 'device',
      },
      // Fertiliser 3 days ago (2 s) -> included in 7d, excluded from today
      {
        id: 'e3',
        tsMs: now - 3 * 24 * 3600_000,
        text: 'Fertiliser given for 2 s',
        isAlert: false,
        read: true,
        source: 'device',
      },
      // Older than 7 days -> excluded from today & week, included in allTime
      {
        id: 'e4',
        tsMs: now - 9 * 24 * 3600_000,
        text: 'Watering 10 s (soil 28%)',
        isAlert: false,
        read: true,
        source: 'device',
      },
    ],
    { waterMlPerSec: 25, fertMlPerSec: 6 },
    now,
  );

  assert.equal(usage.today.waterRuns, 2);
  assert.equal(usage.today.waterSeconds, 9);
  assert.equal(usage.today.waterMl, 225);
  assert.equal(usage.today.fertRuns, 0);

  assert.equal(usage.week.waterRuns, 2);
  assert.equal(usage.week.waterSeconds, 9);
  assert.equal(usage.week.fertRuns, 1);
  assert.equal(usage.week.fertSeconds, 2);
  assert.equal(usage.week.fertMl, 12);

  assert.equal(usage.allTime.waterRuns, 3);
  assert.equal(usage.allTime.waterSeconds, 19);
  assert.equal(usage.allTime.waterMl, 475);

  assert.equal(formatVolumeMl(0), '0 mL');
  assert.equal(formatVolumeMl(450), '450 mL');
  assert.equal(formatVolumeMl(1250), '1.25 L');
  assert.equal(formatVolumeMl(2000), '2 L');

  const okDry = evaluateCalibrationDelta('soilDry', 3200, 3000, 1400);
  assert.equal(okDry.valid, true);
  assert.equal(okDry.delta, 1800);

  const tooClose = evaluateCalibrationDelta('soilWet', 3000, 3200, 1400);
  assert.equal(tooClose.valid, false);
  assert.equal(tooClose.delta, 200);
});

test('classifyEventCategory & mapEventsToChartMarkers group overlapping events and respect category filters', () => {
  assert.equal(
    classifyEventCategory({ text: 'Watering 5 s (soil 33%)', isAlert: false }),
    'water',
  );
  assert.equal(
    classifyEventCategory({ text: 'Fertiliser given for 2 s', isAlert: false }),
    'fert',
  );
  assert.equal(
    classifyEventCategory({ text: 'Lid opened (30.5C, 76% humidity)', isAlert: false }),
    'vent',
  );
  assert.equal(
    classifyEventCategory({ text: 'ALERT: water tank is EMPTY', isAlert: true }),
    'alert',
  );
  assert.equal(
    classifyEventCategory({ text: 'Settings updated from the website', isAlert: false }),
    'system',
  );

  const base = 1_790_000_000_000;
  const series = [
    { tsMs: base - 3600_000 },
    { tsMs: base - 1800_000 },
    { tsMs: base },
  ];
  const events = [
    {
      id: 'e1',
      tsMs: base - 1810_000,
      text: 'Watering 5 s (soil 33%)',
      isAlert: false,
      read: true,
      source: 'device' as const,
    },
    {
      id: 'e2',
      tsMs: base - 1790_000,
      text: 'ALERT: high humidity spike',
      isAlert: true,
      read: false,
      source: 'device' as const,
    },
    {
      id: 'e3',
      tsMs: base - 10_000,
      text: 'Lid opened (31C)',
      isAlert: false,
      read: true,
      source: 'device' as const,
    },
    {
      id: 'e4',
      tsMs: base - 10_000,
      text: 'Settings updated from the website',
      isAlert: false,
      read: true,
      source: 'app' as const,
    },
  ];

  const markers = mapEventsToChartMarkers(series, events, {
    water: true,
    fert: true,
    vent: true,
    alert: true,
  });
  assert.equal(markers.length, 2);
  // e1 & e2 both snap to index 1, and alert takes priority over water
  assert.equal(markers[0].index, 1);
  assert.equal(markers[0].primaryCategory, 'alert');
  assert.equal(markers[0].events.length, 2);
  // e3 snaps to index 2; e4 is system so excluded
  assert.equal(markers[1].index, 2);
  assert.equal(markers[1].primaryCategory, 'vent');

  // Disabling alerts leaves only water at index 1
  const noAlerts = mapEventsToChartMarkers(series, events, {
    water: true,
    fert: true,
    vent: false,
    alert: false,
  });
  assert.equal(noAlerts.length, 1);
  assert.equal(noAlerts[0].primaryCategory, 'water');
  assert.equal(noAlerts[0].events.length, 1);
});

test('computeReservoirEstimates tracks volume since refill, schedule fallback, and hardware float-switch override', () => {
  const clamped = clampReservoirConfig({
    waterCapacityMl: 999999,
    fertCapacityMl: 10,
    waterRefilledAtMs: -50,
    fertRefilledAtMs: 1000,
  });
  assert.equal(clamped.waterCapacityMl, 50000);
  assert.equal(clamped.fertCapacityMl, 50);
  assert.equal(clamped.waterRefilledAtMs, 0);
  assert.equal(clamped.fertRefilledAtMs, 1000);

  const now = 1_790_000_000_000;
  const refillTime = now - 2 * 86_400_000;
  const events = [
    // Before water refill -> ignored for remaining volume, still counts in 7-day burn rate
    {
      id: 'w-old',
      tsMs: now - 4 * 86_400_000,
      text: 'Watering 10 s (soil 31%)',
      isAlert: false,
      read: true,
      source: 'device' as const,
    },
    // After water refill -> 2 runs x 5s x 20 mL/s = 200 mL consumed since refill
    {
      id: 'w-1',
      tsMs: now - 36 * 3600_000,
      text: 'Watering 5 s (soil 32%)',
      isAlert: false,
      read: true,
      source: 'device' as const,
    },
    {
      id: 'w-2',
      tsMs: now - 12 * 3600_000,
      text: 'Manual watering for 5 s',
      isAlert: false,
      read: true,
      source: 'device' as const,
    },
  ];

  const est = computeReservoirEstimates({
    events,
    config: {
      ...DEFAULT_RESERVOIR_CONFIG,
      waterCapacityMl: 1000,
      fertCapacityMl: 500,
      waterRefilledAtMs: refillTime,
      fertRefilledAtMs: refillTime,
    },
    flowRates: { waterMlPerSec: 20, fertMlPerSec: 5 },
    settings: { ...DEFAULT_SETTINGS, fertSeconds: 2, fertEveryHours: 168 },
    waterTankOk: true,
    fertTankOk: true,
    nowMs: now,
  });

  assert.equal(est.water.usedSinceRefillMl, 200);
  assert.equal(est.water.remainingMl, 800);
  assert.equal(est.water.remainingPct, 80);
  assert.equal(est.water.burnSource, 'history');
  assert.equal(est.water.status, 'ok');
  assert.ok(est.water.daysRemaining !== null && est.water.daysRemaining > 0);

  // Fertiliser has 0 runs -> falls back to schedule (2s * 5mL/s / 7 days)
  assert.equal(est.fert.burnSource, 'schedule');
  assert.equal(est.fert.remainingMl, 500);
  assert.ok(est.fert.daysRemaining !== null && est.fert.daysRemaining > 100);

  // Hardware float switch empty MUST override software estimate
  const estEmptyHardware = computeReservoirEstimates({
    events,
    config: {
      ...DEFAULT_RESERVOIR_CONFIG,
      waterCapacityMl: 2000,
      waterRefilledAtMs: refillTime,
    },
    flowRates: { waterMlPerSec: 20, fertMlPerSec: 5 },
    settings: DEFAULT_SETTINGS,
    waterTankOk: false,
    fertTankOk: true,
    nowMs: now,
  });
  assert.equal(estEmptyHardware.water.status, 'empty-sensor');
  assert.equal(estEmptyHardware.water.remainingMl, 0);
  assert.equal(estEmptyHardware.water.remainingPct, 0);
  assert.equal(estEmptyHardware.water.daysRemaining, 0);

  assert.equal(formatDaysRemaining(null), '—');
  assert.equal(formatDaysRemaining(0), '0 d');
  assert.equal(formatDaysRemaining(0.5), '< 1 d');
  assert.equal(formatDaysRemaining(4.2), '~4.2 d');
  assert.equal(formatDaysRemaining(14.7), '~15 d');
});

test('sanitizeSettingsPatch clamps ranges, rounds fertiliser intervals to days, and strips invalid keys', () => {
  const cleaned = sanitizeSettingsPatch(
    {
      tempOpenC: 99,
      waterSeconds: 14,
      fertEveryHours: 100,
      soilDryPct: 42.4,
      bogusKey: 123,
      humOpenPct: Number.NaN,
    },
    10,
  );
  assert.deepEqual(cleaned, {
    tempOpenC: 45,
    waterSeconds: 10,
    fertEveryHours: 96,
    soilDryPct: 42,
  });
});

test('prepareSetpointProposal strips no-ops, auto-pairs single-sided hysteresis, formats C/F diffs, and catches explicit conflicts', () => {
  // Single-sided tempOpenC below current tempCloseC (27) should auto-pair tempCloseC = 24
  const paired = prepareSetpointProposal({
    rawPatch: {
      tempOpenC: 26,
      soilDryPct: DEFAULT_SETTINGS.soilDryPct, // unchanged -> stripped
      humOpenPct: 72, // within 5% of default humClosePct (70) -> auto-pairs humClosePct = 64
    },
    currentSettings: DEFAULT_SETTINGS,
    tempUnit: 'C',
  });
  assert.equal(paired.isValid, true);
  assert.equal(paired.autoAdjustedHysteresis, true);
  assert.equal(paired.proposed.soilDryPct, undefined);
  assert.equal(paired.proposed.tempOpenC, 26);
  assert.equal(paired.proposed.tempCloseC, 24);
  assert.equal(paired.proposed.humOpenPct, 72);
  assert.equal(paired.proposed.humClosePct, 64);
  assert.equal(paired.previous.tempOpenC, DEFAULT_SETTINGS.tempOpenC);
  assert.equal(paired.previous.tempCloseC, DEFAULT_SETTINGS.tempCloseC);

  const tempRow = paired.rows.find((r) => r.key === 'tempOpenC')!;
  assert.equal(tempRow.currentFormatted, '30 °C');
  assert.equal(tempRow.proposedFormatted, '26 °C');
  assert.equal(tempRow.deltaFormatted, '−4 °C');

  // Fahrenheit display formatting & delta
  const fahr = prepareSetpointProposal({
    rawPatch: { tempOpenC: 28, tempCloseC: 25, fertEveryHours: 240 },
    currentSettings: DEFAULT_SETTINGS,
    tempUnit: 'F',
  });
  assert.equal(fahr.isValid, true);
  assert.equal(fahr.autoAdjustedHysteresis, false);
  const fahrTempRow = fahr.rows.find((r) => r.key === 'tempOpenC')!;
  assert.equal(fahrTempRow.currentFormatted, '86 °F');
  assert.equal(fahrTempRow.proposedFormatted, '82 °F');
  assert.equal(fahrTempRow.deltaFormatted, '−4 °F');
  assert.equal(formatSettingValue('fertEveryHours', 240, 'F'), '10 days');
  assert.equal(formatSettingDelta('fertEveryHours', 168, 240, 'F'), '+3 d');

  // Explicit conflicting pair must remain invalid
  const invalid = prepareSetpointProposal({
    rawPatch: { tempOpenC: 25, tempCloseC: 26 },
    currentSettings: DEFAULT_SETTINGS,
    tempUnit: 'C',
  });
  assert.equal(invalid.isValid, false);
  assert.ok(invalid.validationErrors.length > 0);
});

test('summarizeProposalRationale strips markdown and extracts concise first sentence', () => {
  const summary = summarizeProposalRationale(
    '**Cooler venting** helps Sweet Basil stay crisp in warm afternoons. I lowered open/close thresholds by 2°C.',
  );
  assert.equal(
    summary,
    'Cooler venting helps Sweet Basil stay crisp in warm afternoons.',
  );
  assert.equal(summarizeProposalRationale('   '), 'Amy setpoint recommendation');
});
