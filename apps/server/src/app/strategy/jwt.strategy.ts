import {PassportStrategy} from '@nestjs/passport';
import {ExtractJwt, Strategy, VerifiedCallback} from 'passport-jwt';
import {HttpException, HttpStatus, Injectable} from '@nestjs/common';
import {JwtPayload} from '@models/jwt-payload.model';
import {AuthorizationService} from '../authorization/service/authorization.service';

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

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthorizationService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: requireJwtSecret()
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
