import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';

export const PUBLIC_RATE_LIMIT_MAX_KEY = 'publicRateLimitMax';
/** Per-route request limit for lookups that a form calls while the user types. */
export const PublicRateLimitMax = (max: number) => SetMetadata(PUBLIC_RATE_LIMIT_MAX_KEY, max);

/**
 * Fixed-window, per-client-IP rate limit for public and credential endpoints (login,
 * registration, verification codes, invitation tokens), to slow down password and code
 * guessing. In-memory, so each backend instance counts on its own.
 *
 * Settings: AUTH_RATE_LIMIT_MAX requests (default 10) per AUTH_RATE_LIMIT_WINDOW_MS
 * (default 60000) for each IP and route. AUTH_RATE_LIMIT_MAX=0 turns it off. Test runs
 * are not limited. Behind a reverse proxy set TRUST_PROXY so the real client IP is used.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private static readonly hits = new Map<string, { count: number; resetAt: number }>();

  private static isTestRun(): boolean {
    return (
      process.env.NODE_ENV === 'test' ||
      process.env.MQTT_TEST_ISOLATED === 'true' ||
      Boolean(process.env.JEST_WORKER_ID)
    );
  }

  private static positiveInt(value: string | undefined, fallback: number): number {
    const n = Number.parseInt(value ?? '', 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  canActivate(context: ExecutionContext): boolean {
    if (PublicRateLimitGuard.isTestRun()) return true;
    const baseMax = PublicRateLimitGuard.positiveInt(process.env.AUTH_RATE_LIMIT_MAX, 10);
    if (baseMax === 0) return true;
    const handler = typeof context.getHandler === 'function' ? context.getHandler() : undefined;
    const routeMax = handler ? Reflect.getMetadata?.(PUBLIC_RATE_LIMIT_MAX_KEY, handler) : undefined;
    const max = Number.isFinite(routeMax) && routeMax > 0 ? Math.max(baseMax, routeMax) : baseMax;
    const windowMs = PublicRateLimitGuard.positiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 60_000) || 60_000;

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const route = `${req.method} ${req.route?.path ?? req.path ?? ''}`;
    const key = `${ip}|${route}`;
    const now = Date.now();

    const hits = PublicRateLimitGuard.hits;
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }

    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res?.setHeader?.('Retry-After', String(retryAfter));
      throw new HttpException(
        `Too many requests. Try again in ${retryAfter} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
