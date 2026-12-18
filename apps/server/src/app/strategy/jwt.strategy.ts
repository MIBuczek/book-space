import {PassportStrategy} from '@nestjs/passport';
import {ExtractJwt, Strategy, VerifiedCallback} from 'passport-jwt';
import {HttpException, HttpStatus, Injectable} from '@nestjs/common';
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
  async validate(payload: JwtPayload | null, done: VerifiedCallback) {
    if (payload === null) return done(new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED));
    // `await` matters: passing the promise to `done` would set `request.user` to a
    // Promise, so `RolesGuard` would read `user.role` off it and find nothing —
    // refusing every role-restricted route for every caller.
    const user = await this.authService.validateUser(payload);
    return done(null, user, payload.iat);
  }
}
