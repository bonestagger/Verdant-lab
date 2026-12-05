import type {
  ChartEventMarker,
  EditableSettingKey,
  EventCategory,
  EventItem,
  FaultCode,
  HealthScoreResult,
  HistoryPoint,
  MarkerEventCategory,
  PreparedSetpointProposal,
  PumpFlowRates,
  ReservoirConfig,
  ReservoirEstimates,
  ReservoirTankEstimate,
  SetpointDiffRow,
  Settings,
  SettingsPatch,
  SixHourSummary,
  StageProfile,
  StoredReading,
  Telemetry,
  TempUnit,
} from '../types/greenhouse';

export interface FaultInfoEntry {
  code: Exclude<FaultCode, 'none'>;
  title: string;
  whatHappened: string;
  whatToCheck: string;
}

export const FAULT_INFO: Record<Exclude<FaultCode, 'none'>, FaultInfoEntry> = {
  soil_sensor: {
    code: 'soil_sensor',
    title: 'Soil sensor not reading',
    whatHappened:
      'The soil sensor gave an impossible reading for about 10 seconds.',
    whatToCheck:
      'The signal wire on GPIO 34, its 3V3 and GND wires, any broken or loose wire.',
  },
  dht_sensor: {
    code: 'dht_sensor',
    title: 'DHT22 not reading',
    whatHappened:
      'The temperature and humidity sensor gave no valid reading for about 10 seconds.',
    whatToCheck:
      'The data wire on GPIO 4, its 3V3 and GND wires, the pull-up resistor.',
  },
  no_effect: {
    code: 'no_effect',
    title: 'Watering is not wetting the soil',
    whatHappened:
      'Three automatic waterings in a row did not make the soil wetter.',
    whatToCheck:
      'Is the pump pumping? Is the tube kinked or out of the tank? Does the tube reach the soil? Is the sensor in the right place? Relay wiring.',
  },
  water_limit: {
    code: 'water_limit',
    title: 'Daily watering limit reached',
    whatHappened:
      'The soil was dry again after the 8 automatic waterings allowed in one day.',
    whatToCheck:
      'A leaking tube, a sensor that is not in the soil, or a wrong calibration.',
  },
  crash_loop: {
    code: 'crash_loop',
    title: 'ESP32 keeps restarting',
    whatHappened: 'The ESP32 crashed or lost power 3 times in a row.',
    whatToCheck:
      'The power adapter, loose power wires, the 1000 µF capacitor, a servo that is stuck.',
  },
};

const VALID_FAULT_CODES = new Set<FaultCode>([
  'none',
  'soil_sensor',
  'dht_sensor',
  'no_effect',
  'water_limit',
  'crash_loop',
]);

export function parseFaultCode(raw: unknown): FaultCode {
  if (typeof raw === 'string' && VALID_FAULT_CODES.has(raw as FaultCode)) {
    return raw as FaultCode;
  }
  return 'none';
}

export const DEFAULT_SETTINGS: Settings = {
  soilDryPct: 35,
  waterSeconds: 5,
  fertSeconds: 2,
  fertEveryHours: 168,
  tempOpenC: 30,
  tempCloseC: 27,
  humOpenPct: 80,
  humClosePct: 70,
  growMode: 1,
  growBright: 60,
  growOnBelowPct: 30,
  growStartHour: 6,
  growEndHour: 20,
  growColor: 0,
  maxPumpSeconds: 15,
};

export const SETTINGS_RANGES: Record<
  EditableSettingKey,
  { min: number; max: number; step: number }
> = {
  soilDryPct: { min: 5, max: 90, step: 1 },
  waterSeconds: { min: 1, max: 15, step: 1 },
  fertSeconds: { min: 1, max: 15, step: 1 },
  fertEveryHours: { min: 24, max: 1440, step: 24 },
  tempOpenC: { min: 15, max: 45, step: 1 },
  tempCloseC: { min: 10, max: 44, step: 1 },
  humOpenPct: { min: 30, max: 100, step: 1 },
  humClosePct: { min: 20, max: 99, step: 1 },
  growMode: { min: 0, max: 2, step: 1 },
  growBright: { min: 5, max: 100, step: 1 },
  growOnBelowPct: { min: 5, max: 80, step: 1 },
  growStartHour: { min: 0, max: 23, step: 1 },
  growEndHour: { min: 0, max: 23, step: 1 },
  growColor: { min: 0, max: 2, step: 1 },
};

export const STAGE_PROFILES: StageProfile[] = [
  {
    id: 'germination',
    code: 'GERMINATION',
    name: 'Germination Mode',
    description:
      'High-humidity warm microclimate for seed emergence, radical taproot anchoring, and tender cotyledons.',
    tempRangeLabel: '24-28 °C',
    humRangeLabel: '75-85 %',
    tempMin: 24,
    tempMax: 28,
    humMin: 75,
    humMax: 85,
    values: {
      tempOpenC: 28,
      tempCloseC: 26,
      humOpenPct: 85,
      humClosePct: 78,
      soilDryPct: 55,
      waterSeconds: 4,
      fertEveryHours: 60 * 24,
    },
  },
  {
    id: 'vegetative',
    code: 'VEGETATIVE',
    name: 'Vegetative Mode',
    description:
      'Balanced climate for fast leaf and stem growth, with steady moisture and good airflow.',
    tempRangeLabel: '22-26 °C',
    humRangeLabel: '55-65 %',
    tempMin: 22,
    tempMax: 26,
    humMin: 55,
    humMax: 65,
    values: {
      tempOpenC: 26,
      tempCloseC: 24,
      humOpenPct: 65,
      humClosePct: 58,
      soilDryPct: 45,
      waterSeconds: 5,
      fertEveryHours: 7 * 24,
    },
  },
  {
    id: 'flowering',
    code: 'FLOWERING',
    name: 'Flowering Mode',
    description:
      'Cooler, drier air to support flowers and fruit and to reduce mould risk.',
    tempRangeLabel: '20-24 °C',
    humRangeLabel: '42-50 %',
    tempMin: 20,
    tempMax: 24,
    humMin: 42,
    humMax: 50,
    values: {
      tempOpenC: 24,
      tempCloseC: 22,
      humOpenPct: 50,
      humClosePct: 44,
      soilDryPct: 40,
      waterSeconds: 5,
      fertEveryHours: 10 * 24,
    },
  },
  {
    id: 'seedling',
    code: 'SEEDLING',
    name: 'Seedling Mode',
    description:
      'Gentle warmth and moderate humidity for young seedlings with tender roots.',
    tempRangeLabel: '22-25 °C',
    humRangeLabel: '65-72 %',
    tempMin: 22,
    tempMax: 25,
    humMin: 65,
    humMax: 72,
    values: {
      tempOpenC: 25,
      tempCloseC: 23,
      humOpenPct: 72,
      humClosePct: 66,
      soilDryPct: 50,
      waterSeconds: 4,
      fertEveryHours: 21 * 24,
    },
  },
];

export function findActiveStageProfile(
  settings: Settings,
  customProfiles: StageProfile[] = [],
): StageProfile | null {
  const all = [...STAGE_PROFILES, ...customProfiles];
  for (const stage of all) {
    const v = stage.values;
    if (
      settings.tempOpenC === v.tempOpenC &&
      settings.tempCloseC === v.tempCloseC &&
      settings.humOpenPct === v.humOpenPct &&
      settings.humClosePct === v.humClosePct &&
      settings.soilDryPct === v.soilDryPct &&
      settings.waterSeconds === v.waterSeconds &&
      settings.fertEveryHours === v.fertEveryHours
    ) {
      return stage;
    }
  }
  return null;
}

export function cToF(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function formatTempValue(tempC: number, unit: TempUnit, decimals = 1): string {
  const val = unit === 'F' ? cToF(tempC) : tempC;
  return val.toFixed(decimals);
}

export function formatTempRange(minC: number, maxC: number, unit: TempUnit): string {
  if (unit === 'F') {
    return `${Math.round(cToF(minC))}-${Math.round(cToF(maxC))} °F`;
  }
  return `${minC}-${maxC} °C`;
}

export function clampSettingValue(
  key: EditableSettingKey,
  value: number,
  maxPumpSeconds = 15,
): number {
  const range = SETTINGS_RANGES[key];
  const upper =
    key === 'waterSeconds' || key === 'fertSeconds'
      ? Math.min(range.max, Math.max(1, maxPumpSeconds))
      : range.max;
  const clamped = Math.min(upper, Math.max(range.min, value));
  if (key === 'fertEveryHours') {
    const days = Math.min(60, Math.max(1, Math.round(clamped / 24)));
    return days * 24;
  }
  return Math.round(clamped);
}

export function validateSettings(settings: Settings): string[] {
  const errors: string[] = [];
  const maxPump = Math.max(1, Math.min(15, settings.maxPumpSeconds || 15));

  if (
    !Number.isFinite(settings.soilDryPct) ||
    settings.soilDryPct < 5 ||
    settings.soilDryPct > 90
  ) {
    errors.push('Dry soil trigger must be between 5% and 90%.');
  }
  if (
    !Number.isFinite(settings.waterSeconds) ||
    settings.waterSeconds < 1 ||
    settings.waterSeconds > maxPump
  ) {
    errors.push(`Watering time must be between 1 and ${maxPump} seconds.`);
  }
  if (
    !Number.isFinite(settings.fertSeconds) ||
    settings.fertSeconds < 1 ||
    settings.fertSeconds > maxPump
  ) {
    errors.push(`Fertiliser dose time must be between 1 and ${maxPump} seconds.`);
  }
  const days = settings.fertEveryHours / 24;
  if (!Number.isFinite(days) || days < 1 || days > 60) {
    errors.push('Fertiliser interval must be between 1 and 60 days.');
  }
  if (
    !Number.isFinite(settings.tempOpenC) ||
    settings.tempOpenC < 15 ||
    settings.tempOpenC > 45
  ) {
    errors.push('Open lid temperature must be between 15 °C and 45 °C.');
  }
  if (
    !Number.isFinite(settings.tempCloseC) ||
    settings.tempCloseC < 10 ||
    settings.tempCloseC > 44
  ) {
    errors.push('Close lid temperature must be between 10 °C and 44 °C.');
  }
  if (
    Number.isFinite(settings.tempOpenC) &&
    Number.isFinite(settings.tempCloseC) &&
    settings.tempCloseC > settings.tempOpenC - 1
  ) {
    errors.push(
      'Close lid temperature must be at least 1 °C lower than Open lid temperature.',
    );
  }
  if (
    !Number.isFinite(settings.humOpenPct) ||
    settings.humOpenPct < 30 ||
    settings.humOpenPct > 100
  ) {
    errors.push('Open lid humidity must be between 30% and 100%.');
  }
  if (
    !Number.isFinite(settings.humClosePct) ||
    settings.humClosePct < 20 ||
    settings.humClosePct > 99
  ) {
    errors.push('Close lid humidity must be between 20% and 99%.');
  }
  if (
    Number.isFinite(settings.humOpenPct) &&
    Number.isFinite(settings.humClosePct) &&
    settings.humClosePct > settings.humOpenPct - 5
  ) {
    errors.push(
      'Close lid humidity must be at least 5% lower than Open lid humidity.',
    );
  }

  if (
    !Number.isInteger(settings.growMode) ||
    settings.growMode < 0 ||
    settings.growMode > 2
  ) {
    errors.push('Grow light mode must be Off (0), Auto (1), or On (2).');
  }
  if (
    !Number.isInteger(settings.growBright) ||
    settings.growBright < 5 ||
    settings.growBright > 100
  ) {
    errors.push('Grow light brightness must be between 5% and 100%.');
  }
  if (
    !Number.isInteger(settings.growOnBelowPct) ||
    settings.growOnBelowPct < 5 ||
    settings.growOnBelowPct > 80
  ) {
    errors.push('Grow light threshold must be between 5% and 80%.');
  }
  if (
    !Number.isInteger(settings.growStartHour) ||
    settings.growStartHour < 0 ||
    settings.growStartHour > 23
  ) {
    errors.push('Grow light start hour must be between 0 and 23.');
  }
  if (
    !Number.isInteger(settings.growEndHour) ||
    settings.growEndHour < 0 ||
    settings.growEndHour > 23
  ) {
    errors.push('Grow light end hour must be between 0 and 23.');
  }
  if (
    !Number.isInteger(settings.growColor) ||
    settings.growColor < 0 ||
    settings.growColor > 2
  ) {
    errors.push('Grow light colour must be 0, 1, or 2.');
  }

  return errors;
}

export function getChangedSettingsKeys(
  current: Settings,
  draft: Settings,
): Partial<Record<EditableSettingKey, number>> {
  const keys: EditableSettingKey[] = [
    'soilDryPct',
    'waterSeconds',
    'fertSeconds',
    'fertEveryHours',
    'tempOpenC',
    'tempCloseC',
    'humOpenPct',
    'humClosePct',
    'growMode',
    'growBright',
    'growOnBelowPct',
    'growStartHour',
    'growEndHour',
    'growColor',
  ];
  const diff: Partial<Record<EditableSettingKey, number>> = {};
  for (const key of keys) {
    if (draft[key] !== current[key]) {
      diff[key] = draft[key];
    }
  }
  return diff;
}

export function parseTelemetryJson(raw: string): Telemetry | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

    const temp =
      data.temp === null || data.temp === undefined
        ? null
        : typeof data.temp === 'number' && Number.isFinite(data.temp)
          ? data.temp
          : null;
    const hum =
      data.hum === null || data.hum === undefined
        ? null
        : typeof data.hum === 'number' && Number.isFinite(data.hum)
          ? data.hum
          : null;

    if (typeof data.soil !== 'number' || typeof data.light !== 'number') {
      return null;
    }

    return {
      temp,
      hum,
      soil: Math.min(100, Math.max(0, Math.round(data.soil))),
      soilRaw: typeof data.soilRaw === 'number' ? Math.round(data.soilRaw) : 0,
      soilOk: typeof data.soilOk === 'boolean' ? data.soilOk : true,
      light: Math.min(100, Math.max(0, Math.round(data.light))),
      vpd:
        typeof data.vpd === 'number' && Number.isFinite(data.vpd)
          ? data.vpd
          : null,
      waterTank: typeof data.waterTank === 'boolean' ? data.waterTank : true,
      fertTank: typeof data.fertTank === 'boolean' ? data.fertTank : true,
      calDry: typeof data.calDry === 'number' ? Math.round(data.calDry) : 3200,
      calWet: typeof data.calWet === 'number' ? Math.round(data.calWet) : 1400,
      fault: parseFaultCode(data.fault),
      lid: data.lid === 'open' ? 'open' : 'closed',
      water: Boolean(data.water),
      fert: Boolean(data.fert),
      grow: Boolean(data.grow),
      mode: data.mode === 'manual' ? 'manual' : 'auto',
      rssi: typeof data.rssi === 'number' ? Math.round(data.rssi) : -70,
      uptime: typeof data.uptime === 'number' ? Math.max(0, Math.round(data.uptime)) : 0,
      fw: typeof data.fw === 'string' && data.fw.trim() ? data.fw.trim() : '--',
      ip: typeof data.ip === 'string' && data.ip.trim() ? data.ip.trim() : '--',
      id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : '--',
      ts: typeof data.ts === 'number' && Number.isFinite(data.ts) ? data.ts : 0,
    };
  } catch {
    return null;
  }
}

export function parseSettingsJson(raw: string): Settings | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

    const maxPumpSeconds =
      typeof data.maxPumpSeconds === 'number' && data.maxPumpSeconds > 0
        ? Math.min(15, Math.round(data.maxPumpSeconds))
        : DEFAULT_SETTINGS.maxPumpSeconds;

    return {
      soilDryPct:
        typeof data.soilDryPct === 'number'
          ? clampSettingValue('soilDryPct', data.soilDryPct, maxPumpSeconds)
          : DEFAULT_SETTINGS.soilDryPct,
      waterSeconds:
        typeof data.waterSeconds === 'number'
          ? clampSettingValue('waterSeconds', data.waterSeconds, maxPumpSeconds)
          : DEFAULT_SETTINGS.waterSeconds,
      fertSeconds:
        typeof data.fertSeconds === 'number'
          ? clampSettingValue('fertSeconds', data.fertSeconds, maxPumpSeconds)
          : DEFAULT_SETTINGS.fertSeconds,
      fertEveryHours:
        typeof data.fertEveryHours === 'number'
          ? clampSettingValue('fertEveryHours', data.fertEveryHours, maxPumpSeconds)
          : DEFAULT_SETTINGS.fertEveryHours,
      tempOpenC:
        typeof data.tempOpenC === 'number'
          ? clampSettingValue('tempOpenC', data.tempOpenC, maxPumpSeconds)
          : DEFAULT_SETTINGS.tempOpenC,
      tempCloseC:
        typeof data.tempCloseC === 'number'
          ? clampSettingValue('tempCloseC', data.tempCloseC, maxPumpSeconds)
          : DEFAULT_SETTINGS.tempCloseC,
      humOpenPct:
        typeof data.humOpenPct === 'number'
          ? clampSettingValue('humOpenPct', data.humOpenPct, maxPumpSeconds)
          : DEFAULT_SETTINGS.humOpenPct,
      humClosePct:
        typeof data.humClosePct === 'number'
          ? clampSettingValue('humClosePct', data.humClosePct, maxPumpSeconds)
          : DEFAULT_SETTINGS.humClosePct,
      growMode:
        typeof data.growMode === 'number'
          ? clampSettingValue('growMode', data.growMode, maxPumpSeconds)
          : DEFAULT_SETTINGS.growMode,
      growBright:
        typeof data.growBright === 'number'
          ? clampSettingValue('growBright', data.growBright, maxPumpSeconds)
          : DEFAULT_SETTINGS.growBright,
      growOnBelowPct:
        typeof data.growOnBelowPct === 'number'
          ? clampSettingValue('growOnBelowPct', data.growOnBelowPct, maxPumpSeconds)
          : DEFAULT_SETTINGS.growOnBelowPct,
      growStartHour:
        typeof data.growStartHour === 'number'
          ? clampSettingValue('growStartHour', data.growStartHour, maxPumpSeconds)
          : DEFAULT_SETTINGS.growStartHour,
      growEndHour:
        typeof data.growEndHour === 'number'
          ? clampSettingValue('growEndHour', data.growEndHour, maxPumpSeconds)
          : DEFAULT_SETTINGS.growEndHour,
      growColor:
        typeof data.growColor === 'number'
          ? clampSettingValue('growColor', data.growColor, maxPumpSeconds)
          : DEFAULT_SETTINGS.growColor,
      maxPumpSeconds,
    };
  } catch {
    return null;
  }
}

export function resolveTimestampMs(tsSeconds: number, nowMs = Date.now()): number {
  if (typeof tsSeconds === 'number' && tsSeconds > 1700000000) {
    return tsSeconds * 1000;
  }
  return nowMs;
}

export function formatSoilLabel(
  soil: number | null | undefined,
  soilOk: boolean,
  dryThreshold = 35,
): string {
  if (!soilOk || soil === null || soil === undefined) return 'Check sensor';
  if (soil < dryThreshold) return 'Dry (Water)';
  if (soil > 80) return 'Wet';
  return 'Optimal';
}

export function formatLightLabel(light: number | null | undefined): string {
  if (light === null || light === undefined) return 'No data';
  if (light < 20) return 'Dark';
  if (light < 50) return 'Dim';
  if (light > 85) return 'Bright';
  return 'Nominal';
}

export function formatRssiLabel(rssi: number | null | undefined): string {
  if (rssi === null || rssi === undefined) return '--';
  if (rssi >= -65) return 'Good';
  if (rssi >= -78) return 'OK';
  return 'Weak';
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '--';
  }
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${mins} min`;
  if (mins > 0) return `${mins} min`;
  return `${secs} s`;
}

export function formatTimeAgoSeconds(
  lastUpdatedMs: number | null,
  nowMs = Date.now(),
): string {
  if (!lastUpdatedMs) return 'waiting...';
  const diffSec = Math.max(0, Math.floor((nowMs - lastUpdatedMs) / 1000));
  if (diffSec < 60) return `${diffSec} s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} h ago`;
}

export function formatLocalTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}


export function compactReadingsForStorage(
  readings: StoredReading[],
  nowMs = Date.now(),
): StoredReading[] {
  const sevenDaysMs = 7 * 24 * 3600 * 1000;
  const oneDayMs = 24 * 3600 * 1000;
  const oneHourMs = 3600 * 1000;

  const valid = readings
    .filter((r) => r.tsMs >= nowMs - sevenDaysMs && r.tsMs <= nowMs + 60_000)
    .sort((a, b) => a.tsMs - b.tsMs);

  const rawBucket: StoredReading[] = [];
  const oneMinBuckets = new Map<number, StoredReading[]>();
  const tenMinBuckets = new Map<number, StoredReading[]>();

  for (const r of valid) {
    const age = nowMs - r.tsMs;
    if (age <= oneHourMs) {
      rawBucket.push(r);
    } else if (age <= oneDayMs) {
      const bucketKey = Math.floor(r.tsMs / 60_000) * 60_000;
      const list = oneMinBuckets.get(bucketKey) ?? [];
      list.push(r);
      oneMinBuckets.set(bucketKey, list);
    } else {
      const bucketKey = Math.floor(r.tsMs / 600_000) * 600_000;
      const list = tenMinBuckets.get(bucketKey) ?? [];
      list.push(r);
      tenMinBuckets.set(bucketKey, list);
    }
  }

  const averageBucket = (tsMs: number, items: StoredReading[]): StoredReading => {
    const temps = items.map((i) => i.temp).filter((v): v is number => v !== null);
    const hums = items.map((i) => i.hum).filter((v): v is number => v !== null);
    const avg = (arr: number[]) =>
      arr.reduce((sum, v) => sum + v, 0) / arr.length;
    const last = items[items.length - 1];
    return {
      tsMs,
      temp: temps.length > 0 ? Number(avg(temps).toFixed(1)) : null,
      hum: hums.length > 0 ? Number(avg(hums).toFixed(1)) : null,
      soil: Math.round(avg(items.map((i) => i.soil))),
      light: Math.round(avg(items.map((i) => i.light))),
      lid: last.lid,
      water: items.some((i) => i.water),
      fert: items.some((i) => i.fert),
      mode: last.mode,
    };
  };

  const merged: StoredReading[] = [
    ...Array.from(tenMinBuckets.entries()).map(([k, items]) =>
      averageBucket(k, items),
    ),
    ...Array.from(oneMinBuckets.entries()).map(([k, items]) =>
      averageBucket(k, items),
    ),
    ...rawBucket,
  ].sort((a, b) => a.tsMs - b.tsMs);

  return merged.slice(-3000);
}

export function computeSixHourSummary(
  readings: StoredReading[],
  events: EventItem[],
  nowMs = Date.now(),
): SixHourSummary {
  const cutoff = nowMs - 6 * 60 * 60 * 1000;
  const recent = readings.filter((r) => r.tsMs >= cutoff);

  const summarize = (vals: number[]) => {
    if (vals.length === 0) return { min: null, max: null, avg: null };
    let min = vals[0];
    let max = vals[0];
    let sum = 0;
    for (const v of vals) {
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    return {
      min: Number(min.toFixed(1)),
      max: Number(max.toFixed(1)),
      avg: Number((sum / vals.length).toFixed(1)),
    };
  };

  const temps = summarize(
    recent.map((r) => r.temp).filter((v): v is number => v !== null),
  );
  const hums = summarize(
    recent.map((r) => r.hum).filter((v): v is number => v !== null),
  );
  const soils = summarize(recent.map((r) => r.soil));
  const lights = summarize(recent.map((r) => r.light));

  const pumpRuns = events.filter(
    (e) =>
      e.tsMs >= cutoff &&
      (e.text.toLowerCase().includes('watering') ||
        e.text.toLowerCase().includes('fertiliser')),
  ).length;

  return {
    count: recent.length,
    tempMin: temps.min,
    tempMax: temps.max,
    tempAvg: temps.avg,
    humMin: hums.min,
    humMax: hums.max,
    humAvg: hums.avg,
    soilMin: soils.min,
    soilMax: soils.max,
    soilAvg: soils.avg,
    lightMin: lights.min,
    lightMax: lights.max,
    lightAvg: lights.avg,
    pumpRuns,
  };
}

export function extractSuggestedSettings(
  responseText: string,
  maxPumpSeconds = 15,
): {
  cleanText: string;
  suggestedSettings?: Partial<Record<EditableSettingKey, number>>;
} {
  const blockRegex = /```settings\s*([\s\S]*?)```/i;
  const match = responseText.match(blockRegex);
  if (!match) {
    return { cleanText: responseText.trim() };
  }

  const cleanText = responseText.replace(blockRegex, '').trim();
  try {
    const parsed = JSON.parse(match[1].trim()) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { cleanText };
    }

    const allowedKeys: EditableSettingKey[] = [
      'soilDryPct',
      'waterSeconds',
      'fertSeconds',
      'fertEveryHours',
      'tempOpenC',
      'tempCloseC',
      'humOpenPct',
      'humClosePct',
      'growMode',
      'growBright',
      'growOnBelowPct',
      'growStartHour',
      'growEndHour',
      'growColor',
    ];

    const filtered: Partial<Record<EditableSettingKey, number>> = {};
    for (const key of allowedKeys) {
      const val = parsed[key];
      if (typeof val !== 'number' || !Number.isFinite(val)) continue;
      const range = SETTINGS_RANGES[key];
      const upper =
        key === 'waterSeconds' || key === 'fertSeconds'
          ? Math.min(range.max, maxPumpSeconds)
          : range.max;
      if (val >= range.min && val <= upper) {
        filtered[key] = Math.round(val);
      }
    }

    if (Object.keys(filtered).length === 0) {
      return { cleanText };
    }
    return { cleanText, suggestedSettings: filtered };
  } catch {
    return { cleanText };
  }
}

export function readingsToCsv(readings: StoredReading[]): string {
  const header = 'time,temp,hum,soil,light';
  const rows = readings.map((r) => {
    const localTime = new Date(r.tsMs).toLocaleString().replace(/,/g, '');
    return [
      localTime,
      r.temp === null ? '' : r.temp.toFixed(1),
      r.hum === null ? '' : r.hum.toFixed(1),
      r.soil,
      r.light,
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function historyPointsToCsv(points: HistoryPoint[]): string {
  const header = 'time,temp,hum,soil,light';
  const rows = points.map((p) => {
    const localTime = new Date(p.t * 1000).toLocaleString().replace(/,/g, '');
    return [
      localTime,
      p.temp === null ? '' : p.temp.toFixed(1),
      p.hum === null ? '' : p.hum.toFixed(1),
      p.soil,
      p.light,
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function isLightSensorStuck(
  readings: StoredReading[],
  nowMs = Date.now(),
): boolean {
  const cutoff = nowMs - 3600 * 1000;
  const recent = readings.filter((r) => r.tsMs >= cutoff);
  if (recent.length < 6) return false;
  const span = recent[recent.length - 1].tsMs - recent[0].tsMs;
  if (span < 45 * 60 * 1000) return false;
  return (
    recent.every((r) => r.light === 0) || recent.every((r) => r.light === 100)
  );
}

export function computeHealthScore(params: {
  telemetry: Telemetry | null;
  settings: Settings;
  isOnlineOrDemo: boolean;
  activeStage: StageProfile | null;
}): HealthScoreResult {
  const { telemetry, settings, isOnlineOrDemo, activeStage } = params;
  let score = 100;
  const issues: HealthScoreResult['issues'] = [];

  if (!isOnlineOrDemo || !telemetry) {
    score -= 35;
    issues.push({
      id: 'offline',
      severity: 'fault',
      message:
        'Greenhouse is offline or has not sent data recently. Check ESP32 power, Wi-Fi, or Device setup in Settings.',
    });
  }

  if (telemetry) {
    if (telemetry.temp === null || telemetry.hum === null) {
      score -= 20;
      issues.push({
        id: 'dht',
        severity: 'fault',
        message:
          'DHT22 sensor is not returning temperature or humidity. Check the data wire on GPIO 4.',
      });
    } else {
      const tMin = activeStage ? activeStage.tempMin : settings.tempCloseC;
      const tMax = activeStage ? activeStage.tempMax : settings.tempOpenC;
      if (telemetry.temp < tMin - 3 || telemetry.temp > tMax + 3) {
        score -= 18;
        issues.push({
          id: 'temp',
          severity: 'warning',
          message: `Air temperature (${telemetry.temp.toFixed(1)} °C) is well outside your ${tMin}-${tMax} °C target range.`,
        });
      } else if (telemetry.temp < tMin || telemetry.temp > tMax) {
        score -= 8;
        issues.push({
          id: 'temp',
          severity: 'warning',
          message: `Air temperature (${telemetry.temp.toFixed(1)} °C) is slightly outside your ${tMin}-${tMax} °C target range.`,
        });
      }

      const hMin = activeStage ? activeStage.humMin : settings.humClosePct;
      const hMax = activeStage ? activeStage.humMax : settings.humOpenPct;
      if (telemetry.hum < hMin - 10 || telemetry.hum > hMax + 10) {
        score -= 15;
        issues.push({
          id: 'hum',
          severity: 'warning',
          message: `Humidity (${telemetry.hum.toFixed(0)}%) is far outside your ${hMin}-${hMax}% target range.`,
        });
      } else if (telemetry.hum < hMin || telemetry.hum > hMax) {
        score -= 7;
        issues.push({
          id: 'hum',
          severity: 'warning',
          message: `Humidity (${telemetry.hum.toFixed(0)}%) is slightly outside your ${hMin}-${hMax}% target range.`,
        });
      }
    }

    if (!telemetry.soilOk) {
      score -= 22;
      issues.push({
        id: 'soil-fault',
        severity: 'fault',
        message:
          'Soil moisture sensor looks unplugged. Check AOUT wiring on GPIO 34.',
      });
    } else if (telemetry.soil < settings.soilDryPct) {
      score -= 20;
      issues.push({
        id: 'soil-dry',
        severity: 'warning',
        message: `Soil is at ${telemetry.soil}%, below your ${settings.soilDryPct}% limit. Press Water Now or check the pump.`,
      });
    } else if (telemetry.soil > 85) {
      score -= 12;
      issues.push({
        id: 'soil-wet',
        severity: 'warning',
        message: `Soil is very wet (${telemetry.soil}%). Pause watering so roots get oxygen.`,
      });
    }

    if (!telemetry.waterTank) {
      score -= 22;
      issues.push({
        id: 'water-tank-empty',
        severity: 'fault',
        message:
          'Water tank is empty. Refill the water tank so automatic and manual watering can resume.',
      });
    }

    if (!telemetry.fertTank) {
      score -= 12;
      issues.push({
        id: 'fert-tank-empty',
        severity: 'fault',
        message:
          'Fertiliser tank is empty. Refill the nutrient tank before the next scheduled dose.',
      });
    }

    if (telemetry.fault && telemetry.fault !== 'none') {
      const info = FAULT_INFO[telemetry.fault];
      score -= 60;
      issues.unshift({
        id: `safety-lockout-${telemetry.fault}`,
        severity: 'fault',
        message: `Safety lockout active: ${info.title}. ${info.whatHappened} Check: ${info.whatToCheck}`,
      });
    }
  }

  const isLocked = Boolean(telemetry?.fault && telemetry.fault !== 'none');
  const rawScore = Math.max(0, Math.min(100, Math.round(score)));
  const finalScore = isLocked ? Math.min(rawScore, 40) : rawScore;
  const label: HealthScoreResult['label'] = isLocked
    ? 'Critical'
    : finalScore >= 85
      ? 'Excellent'
      : finalScore >= 65
        ? 'Good'
        : finalScore >= 40
          ? 'Needs attention'
          : 'Critical';

  return { score: finalScore, label, issues };
}

export function sanitizeForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const AMY_CASUAL_PHRASE_RE =
  /^(hi+|hello+|hey+|heya|hiya|yo|sup|what'?s\s+up|good\s+(morning|afternoon|evening|night)|greetings|namaste|hola|how\s+are\s+you(\s+doing)?|how'?s\s+it\s+going|who\s+are\s+you|what'?s\s+your\s+name|what\s+can\s+you\s+do|thanks|thank\s+you|thx|ty|ok|okay|got\s+it|cool|nice|great|awesome|sounds\s+good|bye|goodbye|see\s+you|later|sorry|my\s+bad)(\s+amy)?[\s!?.]*$/i;

export function getAmyThinkingStatus(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return 'Amy is thinking...';
  const q = trimmed.toLowerCase();

  if (AMY_CASUAL_PHRASE_RE.test(trimmed)) {
    return 'Amy is typing a reply...';
  }
  if (
    /\b(lockouts?|locked|faults?|errors?|crash\w*|unplugged|fix\w*|broken|problems?|alarms?|alerts?)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking the safety status...';
  }
  if (/\b(fert|fertilis\w*|fertiliz\w*|nutrients?|feed\w*|dos\w*)\b/.test(q)) {
    return 'Amy is checking fertiliser schedule and tank...';
  }
  if (
    /\b(water\w*|soil|dry\w*|wet\w*|moisture|pumps?|tanks?|refill\w*|calibrat\w*|thirsty)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking soil moisture and water tank...';
  }
  if (
    /\b(grow\s*lights?|growlights?|lights?|lighting|bright\w*|dark\w*|lamps?|neopixels?|leds?|ldr|sun\w*)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking light levels and grow light...';
  }
  if (
    /\b(lids?|vents?|venting|servos?|open\w*|clos\w*|temps?|temperatures?|heat\w*|hot\w*|cold\w*|warm\w*|cool\w*|humid\w*|vpd|climate|air)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking temperature, humidity, and lid...';
  }
  if (
    /\b(settings?|setpoints?|thresholds?|stages?|profiles?|germinat\w*|vegetative|flower\w*|seedlings?|schedules?|modes?)\b/.test(
      q,
    )
  ) {
    return 'Amy is reviewing your greenhouse settings...';
  }
  if (
    /\b(history|trends?|charts?|graphs?|logs?|events?|yesterday|today|weeks?|hours?)\b/.test(
      q,
    )
  ) {
    return 'Amy is looking over recent greenhouse trends...';
  }
  if (
    /\b(wires?|wiring|pins?|gpios?|esp32|wifi|wi-fi|offline|online|firmware|relays?|buttons?|hardware|build)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking ESP32 status and wiring...';
  }
  if (
    /\b(plants?|leaf|leaves|yellow\w*|brown\w*|wilt\w*|droop\w*|spots?|pests?|health\w*|doing|sensors?|status|grow\w*)\b/.test(
      q,
    )
  ) {
    return 'Amy is checking your plant and live sensors...';
  }

  return 'Amy is thinking...';
}

export const DEFAULT_PUMP_FLOW_RATES: PumpFlowRates = {
  waterMlPerSec: 20,
  fertMlPerSec: 5,
};

export interface PumpUsageBucket {
  waterRuns: number;
  waterSeconds: number;
  waterMl: number;
  fertRuns: number;
  fertSeconds: number;
  fertMl: number;
}

export interface PumpUsageSummary {
  today: PumpUsageBucket;
  week: PumpUsageBucket;
  allTime: PumpUsageBucket;
}

interface ParsedPumpRun {
  tsMs: number;
  kind: 'water' | 'fert';
  seconds: number;
  isCommandEcho: boolean;
}

export function parsePumpRunFromEventText(
  text: string,
): { kind: 'water' | 'fert'; seconds: number; isCommandEcho: boolean } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // ESP32 / Demo automatic & manual execution events
  const autoWater = trimmed.match(/^Watering\s+(\d+(?:\.\d+)?)\s*s\b/i);
  if (autoWater) {
    return { kind: 'water', seconds: Number(autoWater[1]), isCommandEcho: false };
  }
  const manualWater = trimmed.match(/^Manual\s+watering\s+for\s+(\d+(?:\.\d+)?)\s*s\b/i);
  if (manualWater) {
    return { kind: 'water', seconds: Number(manualWater[1]), isCommandEcho: false };
  }
  const autoFert = trimmed.match(/^Fertili[sz]er\s+given\s+for\s+(\d+(?:\.\d+)?)\s*s\b/i);
  if (autoFert) {
    return { kind: 'fert', seconds: Number(autoFert[1]), isCommandEcho: false };
  }
  const manualFert = trimmed.match(/^Manual\s+fertili[sz]er\s+for\s+(\d+(?:\.\d+)?)\s*s\b/i);
  if (manualFert) {
    return { kind: 'fert', seconds: Number(manualFert[1]), isCommandEcho: false };
  }

  // Server command-queued echo events ("Water 5 s sent by Sidhant" / "Fertiliser 2 s sent by Sidhant")
  const cmdWater = trimmed.match(/^Water\s+(\d+(?:\.\d+)?)\s*s\s+sent\s+by\b/i);
  if (cmdWater) {
    return { kind: 'water', seconds: Number(cmdWater[1]), isCommandEcho: true };
  }
  const cmdFert = trimmed.match(/^Fertili[sz]er\s+(\d+(?:\.\d+)?)\s*s\s+sent\s+by\b/i);
  if (cmdFert) {
    return { kind: 'fert', seconds: Number(cmdFert[1]), isCommandEcho: true };
  }

  return null;
}

function extractDeduplicatedPumpRuns(
  events: EventItem[],
  nowMs: number,
): ParsedPumpRun[] {
  const parsed: ParsedPumpRun[] = [];
  for (const ev of events) {
    if (ev.tsMs > nowMs + 60_000) continue;
    const match = parsePumpRunFromEventText(ev.text);
    if (!match || !Number.isFinite(match.seconds) || match.seconds <= 0) continue;
    parsed.push({
      tsMs: ev.tsMs,
      kind: match.kind,
      seconds: match.seconds,
      isCommandEcho: match.isCommandEcho,
    });
  }

  // Sort chronologically and deduplicate paired "sent by" + ESP32 execution events within 20 s
  parsed.sort((a, b) => a.tsMs - b.tsMs);
  const deduped: ParsedPumpRun[] = [];
  for (const run of parsed) {
    const duplicateIdx = deduped.findIndex(
      (prev) =>
        prev.kind === run.kind &&
        prev.seconds === run.seconds &&
        prev.isCommandEcho !== run.isCommandEcho &&
        Math.abs(run.tsMs - prev.tsMs) <= 20_000,
    );
    if (duplicateIdx >= 0) {
      if (!run.isCommandEcho && deduped[duplicateIdx].isCommandEcho) {
        deduped[duplicateIdx] = run;
      }
      continue;
    }
    deduped.push(run);
  }
  return deduped;
}

export function computePumpUsage(
  events: EventItem[],
  flowRates: PumpFlowRates = DEFAULT_PUMP_FLOW_RATES,
  nowMs = Date.now(),
): PumpUsageSummary {
  const weekCutoff = nowMs - 7 * 24 * 3600_000;
  const dayCutoff = nowMs - 24 * 3600_000;

  const deduped = extractDeduplicatedPumpRuns(events, nowMs);

  const waterRate = Math.max(1, flowRates.waterMlPerSec);
  const fertRate = Math.max(0.5, flowRates.fertMlPerSec);

  const emptyBucket = (): PumpUsageBucket => ({
    waterRuns: 0,
    waterSeconds: 0,
    waterMl: 0,
    fertRuns: 0,
    fertSeconds: 0,
    fertMl: 0,
  });

  const today = emptyBucket();
  const week = emptyBucket();
  const allTime = emptyBucket();

  const addTo = (bucket: PumpUsageBucket, run: ParsedPumpRun) => {
    if (run.kind === 'water') {
      bucket.waterRuns += 1;
      bucket.waterSeconds += run.seconds;
      bucket.waterMl += run.seconds * waterRate;
    } else {
      bucket.fertRuns += 1;
      bucket.fertSeconds += run.seconds;
      bucket.fertMl += run.seconds * fertRate;
    }
  };

  for (const run of deduped) {
    addTo(allTime, run);
    if (run.tsMs >= weekCutoff) {
      addTo(week, run);
    }
    if (run.tsMs >= dayCutoff) {
      addTo(today, run);
    }
  }

  return { today, week, allTime };
}

export function formatVolumeMl(ml: number): string {
  if (!Number.isFinite(ml) || ml <= 0) return '0 mL';
  if (ml >= 1000) {
    const liters = (ml / 1000).toFixed(2).replace(/\.?0+$/, '');
    return `${liters} L`;
  }
  return `${Math.round(ml)} mL`;
}

export const DEFAULT_RESERVOIR_CONFIG: ReservoirConfig = {
  waterCapacityMl: 2000,
  fertCapacityMl: 500,
  waterRefilledAtMs: 0,
  fertRefilledAtMs: 0,
};

export function clampReservoirConfig(
  raw: Partial<ReservoirConfig> | null | undefined,
): ReservoirConfig {
  const waterCap =
    typeof raw?.waterCapacityMl === 'number' && Number.isFinite(raw.waterCapacityMl)
      ? Math.round(Math.min(50000, Math.max(100, raw.waterCapacityMl)))
      : DEFAULT_RESERVOIR_CONFIG.waterCapacityMl;
  const fertCap =
    typeof raw?.fertCapacityMl === 'number' && Number.isFinite(raw.fertCapacityMl)
      ? Math.round(Math.min(20000, Math.max(50, raw.fertCapacityMl)))
      : DEFAULT_RESERVOIR_CONFIG.fertCapacityMl;
  const waterRefilledAtMs =
    typeof raw?.waterRefilledAtMs === 'number' &&
    Number.isFinite(raw.waterRefilledAtMs) &&
    raw.waterRefilledAtMs >= 0
      ? Math.floor(raw.waterRefilledAtMs)
      : 0;
  const fertRefilledAtMs =
    typeof raw?.fertRefilledAtMs === 'number' &&
    Number.isFinite(raw.fertRefilledAtMs) &&
    raw.fertRefilledAtMs >= 0
      ? Math.floor(raw.fertRefilledAtMs)
      : 0;
  const updatedAt =
    typeof raw?.updatedAt === 'number' &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt >= 0
      ? Math.floor(raw.updatedAt)
      : undefined;

  return updatedAt !== undefined
    ? {
        waterCapacityMl: waterCap,
        fertCapacityMl: fertCap,
        waterRefilledAtMs,
        fertRefilledAtMs,
        updatedAt,
      }
    : {
        waterCapacityMl: waterCap,
        fertCapacityMl: fertCap,
        waterRefilledAtMs,
        fertRefilledAtMs,
      };
}

export function classifyEventCategory(
  ev: Pick<EventItem, 'text' | 'isAlert'>,
): EventCategory {
  const text = (ev.text ?? '').trim();
  if (
    ev.isAlert ||
    /^alert\b/i.test(text) ||
    /\b(locked|fault|empty|crash|refused)\b/i.test(text)
  ) {
    return 'alert';
  }
  const pumpRun = parsePumpRunFromEventText(text);
  if (pumpRun?.kind === 'water') return 'water';
  if (pumpRun?.kind === 'fert') return 'fert';

  if (/\b(water(ed|ing)?|water\s+(tank|reservoir)\s+refilled)\b/i.test(text)) {
    return 'water';
  }
  if (/\b(fertili[sz]er|nutrient|dos(e|ed|ing))\b/i.test(text)) {
    return 'fert';
  }
  if (/\b(lid|vent)\b/i.test(text)) {
    return 'vent';
  }
  return 'system';
}

const MARKER_PRIORITY: Record<MarkerEventCategory, number> = {
  alert: 4,
  water: 3,
  fert: 2,
  vent: 1,
};

export function mapEventsToChartMarkers(
  seriesPoints: Array<{ tsMs: number }>,
  events: EventItem[],
  enabledCategories: Record<MarkerEventCategory, boolean>,
): ChartEventMarker[] {
  if (seriesPoints.length === 0 || events.length === 0) return [];

  const minTs = seriesPoints[0].tsMs;
  const maxTs = seriesPoints[seriesPoints.length - 1].tsMs;
  const spanMs = Math.max(0, maxTs - minTs);
  const toleranceMs = Math.min(15 * 60_000, Math.max(3 * 60_000, spanMs * 0.02));

  const grouped = new Map<number, ChartEventMarker>();

  for (const ev of events) {
    const category = classifyEventCategory(ev);
    if (category === 'system') continue;
    if (!enabledCategories[category]) continue;
    if (ev.tsMs < minTs - toleranceMs || ev.tsMs > maxTs + toleranceMs) continue;

    // Binary search for closest series point index
    let lo = 0;
    let hi = seriesPoints.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seriesPoints[mid].tsMs < ev.tsMs) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    let bestIdx = lo;
    if (
      lo > 0 &&
      Math.abs(seriesPoints[lo - 1].tsMs - ev.tsMs) <
        Math.abs(seriesPoints[lo].tsMs - ev.tsMs)
    ) {
      bestIdx = lo - 1;
    }

    const entry = {
      id: ev.id,
      tsMs: ev.tsMs,
      text: ev.text,
      category,
    };

    const existing = grouped.get(bestIdx);
    if (existing) {
      existing.events.push(entry);
      if (MARKER_PRIORITY[category] > MARKER_PRIORITY[existing.primaryCategory]) {
        existing.primaryCategory = category;
      }
    } else {
      grouped.set(bestIdx, {
        index: bestIdx,
        tsMs: seriesPoints[bestIdx].tsMs,
        primaryCategory: category,
        events: [entry],
      });
    }
  }

  const markers = Array.from(grouped.values()).sort((a, b) => a.index - b.index);
  for (const m of markers) {
    m.events.sort((a, b) => b.tsMs - a.tsMs);
  }
  return markers;
}

export function computeReservoirEstimates(params: {
  events: EventItem[];
  config: ReservoirConfig;
  flowRates?: PumpFlowRates;
  settings: Settings;
  waterTankOk?: boolean;
  fertTankOk?: boolean;
  nowMs?: number;
}): ReservoirEstimates {
  const nowMs = params.nowMs ?? Date.now();
  const cfg = clampReservoirConfig(params.config);
  const rates = params.flowRates ?? DEFAULT_PUMP_FLOW_RATES;
  const waterRate = Math.max(1, rates.waterMlPerSec);
  const fertRate = Math.max(0.5, rates.fertMlPerSec);
  const deduped = extractDeduplicatedPumpRuns(params.events, nowMs);

  const weekCutoff = nowMs - 7 * 86_400_000;
  // Estimate observed window length in days from available week events (clamped to [1, 7])
  const weekEventTimestamps = params.events
    .map((e) => e.tsMs)
    .filter((t) => t >= weekCutoff && t <= nowMs + 60_000);
  const earliestWeekTs =
    weekEventTimestamps.length > 0 ? Math.min(...weekEventTimestamps) : nowMs;
  const observedSpanDays = Math.max(
    1,
    Math.min(7, (nowMs - earliestWeekTs) / 86_400_000),
  );

  const buildTank = (
    kind: 'water' | 'fert',
    capacityMl: number,
    refilledAtMs: number,
    rateMlPerSec: number,
    tankOk: boolean | undefined,
  ): ReservoirTankEstimate => {
    const runsForKind = deduped.filter((r) => r.kind === kind);
    const runsSinceRefill =
      refilledAtMs > 0
        ? runsForKind.filter((r) => r.tsMs > refilledAtMs)
        : runsForKind;

    const usedSinceRefillMl = Math.round(
      runsSinceRefill.reduce((sum, r) => sum + r.seconds * rateMlPerSec, 0),
    );

    const weekRuns = runsForKind.filter((r) => r.tsMs >= weekCutoff);
    const weekMl = weekRuns.reduce(
      (sum, r) => sum + r.seconds * rateMlPerSec,
      0,
    );

    let dailyBurnMl = 0;
    let burnSource: 'history' | 'schedule' | 'idle' = 'idle';

    if (kind === 'water') {
      if (weekRuns.length >= 1 && weekMl > 0) {
        dailyBurnMl = Number((weekMl / observedSpanDays).toFixed(1));
        burnSource = 'history';
      }
    } else {
      if (weekRuns.length >= 2 && weekMl > 0) {
        dailyBurnMl = Number((weekMl / observedSpanDays).toFixed(1));
        burnSource = 'history';
      } else if (
        params.settings.fertSeconds > 0 &&
        params.settings.fertEveryHours > 0
      ) {
        const doseMl = params.settings.fertSeconds * rateMlPerSec;
        const intervalDays = params.settings.fertEveryHours / 24;
        dailyBurnMl = Number((doseMl / intervalDays).toFixed(2));
        burnSource = 'schedule';
      }
    }

    // Physical hardware float switch always overrides software estimate
    if (tankOk === false) {
      return {
        kind,
        capacityMl,
        refilledAtMs,
        usedSinceRefillMl,
        remainingMl: 0,
        remainingPct: 0,
        dailyBurnMl,
        daysRemaining: 0,
        burnSource,
        status: 'empty-sensor',
      };
    }

    const remainingMl = Math.max(0, Math.round(capacityMl - usedSinceRefillMl));
    const remainingPct =
      capacityMl > 0
        ? Math.min(100, Math.max(0, Math.round((remainingMl / capacityMl) * 100)))
        : 0;

    const daysRemaining =
      dailyBurnMl > 0 ? Number((remainingMl / dailyBurnMl).toFixed(1)) : null;

    let status: ReservoirTankEstimate['status'] = 'ok';
    if (remainingMl <= 0) {
      status = 'empty-estimate';
    } else if (
      (daysRemaining !== null && daysRemaining < 2) ||
      remainingPct <= 15
    ) {
      status = 'low';
    }

    return {
      kind,
      capacityMl,
      refilledAtMs,
      usedSinceRefillMl,
      remainingMl,
      remainingPct,
      dailyBurnMl,
      daysRemaining,
      burnSource,
      status,
    };
  };

  return {
    water: buildTank(
      'water',
      cfg.waterCapacityMl,
      cfg.waterRefilledAtMs,
      waterRate,
      params.waterTankOk,
    ),
    fert: buildTank(
      'fert',
      cfg.fertCapacityMl,
      cfg.fertRefilledAtMs,
      fertRate,
      params.fertTankOk,
    ),
  };
}

export function formatDaysRemaining(days: number | null): string {
  if (days === null || !Number.isFinite(days)) return '—';
  if (days <= 0) return '0 d';
  if (days < 1) return '< 1 d';
  if (days < 10) return `~${days.toFixed(1).replace(/\.0$/, '')} d`;
  return `~${Math.round(days)} d`;
}

export function formatRelativeAge(tsMs: number, nowMs = Date.now()): string {
  if (!tsMs || tsMs <= 0) return 'Not logged';
  const diffMs = Math.max(0, nowMs - tsMs);
  if (diffMs < 60_000) return 'just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function evaluateCalibrationDelta(
  target: 'soilDry' | 'soilWet',
  liveRaw: number,
  calDry: number,
  calWet: number,
): {
  resultingDry: number;
  resultingWet: number;
  delta: number;
  valid: boolean;
} {
  const resultingDry = target === 'soilDry' ? liveRaw : calDry;
  const resultingWet = target === 'soilWet' ? liveRaw : calWet;
  const delta = resultingDry - resultingWet;
  return {
    resultingDry,
    resultingWet,
    delta,
    valid: delta >= 300,
  };
}

export const EDITABLE_SETTING_KEYS: readonly EditableSettingKey[] = [
  'tempOpenC',
  'tempCloseC',
  'humOpenPct',
  'humClosePct',
  'soilDryPct',
  'waterSeconds',
  'fertSeconds',
  'fertEveryHours',
  'growMode',
  'growBright',
  'growOnBelowPct',
  'growStartHour',
  'growEndHour',
  'growColor',
];

export const SETTING_DISPLAY_LABELS: Record<EditableSettingKey, string> = {
  tempOpenC: 'Open lid above (temp)',
  tempCloseC: 'Close lid below (temp)',
  humOpenPct: 'Open lid above (humidity)',
  humClosePct: 'Close lid below (humidity)',
  soilDryPct: 'Water when soil below',
  waterSeconds: 'Watering cycle',
  fertSeconds: 'Fertiliser dose',
  fertEveryHours: 'Fertiliser interval',
  growMode: 'Grow light mode',
  growBright: 'Grow light brightness',
  growOnBelowPct: 'Auto light threshold',
  growStartHour: 'Grow light active from',
  growEndHour: 'Grow light until',
  growColor: 'Grow light spectrum',
};

export function formatSettingValue(
  key: EditableSettingKey,
  value: number,
  tempUnit: TempUnit,
): string {
  switch (key) {
    case 'tempOpenC':
    case 'tempCloseC':
      return tempUnit === 'F'
        ? `${Math.round(cToF(value))} °F`
        : `${Math.round(value)} °C`;
    case 'humOpenPct':
    case 'humClosePct':
    case 'soilDryPct':
    case 'growBright':
    case 'growOnBelowPct':
      return `${Math.round(value)} %`;
    case 'waterSeconds':
    case 'fertSeconds':
      return `${Math.round(value)} s`;
    case 'fertEveryHours': {
      const days = Math.max(1, Math.round(value / 24));
      return `${days} ${days === 1 ? 'day' : 'days'}`;
    }
    case 'growMode':
      return value === 0 ? 'Off' : value === 2 ? 'Always on' : 'Auto';
    case 'growColor':
      return value === 0
        ? 'Pink grow'
        : value === 1
          ? 'Daylight'
          : 'Warm white';
    case 'growStartHour':
    case 'growEndHour':
      return `${String(Math.max(0, Math.min(23, Math.round(value)))).padStart(2, '0')}:00`;
  }
}

export function formatSettingDelta(
  key: EditableSettingKey,
  currentVal: number,
  proposedVal: number,
  tempUnit: TempUnit,
): string {
  if (
    key === 'growMode' ||
    key === 'growColor' ||
    key === 'growStartHour' ||
    key === 'growEndHour'
  ) {
    return '';
  }

  if (key === 'tempOpenC' || key === 'tempCloseC') {
    const curDisplay = tempUnit === 'F' ? Math.round(cToF(currentVal)) : Math.round(currentVal);
    const propDisplay = tempUnit === 'F' ? Math.round(cToF(proposedVal)) : Math.round(proposedVal);
    const diff = propDisplay - curDisplay;
    if (diff === 0) return '';
    return `${diff > 0 ? '+' : '−'}${Math.abs(diff)} °${tempUnit}`;
  }

  if (key === 'fertEveryHours') {
    const curDays = Math.max(1, Math.round(currentVal / 24));
    const propDays = Math.max(1, Math.round(proposedVal / 24));
    const diff = propDays - curDays;
    if (diff === 0) return '';
    return `${diff > 0 ? '+' : '−'}${Math.abs(diff)} d`;
  }

  const diff = Math.round(proposedVal) - Math.round(currentVal);
  if (diff === 0) return '';
  const unit = key === 'waterSeconds' || key === 'fertSeconds' ? ' s' : ' %';
  return `${diff > 0 ? '+' : '−'}${Math.abs(diff)}${unit}`;
}

export function sanitizeSettingsPatch(
  raw: unknown,
  maxPumpSeconds = 15,
): SettingsPatch {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const safeMaxPump = Math.max(1, Math.min(15, Math.round(maxPumpSeconds || 15)));
  const cleaned: SettingsPatch = {};

  for (const key of EDITABLE_SETTING_KEYS) {
    const val = source[key];
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const clamped = clampSettingValue(key, val, safeMaxPump);
    cleaned[key] =
      key === 'fertEveryHours'
        ? Math.max(24, Math.min(1440, Math.round(clamped / 24) * 24))
        : clamped;
  }
  return cleaned;
}

export function prepareSetpointProposal(params: {
  rawPatch: SettingsPatch;
  currentSettings: Settings;
  tempUnit: TempUnit;
  maxPumpSeconds?: number;
}): PreparedSetpointProposal {
  const { currentSettings, tempUnit } = params;
  const maxPump = params.maxPumpSeconds ?? currentSettings.maxPumpSeconds ?? 15;
  const clamped = sanitizeSettingsPatch(params.rawPatch, maxPump);
  let autoAdjustedHysteresis = false;

  // Auto-pair single-sided hysteresis proposals when unambiguous so one-click Apply succeeds safely
  const hasTempOpen = clamped.tempOpenC !== undefined;
  const hasTempClose = clamped.tempCloseC !== undefined;
  if (hasTempOpen && !hasTempClose && clamped.tempOpenC! <= currentSettings.tempCloseC) {
    clamped.tempCloseC = clampSettingValue(
      'tempCloseC',
      clamped.tempOpenC! - 2,
      maxPump,
    );
    autoAdjustedHysteresis = true;
  } else if (
    !hasTempOpen &&
    hasTempClose &&
    clamped.tempCloseC! >= currentSettings.tempOpenC
  ) {
    clamped.tempOpenC = clampSettingValue(
      'tempOpenC',
      clamped.tempCloseC! + 2,
      maxPump,
    );
    autoAdjustedHysteresis = true;
  }

  const hasHumOpen = clamped.humOpenPct !== undefined;
  const hasHumClose = clamped.humClosePct !== undefined;
  if (
    hasHumOpen &&
    !hasHumClose &&
    clamped.humOpenPct! - currentSettings.humClosePct < 5
  ) {
    clamped.humClosePct = clampSettingValue(
      'humClosePct',
      clamped.humOpenPct! - 8,
      maxPump,
    );
    autoAdjustedHysteresis = true;
  } else if (
    !hasHumOpen &&
    hasHumClose &&
    currentSettings.humOpenPct - clamped.humClosePct! < 5
  ) {
    clamped.humOpenPct = clampSettingValue(
      'humOpenPct',
      clamped.humClosePct! + 8,
      maxPump,
    );
    autoAdjustedHysteresis = true;
  }

  const proposed: SettingsPatch = {};
  const previous: SettingsPatch = {};
  const rows: SetpointDiffRow[] = [];

  for (const key of EDITABLE_SETTING_KEYS) {
    const nextVal = clamped[key];
    if (nextVal === undefined) continue;
    const curVal = currentSettings[key];
    if (nextVal === curVal) continue;
    proposed[key] = nextVal;
    previous[key] = curVal;
    rows.push({
      key,
      label: SETTING_DISPLAY_LABELS[key],
      currentValue: curVal,
      proposedValue: nextVal,
      currentFormatted: formatSettingValue(key, curVal, tempUnit),
      proposedFormatted: formatSettingValue(key, nextVal, tempUnit),
      deltaFormatted: formatSettingDelta(key, curVal, nextVal, tempUnit),
    });
  }

  const merged: Settings = { ...currentSettings, ...proposed };
  const validationErrors = validateSettings(merged);

  return {
    proposed,
    previous,
    rows,
    validationErrors,
    isValid: rows.length > 0 && validationErrors.length === 0,
    autoAdjustedHysteresis,
  };
}

export function summarizeProposalRationale(cleanText: string): string {
  const plain = cleanText
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return 'Amy setpoint recommendation';
  const sentenceMatch = plain.match(/^(.{15,240}?[.!?])(?:\s|$)/);
  const candidate = sentenceMatch ? sentenceMatch[1] : plain;
  return candidate.length > 260 ? `${candidate.slice(0, 257).trimEnd()}...` : candidate;
}



