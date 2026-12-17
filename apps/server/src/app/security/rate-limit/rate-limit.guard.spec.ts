import {ExecutionContext, HttpException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {Reflector} from '@nestjs/core';
import {RateLimitStore} from './rate-limit.store';
import {RateLimitGuard} from './rate-limit.guard';

/**
 * The guard, driven through a hand-built execution context.
 *
 * The store's own window behaviour is covered by `rate-limit.store.spec.ts`; what matters here
 * is which *keys* the guard counts (IP and submitted address) and that it answers `429` rather
 * than letting the request through. A real `ExecutionContext` is overkill, so the two methods
 * the guard uses are stubbed.
 */
const contextFor = (request: {ip?: string; body?: Record<string, unknown>}): ExecutionContext =>
  ({
    switchToHttp: () => ({getRequest: () => request}),
    // The guard asks which handler and class it is guarding, to read the `@RateLimit` scope
    // metadata. The reflector stub below ignores both, so the values only have to exist.
    getHandler: () => () => undefined,
    getClass: () => class {}
  }) as unknown as ExecutionContext;

const configWith = (values: Record<string, string>): ConfigService =>
  ({get: (key: string) => values[key]}) as unknown as ConfigService;

/**
 * A reflector that answers the scope metadata question, which is the only method the guard
 * calls on it. `undefined` is what a route without `@RateLimit` sees.
 */
const reflectorFor = (scope?: string): Reflector =>
  ({getAllAndOverride: () => scope}) as unknown as Reflector;

describe('RateLimitGuard', () => {
  let store: RateLimitStore;

  beforeEach(() => {
    store = new RateLimitStore();
  });

  it('lets a request through while under the limit', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '2'}), reflectorFor());
    expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
    expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
  });

  it('answers 429 past the per-IP limit', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '2'}), reflectorFor());
    guard.canActivate(contextFor({ip: '10.0.0.1'}));
    guard.canActivate(contextFor({ip: '10.0.0.1'}));

    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);
    try {
      guard.canActivate(contextFor({ip: '10.0.0.1'}));
    } catch (e) {
      expect((e as HttpException).getStatus()).toBe(429);
    }
  });

  it('counts a second key by the submitted e-mail, so a rotated IP does not evade the limit', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '1'}), reflectorFor());

    expect(guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 'anna@example.com'}}))).toBe(true);
    // A different IP, the same address: refused by the e-mail key.
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.2', body: {email: 'anna@example.com'}}))).toThrow(HttpException);
  });

  it('treats the submitted address case-insensitively', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '1'}), reflectorFor());
    guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 'Anna@Example.com'}}));
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 'anna@example.com'}}))).toThrow(HttpException);
  });

  it('skips the e-mail key when the body carries none', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '5'}), reflectorFor());
    for (let i = 0; i < 5; i += 1) {
      expect(guard.canActivate(contextFor({ip: '10.0.0.1', body: {}}))).toBe(true);
    }
  });

  it('ignores a non-string sender field rather than keying on it', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '2'}), reflectorFor());
    expect(guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 42}}))).toBe(true);
    expect(guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: '   '}}))).toBe(true);
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);
  });

  it('disables the check when the limit is zero', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '0'}), reflectorFor());
    for (let i = 0; i < 50; i += 1) {
      expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
    }
  });

  it('falls back to the default when the setting is not a number', () => {
    // A typo must not disable the limit; the default (12) applies.
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: 'lots'}), reflectorFor());
    for (let i = 0; i < 12; i += 1) {
      expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
    }
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);
  });

  it('treats an empty setting as absent, not as zero', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: ''}), reflectorFor());
    for (let i = 0; i < 12; i += 1) {
      expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
    }
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);
  });

  it('falls back to the default client key when the request carries no address', () => {
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '1'}), reflectorFor());
    expect(guard.canActivate(contextFor({}))).toBe(true);
    expect(() => guard.canActivate(contextFor({}))).toThrow(HttpException);
  });

  it('prunes on a cadence rather than on every request', () => {
    const prune = jest.spyOn(store, 'prune');
    const guard = new RateLimitGuard(store, configWith({PUBLIC_RATE_LIMIT: '50'}), reflectorFor());
    guard.canActivate(contextFor({ip: '10.0.0.1'}));
    guard.canActivate(contextFor({ip: '10.0.0.1'}));
    // Two requests inside the same second sweep once, not twice.
    expect(prune).toHaveBeenCalledTimes(1);
  });
});

/**
 * The scope (#251): a route marked `@RateLimit('sign-in')` draws on its own budget.
 *
 * The two budgets exist because the routes are different problems — a form filled in by hand
 * and a password being guessed — and because sharing one would let a burst on either lock the
 * other. These cases pin both halves: the sign-in route reads its own setting, and it does not
 * consume the public write allowance.
 */
describe('RateLimitGuard scopes', () => {
  let store: RateLimitStore;

  beforeEach(() => {
    store = new RateLimitStore();
  });

  it('reads SIGN_IN_RATE_LIMIT for a route marked sign-in', () => {
    const guard = new RateLimitGuard(
      store,
      configWith({PUBLIC_RATE_LIMIT: '100', SIGN_IN_RATE_LIMIT: '1'}),
      reflectorFor('sign-in')
    );

    expect(guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 'a@example.com'}}))).toBe(true);
    expect(() =>
      guard.canActivate(contextFor({ip: '10.0.0.1', body: {email: 'a@example.com'}}))
    ).toThrow(HttpException);
  });

  it('falls back to the public budget for an unmarked route', () => {
    const guard = new RateLimitGuard(
      store,
      configWith({PUBLIC_RATE_LIMIT: '1', SIGN_IN_RATE_LIMIT: '100'}),
      reflectorFor()
    );

    expect(guard.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
    expect(() => guard.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);
  });

  it('keeps the two budgets apart, so exhausting one leaves the other usable', () => {
    const signIn = new RateLimitGuard(
      store,
      configWith({PUBLIC_RATE_LIMIT: '100', SIGN_IN_RATE_LIMIT: '1'}),
      reflectorFor('sign-in')
    );
    const publicWrite = new RateLimitGuard(
      store,
      configWith({PUBLIC_RATE_LIMIT: '1', SIGN_IN_RATE_LIMIT: '1'}),
      reflectorFor('public')
    );

    signIn.canActivate(contextFor({ip: '10.0.0.1'}));
    expect(() => signIn.canActivate(contextFor({ip: '10.0.0.1'}))).toThrow(HttpException);

    // The sign-in burst must not have spent the booking form's single request.
    expect(publicWrite.canActivate(contextFor({ip: '10.0.0.1'}))).toBe(true);
  });
});
