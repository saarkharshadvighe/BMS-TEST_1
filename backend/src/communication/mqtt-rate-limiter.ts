export type PublishPurpose =
  | 'auto_poll'
  | 'manual_read'
  | 'register_write'
  | 'write_verification'
  | 'range_poll'
  | 'offline_recovery'
  | 'diagnostic';

export interface RateLimiterConfig {
  sustainedRps: number;
  burstCapacity: number;
  diagnosticMaxRps: number;
}

/**
 * Monotonic token-bucket rate limiter protecting the external MQTT broker
 * across all application publishing paths.
 */
export class MqttRateLimiter {
  readonly sustainedRps: number;
  readonly burstCapacity: number;
  readonly diagnosticMaxRps: number;

  private tokens: number;
  private diagTokens: number;
  private lastRefillMs: number;

  allowedCount = 0;
  rateLimitedCount = 0;
  diagRateLimitedCount = 0;

  constructor(cfg?: Partial<RateLimiterConfig>) {
    const sustained = Number(
      cfg?.sustainedRps ??
        process.env.MQTT_MAX_PUBLISH_RPS ??
        process.env.GLOBAL_REQ_PER_SEC ??
        30,
    );
    const burst = Number(
      cfg?.burstCapacity ?? process.env.MQTT_PUBLISH_BURST ?? 10,
    );
    const diagRps = Number(
      cfg?.diagnosticMaxRps ?? process.env.MQTT_DIAGNOSTIC_MAX_RPS ?? 5,
    );

    if (!Number.isFinite(sustained) || sustained <= 0 || sustained > 1000) {
      throw new Error(`Invalid MQTT_MAX_PUBLISH_RPS: ${sustained}`);
    }
    if (!Number.isFinite(burst) || burst < 1 || burst > 500) {
      throw new Error(`Invalid MQTT_PUBLISH_BURST: ${burst}`);
    }
    if (!Number.isFinite(diagRps) || diagRps <= 0 || diagRps > sustained) {
      throw new Error(`Invalid MQTT_DIAGNOSTIC_MAX_RPS: ${diagRps}`);
    }

    this.sustainedRps = sustained;
    this.burstCapacity = burst;
    this.diagnosticMaxRps = diagRps;
    this.tokens = burst;
    this.diagTokens = Math.max(1, Math.min(burst, diagRps));
    this.lastRefillMs = performance.now();
  }

  private refill() {
    const now = performance.now();
    const elapsedSec = Math.max(0, (now - this.lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(
        this.burstCapacity,
        this.tokens + elapsedSec * this.sustainedRps,
      );
      this.diagTokens = Math.min(
        this.diagnosticMaxRps,
        this.diagTokens + elapsedSec * this.diagnosticMaxRps,
      );
      this.lastRefillMs = now;
    }
  }

  tryAcquire(purpose: PublishPurpose): boolean {
    this.refill();
    if (purpose === 'diagnostic') {
      if (this.diagTokens < 1 || this.tokens < 1) {
        this.diagRateLimitedCount += 1;
        this.rateLimitedCount += 1;
        return false;
      }
      this.diagTokens -= 1;
      this.tokens -= 1;
      this.allowedCount += 1;
      return true;
    }

    if (this.tokens < 1) {
      this.rateLimitedCount += 1;
      return false;
    }
    this.tokens -= 1;
    this.allowedCount += 1;
    return true;
  }

  /**
   * Returns exact milliseconds until 1 token is available for the given purpose,
   * preventing busy-spin wakeup loops when rate capacity is exhausted.
   */
  msUntilNextToken(purpose: PublishPurpose = 'auto_poll'): number {
    this.refill();
    const globalWaitMs =
      this.tokens >= 1 ? 0 : Math.ceil(((1 - this.tokens) / this.sustainedRps) * 1000);
    if (purpose === 'diagnostic') {
      const diagWaitMs =
        this.diagTokens >= 1
          ? 0
          : Math.ceil(((1 - this.diagTokens) / this.diagnosticMaxRps) * 1000);
      return Math.max(globalWaitMs, diagWaitMs);
    }
    return globalWaitMs;
  }

  getSnapshot() {
    this.refill();
    return {
      sustainedRps: this.sustainedRps,
      burstCapacity: this.burstCapacity,
      diagnosticMaxRps: this.diagnosticMaxRps,
      availableTokens: Number(this.tokens.toFixed(2)),
      allowedCount: this.allowedCount,
      rateLimitedCount: this.rateLimitedCount,
      diagRateLimitedCount: this.diagRateLimitedCount,
    };
  }
}

export class MqttReconnectPolicy {
  readonly minDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterMs: number;
  private attempt = 0;

  constructor() {
    this.minDelayMs = Math.max(500, Number(process.env.MQTT_RECONNECT_MIN_MS || 1500));
    this.maxDelayMs = Math.max(
      this.minDelayMs,
      Number(process.env.MQTT_RECONNECT_MAX_MS || 30000),
    );
    this.jitterMs = Math.max(0, Number(process.env.MQTT_RECONNECT_JITTER_MS ?? 500));
  }

  nextDelayMs(): number {
    const exp = Math.min(
      this.maxDelayMs,
      this.minDelayMs * Math.pow(2, Math.min(6, this.attempt)),
    );
    this.attempt += 1;
    const jitter = Math.floor(Math.random() * (this.jitterMs + 1));
    return exp + jitter;
  }

  reset() {
    this.attempt = 0;
  }

  getAttempt(): number {
    return this.attempt;
  }
}
