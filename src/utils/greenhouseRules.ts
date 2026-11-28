import type {
  EditableSettingKey,
  EventItem,
  FaultCode,
  HealthScoreResult,
  HistoryPoint,
  Settings,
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
