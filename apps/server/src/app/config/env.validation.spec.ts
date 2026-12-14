import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {validateEnv} from './env.validation';

const VALID_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/book_space';
const VALID_SECRET = 'a'.repeat(40);

describe('validateEnv', () => {
  it('accepts a valid environment', () => {
    const config = {DB_URI: VALID_URI, JWT_SECRET: VALID_SECRET};
    expect(validateEnv(config)).toBe(config);
  });

  it('rejects a missing DB_URI', () => {
    expect(() => validateEnv({JWT_SECRET: VALID_SECRET})).toThrow(/DB_URI/);
  });

  it('rejects a missing JWT_SECRET', () => {
    expect(() => validateEnv({DB_URI: VALID_URI})).toThrow(/JWT_SECRET/);
  });

  // A short secret is the difference between a forgeable token and a safe one.
  it('rejects a JWT_SECRET shorter than 32 characters', () => {
    expect(() => validateEnv({DB_URI: VALID_URI, JWT_SECRET: 'too-short'})).toThrow(/at least 32/);
  });

  it('rejects a non-mongodb DB_URI', () => {
    expect(() => validateEnv({DB_URI: 'postgres://localhost/db', JWT_SECRET: VALID_SECRET})).toThrow(/mongodb/);
  });

  // Guard against the old failure mode where a missing variable reached
  // JwtModule as the literal string "undefined".
  it('rejects undefined values', () => {
    expect(() => validateEnv({DB_URI: undefined, JWT_SECRET: undefined})).toThrow(/Invalid environment configuration/);
  });

  it('names the example file in the error so the fix is obvious', () => {
    expect(() => validateEnv({})).toThrow(/\.env\.example/);
  });
});

/**
 * The template is the documented first-run path — "copy it and fill in the values" — so it has
 * to pass the validation it is the template for. It did not: `JWT_SECRET` carried a
 * 30-character placeholder, one short of the minimum, so a copy that only filled in `DB_URI`
 * refused to boot with "JWT_SECRET must be at least 32 characters". Nothing caught it because
 * the validator and the file were never compared; this is that comparison.
 */
describe('the environment template', () => {
  const readTemplate = (): Record<string, string> => {
    const text = readFileSync(join(__dirname, '../../../.env.example'), 'utf8');
    return Object.fromEntries(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('#'))
        .map((line) => {
          const separator = line.indexOf('=');
          return [line.slice(0, separator), line.slice(separator + 1)];
        })
    );
  };

  it('parses to the variables the API needs', () => {
    const template = readTemplate();

    expect(template['DB_URI']).toMatch(/^mongodb(\+srv)?:\/\//);
    expect(template['JWT_SECRET']).toBeDefined();
  });

  it('passes the validation, so a copy of it boots', () => {
    expect(() => validateEnv(readTemplate())).not.toThrow();
  });
});

/**
 * The mail settings (issue #197). A deployment that names a provider and cannot reach it is a
 * half-configuration, and the point of validating it at boot is that the alternative is a `502`
 * on the first notification the operator sends.
 */
describe('validateEnv mail provider', () => {
  const base = {DB_URI: VALID_URI, JWT_SECRET: VALID_SECRET};

  it('accepts an ACS deployment', () => {
    const config = {
      ...base,
      MAIL_PROVIDER: 'acs',
      MAIL_ACS_ENDPOINT: 'https://bookspace.polandcentral.communication.azure.com',
      MAIL_FROM: 'rezerwacje@example.com',
    };
    expect(validateEnv(config)).toBe(config);
  });

  it('accepts the provider name in any case', () => {
    expect(() =>
      validateEnv({
        ...base,
        MAIL_PROVIDER: ' ACS ',
        MAIL_ACS_ENDPOINT: 'https://acs.example.com',
        MAIL_FROM: 'rezerwacje@example.com',
      })
    ).not.toThrow();
  });

  it('accepts a relay deployment with no provider named', () => {
    expect(() =>
      validateEnv({...base, MAIL_ENDPOINT: 'https://relay.example.com/send', MAIL_FROM: 'a@example.com'})
    ).not.toThrow();
  });

  it('accepts a deployment with no mail at all, which fails loudly at the first send', () => {
    expect(() => validateEnv(base)).not.toThrow();
  });

  // The provider is read the same way here and in `selectMailTransport`, so a deployment that
  // writes `ACS` still gets the endpoint requirement rather than only the name check.
  it('requires the ACS endpoint when the provider name is upper-cased', () => {
    expect(() => validateEnv({...base, MAIL_PROVIDER: 'ACS'})).toThrow(
      /MAIL_ACS_ENDPOINT is required/
    );
  });

  it('rejects an unknown provider', () => {
    expect(() => validateEnv({...base, MAIL_PROVIDER: 'sendgrid'})).toThrow(/MAIL_PROVIDER/);
  });

  it('rejects ACS without its endpoint', () => {
    expect(() => validateEnv({...base, MAIL_PROVIDER: 'acs', MAIL_FROM: 'a@example.com'})).toThrow(
      /MAIL_ACS_ENDPOINT is required/
    );
  });

  it('rejects a named provider with no sender', () => {
    expect(() => validateEnv({...base, MAIL_PROVIDER: 'http'})).toThrow(/MAIL_FROM is required/);
  });

  // The endpoint alone implies ACS, which is what lets an operator configure the provider
  // without also naming it. The validation still runs, so a bad URL is caught either way.
  it('validates the ACS endpoint when only the endpoint is set', () => {
    expect(() =>
      validateEnv({...base, MAIL_ACS_ENDPOINT: 'https://acs.example.com', MAIL_FROM: 'a@example.com'})
    ).not.toThrow();
  });

  // A value that is not a string cannot be a provider name; the transform passes it through so
  // the check rejects it rather than silently comparing `undefined` with the allowed set.
  it('rejects a provider name that is not a string', () => {
    expect(() => validateEnv({...base, MAIL_PROVIDER: 5})).toThrow(/MAIL_PROVIDER/);
  });

  // `MAIL_PROVIDER=` in a template is an unset variable, not an invalid one, and a blank ACS
  // endpoint must not make a relay deployment fail to boot.
  it('treats a blank provider and a blank ACS endpoint as unset', () => {
    expect(() =>
      validateEnv({...base, MAIL_PROVIDER: '', MAIL_ACS_ENDPOINT: ''})
    ).not.toThrow();
  });

  it('rejects a non-https ACS endpoint', () => {
    expect(() =>
      validateEnv({
        ...base,
        MAIL_PROVIDER: 'acs',
        MAIL_ACS_ENDPOINT: 'http://acs.example.com',
        MAIL_FROM: 'a@example.com',
      })
    ).toThrow(/https:\/\//);
  });
});
