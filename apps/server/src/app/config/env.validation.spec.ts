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

  // The wildcard is the defect #252 fixes, so it must not be reachable through a setting either.
  it('refuses a CORS_ORIGINS wildcard', () => {
    expect(() =>
      validateEnv({DB_URI: VALID_URI, JWT_SECRET: VALID_SECRET, CORS_ORIGINS: '*'})
    ).toThrow(/CORS_ORIGINS/);
  });

  it('refuses a CORS_ORIGINS entry without a scheme', () => {
    expect(() =>
      validateEnv({DB_URI: VALID_URI, JWT_SECRET: VALID_SECRET, CORS_ORIGINS: 'booking.example.com'})
    ).toThrow(/scheme:\/\/host/);
  });

  it('accepts an explicit CORS allow-list', () => {
    expect(() =>
      validateEnv({
        DB_URI: VALID_URI,
        JWT_SECRET: VALID_SECRET,
        CORS_ORIGINS: 'https://booking.example.com, http://localhost:4200',
      })
    ).not.toThrow();
  });
});

/**
 * The template is the documented first-run path — "copy it and fill in the values" — so the two
 * files have to agree about which variables are required.
 *
 * It used to ship a 32-character placeholder secret, which passed validation and was therefore
 * a signing key published in this repository: a copy deployed anywhere became forgeable. The
 * template now ships no value, the validator refuses the values the documentation used to
 * carry, and these tests are the comparison between the two files.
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
  });

  // The template deliberately ships no secret. A value here would be one more published key,
  // and the copy it produces would boot with a signature anyone can forge.
  it('ships no JWT_SECRET value', () => {
    expect(readTemplate()['JWT_SECRET']).toBe('');
  });

  it('refuses a copy of the template until the secret is filled in', () => {
    expect(() => validateEnv(readTemplate())).toThrow(/JWT_SECRET/);
  });

  it('boots once a generated secret is supplied', () => {
    const copy = {...readTemplate(), JWT_SECRET: 'f'.repeat(64)};

    expect(() => validateEnv(copy)).not.toThrow();
  });
});

/**
 * A placeholder that satisfies the length rule is the defect this check exists for: it is a
 * secret everybody reading the repository already has, and `RolesGuard` trusts the token's
 * claims, so it mints an administrator as readily as a real key does.
 */
describe('validateEnv placeholder secrets', () => {
  const withSecret = (secret: string) => ({DB_URI: VALID_URI, JWT_SECRET: secret});

  it('rejects the placeholder the template used to ship', () => {
    expect(() => validateEnv(withSecret('dev-only-placeholder-replace-with-openssl-rand-hex-32'))).toThrow(
      /placeholder/
    );
  });

  // The value committed in the first revision of `apps/server/.env` and removed in #60
  // (docs/operations.md, "Credentials in git history (#255)"). It is a typed phrase rather
  // than a key; it is on the list so that restoring that file from history fails at boot
  // instead of signing tokens with a value every clone carries.
  it('rejects the secret committed in the first revision of .env', () => {
    expect(() => validateEnv(withSecret('REPLACE_WITH_A_LONG_RANDOM_SECRET'))).toThrow(/placeholder/);
  });

  it('rejects the placeholder the compose file used to default to', () => {
    expect(() =>
      validateEnv(withSecret('change-me-to-a-long-random-value-at-least-32-chars'))
    ).toThrow(/placeholder/);
  });

  // The comparison is normalised, so a deployment that upper-cases or pads the value is caught
  // too — an environment file edited by hand is exactly where that happens.
  it('rejects a placeholder in any case, with surrounding whitespace', () => {
    expect(() => validateEnv(withSecret('  CHANGEME  '))).toThrow(/placeholder/);
  });

  it('names the variable and the command that fixes it', () => {
    expect(() => validateEnv(withSecret('secret'))).toThrow(/JWT_SECRET/);
    expect(() => validateEnv(withSecret('secret'))).toThrow(/openssl rand -hex 32/);
  });

  it('accepts a generated secret', () => {
    expect(() => validateEnv(withSecret('9f2c'.repeat(16)))).not.toThrow();
  });

  // The test harness, the e2e backend and the specs all use fixed development secrets. They
  // are not published as deployment values, so they must keep working.
  it('accepts the fixed secrets the test harnesses use', () => {
    expect(() => validateEnv(withSecret('integration-test-secret-value-32-chars-min'))).not.toThrow();
    expect(() => validateEnv(withSecret('end-to-end-jwt-secret-value-32-characters'))).not.toThrow();
  });
});

/**
 * `trust proxy` decides which address the rate limiter keys on (#250, FR-048). `true` is the one
 * value that must never reach Express: it trusts the whole `X-Forwarded-For` chain, so a caller
 * picks its own key and the limiter is decorative.
 */
describe('validateEnv trust proxy', () => {
  const base = {DB_URI: VALID_URI, JWT_SECRET: VALID_SECRET};

  it('accepts an unset TRUST_PROXY, which falls back to the private ranges', () => {
    expect(() => validateEnv(base)).not.toThrow();
  });

  it('accepts a hop count', () => {
    expect(() => validateEnv({...base, TRUST_PROXY: '1'})).not.toThrow();
  });

  it('accepts a list of trusted addresses', () => {
    expect(() => validateEnv({...base, TRUST_PROXY: 'loopback,linklocal,uniquelocal'})).not.toThrow();
  });

  it('accepts false, which trusts no peer', () => {
    expect(() => validateEnv({...base, TRUST_PROXY: 'false'})).not.toThrow();
  });

  it('refuses true, in any case and with whitespace', () => {
    expect(() => validateEnv({...base, TRUST_PROXY: 'true'})).toThrow(/TRUST_PROXY/);
    expect(() => validateEnv({...base, TRUST_PROXY: ' TRUE '})).toThrow(/TRUST_PROXY/);
  });

  it('explains why true is refused rather than only naming the variable', () => {
    expect(() => validateEnv({...base, TRUST_PROXY: 'true'})).toThrow(/X-Forwarded-For/);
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
