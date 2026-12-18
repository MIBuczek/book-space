import {Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UseGuards} from '@nestjs/common';
import {randomBytes} from 'node:crypto';
import {AuthGuard} from '@nestjs/passport';
import {AuthorizationService} from '../service/authorization.service';
import {LoginUserDto} from '../models/login-user-dto';
import {Request, Response} from 'express';
import {RateLimitGuard, clientAddress} from '../../security/rate-limit/rate-limit.guard';
import {RateLimit} from '../../security/rate-limit/rate-limit.scope';
import {SignInThrottle} from '../../security/rate-limit/sign-in-throttle.service';
import {JwtService} from '@nestjs/jwt';
import {serializeUser} from '../../users/models/user.serializer';
import {JwtPayload} from '@models/jwt-payload.model';
import {CurrentUser} from '../decorators/current-user.decorator';
import {IActingUser, actingUserId} from '../ownership';
import {capabilitiesFor} from '../capabilities';
import {IUserCapabilities} from '@models/user.model';
import {
  CSRF_COOKIE,
  SESSION_COOKIE,
  clearCsrfCookieOptions,
  clearSessionCookieOptions,
  csrfCookieOptions,
  sessionCookieOptions
} from '../session/cookies';

@Controller('auth')
export class AuthorizationController {
  constructor(
    private autService: AuthorizationService,
    private jwtService: JwtService,
    private signInThrottle: SignInThrottle
  ) {}

  /**
   * Resolves the capability matrix for a user (FR-004).
   *
   * A role the matrix does not recognise cannot reach here: the schema enum rejects it, and
   * `JwtStrategy` loads the stored document.
   */
  private capabilitiesOf(user: {role: string}): IUserCapabilities {
    return capabilitiesFor(user.role as never);
  }

  /**
   * Sign in user controller method.
   *
   * Throttled per address and per submitted e-mail (#251): a password is guessable at machine
   * speed, and this is the one route where a correct guess hands out a token. The budget is
   * separate from the public write one (`@RateLimit('sign-in')`), so neither can exhaust the
   * other. A successful sign-in clears the caller's counters — see `SignInThrottle` — so the
   * limit punishes guessing rather than a mistyped password.
   */
  /**
   * Puts the session where a script cannot read it (#254).
   *
   * The body still carries a token, because a non-browser client — curl, a script, the
   * integration specs — has nowhere to keep a cookie and no page for an XSS to run in. The UI
   * ignores it: `SessionStore` holds the user, never the credential.
   *
   * The CSRF token is a fresh random value per sign-in, not a copy of the session token: it is
   * meant to be readable, and a readable copy of the credential would undo the point.
   */
  private startSession(request: Request, res: Response, token: string): void {
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(request.secure));
    res.cookie(CSRF_COOKIE, randomBytes(32).toString('base64url'), csrfCookieOptions(request.secure));
  }

  @Post('sign-in')
  @UseGuards(RateLimitGuard)
  @RateLimit('sign-in')
  async signIn(
    @Body() loginUserDto: LoginUserDto,
    @Req() request: Request,
    @Res({passthrough: true}) res: Response
  ) {
    const user = await this.autService.signIn(loginUserDto);
    this.signInThrottle.reset(clientAddress(request), loginUserDto.email);
    // The role comes from the stored user, never from the request body. A role taken
    // from the caller would let anyone mint a token for a role they do not hold, and
    // `RolesGuard` trusts the token — so the stored value is the only safe source.
    //
    // `_id` is an `ObjectId`; `JwtPayload` declares it a string. The conversion is
    // explicit because it was previously implicit: JSON serialisation turned the
    // ObjectId into its hex string anyway, so the token was already a string and
    // only the type was wrong.
    const payload: JwtPayload = {
      email: user.email,
      _id: String(user._id),
      role: user.role,
      // The epoch the token was minted under (#254). `validateUser` refuses a token whose value
      // no longer matches the stored one, which is what sign-out moves forward.
      tokenVersion: user.tokenVersion ?? 0
    };
    const token = await this.jwtService.signAsync(payload);
    this.startSession(request, res, token);
    // `user` is the stored document, which carries the bcrypt hash. Serialising
    // here is what stops the hash reaching the client — the service needs it to
    // compare against, so it cannot be stripped any earlier.
    return {user: {...serializeUser(user), capabilities: this.capabilitiesOf(user)}, token};
  }

  /**
   * Returns the authenticated user with the role, assignments and capabilities resolved
   * from the database.
   *
   * `JwtStrategy.validate` has already loaded the account, so the user on the request
   * is the stored document and not a re-issued token's claims. That matters for
   * `role`, `city` and `buildings`: a response built from the token would report the
   * values as they were when the token was minted, so an administrator's change to an
   * account would not appear until the token expired. The capabilities are computed from
   * that same stored document, so a role change takes effect on the next request too.
   */
  @Get('me')
  @UseGuards(AuthGuard('jwt'))
  getMe(@CurrentUser() user: IActingUser) {
    // Cast to the nullable overload: the guard should have refused first, so a missing
    // user is unreachable in production, but `serializeUser` is defined to answer `null`
    // for one and a throw here would turn a guard misconfiguration into a 500.
    const serialized = serializeUser(user as object | null | undefined);
    if (!serialized) {
      return null;
    }
    return {
      ...serialized,
      capabilities: this.capabilitiesOf(user as {role: string}),
    };
  }

  /**
   * Ends the session (#254).
   *
   * This used to clear a cookie the sign-in never set and destroy nothing, which is what made
   * "sign-out" a client-side gesture. It now moves the account's session epoch forward, so every
   * token issued before this call stops verifying — the caller's own included — and clears both
   * cookies so the browser stops presenting one.
   *
   * Guarded, because revocation needs an identity to revoke: an unauthenticated caller has no
   * session to end. A caller holding an already-expired token gets `401` and the client clears
   * its own state anyway, which is the same outcome.
   *
   * `POST`, not `GET`: it changes state, and a `GET` that logs a user out is a link an attacker
   * can put in an `<img>` tag.
   */
  @Post('sign-out')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard('jwt'))
  async signOut(@CurrentUser() user: IActingUser, @Res({passthrough: true}) res: Response) {
    const userId = actingUserId(user);
    if (userId !== undefined) {
      await this.autService.revokeSessions(userId);
    }
    res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
    res.clearCookie(CSRF_COOKIE, clearCsrfCookieOptions());
    return {message: 'Signed out'};
  }
}
