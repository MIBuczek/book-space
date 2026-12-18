import {PassportStrategy} from '@nestjs/passport';
import {ExtractJwt, Strategy} from 'passport-jwt';
import {Injectable, UnauthorizedException} from '@nestjs/common';
import {JwtPayload} from '@models/jwt-payload.model';
import {Request} from 'express';
import {AuthorizationService} from '../authorization/service/authorization.service';
import {SESSION_COOKIE, readCookie} from '../authorization/session/cookies';
import {JWT_AUDIENCE, JWT_ISSUER} from './jwt.constants';

/**
 * `@types/passport-jwt@4` types `secretOrKey` as a plain `string`, which surfaces that
 * `process.env.JWT_SECRET` is `string | undefined`. Left undefined, passport verifies a
 * signature against no key at all, so the strategy must refuse to be constructed rather
 * than accept tokens it cannot check.
 */
function requireJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  return secret;
}

/**
 * The browser's credential is the session cookie (#254); the bearer header stays supported for a
 * non-browser client — curl, a script, the integration specs — which cannot be tricked into
 * sending it cross-site, because a browser never attaches it on its own.
 *
 * The cookie is tried first: a browser sends both only if a stale token is still in an old
 * `localStorage`, and the cookie is the one the server set most recently.
 */
export const fromSessionCookie = (request: Request): string | null =>
  readCookie(request.headers.cookie, SESSION_COOKIE);

/** What `validateUser` resolves to — the hydrated document, whose `_id` is an `ObjectId`. */
type TValidatedUser = Awaited<ReturnType<AuthorizationService['validateUser']>>;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthorizationService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        fromSessionCookie,
        ExtractJwt.fromAuthHeaderAsBearerToken()
      ]),
      ignoreExpiration: false,
      secretOrKey: requireJwtSecret(),
      // `passport-jwt` forwards these to `jsonwebtoken.verify`, which refuses a token whose
      // claims do not match. Without them a token minted for another service that shares the
      // secret is a valid token here (#254).
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    });
  }
  /**
   * Returns the user rather than calling `done` with it.
   *
   * `@nestjs/passport` wraps this method as the verify callback and calls
   * `done(null, ...result)` itself, so a `validate` that also calls `done` invokes the
   * callback twice: once with the user and once with `undefined`. Passport treats the
   * second call as a failure, which reaches `OptionalJwtAuthGuard.handleRequest` as
   * "no user" and marks the request public — silently redacting the staff calendar
   * (#254). Returning the pair is what the wrapper's `Array.isArray` branch is for:
   * it becomes `done(null, user, iat)`, the token's issue time as passport's `info`.
   */
  async validate(payload: JwtPayload | null): Promise<[TValidatedUser, number | undefined]> {
    if (payload === null) throw new UnauthorizedException();
    const user = await this.authService.validateUser(payload);
    return [user, payload.iat];
  }
}
