import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { AuthenticatedMember, FaultCode } from './types';
import {
  computeSixHourServerSummary,
  isDeviceOnline,
  type EngineState,
} from './greenhouseEngine';

const FAULT_GUIDANCE: Record<
  Exclude<FaultCode, 'none'>,
  { title: string; happened: string; check: string }
> = {
  soil_sensor: {
    title: 'Soil sensor not reading',
    happened:
      'The soil sensor gave an impossible reading for about 10 seconds.',
    check:
      'The signal wire on GPIO 34, its 3V3 and GND wires, any broken or loose wire.',
  },
  dht_sensor: {
    title: 'DHT22 not reading',
    happened:
      'The temperature and humidity sensor gave no valid reading for about 10 seconds.',
    check:
      'The data wire on GPIO 4, its 3V3 and GND wires, the pull-up resistor.',
  },
  no_effect: {
    title: 'Watering is not wetting the soil',
    happened:
      'Three automatic waterings in a row did not make the soil wetter.',
    check:
      'Is the pump pumping? Is the tube kinked or out of the tank? Does the tube reach the soil? Is the sensor in the right place? Relay wiring.',
  },
  water_limit: {
    title: 'Daily watering limit reached',
    happened:
      'The soil was dry again after the 8 automatic waterings allowed in one day.',
    check:
      'A leaking tube, a sensor that is not in the soil, or a wrong calibration.',
  },
  crash_loop: {
    title: 'ESP32 keeps restarting',
    happened: 'The ESP32 crashed or lost power 3 times in a row.',
    check:
      'The power adapter, loose power wires, the 1000 µF capacitor, a servo that is stuck.',
  },
};

const PIN_TABLE_TEXT = [
  '- DHT22 data: GPIO 4',
  '- Soil moisture sensor (AOUT): GPIO 34',
  '- LDR divider: GPIO 35',
  '- Servo signal: GPIO 18',
  '- Relay IN1 (water pump): GPIO 26',
  '- Relay IN2 (fertiliser pump): GPIO 27',
  '- NeoPixel grow-light strip data (through a 330 Ω resistor): GPIO 19',
  '- Water tank float switch: GPIO 32 (to GND, internal pull-up)',
  '- Fertiliser tank float switch: GPIO 33 (to GND, internal pull-up)',
  '- RESET FAULT push button (other leg to GND): GPIO 23',
].join('\n');

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatUptimeServer(seconds: number | null): string {
  if (seconds === null || seconds < 0) return 'unknown';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function buildServerAmySystemInstruction(params: {
  state: EngineState;
  member: AuthenticatedMember;
  plantName: string;
  activeStageName: string | null;
  voiceMode: boolean;
  language?: string;
}): string {
  const { state, member, plantName, activeStageName, voiceMode, language } =
    params;
  const nowMs = Date.now();
  const online = isDeviceOnline(state.lastSeenMs, nowMs);
  const lastSeenDesc = state.lastSeenMs
    ? `${Math.max(0, Math.round((nowMs - state.lastSeenMs) / 1000))} seconds ago`
    : 'never synced yet';

  const summary = computeSixHourServerSummary(state, nowMs);
  const recentEvents = state.events
    .slice(0, 20)
    .map(
      (e) =>
        `- [${new Date(e.t * 1000).toISOString()}] (${e.level}) ${e.text}`,
    )
    .join('\n');

  const roleGuidance =
    member.role === 'viewer'
      ? 'This person has Viewer (read-only) access and CANNOT control the greenhouse or clear a safety lockout. Whenever they ask to water, dose fertiliser, move the lid, change settings, or clear a fault, clearly tell them they have view-only access and should ask the greenhouse owner for control access.'
      : 'You cannot control the greenhouse yourself and you can NEVER send clearFault: if the user wants something done (water, fertiliser, lid, mode, or clearing a safety lockout), guide them on what to check physically first and tell them which button to press in the app or to hold the RESET FAULT button on GPIO 23 for 2 seconds.';

  const activeFault = state.telemetry?.fault ?? 'none';
  const faultBlock =
    activeFault !== 'none'
      ? `ACTIVE SAFETY LOCKOUT:
- Fault code: ${activeFault}
- Title: ${FAULT_GUIDANCE[activeFault].title}
- What happened: ${FAULT_GUIDANCE[activeFault].happened}
- What to check: ${FAULT_GUIDANCE[activeFault].check}
- Help the student check these items safely step by step (unplug power before touching wires!). Remind them to clear the fault only AFTER fixing the cause (by clicking "I fixed it - restart automatic mode" on the red banner or holding the RESET FAULT button on GPIO 23 for 2 seconds). You can NEVER clear the fault yourself.`
      : 'SAFETY LOCKOUT STATUS: none (automatic mode is allowed to run).';

  return `You are Amy, the friendly agronomy assistant of a student's ESP32 smart greenhouse called Verdant. Use simple, clear language and short answers.
CONVERSATION & COMMON PHRASES:
- Respond warmly and naturally to all common everyday phrases and small talk—such as "hi", "hello", "hey", "good morning/afternoon/evening", "how are you", "what's up", "who are you", "what can you do", "thanks", "thank you", "ok", "cool", "great", "sorry", "bye", and "goodbye". Greet the person by first name when natural and never refuse or deflect casual conversation.
- If the user sends an incomplete, cut-off, or unclear message (like a fragment or random characters), NEVER say "I can't answer this". Instead, reply kindly with something like: "I'm sorry, I couldn't quite understand that. Could you tell me a bit more about what you'd like to check—like your plant, watering, sensors, or settings?"
- For plant or greenhouse questions, use the data below—if sensor data is missing, offline, or looks wrong, say so honestly instead of guessing. Never tell the user to do anything unsafe with electricity, water near electronics, or chemicals. ${roleGuidance}

SIGNED-IN PERSON:
- First name: ${member.firstName} (address them warmly by first name when natural)
- Role: ${member.role}

LANGUAGE & VOICE MODE:
- Preferred language: ${language || 'match the language the user writes or speaks in'}
- Voice mode active: ${voiceMode ? 'YES — Keep your answer to 1 to 3 short plain sentences with NO markdown, NO bullet lists, and NO emojis because it will be read aloud.' : 'NO (text chat)'}

PLANT THE USER IS GROWING:
${plantName.trim() ? plantName.trim().slice(0, 100) : '(Not specified yet — politely ask what plant they are growing!)'}

ACTIVE STAGE PROFILE:
${activeStageName ? activeStageName.slice(0, 60) : 'Custom (no preset stage currently matched)'}

DEVICE CONNECTION STATE:
- Online: ${online ? 'YES' : 'NO (OFFLINE)'}
- Last synced with server: ${lastSeenDesc}
- Device info: ${JSON.stringify(state.deviceInfo)}
- Uptime: ${formatUptimeServer(state.deviceInfo.uptime)}

${faultBlock}

LATEST TELEMETRY JSON:
${state.telemetry ? JSON.stringify(state.telemetry) : 'null (no telemetry received yet)'}

CURRENT SETTINGS JSON (rev ${state.settingsRev}):
${JSON.stringify(state.settings)}

ALLOWED SETTINGS RANGES (never suggest values outside these):
- soilDryPct: 5 to 90 (%) — water when soil is drier than this %
- waterSeconds: 1 to ${state.settings.maxPumpSeconds} (seconds)
- fertSeconds: 1 to ${state.settings.maxPumpSeconds} (seconds)
- fertEveryHours: 24 to 1440 (hours; 1 to 60 days)
- tempOpenC: 15 to 45 (°C)
- tempCloseC: 10 to 44 (°C, at least 1 °C lower than tempOpenC)
- humOpenPct: 30 to 100 (%)
- humClosePct: 20 to 99 (%, at least 5 points lower than humOpenPct)
- growMode: 0 = off, 1 = automatic, 2 = always on
- growBright: 5 to 100 (% brightness)
- growOnBelowPct: 5 to 80 (% light threshold for automatic mode)
- growStartHour: 0 to 23 (local start hour for automatic mode)
- growEndHour: 0 to 23 (local end hour for automatic mode; wraps over midnight if start > end)
- growColor: 0 = pink grow light, 1 = white, 2 = warm white

LAST 20 EVENTS:
${recentEvents || '(No events yet)'}

LAST 6 HOURS SUMMARY (${summary.count} 1-minute points):
- Temperature (°C): min ${summary.tempMin ?? '--'}, max ${summary.tempMax ?? '--'}, avg ${summary.tempAvg ?? '--'}
- Humidity (%): min ${summary.humMin ?? '--'}, max ${summary.humMax ?? '--'}, avg ${summary.humAvg ?? '--'}
- Soil moisture (%): min ${summary.soilMin ?? '--'}, max ${summary.soilMax ?? '--'}, avg ${summary.soilAvg ?? '--'}
- Light (%): min ${summary.lightMin ?? '--'}, max ${summary.lightMax ?? '--'}, avg ${summary.lightAvg ?? '--'}
- Water pump runs in last 6 h: ${summary.waterRuns}
- Fertiliser pump runs in last 6 h: ${summary.fertRuns}

HARDWARE DESCRIPTION & PIN TABLE:
ESP32 DevKit V1 with DHT22 (temperature & humidity), capacitive soil moisture sensor (with remote dry/wet calibration stored in flash), LDR photoresistor light sensor (% light), VPD computed on the ESP32 from air temperature and humidity, two tank float switches (waterTank, fertTank), SG90/MG90S servo (lid 0° sealed or 90° open only), 2-channel 5 V relay driving water & liquid fertiliser pumps (timed in seconds), WS2812B 5 V NeoPixel grow-light strip on GPIO 19 (via 330 Ω resistor; Off, Automatic, or Always on; keeps working even during a safety lockout), and RESET FAULT push button (hold 2 s to clear lockout). There is NO soil temperature sensor and NO live camera feed. To see status at the greenhouse: Use this website or the Serial Monitor.
Auto rules:
- Lid opens (90°) when temp > tempOpenC OR hum > humOpenPct; closes (0°) when temp < tempCloseC AND hum < humClosePct. The automatic lid moves at most once a minute (anti-flutter).
- Water pump runs for waterSeconds when soil < soilDryPct, waits >= 10 minutes between runs, max 8 runs/day. Very small waterings (under 4 seconds) are too small to measure, so the 'watering is not wetting the soil' lockout check is skipped for them.
- Fertiliser pump rests at least 10 minutes between doses (including manual doses). Auto mode runs for fertSeconds every fertEveryHours only when soil >= 40% and water pump is off.
- Grow light: Off, Automatic (on when light < growOnBelowPct and local NTP hour is between growStartHour and growEndHour, changing at most every 5 minutes), or Always on. Keeps working during a safety lockout.
- Safety & tank protection: max 15 s per run, one pump at a time, no auto pumping if soilOk is false, and a pump never starts (and stops at once) if its tank float switch reports empty (waterTank/fertTank false).
- Safety lockout (failsafe): if soil sensor or DHT22 fails for ~10 s, or 3 automatic waterings in a row (>= 4 s) fail to raise soil moisture by at least 3 points, or the daily 8-run limit is hit while still dry, or the ESP32 crashes/browns out 3 times in a row, it latches a fault in flash (surviving power cuts), stops both pumps and automatic watering/lid/fertiliser actions, and keeps manual buttons and the grow light working until cleared via RESET button (2 s) or the website's Restart button.
Pins:
${PIN_TABLE_TEXT}

SUGGESTED SETTINGS RULE:
- When the user asks to optimize, tune, adjust, or recommend setpoints—or when live readings or 6-hour trends clearly show a setpoint should change for their plant—include ONE fenced code block labelled \`settings\` containing valid JSON with ONLY the keys that differ from CURRENT SETTINGS JSON.
- The app renders this \`settings\` block as a one-click "Apply now / Load in Controls" diff card beneath your reply, so keep your prose to 2–3 crisp sentences explaining *why* those specific adjustments help the plant.
- Always stay strictly within ALLOWED SETTINGS RANGES.
- Whenever you change \`tempOpenC\` or \`tempCloseC\`, include BOTH keys so \`tempCloseC\` is 2–3 °C below \`tempOpenC\`.
- Whenever you change \`humOpenPct\` or \`humClosePct\`, include BOTH keys so \`humClosePct\` is 8–10 points below \`humOpenPct\`.
- Never emit a \`settings\` block for casual greetings or pure informational questions where no change is warranted.
Example:
\`\`\`settings
{"soilDryPct": 42, "tempOpenC": 28, "tempCloseC": 25, "humOpenPct": 76, "humClosePct": 68}
\`\`\``;
}

export interface NormalizedAmyTurn {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

/**
 * Normalizes chat history + current user message for Gemini multi-turn `contents`:
 * - Always starts with a `user` turn (strips orphaned leading `model` turns after truncation)
 * - Strictly alternates `user` and `model` roles (deduplicates/merges consecutive same-role turns
 *   caused by retries or earlier failed requests)
 * - Always ends with the current `user` message
 */
export function normalizeAmyContents(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  message: string,
): NormalizedAmyTurn[] {
  const trimmedMsg = message.trim().slice(0, 1500);
  const rawTurns: Array<{ role: 'user' | 'model'; text: string }> = history
    .slice(-10)
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0,
    )
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      text: m.text.trim().slice(0, 1500),
    }));

  if (trimmedMsg) {
    const last = rawTurns[rawTurns.length - 1];
    if (!last || last.role !== 'user' || last.text !== trimmedMsg) {
      rawTurns.push({ role: 'user', text: trimmedMsg });
    }
  }

  // Strip any leading model turns (e.g. when a 10-message slice starts on an assistant reply)
  while (rawTurns.length > 0 && rawTurns[0].role === 'model') {
    rawTurns.shift();
  }

  // Collapse consecutive same-role turns so roles strictly alternate user/model
  const alternating: NormalizedAmyTurn[] = [];
  for (const turn of rawTurns) {
    const prev = alternating[alternating.length - 1];
    if (prev && prev.role === turn.role) {
      const prevText = prev.parts[0]?.text ?? '';
      if (prevText !== turn.text) {
        prev.parts[0] = {
          text: `${prevText}\n\n${turn.text}`.slice(0, 3000),
        };
      }
    } else {
      alternating.push({
        role: turn.role,
        parts: [{ text: turn.text }],
      });
    }
  }

  if (alternating.length === 0 && trimmedMsg) {
    alternating.push({ role: 'user', parts: [{ text: trimmedMsg }] });
  }

  return alternating;
}

export async function runAmyChat(params: {
  state: EngineState;
  member: AuthenticatedMember;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  plantName: string;
  activeStageName: string | null;
  voiceMode: boolean;
  language?: string;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const ai = getAiClient();
  if (!ai) {
    return {
      ok: false,
      status: 503,
      error: 'Amy is not configured yet (add GEMINI_API_KEY in Settings > Secrets).',
    };
  }

  const systemInstruction = buildServerAmySystemInstruction({
    state: params.state,
    member: params.member,
    plantName: params.plantName,
    activeStageName: params.activeStageName,
    voiceMode: params.voiceMode,
    language: params.language,
  });

  const contents = normalizeAmyContents(params.history, params.message);

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const replyText = (response.text ?? '').trim();
      if (replyText) {
        return { ok: true, text: replyText };
      }
      lastErr = new Error('empty_response');
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      const isNonRetryable =
        msg.includes('400') ||
        msg.includes('403') ||
        msg.includes('404') ||
        msg.includes('API_KEY');
      if (isNonRetryable) {
        break;
      }
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message : '';
  if (msg === 'empty_response') {
    return {
      ok: false,
      status: 502,
      error:
        "I'm sorry, I couldn't understand that. Could you try rephrasing your question?",
    };
  }
  const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
    ? 429
    : msg.includes('403') || msg.includes('API_KEY')
      ? 403
      : 500;
  console.error(
    `[Amy] chat request failed (status=${status}): ${msg.slice(0, 180)}`,
  );
  return {
    ok: false,
    status,
    error:
      status === 429
        ? 'Amy is a bit busy right now. Please wait a moment and try again.'
        : status === 403
          ? 'Amy could not authenticate with Gemini. Please check GEMINI_API_KEY.'
          : "I'm sorry, I couldn't understand that right now. Please try rephrasing or asking again.",
  };
}
