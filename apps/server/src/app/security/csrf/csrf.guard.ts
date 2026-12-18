import {CanActivate, ExecutionContext, ForbiddenException, Injectable} from '@nestjs/common';
import {Request} from 'express';
import {CSRF_COOKIE, SESSION_COOKIE, readCookie} from '../../authorization/session/cookies';

/**
 * Methods that must not change state, and therefore need no CSRF token.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The second half of the CSRF defence (#254).
 *
 * `SameSite=Strict` on the session cookie already means a cross-site request does not carry it.
 * This guard covers the case where that browser behaviour is not what the operator assumes: it
 * refuses a **state-changing request that carries the session cookie** unless the caller also
 * echoes the `book-space.csrf` cookie in `X-CSRF-Token`.
 *
 * Scoped to cookie-authenticated requests on purpose. A caller using a bearer token cannot be
 * tricked into sending it by a cross-site page — a browser attaches no `Authorization` header on
 * its own — so requiring a token there would break every API client for no security gain. A
 * request with neither credential is anonymous and has nothing to forge.
 *
 * The comparison is exact rather than timing-safe: the value is not a secret the attacker is
 * trying to guess byte by byte. They either can read this site's cookies (and then they are
 * same-origin already) or they cannot send the cookie at all.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    if (SAFE_METHODS.has(request.method)) {
      return true;
    }
    if (readCookie(request.headers.cookie, SESSION_COOKIE) === null) {
      return true;
    }

    const expected = readCookie(request.headers.cookie, CSRF_COOKIE);
    const presented = request.headers['x-csrf-token'];
    if (expected === null || typeof presented !== 'string' || presented !== expected) {
      throw new ForbiddenException('Missing or invalid CSRF token');
    }
    return true;
  }
}
