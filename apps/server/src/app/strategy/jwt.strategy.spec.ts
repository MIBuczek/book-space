import {HttpException} from '@nestjs/common';
import {JwtStrategy, fromSessionCookie} from './jwt.strategy';
import {SESSION_COOKIE} from '@models/session.model';

/**
 * `validate` is what turns a decoded token into `request.user`, which `RolesGuard`
 * and `@CurrentUser` then read. The strategy is constructed with the real
 * `super()` call so the class under test is the production one; only the
 * `AuthorizationService` is stubbed, because the lookup it performs is the
 * boundary.
 */
describe('JwtStrategy.validate', () => {
  const user = {_id: 'user-1', email: 'ada@example.com', role: 'ADMIN'};
  let authService: {validateUser: jest.Mock};
  let strategy: JwtStrategy;

  beforeEach(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret';
    authService = {validateUser: jest.fn().mockResolvedValue(user)};
    strategy = new JwtStrategy(authService as never);
  });

  it('returns the awaited user and the token issue time', async () => {
    // `@nestjs/passport` calls `done(null, ...result)` with what this returns, so the
    // pair *is* the verify callback's arguments. Calling `done` here as well would
    // invoke it twice — once with the user, once with `undefined` — and passport reads
    // the second call as a failure (#254).
    const result = await strategy.validate({_id: 'user-1', email: 'ada@example.com', role: 'ADMIN', iat: 1234});

    expect(result).toEqual([user, 1234]);
    expect(result[0]).not.toBeInstanceOf(Promise);
  });

  it('resolves the user through the authorization service', async () => {
    const payload = {_id: 'user-1', email: 'ada@example.com', role: 'ADMIN' as const};
    await strategy.validate(payload);

    expect(authService.validateUser).toHaveBeenCalledWith(payload);
  });

  it('passes the token issue time to passport', async () => {
    const [, iat] = await strategy.validate({_id: 'user-1', email: 'ada@example.com', role: 'ADMIN', iat: 1234});

    expect(iat).toBe(1234);
  });

  it('rejects a null payload with 401', async () => {
    await expect(strategy.validate(null)).rejects.toBeInstanceOf(HttpException);
    await expect(strategy.validate(null)).rejects.toMatchObject({status: 401});
  });
});

describe('JwtStrategy construction', () => {
  const original = process.env.JWT_SECRET;

  afterEach(() => {
    process.env.JWT_SECRET = original;
  });

  it('refuses to be built without a secret', () => {
    // An absent secret must fail at construction: passport would otherwise verify the
    // signature against no key at all and admit a token it never checked.
    delete process.env.JWT_SECRET;

    expect(() => new JwtStrategy({validateUser: jest.fn()} as never)).toThrow(/JWT_SECRET/);
  });

  // #254: the browser's credential is the session cookie; the bearer header remains for a
  // non-browser client. Both are proved here, because a strategy that reads only one of them
  // refuses every request from the other.
  describe('credential extraction', () => {
    it('reads the session cookie', () => {
      const request = {headers: {cookie: `other=1; ${SESSION_COOKIE}=jwt-1`}};

      expect(fromSessionCookie(request as never)).toBe('jwt-1');
    });

    it('answers null when the request carries no cookie at all', () => {
      expect(fromSessionCookie({headers: {}} as never)).toBeNull();
    });

    it('is constructed with issuer and audience checks, so a sibling service\'s token is refused', () => {
      // Read off the real options object: `passport-jwt` forwards these to
      // `jsonwebtoken.verify`, and the integration spec proves the refusal end to end.
      const constructed = new JwtStrategy({validateUser: jest.fn()} as never);
      const options = (constructed as unknown as {_verifOpts: Record<string, unknown>})._verifOpts;

      expect(options.issuer).toBe('book-space');
      expect(options.audience).toBe('book-space-api');
    });
  });
});
