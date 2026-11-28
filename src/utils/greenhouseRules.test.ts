import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  STAGE_PROFILES,
  compactReadingsForStorage,
  computeHealthScore,
  computeSixHourSummary,
  extractSuggestedSettings,
  findActiveStageProfile,
  formatSoilLabel,
  formatTempValue,
  formatUptime,
  getChangedSettingsKeys,
  historyPointsToCsv,
  isLightSensorStuck,
  parseSettingsJson,
  parseTelemetryJson,
  readingsToCsv,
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
