import {SetMetadata} from '@nestjs/common';

/**
 * The budgets a route can draw on (#250, #251).
 *
 * Two scopes rather than one, because the two sets of routes are different problems:
 *
 * - `public` is the unauthenticated write budget — the booking and contact forms — sized for a
 *   human filling in a form (twelve requests in ten minutes).
 * - `sign-in` is a guessing budget. Ten attempts in fifteen minutes is far more than a person
 *   needs to mistype a password and far less than a password spray needs to be useful. It has
 *   its own counters, so a burst of failed sign-ins cannot lock the public booking form and a
 *   busy form cannot make an administrator's next sign-in fail.
 *
 * The keys are prefixed with the scope for the same reason: one `RateLimitStore` serves both,
 * and a shared key would merge the budgets again.
 */
export type TRateLimitScope = 'public' | 'sign-in';

export interface IRateLimitScopeConfig {
  /** The setting that overrides the limit. A value of `0` disables the check. */
  limitKey: string;
  /** The setting that overrides the window length. */
  windowKey: string;
  /** Requests per window when the setting is absent. */
  limit: number;
  /** Window length when the setting is absent. */
  windowMs: number;
}

export const RATE_LIMIT_SCOPES: Record<TRateLimitScope, IRateLimitScopeConfig> = {
  public: {
    limitKey: 'PUBLIC_RATE_LIMIT',
    windowKey: 'PUBLIC_RATE_LIMIT_WINDOW_MS',
    limit: 12,
    windowMs: 600_000
  },
  'sign-in': {
    limitKey: 'SIGN_IN_RATE_LIMIT',
    windowKey: 'SIGN_IN_RATE_LIMIT_WINDOW_MS',
    limit: 10,
    windowMs: 900_000
  }
};

/** Marks a route as drawing on `scope`. Absent, the guard uses `public`. */
export const RATE_LIMIT_SCOPE = 'rate-limit:scope';

export const RateLimit = (scope: TRateLimitScope) => SetMetadata(RATE_LIMIT_SCOPE, scope);

/**
 * The counter keys for one request.
 *
 * Two keys per caller, because they stop different attacks: the address stops one machine, and
 * the submitted e-mail stops a distributed caller that rotates its address but reuses one
 * contact address. The address comes first so it is the one recorded and refused first, which
 * keeps a refusal cheap.
 *
 * The e-mail is normalised here rather than at the call sites, because both the guard and the
 * sign-in reset build keys and a key that differs by case would be a counter that never clears.
 */
export const rateLimitKeys = (
  scope: TRateLimitScope,
  ip: string,
  email: string | null | undefined
): string[] => {
  const keys = [`${scope}:ip:${ip}`];
  const normalised = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalised !== '') {
    keys.push(`${scope}:email:${normalised}`);
  }
  return keys;
};
