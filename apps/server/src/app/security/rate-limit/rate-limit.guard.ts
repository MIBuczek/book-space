import {CanActivate, ExecutionContext, HttpStatus, Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {Reflector} from '@nestjs/core';
import {Request} from 'express';
import {RateLimitStore} from './rate-limit.store';
import {RATE_LIMIT_SCOPE, RATE_LIMIT_SCOPES, TRateLimitScope, rateLimitKeys} from './rate-limit.scope';
import {StructuredHttpException} from '../../config/structured-http-exception';

/**
 * The rate-limit settings for a public write route, read from configuration (FR-048).
 *
 * The defaults are deliberately generous for a human filling in a form — twelve booking
 * requests or thirty messages in ten minutes from one address — and low enough that a script
 * is stopped quickly. A limit of `0` disables the check, which is what a test or a
 * single-purpose deployment wants; it is read as "unlimited", never as "refuse everything".
 */
export interface IRateLimitConfig {
  /** Requests allowed per window, per key. `0` disables the check. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

/**
 * Refuses a public write once a caller exceeds its allowance, answering `429` (FR-048).
 *
 * Two keys are counted, because they stop different attacks and neither subsumes the other:
 *
 * - the **client IP** stops one machine hammering the route from a single address;
 * - the **submitted e-mail** stops a distributed submitter (or one behind a shared NAT) that
 *   rotates its address but reuses one contact address — which is also the key the outbound
 *   e-mail quota uses, so the two limits reinforce each other.
 *
 * The e-mail is read from the request body *after* the global `ValidationPipe` has run, so it
 * is already trimmed and validated; an absent or malformed address simply skips the second
 * key rather than throwing, because the DTO's own `422` is the right answer for that body.
 *
 * The guard is attached per route, not at the class: the routes it protects are the public
 * writes, and a controller-level guard would run on the authenticated reads too — the same
 * shape `RolesGuard` uses on the booking and notification controllers.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  /** Sweep expired windows at most once a second, rather than on every request. */
  private lastPrune = 0;

  constructor(
    private readonly store: RateLimitStore,
    private readonly configService: ConfigService,
    private readonly reflector: Reflector
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & {body?: {email?: unknown; personEmail?: unknown}}>();
    const now = Date.now();
    if (now - this.lastPrune > 1000) {
      this.store.prune(now);
      this.lastPrune = now;
    }

    // The route decides its budget (`@RateLimit('sign-in')`); an unmarked route is a public
    // write, which is what every caller of this guard was before the scope existed.
    const scope =
      this.reflector.getAllAndOverride<TRateLimitScope>(RATE_LIMIT_SCOPE, [
        context.getHandler(),
        context.getClass()
      ]) ?? 'public';
    const {limit, windowMs} = this.settings(scope);

    // The address first: when both keys are over the limit, the cheaper refusal wins.
    const keys = rateLimitKeys(scope, clientAddress(request), submittedEmail(request));
    for (const key of keys) {
      const verdict = this.store.record(key, limit, windowMs, now);
      if (!verdict.allowed) {
        throw this.tooManyRequests(verdict.retryAfterSeconds);
      }
    }

    return true;
  }

  private settings(scope: TRateLimitScope): IRateLimitConfig {
    const {limitKey, windowKey, limit, windowMs} = RATE_LIMIT_SCOPES[scope];
    return {
      limit: this.numberFrom(limitKey, limit),
      windowMs: this.numberFrom(windowKey, windowMs)
    };
  }

  /**
   * Reads a numeric setting, falling back to the default.
   *
   * `ConfigService.get` returns a string for an environment variable; `Number('')` is `0`,
   * which would silently disable the limit, so an empty value is treated as absent rather
   * than as zero. A non-numeric value falls back to the default too — a typo must not turn
   * the limit off.
   */
  private numberFrom(key: string, fallback: number): number {
    const raw = this.configService.get<string | number>(key);
    if (raw === undefined || raw === null || raw === '') {
      return fallback;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  /**
   * The `429` body.
   *
   * `StructuredHttpException` carries `retryAfterSeconds` through the global error filter,
   * which otherwise narrows every error to `{statusCode, message, error}` and would drop it —
   * the same reason the conflicted-approval `409` uses this class. It is only honoured below
   * `500`, so it cannot be used to smuggle a driver message out.
   */
  private tooManyRequests(retryAfterSeconds: number): StructuredHttpException {
    return new StructuredHttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: 'Too many requests. Please try again later.',
        error: 'Too Many Requests',
        retryAfterSeconds
      },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }
}

/**
 * The client's IP.
 *
 * `request.ip` is Express's own resolution, which honours `trust proxy` when the operator has
 * set it. It is not read from `X-Forwarded-For` here: trusting that header unconditionally
 * lets a caller pick their own key and walk around the limit, so the operator opts in by
 * configuring the proxy (see `spec.md` FR-048).
 */
export const clientAddress = (request: Request): string =>
  request.ip ?? request.socket?.remoteAddress ?? 'unknown';

/**
 * The submitted sender address, lower-cased, or `null` when the body has none.
 *
 * Two field names, because the two guarded routes name it differently: `POST /notifications/message`
 * sends `email`, and `POST /bookings` sends `personEmail`. Reading only `email` left the booking
 * route with no per-address key at all, so a submitter that rotated its IP could reuse one contact
 * address without limit — FR-048 asks for both keys on both routes.
 */
const submittedEmail = (request: {body?: {email?: unknown; personEmail?: unknown}}): string | null => {
  const email = request.body?.email ?? request.body?.personEmail;
  if (typeof email !== 'string' || email.trim() === '') {
    return null;
  }
  return email.trim().toLowerCase();
};
