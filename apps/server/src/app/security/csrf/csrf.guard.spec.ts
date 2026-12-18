import {ExecutionContext, ForbiddenException} from '@nestjs/common';
import {CsrfGuard} from './csrf.guard';

/**
 * The guard is the server half of the CSRF defence (#254). `SameSite=Strict` is the first half;
 * this is what still holds if a browser's `SameSite` handling is not what the operator assumes.
 */
describe('CsrfGuard', () => {
  const guard = new CsrfGuard();

  const context = (request: Record<string, unknown>): ExecutionContext =>
    ({
      switchToHttp: () => ({getRequest: () => request})
    }) as unknown as ExecutionContext;

  const request = (overrides: Record<string, unknown> = {}) => ({
    method: 'POST',
    headers: {cookie: 'book-space.session=jwt; book-space.csrf=csrf-1', 'x-csrf-token': 'csrf-1'},
    ...overrides
  });

  it('allows a state-changing request that echoes the CSRF cookie', () => {
    expect(guard.canActivate(context(request()))).toBe(true);
  });

  it('refuses a state-changing request that carries the session cookie without the header', () => {
    expect(() =>
      guard.canActivate(context(request({headers: {cookie: 'book-space.session=jwt; book-space.csrf=csrf-1'}})))
    ).toThrow(ForbiddenException);
  });

  it('refuses a header that does not match the cookie', () => {
    expect(() =>
      guard.canActivate(
        context(
          request({headers: {cookie: 'book-space.session=jwt; book-space.csrf=csrf-1', 'x-csrf-token': 'other'}})
        )
      )
    ).toThrow(ForbiddenException);
  });

  it('refuses a session cookie with no CSRF cookie to compare against', () => {
    expect(() =>
      guard.canActivate(
        context(request({headers: {cookie: 'book-space.session=jwt', 'x-csrf-token': 'csrf-1'}}))
      )
    ).toThrow(ForbiddenException);
  });

  it('allows a read, which changes no state', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(guard.canActivate(context(request({method, headers: {cookie: 'book-space.session=jwt'}})))).toBe(true);
    }
  });

  it('allows a bearer-authenticated write, which a cross-site page cannot produce', () => {
    // A browser attaches no `Authorization` header on its own, so requiring a CSRF token here
    // would break every API client for no security gain.
    expect(guard.canActivate(context(request({headers: {authorization: 'Bearer token'}})))).toBe(true);
  });

  it('allows an anonymous write, which has no session to forge', () => {
    expect(guard.canActivate(context(request({headers: {}})))).toBe(true);
  });
});
