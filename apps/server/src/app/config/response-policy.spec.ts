import {API_SECURITY_HEADERS, corsPolicy, resolveCorsOrigins} from './response-policy';

/**
 * The two halves of the response policy (#252) as pure functions.
 *
 * The behaviour over a real response — which header reaches the client for which `Origin` — is
 * `security/response-policy.integration.spec.ts`; this spec is the parsing, including the two
 * values that must never boot.
 */
describe('resolveCorsOrigins', () => {
  it('treats unset, blank and comma-only settings as "same origin only"', () => {
    expect(resolveCorsOrigins(undefined)).toEqual([]);
    expect(resolveCorsOrigins('')).toEqual([]);
    expect(resolveCorsOrigins(' , ,')).toEqual([]);
  });

  it('splits a list and trims each entry', () => {
    expect(resolveCorsOrigins(' https://a.example , http://localhost:4200 ')).toEqual([
      'https://a.example',
      'http://localhost:4200',
    ]);
  });

  // The wildcard was the defect: `cors: true` answered `*`, so any site could read the API's
  // responses from a visitor's browser. It is refused rather than reinterpreted.
  it('refuses a wildcard', () => {
    expect(() => resolveCorsOrigins('*')).toThrow(/not '\*'/);
    expect(() => resolveCorsOrigins('https://a.example,*')).toThrow(/not '\*'/);
  });

  // An `Origin` header always carries a scheme, so a bare host would never match and would read
  // as "CORS is broken" rather than "the setting is wrong".
  it('refuses an entry that is not an origin', () => {
    expect(() => resolveCorsOrigins('booking.example.com')).toThrow(/scheme:\/\/host/);
    expect(() => resolveCorsOrigins('https://a.example/path')).toThrow(/scheme:\/\/host/);
  });
});

describe('corsPolicy', () => {
  it('answers null when there is nothing to allow, so no CORS middleware is installed', () => {
    expect(corsPolicy([])).toBeNull();
  });

  it('names only the resolved origins and never sends credentials', () => {
    const policy = corsPolicy(['https://a.example']);

    expect(policy?.origin).toEqual(['https://a.example']);
    expect(policy?.credentials).toBe(false);
    expect(policy?.allowedHeaders).toEqual(['content-type', 'authorization']);
  });
});

describe('API_SECURITY_HEADERS', () => {
  it('carries the four browser-behaviour headers, each with a value', () => {
    expect(Object.keys(API_SECURITY_HEADERS).sort()).toEqual([
      'Cross-Origin-Resource-Policy',
      'Referrer-Policy',
      'X-Content-Type-Options',
      'X-Frame-Options',
    ]);
    for (const value of Object.values(API_SECURITY_HEADERS)) {
      expect(value).not.toBe('');
    }
  });
});
