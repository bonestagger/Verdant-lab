import type { FaultCode } from './types';

export type TelegramAlertKind =
  | 'fault'
  | 'fault_cleared'
  | 'offline'
  | 'back_online';

export const TELEGRAM_KIND_COOLDOWN_MS = 10 * 60_000;
export const TELEGRAM_TIMEOUT_MS = 5_000;

export const FAULT_TITLES_SERVER: Record<Exclude<FaultCode, 'none'>, string> = {
  soil_sensor: 'Soil sensor not reading',
  dht_sensor: 'DHT22 not reading',
  no_effect: 'Watering is not wetting the soil',
  water_limit: 'Daily watering limit reached',
  crash_loop: 'ESP32 keeps restarting',
};

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number }>;

export interface TelegramNotifierOptions {
  getConfig?: () => TelegramConfig | null;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  cooldownMs?: number;
  logger?: (msg: string) => void;
}

export function readTelegramEnvConfig(): TelegramConfig | null {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!botToken || !chatId) return null;
  return { botToken, chatId };
}

export class TelegramNotifier {
  private readonly getConfig: () => TelegramConfig | null;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly logger: (msg: string) => void;
  private readonly lastSentByKind: Partial<Record<TelegramAlertKind, number>> =
    {};

  constructor(options: TelegramNotifierOptions = {}) {
    this.getConfig = options.getConfig ?? readTelegramEnvConfig;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? TELEGRAM_TIMEOUT_MS;
    this.cooldownMs = options.cooldownMs ?? TELEGRAM_KIND_COOLDOWN_MS;
    this.logger = options.logger ?? ((msg) => console.error(msg));
  }

  isConfigured(): boolean {
    return this.getConfig() !== null;
  }

  private canSendKind(kind: TelegramAlertKind, nowMs: number): boolean {
    const last = this.lastSentByKind[kind];
    if (last === undefined) return true;
    return nowMs - last >= this.cooldownMs;
  }

  private async postMessage(
    text: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'not_configured' | 'failed' }> {
    const cfg = this.getConfig();
    if (!cfg) {
      return { ok: false, reason: 'not_configured' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `https://api.telegram.org/bot${cfg.botToken}/sendMessage`;
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        // Never log the URL or bot token
        this.logger(`Telegram notification failed with HTTP status ${res.status}`);
        return { ok: false, reason: 'failed' };
      }
      return { ok: true };
    } catch (err) {
      // Never log the URL, request options, or token
      const errName = err instanceof Error ? err.name : 'Error';
      this.logger(`Telegram notification request error (${errName})`);
      return { ok: false, reason: 'failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  private async sendRateLimited(
    kind: TelegramAlertKind,
    text: string,
    nowMs = Date.now(),
  ): Promise<boolean> {
    if (!this.isConfigured()) return false;
    if (!this.canSendKind(kind, nowMs)) return false;
    // Stamp immediately to prevent concurrent burst duplicates
    this.lastSentByKind[kind] = nowMs;
    const res = await this.postMessage(text);
    return res.ok;
  }

  /**
   * Sends a one-off test message (exempt from the 10-minute per-kind cooldown).
   */
  async sendTestMessage(): Promise<
    { ok: true } | { ok: false; status: 502 | 503; error: string }
  > {
    if (!this.isConfigured()) {
      return { ok: false, status: 503, error: 'not_configured' };
    }
    const res = await this.postMessage('Verdant test message');
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        error: 'Could not send Telegram test message. Check your bot token and chat ID.',
      };
    }
    return { ok: true };
  }

  /**
   * Handles a fault transition from a device sync.
   */
  async onFaultTransition(
    prevFault: FaultCode,
    nextFault: FaultCode,
    nowMs = Date.now(),
  ): Promise<boolean> {
    if (prevFault === 'none' && nextFault !== 'none') {
      const title = FAULT_TITLES_SERVER[nextFault];
      return this.sendRateLimited(
        'fault',
        `🚨 Verdant: automatic mode STOPPED - ${title}. Open the app to see what to check.`,
        nowMs,
      );
    }
    if (prevFault !== 'none' && nextFault === 'none') {
      return this.sendRateLimited(
        'fault_cleared',
        '✅ Verdant: fault cleared, automatic mode is running again.',
        nowMs,
      );
    }
    return false;
  }

  /**
   * Sent once per outage when no valid sync has arrived for 2 minutes.
   */
  async onOfflineTwoMin(nowMs = Date.now()): Promise<boolean> {
    return this.sendRateLimited(
      'offline',
      '⚠ Verdant: the greenhouse has been offline for 2 minutes. The ESP32 keeps protecting the plants on its own, but check its power and Wi-Fi.',
      nowMs,
    );
  }

  /**
   * Sent when a sync arrives after a 2-minute offline alert was dispatched.
   */
  async onBackOnline(nowMs = Date.now()): Promise<boolean> {
    return this.sendRateLimited(
      'back_online',
      '✅ Verdant: the greenhouse is back online.',
      nowMs,
    );
  }
}
