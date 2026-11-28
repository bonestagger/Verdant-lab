export const PARTS_LIST = [
  'ESP32 DevKit V1 (ESP32-WROOM-32)',
  'DHT22 temperature & humidity sensor',
  'Capacitive soil moisture sensor',
  'LDR light-dependent resistor + 10 kΩ resistor',
  'SG90 or MG90S servo motor (greenhouse lid)',
  '2 × 5 V mini submersible pumps',
  '2-channel 5 V relay module',
  '2 × 1N4007 flyback diodes',
  '1000 µF capacitor (6.3 V or higher)',
  '5 V 3 A power adapter',
  'WS2812B NeoPixel strip, 5 V (about 16 to 30 LEDs) + 330 Ω resistor',
  '2 × float switches (one per tank)',
  'Push button (RESET FAULT)',
];

export const PIN_TABLE: Array<{ part: string; gpio: string }> = [
  { part: 'DHT22 data', gpio: '4' },
  { part: 'Soil moisture sensor (AOUT)', gpio: '34' },
  { part: 'LDR divider', gpio: '35' },
  { part: 'Servo signal', gpio: '18' },
  { part: 'NeoPixel grow-light strip data (through a 330 Ω resistor)', gpio: '19' },
  { part: 'Relay IN1 (water pump)', gpio: '26' },
  { part: 'Relay IN2 (fertiliser pump)', gpio: '27' },
  { part: 'Water tank float switch', gpio: '32' },
  { part: 'Fertiliser tank float switch', gpio: '33' },
  { part: 'RESET FAULT push button (other leg to GND)', gpio: '23' },
];

export const WIRING_NOTES = [
  'Everything shares one common GND (ESP32, sensors, NeoPixel strip, relay, servo, float switches, RESET button, and 5 V adapter).',
  'Servo and relay module are powered from the 5 V line.',
  'DHT22, soil moisture sensor, and LDR divider are powered from 3V3.',
  'The NeoPixel strip runs from the 5 V supply (5V to the 5 V line, GND to GND), never from the ESP32 pins. All grounds are joined. Put the light sensor (LDR) where it cannot see the grow light, or the light will switch itself off because it sees its own glow.',
  'Place a 1N4007 diode across each pump (silver stripe toward the + side) to protect against voltage spikes.',
  'Connect the 1000 µF capacitor across the 5 V and GND rails to smooth pump, servo, and NeoPixel current bursts.',
  'Never plug USB and the external 5 V adapter into the ESP32 at the same time.',
  'Each float switch goes between its GPIO (32 or 33) and GND (no resistor; the internal pull-up is used, and an unplugged wire counts as an empty tank, which is the safe way).',
  'The RESET FAULT button goes between GPIO 23 and GND.',
];

export const AUTONOMOUS_BEHAVIOR_NOTES = [
  'Status at the greenhouse: Use this website or the Serial Monitor.',
  'Lid control: opens above the open limits (temperature or humidity) and closes below the close limits, moving at most once a minute so the servo does not flutter.',
  'Grow light: Off, Automatic (on when it is dark, only between the chosen hours, changes at most every 5 minutes) or Always on.',
  'Water tank protection: watering is skipped and stops at once whenever the water tank float switch reports empty.',
  'Fertiliser protection: the fertiliser pump rests at least 10 minutes between doses (including manual doses) and stops at once when the fertiliser tank is empty.',
  "Very small waterings (under 4 seconds) are too small to measure, so the 'watering is not wetting the soil' lockout check is skipped for them.",
  'Safety lockout: if a sensor fails, watering has no effect 3 times in a row, the daily watering limit is hit, or the ESP32 keeps restarting, all automatic pump and lid actions stop and stay locked even after a power cut until cleared by holding the RESET FAULT button for 2 seconds or pressing the website restart button. The grow light continues to work during a lockout.',
];

export const ESP32_SOURCE_CODE = `/*
  Verdant v3.3.3 - Automatic Greenhouse Controller
  -------------------------------------------------------
  Board : ESP32 DevKit V1 (ESP32-WROOM-32, dual core)
  Sensors: DHT22 (temp + humidity), capacitive soil moisture, LDR (light),
           2 tank float switches (water / fertiliser)
  Outputs: SG90/MG90S servo (lid), relay 1 = water pump, relay 2 = fertiliser pump,
           WS2812B NeoPixel grow-light strip on GPIO 19 (via 330 ohm resistor)
  Status : Use this website or the Serial Monitor.
  Safety : SAFETY LOCKOUT. If a sensor stops working, watering does not make the soil wetter,
           the daily watering limit is hit, or the board keeps crashing, ALL AUTOMATIC pump and
           lid actions stop and the website (and your phone, if Telegram is set up) is told.
           It stays locked, even after a power cut, until you hold the RESET button for 2 seconds
           or press "Restart automatic mode" on the website. The grow light keeps working during
           a lockout.

  HOW IT TALKS TO THE WEBSITE
    Every 3 seconds the ESP32 sends one HTTPS message to YOUR website's server
    (POST /api/device/sync). The message holds the sensor readings, and the server's
    reply holds any new commands (water, lid...) and new settings. No MQTT, no broker.
    The message carries a secret DEVICE_KEY, so only your ESP32 is accepted.

  HOW THE TWO CORES ARE USED
    Core 1 -> controlTask : reads sensors, decides what to do, runs pumps + lid + grow light.
                            It keeps working even if Wi-Fi or the internet dies,
                            and every pump has its own timer, so a lost connection
                            can never leave a pump running.
    Core 0 -> networkTask : Wi-Fi, time (NTP) and the HTTPS sync with the website.

  LIBRARIES TO INSTALL (Arduino IDE -> Tools -> Manage Libraries):
    - "DHT sensor library" by Adafruit (also install "Adafruit Unified Sensor")
    - "ESP32Servo" by Kevin Harrington
    - "ArduinoJson" by Benoit Blanchon (version 7.x)
    - "Adafruit NeoPixel" by Adafruit
    (WiFi, HTTPClient and Preferences come with the ESP32 board package.)
  BOARD: install "esp32" by Espressif in Boards Manager, then choose "ESP32 Dev Module".

  Save this file inside a folder named  greenhouse_controller  (Arduino needs the
  folder name to match the file name).

  NEVER share this file publicly with your Wi-Fi password and DEVICE_KEY filled in.
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <ESP32Servo.h>
#include <Adafruit_NeoPixel.h>
#include <Preferences.h>
#include <time.h>
#include <stdarg.h>
#include <esp_system.h>

// =====================================================================
// 1. YOUR SECRETS  (fill these in)
// =====================================================================
const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

// The address of your PUBLISHED website, with https:// and NO slash at the end.
// Test it first: open  <address>/api/health  in a browser. It must show {"ok":true,...}
const char* SERVER_URL = "https://YOUR-APP-ADDRESS.run.app";

// The secret key made by the website: Settings > Device > Generate device key.
// Paste it here exactly. It is shown only once, so copy it straight away.
const char* DEVICE_KEY = "PASTE_YOUR_DEVICE_KEY_HERE";

// How often to talk to the website.
const uint32_t SYNC_INTERVAL_MS = 3000;    // normal
const uint32_t SYNC_BACKOFF_MS  = 10000;   // wait this long after a failed attempt
const uint32_t SYNC_TIMEOUT_MS  = 8000;    // give up on one attempt after this long
const int      MAX_EVENTS_PER_SYNC = 6;    // short messages sent with each sync

// =====================================================================
// 2. PIN CONFIGURATION
// =====================================================================
const int PIN_SOIL        = 34;  // capacitive soil sensor AOUT (ADC1, input only)
const int PIN_LDR         = 35;  // LDR voltage divider (ADC1, input only)
const int PIN_DHT         = 4;   // DHT22 data
const int PIN_SERVO       = 18;  // lid servo signal
const int PIN_GROW_LED    = 19;  // WS2812B NeoPixel grow-light strip data (via 330 ohm)
const int PIN_RELAY_WATER = 26;  // relay IN1 -> water pump
const int PIN_RELAY_FERT  = 27;  // relay IN2 -> fertiliser pump
const int PIN_WATER_FLOAT = 32;  // water tank float switch (other wire to GND)
const int PIN_FERT_FLOAT  = 33;  // fertiliser tank float switch (other wire to GND)
const int PIN_RESET_BTN   = 23;  // RESET-FAULT push button (other leg to GND, hold 2 s)

const int GROW_LED_COUNT  = 24;  // number of LEDs on your WS2812B strip (16 to 30)

#define DHTTYPE DHT22

const char* FW_VERSION = "3.3.3";    // shown on the website
char deviceId[24] = "ESP32-GG";      // filled in setup() from the chip's unique ID

// Relay modules are normally "active LOW": LOW = pump ON, HIGH = pump OFF.
const int RELAY_ON  = LOW;
const int RELAY_OFF = HIGH;

// Float switches: wired between the pin and GND, with the internal pull-up turned on.
// LOW (switch closed, float up) = there is water.  HIGH (open, or wire unplugged) = EMPTY.
// Unplugged wires count as empty, so the pump is never run dry by mistake.
// If your float works the other way round, change LOW to HIGH on the next line.
const int FLOAT_HAS_WATER = LOW;

// =====================================================================
// 3. CALIBRATION (see the setup guide - run once and note the raw numbers)
// =====================================================================
int SOIL_RAW_DRY   = 3200;  // reading with sensor in the AIR   (dry)
int SOIL_RAW_WET   = 1400;  // reading with sensor in WATER     (wet)
int LDR_RAW_DARK   = 200;   // reading with the LDR covered
int LDR_RAW_BRIGHT = 3800;  // reading in bright light

const int LID_CLOSED_ANGLE = 0;
const int LID_OPEN_ANGLE   = 90;

// =====================================================================
// 4. SAFETY LIMITS (hard limits, the website cannot go beyond these)
// =====================================================================
const int      MAX_PUMP_SECONDS         = 15;                 // longest single pump run
const uint32_t MIN_WATER_GAP_MS         = 10UL * 60UL * 1000UL; // soak time between auto waterings
const int      MAX_WATER_RUNS_PER_DAY   = 8;                  // auto waterings per 24 h

// Fault lockout triggers
const int      FAULT_SENSOR_READS    = 5;           // bad readings in a row (2 s apart) = sensor fault
const uint32_t WATER_CHECK_DELAY_MS  = 120000UL;    // after watering, wait this long, then check the soil got wetter
const int      WATER_CHECK_MIN_SEC   = 4;           // skip the check for very small waterings (< 4 s)
const int      WATER_MIN_RISE_PCT    = 3;           // soil must rise at least this many % points
const int      WATER_NO_EFFECT_LIMIT = 3;           // this many waterings in a row without effect = fault
const int      CRASH_LIMIT           = 3;           // this many crash/brown-out restarts in a row = fault
const uint32_t BTN_HOLD_MS           = 2000;        // hold the RESET button this long

// Anti-flutter / anti-overdose limits
const uint32_t LID_MIN_DWELL_MS      = 60000UL;     // automatic lid moves at most once a minute
const uint32_t GROW_MIN_DWELL_MS     = 5UL * 60UL * 1000UL;   // automatic grow light switches at most once every 5 minutes
const uint32_t MIN_FERT_GAP_MS       = 10UL * 60UL * 1000UL;  // at least 10 minutes between fertiliser doses

// =====================================================================
// 5. SETTINGS (changeable from the website, saved in flash memory)
// =====================================================================
struct Settings {
  int   soilDryPct     = 35;     // water when soil moisture is below this %
  int   waterSeconds   = 5;      // how long the water pump runs each time
  int   fertSeconds    = 2;      // how long the fertiliser pump runs each time
  int   fertEveryHours = 168;    // 168 h = 7 days between fertiliser doses
  float tempOpenC      = 30.0;   // open lid above this temperature
  float tempCloseC     = 27.0;   // close lid below this temperature (and humidity ok)
  float humOpenPct     = 80.0;   // open lid above this humidity
  float humClosePct    = 70.0;   // close lid below this humidity (and temp ok)
  int   growMode       = 1;      // 0 = off, 1 = automatic, 2 = always on
  int   growBright     = 60;     // brightness percent (5 to 100)
  int   growOnBelowPct = 30;     // auto mode switches on when light < this % (5 to 80)
  int   growStartHour  = 6;      // auto mode local start hour (0 to 23)
  int   growEndHour    = 20;     // auto mode local end hour (0 to 23; wraps if start > end)
  int   growColor      = 0;      // 0 = pink grow light, 1 = white, 2 = warm white
  bool  autoMode       = true;   // false = manual mode (not saved, always boots in auto)
};

enum Fault : uint8_t { F_NONE = 0, F_SOIL_SENSOR, F_DHT_SENSOR, F_NO_EFFECT, F_WATER_LIMIT, F_CRASH_LOOP };

struct Telemetry {
  float tempC    = NAN;
  float hum      = NAN;
  int   soilPct  = 0;
  int   soilRaw  = 0;
  bool  soilOk   = false;
  int   lightPct = 0;
  bool  lidOpen  = false;
  bool  waterOn  = false;
  bool  fertOn   = false;
  bool  growOn   = false;
  float vpd       = NAN;     // vapour pressure deficit in kPa (from air temp + humidity)
  bool  waterTankOk = true;  // true = there is water in the tank
  bool  fertTankOk  = true;  // true = there is fertiliser in the tank
  int   calDry   = 3200;     // current soil calibration (raw reading when dry)
  int   calWet   = 1400;     // current soil calibration (raw reading when wet)
  Fault fault    = F_NONE;   // F_NONE = fine. Anything else = SAFETY LOCKOUT (automatic mode is stopped)
};

enum CmdType : uint8_t { CMD_WATER, CMD_FERT, CMD_LID, CMD_MODE, CMD_STOP, CMD_CAL_DRY, CMD_CAL_WET, CMD_CLEAR_FAULT };
struct Command { CmdType type; int value; };
struct Event   { char text[96]; };

// =====================================================================
// 6. GLOBALS
// =====================================================================
DHT               dht(PIN_DHT, DHTTYPE);
Servo             lidServo;
Adafruit_NeoPixel growStrip(GROW_LED_COUNT, PIN_GROW_LED, NEO_GRB + NEO_KHZ800);
Preferences       prefs;
WiFiClientSecure  net;       // used only by the network task

Settings   cfg;            // shared between cores -> protect with LOCK()/UNLOCK()
uint32_t   settingsRev = 0;  // version number of the settings (changed by the website), protect with LOCK()
Telemetry  tel;            // shared between cores -> protect with LOCK()/UNLOCK()
SemaphoreHandle_t dataMutex;
QueueHandle_t     cmdQueue;    // network task -> control task
QueueHandle_t     eventQueue;  // control task -> network task

#define LOCK()   xSemaphoreTake(dataMutex, portMAX_DELAY)
#define UNLOCK() xSemaphoreGive(dataMutex)

volatile bool serverUp = false;   // set by the network task

// only touched by the control task:
uint32_t waterOffAt = 0, fertOffAt = 0;
uint32_t lastFertStartMs = 0;   // millis() of the last fertiliser dose (0 = none since start)
uint32_t lastGrowSwitchMs = 0;  // millis() of the last automatic grow light switch
int      lastGrowMode   = -1;
int      lastGrowBright = -1;
int      lastGrowColor  = -1;
bool     lastGrowRender = false;
int      soilBadCount = 0, dhtFailCount = 0, noEffectCount = 0;   // fault detection counters
bool     evalPending = false;                                     // waiting to check that watering worked
uint32_t evalAt = 0;
int      soilBefore = 0;
uint32_t lastFertEpoch = 0;   // when fertiliser was last given (seconds since 1970)

// =====================================================================
// 7. SMALL HELPERS
// =====================================================================
void pushEvent(const char* fmt, ...) {
  Event e;
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(e.text, sizeof(e.text), fmt, ap);
  va_end(ap);
  Serial.println(e.text);
  xQueueSend(eventQueue, &e, 0);  // if the queue is full the message is dropped
}

bool timeIsSynced() { return time(nullptr) > 1700000000; }

void setRelay(int pin, bool on) { digitalWrite(pin, on ? RELAY_ON : RELAY_OFF); }

void stopWater() {
  setRelay(PIN_RELAY_WATER, false);
  LOCK(); tel.waterOn = false; UNLOCK();
}

void stopFert() {
  setRelay(PIN_RELAY_FERT, false);
  LOCK(); tel.fertOn = false; UNLOCK();
}

// Only one pump runs at a time (keeps the power supply happy).
// A pump refuses to start if its tank is empty. Returns true if the pump started.
bool startWater(int seconds) {
  bool ok; LOCK(); ok = tel.waterTankOk; UNLOCK();
  if (!ok) return false;
  stopFert();
  seconds = constrain(seconds, 1, MAX_PUMP_SECONDS);
  setRelay(PIN_RELAY_WATER, true);
  waterOffAt = millis() + (uint32_t)seconds * 1000UL;
  LOCK(); tel.waterOn = true; UNLOCK();
  return true;
}

bool startFert(int seconds) {
  bool ok; LOCK(); ok = tel.fertTankOk; UNLOCK();
  if (!ok) return false;
  stopWater();
  seconds = constrain(seconds, 1, MAX_PUMP_SECONDS);
  setRelay(PIN_RELAY_FERT, true);
  lastFertStartMs = millis();
  fertOffAt = millis() + (uint32_t)seconds * 1000UL;
  LOCK(); tel.fertOn = true; UNLOCK();
  return true;
}

// ---- NeoPixel grow light ----
bool isWithinGrowHours(int startHour, int endHour) {
  if (!timeIsSynced()) return false;
  struct tm ti;
  if (!getLocalTime(&ti, 5)) return false;
  int h = ti.tm_hour;
  if (startHour == endHour) return true;
  if (startHour < endHour) return (h >= startHour && h < endHour);
  return (h >= startHour || h < endHour);  // wraps over midnight
}

void renderGrowStrip(bool on, int brightPct, int colorIdx) {
  if (!on) {
    growStrip.clear();
    growStrip.show();
    return;
  }
  uint8_t br = (uint8_t)map(constrain(brightPct, 5, 100), 0, 100, 0, 255);
  growStrip.setBrightness(br);
  uint32_t col;
  if (colorIdx == 1)      col = growStrip.Color(255, 255, 255);  // white
  else if (colorIdx == 2) col = growStrip.Color(255, 214, 150);  // warm white
  else                    col = growStrip.Color(255, 60,  190);  // pink grow light
  growStrip.fill(col, 0, GROW_LED_COUNT);
  growStrip.show();
}

void updateGrowLight(uint32_t now, const Telemetry& t, const Settings& s) {
  bool curOn = t.growOn;
  bool nextOn = curOn;

  if (s.growMode == 0) {
    nextOn = false;
  } else if (s.growMode == 2) {
    nextOn = true;
  } else {
    bool inWindow = isWithinGrowHours(s.growStartHour, s.growEndHour);
    bool wantOn = inWindow && (t.lightPct < s.growOnBelowPct);
    bool modeJustEnteredAuto = (lastGrowMode != 1);
    bool dwellOk = (lastGrowSwitchMs == 0) || (now - lastGrowSwitchMs >= GROW_MIN_DWELL_MS);
    if (wantOn != curOn && (modeJustEnteredAuto || dwellOk)) {
      nextOn = wantOn;
      lastGrowSwitchMs = now;
      pushEvent("Grow light switched %s (light %d%%)", nextOn ? "ON" : "OFF", t.lightPct);
    }
  }

  bool needsRender =
    (nextOn != lastGrowRender) ||
    (s.growBright != lastGrowBright) ||
    (s.growColor != lastGrowColor) ||
    (s.growMode != lastGrowMode);

  if (needsRender) {
    renderGrowStrip(nextOn, s.growBright, s.growColor);
    lastGrowRender = nextOn;
    lastGrowBright = s.growBright;
    lastGrowColor  = s.growColor;
    lastGrowMode   = s.growMode;
  }

  if (nextOn != curOn) {
    LOCK(); tel.growOn = nextOn; UNLOCK();
  }
}

// ---- safety lockout ----
const char* faultCode(Fault f) {       // short code sent to the website
  switch (f) {
    case F_SOIL_SENSOR: return "soil_sensor";
    case F_DHT_SENSOR:  return "dht_sensor";
    case F_NO_EFFECT:   return "no_effect";
    case F_WATER_LIMIT: return "water_limit";
    case F_CRASH_LOOP:  return "crash_loop";
    default:            return "none";
  }
}
const char* faultText(Fault f) {       // for the serial monitor and messages
  switch (f) {
    case F_SOIL_SENSOR: return "soil sensor not reading";
    case F_DHT_SENSOR:  return "DHT22 not reading";
    case F_NO_EFFECT:   return "watering is not wetting the soil";
    case F_WATER_LIMIT: return "daily watering limit hit";
    case F_CRASH_LOOP:  return "ESP32 keeps restarting";
    default:            return "none";
  }
}

// Stops everything automatic (except the grow light) and remembers it in flash, so a power cut does not hide it.
// Only the FIRST fault is kept. Pumps are switched off; the lid stays where it is.
void latchFault(Fault f) {
  bool already;
  LOCK();
  already = (tel.fault != F_NONE);
  if (!already) { tel.fault = f; prefs.putUChar("fault", (uint8_t)f); }
  UNLOCK();
  if (already) return;
  stopWater();
  stopFert();
  evalPending = false;
  pushEvent("ALERT: LOCKED - %s. Auto mode OFF", faultText(f));
}

void clearFault() {
  LOCK();
  tel.fault = F_NONE;
  prefs.putUChar("fault", 0);
  prefs.putInt("badBoots", 0);
  UNLOCK();
  soilBadCount = dhtFailCount = noEffectCount = 0;
  evalPending = false;
}

void recordFertNow() {
  if (!timeIsSynced()) return;
  lastFertEpoch = (uint32_t)time(nullptr);
  LOCK(); prefs.putUInt("lastFert", lastFertEpoch); UNLOCK();
}

void moveLid(bool open) {
  // The servo stays attached so it keeps holding the lid in place.
  lidServo.write(open ? LID_OPEN_ANGLE : LID_CLOSED_ANGLE);
  LOCK(); tel.lidOpen = open; UNLOCK();
}

int readAnalogAvg(int pin) {
  long sum = 0;
  for (int i = 0; i < 16; i++) { sum += analogRead(pin); delay(2); }
  return (int)(sum / 16);
}

int toPercent(int raw, int rawAt0, int rawAt100) {
  float p = (raw - rawAt0) * 100.0f / (float)(rawAt100 - rawAt0);
  if (p < 0) p = 0;
  if (p > 100) p = 100;
  return (int)roundf(p);
}

// ---- settings in flash memory (call saveSettings() while holding LOCK) ----
void loadSettings() {
  cfg.soilDryPct     = prefs.getInt  ("soilDry",   cfg.soilDryPct);
  cfg.waterSeconds   = prefs.getInt  ("waterSec",  cfg.waterSeconds);
  cfg.fertSeconds    = prefs.getInt  ("fertSec",   cfg.fertSeconds);
  cfg.fertEveryHours = prefs.getInt  ("fertHours", cfg.fertEveryHours);
  cfg.tempOpenC      = prefs.getFloat("tOpen",     cfg.tempOpenC);
  cfg.tempCloseC     = prefs.getFloat("tClose",    cfg.tempCloseC);
  cfg.humOpenPct     = prefs.getFloat("hOpen",     cfg.humOpenPct);
  cfg.humClosePct    = prefs.getFloat("hClose",    cfg.humClosePct);
  cfg.growMode       = constrain(prefs.getInt("gMode",  cfg.growMode),       0, 2);
  cfg.growBright     = constrain(prefs.getInt("gBr",    cfg.growBright),     5, 100);
  cfg.growOnBelowPct = constrain(prefs.getInt("gBelow", cfg.growOnBelowPct), 5, 80);
  cfg.growStartHour  = constrain(prefs.getInt("gStart", cfg.growStartHour),  0, 23);
  cfg.growEndHour    = constrain(prefs.getInt("gEnd",   cfg.growEndHour),    0, 23);
  cfg.growColor      = constrain(prefs.getInt("gCol",   cfg.growColor),      0, 2);
  lastFertEpoch      = prefs.getUInt ("lastFert",  0);
  settingsRev        = prefs.getUInt ("setRev",    0);
  SOIL_RAW_DRY       = prefs.getInt  ("calDry",    SOIL_RAW_DRY);
  SOIL_RAW_WET       = prefs.getInt  ("calWet",    SOIL_RAW_WET);
  if (SOIL_RAW_DRY - SOIL_RAW_WET < 300) { SOIL_RAW_DRY = 3200; SOIL_RAW_WET = 1400; }  // bad saved values
  { uint8_t f = prefs.getUChar("fault", 0); tel.fault = (f <= F_CRASH_LOOP) ? (Fault)f : F_NONE; }
}

void saveSettings() {
  prefs.putInt  ("soilDry",   cfg.soilDryPct);
  prefs.putInt  ("waterSec",  cfg.waterSeconds);
  prefs.putInt  ("fertSec",   cfg.fertSeconds);
  prefs.putInt  ("fertHours", cfg.fertEveryHours);
  prefs.putFloat("tOpen",     cfg.tempOpenC);
  prefs.putFloat("tClose",    cfg.tempCloseC);
  prefs.putFloat("hOpen",     cfg.humOpenPct);
  prefs.putFloat("hClose",    cfg.humClosePct);
  prefs.putInt  ("gMode",     cfg.growMode);
  prefs.putInt  ("gBr",       cfg.growBright);
  prefs.putInt  ("gBelow",    cfg.growOnBelowPct);
  prefs.putInt  ("gStart",    cfg.growStartHour);
  prefs.putInt  ("gEnd",      cfg.growEndHour);
  prefs.putInt  ("gCol",      cfg.growColor);
  prefs.putUInt ("setRev",    settingsRev);
}

// =====================================================================
// 8. SENSORS
// =====================================================================
void readSensors() {
  int soilRaw = readAnalogAvg(PIN_SOIL);
  int ldrRaw  = readAnalogAvg(PIN_LDR);
  bool soilOk = (soilRaw > 50 && soilRaw < 4090);  // 0 or 4095 usually means unplugged

  float t = dht.readTemperature();
  float h = dht.readHumidity();
  bool dhtOk = !(isnan(t) || isnan(h)) && t > -20 && t < 80 && h >= 0 && h <= 100;  // also reject impossible numbers

  LOCK();
  tel.soilRaw  = soilRaw;
  tel.soilPct  = toPercent(soilRaw, SOIL_RAW_DRY, SOIL_RAW_WET);
  tel.soilOk   = soilOk;
  tel.lightPct = toPercent(ldrRaw, LDR_RAW_DARK, LDR_RAW_BRIGHT);
  if (dhtOk) {
    tel.tempC = t; tel.hum = h;
    // VPD (kPa): how "thirsty" the air is. About 0.8 - 1.2 is good for most plants.
    float svp = 0.6108f * expf(17.27f * t / (t + 237.3f));
    tel.vpd = svp * (1.0f - h / 100.0f);
  }
  tel.calDry = SOIL_RAW_DRY;
  tel.calWet = SOIL_RAW_WET;
  UNLOCK();

  // Sensor faults: several bad readings in a row (about 10 s) = SAFETY LOCKOUT
  if (dhtOk) dhtFailCount = 0;
  else if (++dhtFailCount >= FAULT_SENSOR_READS) latchFault(F_DHT_SENSOR);

  if (soilOk) soilBadCount = 0;
  else if (++soilBadCount >= FAULT_SENSOR_READS) latchFault(F_SOIL_SENSOR);
}

// =====================================================================
// 9. CONTROL TASK  (runs on core 1)
// =====================================================================
void handleCommand(const Command& c) {
  switch (c.type) {
    case CMD_WATER:
      if (startWater(c.value)) pushEvent("Manual watering for %d s", constrain(c.value, 1, MAX_PUMP_SECONDS));
      else                     pushEvent("ALERT: water tank is EMPTY - pump not started");
      break;
    case CMD_FERT:
      // Manual doses (even repeated button presses) cannot over-feed the plant
      if (lastFertStartMs != 0 && millis() - lastFertStartMs < MIN_FERT_GAP_MS) {
        pushEvent("Fertiliser pump resting (10 min between doses)");
        break;
      }
      if (startFert(c.value)) {
        recordFertNow();
        pushEvent("Manual fertiliser for %d s", constrain(c.value, 1, MAX_PUMP_SECONDS));
      } else {
        pushEvent("ALERT: fertiliser tank is EMPTY - pump not started");
      }
      break;
    case CMD_LID:
      // Moving the lid by hand switches to manual mode so auto mode does not fight it.
      LOCK(); cfg.autoMode = false; UNLOCK();
      moveLid(c.value == 1);
      pushEvent("Lid %s by hand (manual mode)", c.value == 1 ? "opened" : "closed");
      break;
    case CMD_MODE:
      LOCK(); cfg.autoMode = (c.value == 1); UNLOCK();
      pushEvent("Mode set to %s", c.value == 1 ? "AUTO" : "MANUAL");
      break;
    case CMD_STOP:
      stopWater();
      stopFert();
      pushEvent("All pumps stopped");
      break;
    case CMD_CLEAR_FAULT: {
      Fault f; LOCK(); f = tel.fault; UNLOCK();
      if (f == F_NONE) { pushEvent("No fault to clear"); break; }
      clearFault();
      pushEvent("Fault cleared - automatic mode restarts");
      break;
    }
    case CMD_CAL_DRY:
    case CMD_CAL_WET: {
      // Saves the soil sensor's CURRENT reading as the "dry" (in air) or "wet" (in water) point.
      int raw; bool ok;
      LOCK(); raw = tel.soilRaw; ok = tel.soilOk; UNLOCK();
      if (!ok) { pushEvent("Calibration refused: soil sensor not reading"); break; }
      int newDry = (c.type == CMD_CAL_DRY) ? raw : SOIL_RAW_DRY;
      int newWet = (c.type == CMD_CAL_WET) ? raw : SOIL_RAW_WET;
      if (newDry - newWet < 300) {
        pushEvent("Calibration refused: dry must read 300+ above wet");
        break;
      }
      SOIL_RAW_DRY = newDry; SOIL_RAW_WET = newWet;
      LOCK();
      prefs.putInt("calDry", SOIL_RAW_DRY);
      prefs.putInt("calWet", SOIL_RAW_WET);
      tel.calDry = SOIL_RAW_DRY; tel.calWet = SOIL_RAW_WET;
      tel.soilPct = toPercent(tel.soilRaw, SOIL_RAW_DRY, SOIL_RAW_WET);
      UNLOCK();
      pushEvent("Soil %s point saved (raw %d)", c.type == CMD_CAL_DRY ? "DRY" : "WET", raw);
      break;
    }
  }
}

// Reads the two float switches (every 250 ms). A change counts only after 4 equal
// readings in a row (1 second), so water sloshing does not cause false triggers.
void checkTanks() {
  static int wCnt = 0, fCnt = 0;
  bool wNow = (digitalRead(PIN_WATER_FLOAT) == FLOAT_HAS_WATER);
  bool fNow = (digitalRead(PIN_FERT_FLOAT)  == FLOAT_HAS_WATER);
  bool wOld, fOld, wRun, fRun;
  LOCK(); wOld = tel.waterTankOk; fOld = tel.fertTankOk; wRun = tel.waterOn; fRun = tel.fertOn; UNLOCK();

  wCnt = (wNow != wOld) ? wCnt + 1 : 0;
  if (wCnt >= 4) {
    wCnt = 0;
    LOCK(); tel.waterTankOk = wNow; UNLOCK();
    if (wNow) pushEvent("Water tank refilled");
    else {
      if (wRun) stopWater();
      evalPending = false;   // an empty tank is not a 'watering has no effect' fault
      pushEvent(wRun ? "ALERT: water tank EMPTY - pump stopped" : "ALERT: water tank is EMPTY - refill it");
    }
  }
  fCnt = (fNow != fOld) ? fCnt + 1 : 0;
  if (fCnt >= 4) {
    fCnt = 0;
    LOCK(); tel.fertTankOk = fNow; UNLOCK();
    if (fNow) pushEvent("Fertiliser tank refilled");
    else {
      if (fRun) stopFert();
      pushEvent(fRun ? "ALERT: fertiliser tank EMPTY - pump stopped" : "ALERT: fertiliser tank is EMPTY - refill it");
    }
  }
}

// RESET FAULT push button (hold 2 s to clear a safety lockout).
void checkResetButton(uint32_t now) {
  static uint32_t pressedAt = 0;
  static bool     held = false;
  Fault f;
  LOCK(); f = tel.fault; UNLOCK();

  if (digitalRead(PIN_RESET_BTN) == LOW) {
    if (pressedAt == 0) pressedAt = now;
    if (!held && now - pressedAt >= BTN_HOLD_MS) {
      held = true;
      if (f != F_NONE) { clearFault(); pushEvent("Fault cleared with the RESET button"); }
      else             { pushEvent("RESET button pressed (no fault)"); }
    }
  } else {
    pressedAt = 0;
    held = false;
  }
}

void controlTask(void*) {
  uint32_t lastSense = 0, lastWaterStart = 0, lastFloat = 0, lastLidMove = 0, dayStart = millis();
  bool everWatered = false, bootStable = false;
  int  waterRuns = 0;

  for (;;) {
    uint32_t now = millis();

    // 1) commands from the website
    Command c;
    while (xQueueReceive(cmdQueue, &c, 0) == pdTRUE) handleCommand(c);

    // 2) switch pumps off when their time is up
    if (tel.waterOn && (int32_t)(now - waterOffAt) >= 0) stopWater();  // only this task writes these flags
    if (tel.fertOn  && (int32_t)(now - fertOffAt)  >= 0) stopFert();

    // 2a) tank float switches + RESET FAULT button
    if (now - lastFloat >= 250) { lastFloat = now; checkTanks(); }
    checkResetButton(now);
    if (!bootStable && now > 600000UL) {            // 10 minutes without crashing = healthy start
      bootStable = true;
      LOCK(); prefs.putInt("badBoots", 0); UNLOCK();
    }

    // 3) every 2 seconds: read sensors, update grow light, and (in auto mode) decide
    if (now - lastSense >= 2000) {
      lastSense = now;
      readSensors();

      Telemetry t; Settings s;
      LOCK(); t = tel; s = cfg; UNLOCK();

      // The grow light keeps working even during a safety lockout.
      updateGrowLight(now, t, s);
      LOCK(); t = tel; UNLOCK();

      Serial.printf("T=%.1fC H=%.1f%% VPD=%.2f soil=%d%% (raw %d) light=%d%% grow=%s lid=%s mode=%s tanks W:%s F:%s fault=%s\\n",
                    t.tempC, t.hum, t.vpd, t.soilPct, t.soilRaw, t.lightPct,
                    t.growOn ? "on" : "off",
                    t.lidOpen ? "open" : "closed", s.autoMode ? "auto" : "manual",
                    t.waterTankOk ? "ok" : "EMPTY", t.fertTankOk ? "ok" : "EMPTY", faultCode(t.fault));

      if (now - dayStart >= 86400000UL) { dayStart = now; waterRuns = 0; }

      // Check that the last automatic watering really made the soil wetter.
      if (evalPending && (int32_t)(now - evalAt) >= 0) {
        evalPending = false;
        if (t.soilOk && t.fault == F_NONE) {
          if (t.soilPct - soilBefore < WATER_MIN_RISE_PCT) {
            if (++noEffectCount >= WATER_NO_EFFECT_LIMIT) { latchFault(F_NO_EFFECT); t.fault = F_NO_EFFECT; }
            else pushEvent("Warning: soil not wetter after watering (%d of %d)", noEffectCount, WATER_NO_EFFECT_LIMIT);
          } else {
            noEffectCount = 0;
          }
        }
      }

      // SAFETY LOCKOUT stops everything below (lid, water, fertiliser). Manual buttons and grow light still work.
      if (s.autoMode && t.fault == F_NONE) {
        // ---- lid (with a gap between open and close so it does not flutter) ----
        bool lidMayMove = (lastLidMove == 0) || (now - lastLidMove >= LID_MIN_DWELL_MS);   // no fluttering
        if (lidMayMove && !isnan(t.tempC) && !isnan(t.hum)) {
          if (!t.lidOpen && (t.tempC > s.tempOpenC || t.hum > s.humOpenPct)) {
            moveLid(true);
            lastLidMove = now;
            pushEvent("Lid opened (%.1fC, %.0f%% humidity)", t.tempC, t.hum);
          } else if (t.lidOpen && t.tempC < s.tempCloseC && t.hum < s.humClosePct) {
            moveLid(false);
            lastLidMove = now;
            pushEvent("Lid closed (%.1fC, %.0f%% humidity)", t.tempC, t.hum);
          }
        }

        // ---- water, then fertiliser (never both at once) ----
        bool pumpStarted = false;
        if (t.soilOk && t.waterTankOk && !t.waterOn && !t.fertOn) {
          bool gapOk = !everWatered || (now - lastWaterStart >= MIN_WATER_GAP_MS);
          if (t.soilPct < s.soilDryPct && gapOk) {
            if (waterRuns < MAX_WATER_RUNS_PER_DAY) {
              if (startWater(s.waterSeconds)) {
                lastWaterStart = now; everWatered = true; waterRuns++; pumpStarted = true;
                pushEvent("Watering %d s (soil %d%%)", s.waterSeconds, t.soilPct);
                // Very small waterings (< 4 s) are too small to measure reliably, so skip the no-effect check.
                if (s.waterSeconds >= WATER_CHECK_MIN_SEC) {
                  evalPending = true;
                  soilBefore  = t.soilPct;
                  evalAt      = now + (uint32_t)s.waterSeconds * 1000UL + WATER_CHECK_DELAY_MS;
                }
              }
            } else {
              latchFault(F_WATER_LIMIT);                 // dry again and again: something is wrong
            }
          }
        }

        if (!pumpStarted && timeIsSynced()) {
          uint32_t nowT = (uint32_t)time(nullptr);
          if (lastFertEpoch == 0) {
            recordFertNow();   // first time online: start the fertiliser timer
            pushEvent("Fertiliser timer started");
          } else if (t.soilOk && t.fertTankOk && !t.waterOn && !t.fertOn && t.soilPct >= 40 &&
                     (nowT - lastFertEpoch) >= (uint32_t)s.fertEveryHours * 3600UL) {
            if (startFert(s.fertSeconds)) {
              recordFertNow();
              pushEvent("Fertiliser given for %d s", s.fertSeconds);
            }
          }
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// =====================================================================
// 10. WI-FI + WEBSITE SYNC (runs on core 0)
// =====================================================================
int64_t lastCmdSeq = 0;                         // newest command number we have handled
char    pendingEv[MAX_EVENTS_PER_SYNC][96];     // messages waiting to be delivered
int     pendingCount = 0;

// Apply new settings sent by the website. Every value is limited to a safe range.
void applySettings(JsonVariantConst d, uint32_t newRev) {
  LOCK();
  if (d["soilDryPct"].is<int>())     cfg.soilDryPct     = constrain(d["soilDryPct"].as<int>(), 5, 90);
  if (d["waterSeconds"].is<int>())   cfg.waterSeconds   = constrain(d["waterSeconds"].as<int>(), 1, MAX_PUMP_SECONDS);
  if (d["fertSeconds"].is<int>())    cfg.fertSeconds    = constrain(d["fertSeconds"].as<int>(), 1, MAX_PUMP_SECONDS);
  if (d["fertEveryHours"].is<int>()) cfg.fertEveryHours = constrain(d["fertEveryHours"].as<int>(), 24, 24 * 60);
  if (d["tempOpenC"].is<float>())    cfg.tempOpenC      = constrain(d["tempOpenC"].as<float>(), 15.0f, 45.0f);
  if (d["tempCloseC"].is<float>())   cfg.tempCloseC     = constrain(d["tempCloseC"].as<float>(), 10.0f, 44.0f);
  if (d["humOpenPct"].is<float>())   cfg.humOpenPct     = constrain(d["humOpenPct"].as<float>(), 30.0f, 100.0f);
  if (d["humClosePct"].is<float>())  cfg.humClosePct    = constrain(d["humClosePct"].as<float>(), 20.0f, 99.0f);
  if (d["growMode"].is<int>())       cfg.growMode       = constrain(d["growMode"].as<int>(), 0, 2);
  if (d["growBright"].is<int>())     cfg.growBright     = constrain(d["growBright"].as<int>(), 5, 100);
  if (d["growOnBelowPct"].is<int>()) cfg.growOnBelowPct = constrain(d["growOnBelowPct"].as<int>(), 5, 80);
  if (d["growStartHour"].is<int>())  cfg.growStartHour  = constrain(d["growStartHour"].as<int>(), 0, 23);
  if (d["growEndHour"].is<int>())    cfg.growEndHour    = constrain(d["growEndHour"].as<int>(), 0, 23);
  if (d["growColor"].is<int>())      cfg.growColor      = constrain(d["growColor"].as<int>(), 0, 2);
  // keep a gap so the lid does not open and close repeatedly
  if (cfg.tempCloseC >= cfg.tempOpenC) cfg.tempCloseC = cfg.tempOpenC - 1;
  if (cfg.humClosePct >= cfg.humOpenPct) cfg.humClosePct = cfg.humOpenPct - 5;
  settingsRev = newRev;
  saveSettings();
  UNLOCK();
  pushEvent("Settings updated from the website (v%lu)", (unsigned long)newRev);
}

// Turn one command from the website into a Command for the control task.
// Returns false if the command is not understood.
bool parseCommand(JsonVariantConst c, Command& out) {
  const char* cmd = c["cmd"] | "";
  if (!strcmp(cmd, "water")) { out = { CMD_WATER, c["seconds"] | 5 }; return true; }
  if (!strcmp(cmd, "fert"))  { out = { CMD_FERT,  c["seconds"] | 2 }; return true; }
  if (!strcmp(cmd, "stop"))  { out = { CMD_STOP, 0 };                 return true; }
  if (!strcmp(cmd, "lid")) {
    const char* st = c["state"] | "";
    if (!strcmp(st, "open"))  { out = { CMD_LID, 1 }; return true; }
    if (!strcmp(st, "close")) { out = { CMD_LID, 0 }; return true; }
  }
  if (!strcmp(cmd, "calibrate")) {
    const char* tg = c["target"] | "";
    if (!strcmp(tg, "soilDry")) { out = { CMD_CAL_DRY, 0 }; return true; }
    if (!strcmp(tg, "soilWet")) { out = { CMD_CAL_WET, 0 }; return true; }
  }
  if (!strcmp(cmd, "clearFault")) { out = { CMD_CLEAR_FAULT, 0 }; return true; }
  if (!strcmp(cmd, "mode")) {
    const char* v = c["value"] | "";
    if (!strcmp(v, "auto"))   { out = { CMD_MODE, 1 }; return true; }
    if (!strcmp(v, "manual")) { out = { CMD_MODE, 0 }; return true; }
  }
  return false;
}

// One round trip: send our readings, get back commands and settings.
bool syncWithServer() {
  // collect waiting messages (they stay in pendingEv until a sync really succeeds)
  Event e;
  while (pendingCount < MAX_EVENTS_PER_SYNC && xQueueReceive(eventQueue, &e, 0) == pdTRUE) {
    strlcpy(pendingEv[pendingCount++], e.text, sizeof(pendingEv[0]));
  }

  Telemetry t; Settings s; uint32_t rev;
  LOCK(); t = tel; s = cfg; rev = settingsRev; UNLOCK();

  JsonDocument doc;
  doc["id"]     = deviceId;
  doc["fw"]     = FW_VERSION;
  doc["ip"]     = WiFi.localIP().toString();
  doc["rssi"]   = WiFi.RSSI();
  doc["uptime"] = (uint32_t)(millis() / 1000);
  if (isnan(t.tempC) || isnan(t.hum)) { doc["temp"] = nullptr; doc["hum"] = nullptr; }  // sensor fault
  else { doc["temp"] = roundf(t.tempC * 10) / 10; doc["hum"] = roundf(t.hum * 10) / 10; }
  doc["soil"]    = t.soilPct;
  doc["soilRaw"] = t.soilRaw;
  doc["soilOk"]  = t.soilOk;
  doc["light"]   = t.lightPct;
  if (isnan(t.vpd))       doc["vpd"] = nullptr;
  else                    doc["vpd"] = roundf(t.vpd * 100) / 100;
  doc["waterTank"] = t.waterTankOk;   // true = water present
  doc["fertTank"]  = t.fertTankOk;    // true = fertiliser present
  doc["calDry"]    = t.calDry;
  doc["calWet"]    = t.calWet;
  doc["fault"]     = faultCode(t.fault);   // "none" or the reason for the SAFETY LOCKOUT
  doc["lid"]     = t.lidOpen ? "open" : "closed";
  doc["water"]   = t.waterOn;
  doc["fert"]    = t.fertOn;
  doc["grow"]    = t.growOn;
  doc["mode"]    = s.autoMode ? "auto" : "manual";
  doc["cmdAck"]  = lastCmdSeq;
  doc["settingsRev"] = rev;
  JsonObject st = doc["settings"].to<JsonObject>();
  st["soilDryPct"]     = s.soilDryPct;
  st["waterSeconds"]   = s.waterSeconds;
  st["fertSeconds"]    = s.fertSeconds;
  st["fertEveryHours"] = s.fertEveryHours;
  st["tempOpenC"]      = s.tempOpenC;
  st["tempCloseC"]     = s.tempCloseC;
  st["humOpenPct"]     = s.humOpenPct;
  st["humClosePct"]    = s.humClosePct;
  st["growMode"]       = s.growMode;
  st["growBright"]     = s.growBright;
  st["growOnBelowPct"] = s.growOnBelowPct;
  st["growStartHour"]  = s.growStartHour;
  st["growEndHour"]    = s.growEndHour;
  st["growColor"]      = s.growColor;
  JsonArray evs = doc["events"].to<JsonArray>();
  for (int i = 0; i < pendingCount; i++) evs.add(pendingEv[i]);

  String body;
  serializeJson(doc, body);

  String url = String(SERVER_URL);
  if (url.endsWith("/")) url.remove(url.length() - 1);
  url += "/api/device/sync";

  HTTPClient http;
  http.setReuse(true);                    // keep the secure connection open between syncs
  http.setConnectTimeout(SYNC_TIMEOUT_MS);
  http.setTimeout(SYNC_TIMEOUT_MS);
  if (!http.begin(net, url)) { Serial.println("Sync: bad SERVER_URL"); return false; }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);

  int code = http.POST(body);
  if (code == 401) {
    Serial.println("Sync: the website refused the DEVICE_KEY. Generate a new key and paste it in.");
  } else if (code != 200) {
    Serial.printf("Sync failed, HTTP code %d\\n", code);
  }
  if (code != 200) { http.end(); return false; }

  String resp = http.getString();
  http.end();

  JsonDocument r;
  if (deserializeJson(r, resp)) { Serial.println("Sync: reply was not valid JSON"); return false; }
  if (!(r["ok"] | false)) return false;

  pendingCount = 0;   // the server has our messages now

  // 1) new commands (each has a number, so none is ever run twice)
  JsonArrayConst cmds = r["commands"].as<JsonArrayConst>();
  for (JsonVariantConst c : cmds) {
    int64_t seq = c["seq"].as<int64_t>();
    if (seq <= lastCmdSeq) continue;
    uint32_t ageMs = c["ageMs"] | 0;
    if (ageMs <= 30000) {                        // too old = ignore (it is not safe to run late)
      Command cmd;
      if (parseCommand(c, cmd)) {
        if (xQueueSend(cmdQueue, &cmd, 0) != pdTRUE) break;   // queue full: try again next time
      }
    }
    lastCmdSeq = seq;
  }

  // 2) new settings (only sent when the website has a newer version than ours)
  if (r["settings"].is<JsonObject>() && r["settingsRev"].is<uint32_t>()) {
    uint32_t newRev = r["settingsRev"].as<uint32_t>();
    if (newRev != rev) applySettings(r["settings"], newRev);
  }
  return true;
}

void networkTask(void*) {
  // setInsecure() skips checking the server certificate. It is fine for a school/hobby
  // project (the DEVICE_KEY still travels inside an encrypted connection); for a real
  // product load Google's root certificate with net.setCACert(...) instead.
  net.setInsecure();

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t wifiStarted = millis(), lastSync = 0, waitMs = 0;
  bool ntpStarted = false;

  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      serverUp = false;
      if (millis() - wifiStarted > 20000) {       // retry every 20 s
        Serial.println("Wi-Fi retry...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASS);
        wifiStarted = millis();
      }
    } else {
      if (!ntpStarted) {
        configTime(19800, 0, "pool.ntp.org", "time.google.com");  // 19800 s = India (UTC+5:30)
        ntpStarted = true;
        Serial.print("Wi-Fi connected, IP: ");
        Serial.println(WiFi.localIP());
      }

      if (millis() - lastSync >= waitMs) {
        lastSync = millis();
        bool ok = syncWithServer();
        if (ok && !serverUp) Serial.println("Website connected");
        serverUp = ok;
        waitMs = ok ? SYNC_INTERVAL_MS : SYNC_BACKOFF_MS;
        if (!ok) net.stop();                      // start a fresh connection next time
      }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// =====================================================================
// 11. SETUP + LOOP
// =====================================================================
void setup() {
  // Make sure both pumps are OFF before anything else.
  digitalWrite(PIN_RELAY_WATER, RELAY_OFF);
  digitalWrite(PIN_RELAY_FERT,  RELAY_OFF);
  pinMode(PIN_RELAY_WATER, OUTPUT);
  pinMode(PIN_RELAY_FERT,  OUTPUT);
  pinMode(PIN_RESET_BTN, INPUT_PULLUP);
  pinMode(PIN_WATER_FLOAT, INPUT_PULLUP);
  pinMode(PIN_FERT_FLOAT,  INPUT_PULLUP);

  growStrip.begin();
  growStrip.clear();
  growStrip.show();

  Serial.begin(115200);
  snprintf(deviceId, sizeof(deviceId), "ESP32-GG-%08X", (uint32_t)ESP.getEfuseMac());
  delay(300);
  Serial.println("\\nVerdant v3.3.3 starting...");

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_SOIL, ADC_11db);
  analogSetPinAttenuation(PIN_LDR,  ADC_11db);
  dht.begin();

  dataMutex  = xSemaphoreCreateMutex();
  cmdQueue   = xQueueCreate(8,  sizeof(Command));
  eventQueue = xQueueCreate(10, sizeof(Event));

  prefs.begin("gg", false);
  loadSettings();

  // first tank reading (so the pumps know at once); an unplugged float counts as empty
  tel.waterTankOk = (digitalRead(PIN_WATER_FLOAT) == FLOAT_HAS_WATER);
  tel.fertTankOk  = (digitalRead(PIN_FERT_FLOAT)  == FLOAT_HAS_WATER);
  tel.calDry = SOIL_RAW_DRY; tel.calWet = SOIL_RAW_WET;

  // Crash-loop guard: several crashes / power dips in a row = SAFETY LOCKOUT.
  // A lockout from before the restart is still active, so a power cut never hides a fault.
  {
    bool wasLocked = (tel.fault != F_NONE);
    esp_reset_reason_t rr = esp_reset_reason();
    bool bad = (rr == ESP_RST_BROWNOUT || rr == ESP_RST_PANIC || rr == ESP_RST_INT_WDT ||
                rr == ESP_RST_TASK_WDT || rr == ESP_RST_WDT);
    int bb = bad ? prefs.getInt("badBoots", 0) + 1 : 0;
    prefs.putInt("badBoots", bb);
    if (bad) Serial.printf("Restarted after a crash or power dip (%d in a row)\\n", bb);
    if (bb >= CRASH_LIMIT && !wasLocked) latchFault(F_CRASH_LOOP);
    if (wasLocked) pushEvent("ALERT: LOCKED since before restart - %s", faultText(tel.fault));
  }

  ESP32PWM::allocateTimer(0);
  lidServo.setPeriodHertz(50);
  lidServo.attach(PIN_SERVO, 500, 2400);
  moveLid(false);   // start with the lid closed

  xTaskCreatePinnedToCore(controlTask, "control", 8192,  NULL, 2, NULL, 1);  // core 1
  xTaskCreatePinnedToCore(networkTask, "network", 12288, NULL, 1, NULL, 0);  // core 0
}

void loop() {
  // Everything happens in the two tasks above.
  vTaskDelay(pdMS_TO_TICKS(1000));
}
`;
