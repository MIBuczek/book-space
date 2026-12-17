import {DEFAULT_TRUST_PROXY, resolveTrustProxy} from './trust-proxy';

describe('resolveTrustProxy', () => {
  // The default is the setting that makes the deployed topologies correct, so it is the value
  // that matters most: unset must not mean "trust nobody" (one bucket for the world) and must
  // not mean "trust everybody" (a caller picks its own key).
  it('trusts the private ranges when nothing is configured', () => {
    expect(resolveTrustProxy(undefined)).toBe(DEFAULT_TRUST_PROXY);
    expect(resolveTrustProxy('')).toBe(DEFAULT_TRUST_PROXY);
    expect(resolveTrustProxy('   ')).toBe(DEFAULT_TRUST_PROXY);
  });

  it('trusts the private ranges rather than the whole chain for `true`', () => {
    expect(resolveTrustProxy('true')).toBe(DEFAULT_TRUST_PROXY);
    expect(resolveTrustProxy('TRUE')).toBe(DEFAULT_TRUST_PROXY);
  });

  it('turns the check off for `false` and `0`', () => {
    expect(resolveTrustProxy('false')).toBe(false);
    expect(resolveTrustProxy('FALSE')).toBe(false);
    expect(resolveTrustProxy('0')).toBe(false);
  });

  it('reads a hop count as a number, not a string', () => {
    expect(resolveTrustProxy('1')).toBe(1);
    expect(resolveTrustProxy('2')).toBe(2);
    expect(resolveTrustProxy(' 3 ')).toBe(3);
  });

  it('passes an address list through for Express to parse', () => {
    expect(resolveTrustProxy('loopback, 10.0.0.0/8')).toBe('loopback, 10.0.0.0/8');
    expect(resolveTrustProxy('172.16.0.0/12')).toBe('172.16.0.0/12');
  });

  // A value that is not a flag, a count or a list is still a string Express will try to parse;
  // it must not be silently coerced into a hop count.
  it('leaves an unrecognised value for Express to interpret', () => {
    expect(resolveTrustProxy('uniquelocal')).toBe('uniquelocal');
  });
});
