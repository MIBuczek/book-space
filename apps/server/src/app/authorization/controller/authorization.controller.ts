import {Body, Controller, Get, Post, Req, Res, UseGuards} from '@nestjs/common';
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
import {IActingUser} from '../ownership';
import {capabilitiesFor} from '../capabilities';
import {IUserCapabilities} from '@models/user.model';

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
  @Post('sign-in')
  @UseGuards(RateLimitGuard)
  @RateLimit('sign-in')
  async signIn(@Body() loginUserDto: LoginUserDto, @Req() request: Request) {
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
    const payload: JwtPayload = {email: user.email, _id: String(user._id), role: user.role};
    const token = await this.jwtService.signAsync(payload);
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
   * Sign-out is stateless: it clears the cookie and returns, and the token stays
   * valid until it expires. There is no server-side session to destroy
   * (contracts/authorization-matrix.md), so a caller cannot rely on this to revoke a
   * token — that is what the token expiry is for.
   */
  @Get('sign-out')
  async signOut(@Res({passthrough: true}) res: Response) {
    res.cookie('jwt', '', {httpOnly: true, expires: new Date()});
    return {message: 'Signed out'};
  }
}
