import {Injectable} from '@nestjs/common';
import {RateLimitStore} from './rate-limit.store';
import {rateLimitKeys} from './rate-limit.scope';

/**
 * Clears the sign-in counters for a caller who has just proved their password (#251).
 *
 * The guard counts every attempt, because it runs before the handler and cannot know the
 * outcome. Without this reset, a legitimate user who mistyped twice would carry those two
 * failures into the next fifteen minutes and could be locked out by a third typo — the limiter
 * would punish the people it is meant to protect.
 *
 * Only a *successful* sign-in resets, so a guesser cannot clear its own counter: it has no
 * password to succeed with.
 */
@Injectable()
export class SignInThrottle {
  constructor(private readonly store: RateLimitStore) {}

  /** Drops both keys for this caller: the address and the submitted e-mail. */
  reset(ip: string, email: string | null | undefined): void {
    for (const key of rateLimitKeys('sign-in', ip, email)) {
      this.store.forget(key);
    }
  }
}
