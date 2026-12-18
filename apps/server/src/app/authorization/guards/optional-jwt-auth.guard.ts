import {ExecutionContext, Injectable, UnauthorizedException} from '@nestjs/common';
import {AuthGuard} from '@nestjs/passport';
import {Response} from 'express';
import {clearSessionCookies, readCookie, SESSION_COOKIE} from '../session/cookies';

/**
 * Authentication that does not require a credential.
 *
 * The public calendar and the staff calendar are the same resource seen at two
 * levels of detail, so they are one route rather than two. This guard runs the JWT
 * strategy when a token is present — leaving the full record on `request.user` — and
 * lets the request through without one when it is absent.
 *
 * A *bad* token is still refused. A malformed or expired token must not be
 * downgraded to an anonymous request, which would answer a caller whose session just
 * expired with a silently redacted calendar rather than a prompt to sign in again.
 * A presented credential is what distinguishes "absent" from "invalid"; without checking
 * for one, both arrive here as "no user". The credential is the session cookie (#254) or the
 * bearer header, because a browser sends only the former.
 *
 * The request is marked so the response shape does not depend on the caller
 * happening to send an `Authorization` header: a controller reads `request.isPublic`
 * rather than inferring the caller's kind from `request.user`, because an
 * authenticated request that failed to attach a user would otherwise be served the
 * *full* record.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser>(err: unknown, user: TUser, _info: unknown, context: ExecutionContext): TUser {
    const request = context
      .switchToHttp()
      .getRequest<{headers: Record<string, string | undefined>; isPublic?: boolean}>();

    if (err || !user) {
      if (hasCredential(request)) {
        // The browser will keep presenting a refused cookie until it expires, so drop it here:
        // otherwise every later request answers 401 and the public calendar is unreachable from
        // that browser. The caller still gets the 401, so a session that ended is visible.
        clearSessionCookies(context.switchToHttp().getResponse<Response>());
        throw new UnauthorizedException();
      }
      // No credential was presented, so this is the public case.
      request.isPublic = true;
      return undefined as TUser;
    }

    request.isPublic = false;
    return user;
  }
}

/**
 * Whether the caller presented *any* credential — the bearer header a script sends, or the
 * session cookie a browser sends (#254). Both are checked, because the guard's distinction
 * is "absent" versus "invalid": a browser whose session cookie has expired presents one, and
 * answering it with a redacted calendar would look like a working public view.
 */
const hasCredential = (request: {headers: Record<string, string | undefined>}): boolean => {
  const header = request.headers?.authorization ?? request.headers?.Authorization;
  if (typeof header === 'string' && header.trim().length > 0) return true;
  return readCookie(request.headers?.cookie, SESSION_COOKIE) !== null;
};

