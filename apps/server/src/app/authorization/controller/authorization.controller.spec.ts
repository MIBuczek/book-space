import {Test, TestingModule} from '@nestjs/testing';
import {JwtService} from '@nestjs/jwt';
import {getModelToken} from '@nestjs/mongoose';
import {AuthGuard} from '@nestjs/passport';
import {Request, Response} from 'express';
import {SignInThrottle} from '../../security/rate-limit/sign-in-throttle.service';
import {RateLimitGuard} from '../../security/rate-limit/rate-limit.guard';
import {AuthorizationController} from './authorization.controller';
import {AuthorizationService} from '../service/authorization.service';
import {serializeUser} from '../../users/models/user.serializer';
import {capabilitiesFor} from '../capabilities';
import {IUser} from '@models/user.model';
import {IActingUser} from '../ownership';

/**
 * The controller's own behaviour is what is under test: it signs a token for the
 * user the service returns, and it clears the cookie on sign-out. The service is
 * stubbed because it is exercised by its own spec; the JWT service is stubbed so
 * the assertion is on the payload handed to it, not on a signed string.
 */
describe('AuthorizationController', () => {
  let controller: AuthorizationController;
  let service: {signIn: jest.Mock; revokeSessions: jest.Mock};
  let jwt: {signAsync: jest.Mock};
  let throttle: {reset: jest.Mock};

  /**
   * The request the handlers receive. `secure` decides the cookie's `Secure` attribute, so the
   * value has to be present: `undefined` would make the assertion below about a missing flag.
   */
  const request = {ip: '10.0.0.1', secure: false} as unknown as Request;

  /** A response that records what the controller set or cleared. */
  const response = () => {
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    return {res: {cookie, clearCookie} as unknown as Response, cookie, clearCookie};
  };

  const user = {
    _id: 'user-1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: 'ADMIN' as const,
  };

  beforeEach(async () => {
    service = {signIn: jest.fn(), revokeSessions: jest.fn().mockResolvedValue(undefined)};
    jwt = {signAsync: jest.fn().mockResolvedValue('signed.jwt.token')};
    throttle = {reset: jest.fn()};

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthorizationController],
      providers: [
        {provide: AuthorizationService, useValue: service},
        {provide: getModelToken('User'), useValue: {create: jest.fn(), find: jest.fn(), findOne: jest.fn()}},
        {provide: JwtService, useValue: jwt},
        {provide: SignInThrottle, useValue: throttle},
      ],
    })
      .overrideGuard(AuthGuard('jwt'))
      .useValue({canActivate: () => true})
      // `sign-in` carries `RateLimitGuard` since #251. Nest resolves a route guard when the
      // controller is compiled, even for a spec that calls the handler directly, so it has to be
      // stubbed here: this spec is about the controller, and the limiter has its own specs.
      .overrideGuard(RateLimitGuard)
      .useValue({canActivate: () => true})
      .compile();

    controller = module.get<AuthorizationController>(AuthorizationController);
  });

  it('returns the user, its capabilities and a token on sign-in', async () => {
    service.signIn.mockResolvedValue(user);

    const result = await controller.signIn(
      {email: user.email, password: 'correct horse battery'} as never,
      request,
      response().res
    );

    expect(result).toEqual({
      user: {...serializeUser(user), capabilities: capabilitiesFor('ADMIN')},
      token: 'signed.jwt.token',
    });
  });

  it('resolves the capabilities from the stored role, not the request body', async () => {
    // The body claims ADMIN; the stored user is an EMPLOYEE. If the capabilities came
    // from the body, a caller could make the menu offer tabs the API will refuse.
    service.signIn.mockResolvedValue({...user, role: 'EMPLOYEE' as const});

    const result = await controller.signIn(
      {email: user.email, password: 'correct horse battery', role: 'ADMIN'} as never,
      request,
      response().res
    );

    expect(result.user.capabilities).toEqual(capabilitiesFor('EMPLOYEE'));
  });

  // The limiter counts every attempt because the guard runs first, so the success is what has
  // to undo them (#251). A reset before the service runs would clear the counter for a wrong
  // password too, which is the guesser's allowance.
  it('clears the sign-in throttle only after a successful sign-in', async () => {
    service.signIn.mockResolvedValue(user);
    await controller.signIn(
      {email: user.email, password: 'correct horse battery'} as never,
      request,
      response().res
    );
    expect(throttle.reset).toHaveBeenCalledWith('10.0.0.1', user.email);

    throttle.reset.mockClear();
    service.signIn.mockRejectedValue(new Error('Invalid e-mail or password'));
    await expect(
      controller.signIn({email: user.email, password: 'wrong password'} as never, request, response().res)
    ).rejects.toThrow();
    expect(throttle.reset).not.toHaveBeenCalled();
  });

  it('never returns the password hash', async () => {
    service.signIn.mockResolvedValue({...user, password: '$2b$10$abcdefghijklmnopqrstuv'});
    const {res} = response();

    const result = await controller.signIn(
      {email: user.email, password: 'correct horse battery'} as never,
      request,
      res
    );

    expect(result.user).not.toHaveProperty('password');
  });

  // #254: the credential is a cookie the page's scripts cannot read. The token in the body is for
  // a non-browser client; the browser never sees it.
  it('sets the session cookie httpOnly, same-site and scoped to the API', async () => {
    service.signIn.mockResolvedValue(user);
    const {res, cookie} = response();

    await controller.signIn({email: user.email, password: 'correct horse battery'} as never, request, res);

    const [name, value, options] = cookie.mock.calls[0] as [
      string,
      string,
      {httpOnly: boolean; sameSite: string; path: string; secure: boolean}
    ];
    expect(name).toBe('book-space.session');
    expect(value).toBe('signed.jwt.token');
    expect(options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/api',
      maxAge: 24 * 60 * 60 * 1000
    });
  });

  it('sets a readable CSRF cookie that is not a copy of the session token', async () => {
    service.signIn.mockResolvedValue(user);
    const {res, cookie} = response();

    await controller.signIn({email: user.email, password: 'correct horse battery'} as never, request, res);

    const [name, value, options] = cookie.mock.calls[1] as [
      string,
      string,
      {httpOnly: boolean; path: string}
    ];
    expect(name).toBe('book-space.csrf');
    // Readable on purpose: the client has to echo it back. A readable copy of the credential
    // would undo the point of the cookie being httpOnly.
    expect(options.httpOnly).toBe(false);
    // `/`, not `/api`: a script on a document at `/sign-in` cannot read a `/api`-scoped cookie.
    expect(options.path).toBe('/');
    expect(value).not.toBe('signed.jwt.token');
    expect(value.length).toBeGreaterThanOrEqual(32);
  });

  it('marks the cookie Secure when the request arrived over TLS', async () => {
    service.signIn.mockResolvedValue(user);
    const {res, cookie} = response();

    await controller.signIn(
      {email: user.email, password: 'correct horse battery'} as never,
      {...request, secure: true} as unknown as Request,
      res
    );

    expect((cookie.mock.calls[0][2] as {secure: boolean}).secure).toBe(true);
  });

  it('signs a payload carrying the id, e-mail and role', async () => {
    service.signIn.mockResolvedValue(user);

    await controller.signIn(
      {email: user.email, password: 'correct horse battery'} as never,
      request,
      response().res
    );

    // The role is in the payload because `RolesGuard` reads it off `request.user`,
    // which `JwtStrategy` populates from this payload. A token without it would let
    // an administrator in but refuse every role-restricted route to everyone.
    expect(jwt.signAsync).toHaveBeenCalledWith({
      email: user.email,
      _id: user._id,
      role: 'ADMIN',
      tokenVersion: 0
    });
  });

  it('takes the signed role from the stored user, not the request body', async () => {
    // The stored user is an EMPLOYEE while the body claims ADMIN. If the controller
    // signed the body's role, anyone could mint an administrator token by asking for
    // one, because `RolesGuard` trusts whatever the token says.
    service.signIn.mockResolvedValue({...user, role: 'EMPLOYEE' as const});

    await controller.signIn(
      {email: user.email, password: 'correct horse battery', role: 'ADMIN'} as never,
      request,
      response().res
    );

    expect(jwt.signAsync).toHaveBeenCalledWith(expect.objectContaining({role: 'EMPLOYEE'}));
  });

  // #254: sign-out used to clear a cookie the sign-in never set. It now moves the account's
  // session epoch forward, which is what makes the token it was called with stop working.
  it('revokes the account\'s sessions on sign-out', async () => {
    const {res} = response();

    await controller.signOut({_id: 'user-1'} as IActingUser, res);

    expect(service.revokeSessions).toHaveBeenCalledWith('user-1');
  });

  it('clears both cookies with the path they were set on', async () => {
    const {res, clearCookie} = response();

    await controller.signOut({_id: 'user-1'} as IActingUser, res);

    expect(clearCookie.mock.calls).toEqual([
      ['book-space.session', {path: '/api', httpOnly: true}],
      ['book-space.csrf', {path: '/', httpOnly: true}]
    ]);
  });

  it('acknowledges sign-out so a client can tell it succeeded', async () => {
    await expect(controller.signOut({_id: 'user-1'} as IActingUser, response().res)).resolves.toEqual({
      message: 'Signed out'
    });
  });

  it('clears the cookies even when the acting user carries no id', async () => {
    // Unreachable behind the guard, which only populates a user it verified. Clearing anyway is
    // what keeps a guard misconfiguration from leaving a cookie the browser keeps presenting.
    const {res, clearCookie} = response();

    await controller.signOut({} as IActingUser, res);

    expect(service.revokeSessions).not.toHaveBeenCalled();
    expect(clearCookie).toHaveBeenCalledTimes(2);
  });

  describe('getMe', () => {
    it('serialises the acting user and adds its capabilities', () => {
      const acting = {...user, password: '$2b$10$abcdefghijklmnopqrstuv'};

      const result = controller.getMe(acting);

      expect(result).toEqual({
        ...serializeUser(acting),
        capabilities: capabilitiesFor('ADMIN'),
      });
    });

    it('resolves the capabilities from the loaded account on each request', () => {
      // A role change between requests must reach `/auth/me` immediately; a response
      // built once at sign-in would go stale for the life of the token.
      const acting = {...user, role: 'OFFICE' as const};

      const result = controller.getMe(acting) as {capabilities: {canSeeSummaryTab: boolean}};

      expect(result.capabilities).toEqual(capabilitiesFor('OFFICE'));
    });

    it('never returns the password hash', () => {
      // `IUser` declares the hash, which is what a hydrated document carries; the
      // serialiser is what keeps it out of the response.
      const result = controller.getMe({...user, password: '$2b$10$abcdefghijklmnopqrstuv'} as IUser);

      expect(result).not.toHaveProperty('password');
    });

    it('returns null rather than throwing when no user is on the request', () => {
      // The guard should have refused first, so this is unreachable in production —
      // but returning null is the serialiser's contract, and a throw here would turn
      // a guard misconfiguration into a 500 instead of an obvious empty body.
      expect(controller.getMe(undefined as unknown as IActingUser)).toBeNull();
    });
  });
});
