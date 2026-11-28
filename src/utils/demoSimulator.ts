import type {
  CommandPayload,
  EventItem,
  FaultCode,
  PhotoCheckResult,
  Settings,
  StoredReading,
  Telemetry,
} from '../types/greenhouse';
import {
  DEFAULT_SETTINGS,
  FAULT_INFO,
  clampSettingValue,
} from './greenhouseRules';

export interface DemoEngineState {
  telemetry: Telemetry;
  settings: Settings;
  waterOffAtMs: number;
  fertOffAtMs: number;
  lastWaterStartMs: number;
  lastFertStartMs: number;
  waterRunsToday: number;
  dayStartMs: number;
  tempPhase: number;
  humPhase: number;
  bootMs: number;
  tickCount: number;
  forcedWaterTankEmpty?: boolean;
}

function computeVpdKpa(tempC: number, humPct: number): number {
  const svp = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  return Number((svp * (1 - humPct / 100)).toFixed(2));
}

function rawFromSoilPct(soilPct: number, calDry: number, calWet: number): number {
  return Math.round(calDry - (soilPct / 100) * (calDry - calWet));
}

function soilPctFromRaw(raw: number, calDry: number, calWet: number): number {
  if (calDry === calWet) return 0;
  const pct = ((raw - calDry) * 100) / (calWet - calDry);
  return Math.round(Math.max(0, Math.min(100, pct)));
}

function computeDaylightPct(tsMs: number): number {
  const d = new Date(tsMs);
  const hour = d.getHours() + d.getMinutes() / 60;
  if (hour < 6 || hour > 20) return 6 + Math.round(Math.sin(hour) * 2);
  const normalized = Math.sin(((hour - 6) / 14) * Math.PI);
  return Math.round(14 + normalized * 80);
}

function computeDemoGrowState(lightPct: number, settings: Settings): boolean {
  if (settings.growMode === 0) return false;
  if (settings.growMode === 2) return true;
  return lightPct < settings.growOnBelowPct;
}

export function createInitialDemoState(nowMs = Date.now()): DemoEngineState {
  const light = computeDaylightPct(nowMs);
  const temp = 25.4;
  const hum = 64.0;
  const calDry = 3200;
  const calWet = 1400;
  const soil = 46;
  const initialSettings: Settings = { ...DEFAULT_SETTINGS };
  return {
    telemetry: {
      temp,
      hum,
      soil,
      soilRaw: rawFromSoilPct(soil, calDry, calWet),
      soilOk: true,
      light,
      vpd: computeVpdKpa(temp, hum),
      waterTank: true,
      fertTank: true,
      calDry,
      calWet,
      fault: 'none',
      lid: 'closed',
      water: false,
      fert: false,
      grow: computeDemoGrowState(light, initialSettings),
      mode: 'auto',
      rssi: -58,
      uptime: 3600,
      fw: '3.3.3',
      ip: '192.168.1.142',
      id: 'ESP32-GG-DEMO',
      ts: Math.floor(nowMs / 1000),
    },
    settings: initialSettings,
    waterOffAtMs: 0,
    fertOffAtMs: 0,
    lastWaterStartMs: 0,
    lastFertStartMs: nowMs - 24 * 3600 * 1000,
    waterRunsToday: 1,
    dayStartMs: nowMs,
    tempPhase: 0.4,
    humPhase: 0.8,
    bootMs: nowMs - 3600 * 1000,
    tickCount: 0,
  };
}

export function generateDemoSeedHistory(nowMs = Date.now()): {
  readings: StoredReading[];
  events: EventItem[];
} {
  const readings: StoredReading[] = [];

  for (let i = 48; i >= 1; i--) {
    const tsMs = nowMs - 24 * 3600_000 - i * 3 * 3600_000;
    const temp = Number((25.5 + Math.sin(i * 0.45) * 4.2).toFixed(1));
    const hum = Number((65.0 + Math.cos(i * 0.38) * 12).toFixed(1));
    const soil = 40 + Math.round(Math.sin(i * 0.7) * 14);
    const light = computeDaylightPct(tsMs);
    readings.push({
      tsMs,
      temp,
      hum,
      soil: Math.max(22, Math.min(82, soil)),
      light,
      lid: temp > 30 || hum > 80 ? 'open' : 'closed',
      water: i % 12 === 0,
      fert: false,
      mode: 'auto',
    });
  }

  for (let i = 46; i >= 1; i--) {
    const tsMs = nowMs - 3600_000 - i * 30 * 60_000;
    const temp = Number((26.0 + Math.sin(i * 0.35) * 3.8).toFixed(1));
    const hum = Number((66.0 + Math.cos(i * 0.3) * 11).toFixed(1));
    const soil = 42 + Math.round(Math.cos(i * 0.4) * 12);
    const light = computeDaylightPct(tsMs);
    readings.push({
      tsMs,
      temp,
      hum,
      soil: Math.max(24, Math.min(80, soil)),
      light,
      lid: temp > 30 || hum > 80 ? 'open' : 'closed',
      water: i === 24,
      fert: false,
      mode: 'auto',
    });
  }

  for (let i = 60; i >= 1; i--) {
    const tsMs = nowMs - i * 55_000;
    const temp = Number((26.2 + Math.sin(i * 0.14) * 3.2).toFixed(1));
    const hum = Number((67.0 + Math.cos(i * 0.12) * 9.0).toFixed(1));
    const soil =
      i > 30 ? 36 + Math.round((60 - i) * 0.15) : 52 - Math.round((30 - i) * 0.2);
    const light = computeDaylightPct(tsMs);
    readings.push({
      tsMs,
      temp,
      hum,
      soil: Math.max(20, Math.min(85, soil)),
      light,
      lid: temp > 30 || hum > 80 ? 'open' : 'closed',
      water: i === 31,
      fert: false,
      mode: 'auto',
    });
  }

  const events: EventItem[] = [
    {
      id: 'demo-seed-1',
      tsMs: nowMs - 28 * 60_000,
      text: 'Watering 5 s (soil 34%)',
      isAlert: false,
      read: true,
      source: 'demo',
    },
    {
      id: 'demo-seed-2',
      tsMs: nowMs - 10 * 60_000,
      text: 'Demo simulator active - live greenhouse preview',
      isAlert: false,
      read: true,
      source: 'demo',
    },
  ];

  return { readings, events };
}

export function tickDemoEngine(
  state: DemoEngineState,
  nowMs = Date.now(),
): {
  nextState: DemoEngineState;
  telemetry: Telemetry;
  emittedEvents: string[];
} {
  const emittedEvents: string[] = [];
  const next: DemoEngineState = {
    ...state,
    telemetry: { ...state.telemetry },
    settings: { ...state.settings },
  };

  if (nowMs - next.dayStartMs >= 86_400_000) {
    next.dayStartMs = nowMs;
    next.waterRunsToday = 0;
  }

  if (next.telemetry.water && nowMs >= next.waterOffAtMs) {
    next.telemetry.water = false;
  }
  if (next.telemetry.fert && nowMs >= next.fertOffAtMs) {
    next.telemetry.fert = false;
  }

  next.tempPhase += 0.18;
  next.humPhase += 0.15;
  next.tickCount += 1;

  // Water tank turns empty for ~1 minute (12 ticks of 5 s) once every 5 minutes (60 ticks)
  // unless manually forced empty in Demo mode settings.
  const prevWaterTank = next.telemetry.waterTank;
  const nextWaterTank = next.forcedWaterTankEmpty
    ? false
    : next.tickCount % 60 < 48;
  if (prevWaterTank !== nextWaterTank) {
    next.telemetry.waterTank = nextWaterTank;
    if (nextWaterTank) {
      emittedEvents.push('Water tank refilled');
    } else {
      const wasRunning = next.telemetry.water;
      if (wasRunning) {
        next.telemetry.water = false;
      }
      emittedEvents.push(
        wasRunning
          ? 'ALERT: water tank EMPTY - pump stopped'
          : 'ALERT: water tank is EMPTY - refill it',
      );
    }
  }

  const baseTemp = 27.6 + Math.sin(next.tempPhase) * 4.8;
  const lidCooling = next.telemetry.lid === 'open' ? -1.4 : 0.3;
  const temp = Number(
    Math.min(34, Math.max(22, baseTemp + lidCooling)).toFixed(1),
  );

  const baseHum = 68 + Math.cos(next.humPhase) * 15;
  const hum = Number(Math.min(90, Math.max(50, baseHum)).toFixed(1));

  const vpd = computeVpdKpa(temp, hum);

  let soil = next.telemetry.soil;
  if (next.telemetry.water) {
    soil = Math.min(82, soil + 12);
  } else {
    soil = Math.max(12, soil - (Math.random() < 0.45 ? 1 : 0));
  }
  const soilRaw = rawFromSoilPct(
    soil,
    next.telemetry.calDry,
    next.telemetry.calWet,
  );
  const light = computeDaylightPct(nowMs);

  next.telemetry.temp = temp;
  next.telemetry.hum = hum;
  next.telemetry.soil = soil;
  next.telemetry.soilRaw = soilRaw;
  next.telemetry.light = light;
  next.telemetry.grow = computeDemoGrowState(light, next.settings);
  next.telemetry.vpd = vpd;
  next.telemetry.rssi = -56 - Math.round(Math.sin(next.tempPhase) * 4);
  next.telemetry.uptime = Math.max(1, Math.floor((nowMs - next.bootMs) / 1000));
  next.telemetry.ts = Math.floor(nowMs / 1000);

  if (next.telemetry.mode === 'auto' && next.telemetry.fault === 'none') {
    if (
      next.telemetry.lid === 'closed' &&
      (temp > next.settings.tempOpenC || hum > next.settings.humOpenPct)
    ) {
      next.telemetry.lid = 'open';
      emittedEvents.push(
        `Lid opened (${temp.toFixed(1)}C, ${Math.round(hum)}% humidity)`,
      );
    } else if (
      next.telemetry.lid === 'open' &&
      temp < next.settings.tempCloseC &&
      hum < next.settings.humClosePct
    ) {
      next.telemetry.lid = 'closed';
      emittedEvents.push(
        `Lid closed (${temp.toFixed(1)}C, ${Math.round(hum)}% humidity)`,
      );
    }

    const gapOk =
      next.lastWaterStartMs === 0 ||
      nowMs - next.lastWaterStartMs >= 10 * 60 * 1000;
    if (
      next.telemetry.soilOk &&
      next.telemetry.waterTank &&
      !next.telemetry.water &&
      !next.telemetry.fert &&
      soil < next.settings.soilDryPct &&
      gapOk &&
      next.waterRunsToday < 8
    ) {
      const secs = Math.min(
        next.settings.maxPumpSeconds,
        Math.max(1, next.settings.waterSeconds),
      );
      next.telemetry.water = true;
      next.waterOffAtMs = nowMs + secs * 1000;
      next.lastWaterStartMs = nowMs;
      next.waterRunsToday += 1;
      emittedEvents.push(`Watering ${secs} s (soil ${soil}%)`);
    } else if (
      next.telemetry.soilOk &&
      next.telemetry.fertTank &&
      !next.telemetry.water &&
      !next.telemetry.fert &&
      soil >= 40 &&
      nowMs - next.lastFertStartMs >=
        next.settings.fertEveryHours * 3600 * 1000
    ) {
      const secs = Math.min(
        next.settings.maxPumpSeconds,
        Math.max(1, next.settings.fertSeconds),
      );
      next.telemetry.fert = true;
      next.fertOffAtMs = nowMs + secs * 1000;
      next.lastFertStartMs = nowMs;
      emittedEvents.push(`Fertiliser given for ${secs} s`);
    }
  }

  return {
    nextState: next,
    telemetry: { ...next.telemetry },
    emittedEvents,
  };
}

export function applyDemoCommand(
  state: DemoEngineState,
  command: CommandPayload,
  nowMs = Date.now(),
): {
  nextState: DemoEngineState;
  emittedEvents: string[];
} {
  const next: DemoEngineState = {
    ...state,
    telemetry: { ...state.telemetry },
    settings: { ...state.settings },
  };
  const emittedEvents: string[] = [];
  const maxPump = next.settings.maxPumpSeconds || 15;

  switch (command.cmd) {
    case 'water': {
      if (!next.telemetry.waterTank) {
        emittedEvents.push('ALERT: water tank is EMPTY - pump not started');
        break;
      }
      const secs = Math.min(maxPump, Math.max(1, Math.round(command.seconds)));
      next.telemetry.fert = false;
      next.telemetry.water = true;
      next.waterOffAtMs = nowMs + secs * 1000;
      next.telemetry.soil = Math.min(85, next.telemetry.soil + 10);
      next.telemetry.soilRaw = rawFromSoilPct(
        next.telemetry.soil,
        next.telemetry.calDry,
        next.telemetry.calWet,
      );
      emittedEvents.push(`Manual watering for ${secs} s`);
      break;
    }
    case 'fert': {
      if (!next.telemetry.fertTank) {
        emittedEvents.push('ALERT: fertiliser tank is EMPTY - pump not started');
        break;
      }
      const secs = Math.min(maxPump, Math.max(1, Math.round(command.seconds)));
      next.telemetry.water = false;
      next.telemetry.fert = true;
      next.fertOffAtMs = nowMs + secs * 1000;
      next.lastFertStartMs = nowMs;
      emittedEvents.push(`Manual fertiliser for ${secs} s`);
      break;
    }
    case 'lid': {
      next.telemetry.mode = 'manual';
      next.telemetry.lid = command.state === 'open' ? 'open' : 'closed';
      emittedEvents.push(
        `Lid ${command.state === 'open' ? 'opened' : 'closed'} by hand (manual mode)`,
      );
      break;
    }
    case 'mode': {
      next.telemetry.mode = command.value;
      emittedEvents.push(
        `Mode set to ${command.value === 'auto' ? 'AUTO' : 'MANUAL'}`,
      );
      break;
    }
    case 'stop': {
      next.telemetry.water = false;
      next.telemetry.fert = false;
      emittedEvents.push('All pumps stopped');
      break;
    }
    case 'calibrate': {
      if (!next.telemetry.soilOk) {
        emittedEvents.push('Calibration refused: soil sensor not reading');
        break;
      }
      const raw = next.telemetry.soilRaw;
      const newDry =
        command.target === 'soilDry' ? raw : next.telemetry.calDry;
      const newWet =
        command.target === 'soilWet' ? raw : next.telemetry.calWet;
      if (newDry - newWet < 300) {
        emittedEvents.push(
          'Calibration refused: dry must read 300+ above wet',
        );
        break;
      }
      next.telemetry.calDry = newDry;
      next.telemetry.calWet = newWet;
      next.telemetry.soil = soilPctFromRaw(raw, newDry, newWet);
      emittedEvents.push(
        `Soil ${command.target === 'soilDry' ? 'DRY' : 'WET'} point saved (raw ${raw})`,
      );
      break;
    }
    case 'clearFault': {
      if (next.telemetry.fault === 'none') {
        emittedEvents.push('No fault to clear');
      } else {
        next.telemetry.fault = 'none';
        emittedEvents.push('Fault cleared - automatic mode restarts');
      }
      break;
    }
    case 'settings': {
      if (typeof command.soilDryPct === 'number') {
        next.settings.soilDryPct = clampSettingValue(
          'soilDryPct',
          command.soilDryPct,
          maxPump,
        );
      }
      if (typeof command.waterSeconds === 'number') {
        next.settings.waterSeconds = clampSettingValue(
          'waterSeconds',
          command.waterSeconds,
          maxPump,
        );
      }
      if (typeof command.fertSeconds === 'number') {
        next.settings.fertSeconds = clampSettingValue(
          'fertSeconds',
          command.fertSeconds,
          maxPump,
        );
      }
      if (typeof command.fertEveryHours === 'number') {
        next.settings.fertEveryHours = clampSettingValue(
          'fertEveryHours',
          command.fertEveryHours,
          maxPump,
        );
      }
      if (typeof command.tempOpenC === 'number') {
        next.settings.tempOpenC = clampSettingValue(
          'tempOpenC',
          command.tempOpenC,
          maxPump,
        );
      }
      if (typeof command.tempCloseC === 'number') {
        next.settings.tempCloseC = clampSettingValue(
          'tempCloseC',
          command.tempCloseC,
          maxPump,
        );
      }
      if (typeof command.humOpenPct === 'number') {
        next.settings.humOpenPct = clampSettingValue(
          'humOpenPct',
          command.humOpenPct,
          maxPump,
        );
      }
      if (typeof command.humClosePct === 'number') {
        next.settings.humClosePct = clampSettingValue(
          'humClosePct',
          command.humClosePct,
          maxPump,
        );
      }
      if (typeof command.growMode === 'number') {
        next.settings.growMode = clampSettingValue(
          'growMode',
          command.growMode,
          maxPump,
        );
      }
      if (typeof command.growBright === 'number') {
        next.settings.growBright = clampSettingValue(
          'growBright',
          command.growBright,
          maxPump,
        );
      }
      if (typeof command.growOnBelowPct === 'number') {
        next.settings.growOnBelowPct = clampSettingValue(
          'growOnBelowPct',
          command.growOnBelowPct,
          maxPump,
        );
      }
      if (typeof command.growStartHour === 'number') {
        next.settings.growStartHour = clampSettingValue(
          'growStartHour',
          command.growStartHour,
          maxPump,
        );
      }
      if (typeof command.growEndHour === 'number') {
        next.settings.growEndHour = clampSettingValue(
          'growEndHour',
          command.growEndHour,
          maxPump,
        );
      }
      if (typeof command.growColor === 'number') {
        next.settings.growColor = clampSettingValue(
          'growColor',
          command.growColor,
          maxPump,
        );
      }
      if (next.settings.tempCloseC >= next.settings.tempOpenC) {
        next.settings.tempCloseC = next.settings.tempOpenC - 1;
      }
      if (next.settings.humClosePct >= next.settings.humOpenPct) {
        next.settings.humClosePct = next.settings.humOpenPct - 5;
      }
      next.telemetry.grow = computeDemoGrowState(
        next.telemetry.light,
        next.settings,
      );
      emittedEvents.push('Settings updated from the website');
      break;
    }
  }

  return { nextState: next, emittedEvents };
}

export function setDemoFault(
  state: DemoEngineState,
  fault: FaultCode,
): {
  nextState: DemoEngineState;
  emittedEvents: string[];
} {
  const next: DemoEngineState = {
    ...state,
    telemetry: { ...state.telemetry, fault },
    settings: { ...state.settings },
  };
  const emittedEvents: string[] = [];
  if (fault !== 'none') {
    next.telemetry.water = false;
    next.telemetry.fert = false;
    const info = FAULT_INFO[fault];
    emittedEvents.push(
      `ALERT: LOCKED - ${info.title.toLowerCase()}. Auto mode OFF`,
    );
  } else {
    emittedEvents.push('Fault cleared - automatic mode restarts');
  }
  return { nextState: next, emittedEvents };
}

export function setDemoWaterTankEmpty(
  state: DemoEngineState,
  empty: boolean,
): {
  nextState: DemoEngineState;
  emittedEvents: string[];
} {
  const wasRunning = state.telemetry.water;
  const next: DemoEngineState = {
    ...state,
    forcedWaterTankEmpty: empty,
    telemetry: {
      ...state.telemetry,
      waterTank: !empty,
      water: empty ? false : state.telemetry.water,
    },
    settings: { ...state.settings },
  };
  const emittedEvents: string[] = [];
  if (empty) {
    emittedEvents.push(
      wasRunning
        ? 'ALERT: water tank EMPTY - pump stopped'
        : 'ALERT: water tank is EMPTY - refill it',
    );
  } else {
    emittedEvents.push('Water tank refilled');
  }
  return { nextState: next, emittedEvents };
}

/**
 * Local canned Amy replies for Demo mode (zero server calls).
 */
export function getDemoAmyReply(params: {
  question: string;
  telemetry: Telemetry | null;
  settings: Settings;
  plantName: string;
  voiceMode: boolean;
}): string {
  const q = params.question.toLowerCase();
  const t = params.telemetry;
  const s = params.settings;
  const plant = params.plantName.trim() || 'your demo plant';

  const tempStr = t && t.temp !== null ? `${t.temp.toFixed(1)} °C` : 'unknown';
  const humStr = t && t.hum !== null ? `${Math.round(t.hum)}%` : 'unknown';
  const soilStr = t ? `${t.soil}%` : 'unknown';

  if (
    t &&
    t.fault !== 'none' &&
    (q.includes('lock') ||
      q.includes('fault') ||
      q.includes('problem') ||
      q.includes('stop') ||
      q.includes('fix') ||
      q.includes('check') ||
      q.includes('help') ||
      q.includes('health') ||
      q.includes('doing'))
  ) {
    const info = FAULT_INFO[t.fault];
    if (params.voiceMode) {
      return `Your greenhouse is in safety lockout because ${info.title.toLowerCase()}. Check ${info.whatToCheck} I cannot clear the fault myself, so press the restart button on the red banner after you check.`;
    }
    return `Your greenhouse is in safety lockout: **${info.title}**.\n- What happened: ${info.whatHappened}\n- What to check: ${info.whatToCheck}\n\nUnplug power before touching any wires. I cannot clear the fault myself — once you have checked everything, press **"I fixed it - restart automatic mode"** on the red banner (or hold the RESET FAULT button on GPIO 23 for 2 seconds).`;
  }

  if (q.includes('water') || q.includes('soil') || q.includes('dry')) {
    if (t && t.soil < s.soilDryPct) {
      return `In Demo mode, soil moisture is ${soilStr}, which is below your ${s.soilDryPct}% threshold. You can tap Water Now on the Controls tab to run a ${s.waterSeconds}-second test watering!`;
    }
    return `Soil moisture for ${plant} is currently ${soilStr}, which is safely above your ${s.soilDryPct}% watering limit. No need to water just yet!`;
  }

  if (q.includes('lid') || q.includes('vent') || q.includes('open') || q.includes('close')) {
    if (t?.lid === 'open') {
      return `The demo lid is open (90°) right now to vent extra heat or humidity. In Auto mode it opens above ${s.tempOpenC}°C or ${s.humOpenPct}% humidity, and closes below ${s.tempCloseC}°C and ${s.humClosePct}%.`;
    }
    return `The demo lid is sealed (0°) right now because temperature (${tempStr}) and humidity (${humStr}) are comfortable. You can test opening it on the Controls tab.`;
  }

  if (q.includes('setting') || q.includes('explain')) {
    const fertDays = Math.round(s.fertEveryHours / 24);
    if (params.voiceMode) {
      return `Your greenhouse opens the lid above ${s.tempOpenC} degrees or ${s.humOpenPct} percent humidity, waters for ${s.waterSeconds} seconds below ${s.soilDryPct} percent soil moisture, and doses fertiliser every ${fertDays} days.`;
    }
    return `Here is how your greenhouse setpoints work:\n- Lid opens above ${s.tempOpenC}°C or ${s.humOpenPct}% humidity, and closes below ${s.tempCloseC}°C and ${s.humClosePct}%.\n- Water pump runs for ${s.waterSeconds} s whenever soil drops below ${s.soilDryPct}%.\n- Fertiliser doses for ${s.fertSeconds} s every ${fertDays} days.\n\nTry tweaking a preset stage or sign in with Google to chat with live Gemini Amy!`;
  }

  if (q.includes('health') || q.includes('doing') || q.includes('how')) {
    const plantPrompt = params.plantName.trim()
      ? `${plant} looks happy in Demo mode!`
      : 'Your demo greenhouse looks healthy! (Tip: type what plant you are growing in the bar above.)';
    return `${plantPrompt} Air is ${tempStr}, humidity is ${humStr}, soil moisture is ${soilStr}, and the lid is ${t?.lid === 'open' ? 'open (90°)' : 'sealed (0°)'}. Sign in with Google when your real ESP32 is ready for live Gemini agronomy advice.`;
  }

  return `You are in Demo mode (no server or login needed). Right now the simulated greenhouse reads ${tempStr}, ${humStr} humidity, and ${soilStr} soil moisture. Ask me about watering, the lid, or your settings, or sign in with Google for live Gemini answers!`;
}

export function getDemoLeafPhotoResult(plantName: string): PhotoCheckResult {
  const label = plantName.trim() || 'your plant';
  return {
    whatISee: `Demo preview only — photo analysis runs locally without sending images to the server. Your selected photo for ${label} loaded cleanly.`,
    likelyCauses:
      'In live signed-in mode, Amy inspects leaf colour, spots, and wilting alongside real ESP32 temperature, humidity, and soil moisture.',
    whatToTry:
      'Sign in with an approved Google account to run a real Gemini leaf check on your greenhouse plants.',
  };
}
