import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export interface RateLimitConfig {
  bucket: string;
  maxRequests: number;
  windowMs: number;
}

export const RATE_LIMIT_KEY = 'saark_rate_limit';
export const RateLimit = (config: RateLimitConfig) => SetMetadata(RATE_LIMIT_KEY, config);

interface WindowEntry {
  timestamps: number[];
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, WindowEntry>();
  private lastPruneMs = Date.now();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const config = this.reflector.getAllAndOverride<RateLimitConfig | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!config) return true;

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const ip = this.extractClientIp(req);
    const now = Date.now();
    this.prune(now, config.windowMs);

    const key = `${config.bucket}:${ip}`;
    const entry = this.windows.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => now - t < config.windowMs);

    if (entry.timestamps.length >= config.maxRequests) {
      const oldest = entry.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((config.windowMs - (now - oldest)) / 1000));
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSec));
      }
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Too many requests. Please try again later.',
          retryAfterSeconds: retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    entry.timestamps.push(now);
    this.windows.set(key, entry);
    return true;
  }

  private extractClientIp(req: any): string {
    // Only trust X-Forwarded-For when TRUST_PROXY=true is explicitly configured
    if (process.env.TRUST_PROXY === 'true') {
      const fwd = req?.headers?.['x-forwarded-for'];
      if (typeof fwd === 'string' && fwd.trim()) {
        return fwd.split(',')[0].trim();
      }
    }
    return String(req?.ip || req?.socket?.remoteAddress || 'unknown');
  }

  private prune(now: number, windowMs: number) {
    if (now - this.lastPruneMs < 60_000 && this.windows.size < 2000) return;
    this.lastPruneMs = now;
    for (const [k, v] of this.windows.entries()) {
      v.timestamps = v.timestamps.filter((t) => now - t < windowMs);
      if (v.timestamps.length === 0) this.windows.delete(k);
    }
    while (this.windows.size > 10_000) {
      const oldestKey = this.windows.keys().next().value;
      if (oldestKey === undefined) break;
      this.windows.delete(oldestKey);
    }
  }
}

/**
 * Per-account login failure tracker (5 failed attempts / 15 min -> temporary 429 cooldown).
 * Never permanently locks accounts.
 */
export class LoginAttemptTracker {
  private readonly failures = new Map<string, number[]>();
  private lastPruneMs = Date.now();

  constructor(
    private readonly maxFailures = Number(process.env.LOGIN_MAX_FAILURES || 5),
    private readonly windowMs = Number(process.env.LOGIN_WINDOW_MS || 15 * 60 * 1000),
  ) {}

  private prune(now: number): void {
    if (now - this.lastPruneMs < 60_000 && this.failures.size < 2000) return;
    this.lastPruneMs = now;
    for (const [k, list] of this.failures.entries()) {
      const active = list.filter((t) => now - t < this.windowMs);
      if (active.length === 0) this.failures.delete(k);
      else this.failures.set(k, active);
    }
    while (this.failures.size > 10_000) {
      const oldestKey = this.failures.keys().next().value;
      if (oldestKey === undefined) break;
      this.failures.delete(oldestKey);
    }
  }

  assertNotRateLimited(identifierKey: string): void {
    const now = Date.now();
    this.prune(now);
    const list = (this.failures.get(identifierKey) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    if (list.length === 0) {
      this.failures.delete(identifierKey);
    } else {
      this.failures.set(identifierKey, list);
    }
    if (list.length >= this.maxFailures) {
      const retryAfterSec = Math.max(1, Math.ceil((this.windowMs - (now - list[0])) / 1000));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Too many failed login attempts. Please try again later.',
          retryAfterSeconds: retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(identifierKey: string): void {
    const now = Date.now();
    this.prune(now);
    const list = (this.failures.get(identifierKey) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    list.push(now);
    this.failures.set(identifierKey, list);
  }

  clearFailures(identifierKey: string): void {
    this.failures.delete(identifierKey);
  }
}
