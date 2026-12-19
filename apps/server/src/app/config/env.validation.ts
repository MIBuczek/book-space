import {plainToInstance} from 'class-transformer';
import {resolveCorsOrigins} from './response-policy';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  ValidateIf,
  validateSync
} from 'class-validator';

/**
 * The mail provider as the transport will read it: trimmed, lower-cased, and blank meaning
 * unset. Reading it the same way here and in `selectMailTransport` is what stops a deployment
 * that writes `MAIL_PROVIDER=ACS` from validating one way and behaving another.
 */
const providerName = (o: EnvironmentVariables): string =>
  o.MAIL_PROVIDER?.trim().toLowerCase() ?? '';

class EnvironmentVariables {
  @IsString()
  @IsNotEmpty()
  @Matches(/^mongodb(\+srv)?:\/\//, {message: 'DB_URI must be a mongodb:// or mongodb+srv:// connection string'})
  DB_URI!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(32, {message: 'JWT_SECRET must be at least 32 characters'})
  JWT_SECRET!: string;

  /**
   * The outbound-mail provider (issue #197, FR-035): `acs` for Azure Communication Services
   * Email, `http` for a generic relay that accepts `{from, to, subject, text}`. Optional: unset
   * infers the provider from the endpoint that is configured, so an existing relay deployment
   * needs no new variable. The check is case-insensitive and a blank value counts as unset,
   * because `MAIL_PROVIDER=` in a template means "not configured" rather than "invalid".
   */
  @ValidateIf((o: EnvironmentVariables) => providerName(o) !== '')
  @Matches(/^\s*(acs|http)\s*$/i, {message: 'MAIL_PROVIDER must be one of acs, http'})
  MAIL_PROVIDER?: string;

  /**
   * The HTTP relay settings. All optional: with no endpoint and no sender the notification
   * module installs a transport that fails every send, so a missing configuration is a surfaced
   * failure rather than a silently dropped message. The endpoint is a URL and the API key is a
   * credential, so both are server-only and must never be exposed to the client bundle
   * (SC-007).
   */
  @IsOptional()
  @IsString()
  MAIL_ENDPOINT?: string;

  @IsOptional()
  @IsString()
  MAIL_API_KEY?: string;

  /**
   * The ACS Email settings. `MAIL_ACS_ENDPOINT` is the communication resource
   * (`https://<resource>.<region>.communication.azure.com`) and is required once
   * `MAIL_PROVIDER=acs`, because a provider that is named and cannot be reached is a
   * configuration mistake worth refusing at boot rather than at the first send.
   *
   * `MAIL_ACS_TOKEN` is a bearer token for a run that has no managed identity — a local
   * verification against the real resource, never a deployment setting: on App Service the
   * token comes from the site's identity, so no provider secret is stored at all.
   */
  @ValidateIf(
    (o: EnvironmentVariables) =>
      providerName(o) === 'acs' || (o.MAIL_ACS_ENDPOINT !== undefined && o.MAIL_ACS_ENDPOINT !== '')
  )
  @IsString()
  @IsNotEmpty({message: 'MAIL_ACS_ENDPOINT is required when MAIL_PROVIDER is acs'})
  @Matches(/^https:\/\//, {message: 'MAIL_ACS_ENDPOINT must be an https:// URL'})
  MAIL_ACS_ENDPOINT?: string;

  @IsOptional()
  @IsString()
  MAIL_ACS_TOKEN?: string;

  /**
   * The sender both providers send as. Optional on its own — no sender means no provider is
   * configured, which is the fail-loudly transport — but required as soon as a provider is
   * named, because a named provider with no sender is a half-configuration that would only
   * fail at the first notification.
   */
  @ValidateIf((o: EnvironmentVariables) => providerName(o) !== '')
  @IsString()
  @IsNotEmpty({message: 'MAIL_FROM is required when MAIL_PROVIDER is set'})
  MAIL_FROM?: string;

  /**
   * The tenant name that brands outbound e-mail (FR-033). Optional: unset falls back to
   * `Book Space` in `notification/templates/templates.ts`, so a deployment that does not set it
   * still sends a correctly-branded signature rather than a blank one.
   */
  @IsOptional()
  @IsString()
  TENANT_NAME?: string;

  /**
   * The tenant inbox that staff notifications and contact-form messages are delivered to
   * (FR-033, FR-034). Optional: a route that needs it and finds it unset answers `502` rather
   * than reporting a send that went nowhere.
   */
  @IsOptional()
  @IsString()
  TENANT_STAFF_EMAIL?: string;

  /**
   * The public tenant contact details (FR-007). Unlike `TENANT_STAFF_EMAIL` these cross to the
   * client on `GET /api/tenant`, so they are contact details, not credentials. Each is optional
   * and an unset (or blank) value reaches the UI as `null`, which hides the element rather than
   * rendering a broken `mailto:` or an empty link (SC-005).
   */
  @IsOptional()
  @IsString()
  TENANT_CONTACT_EMAIL?: string;

  @IsOptional()
  @IsString()
  TENANT_WEBSITE_URL?: string;

  @IsOptional()
  @IsString()
  TENANT_PRIVACY_URL?: string;

  /**
   * The public origin of the UI, used to build the links the server puts in e-mail
   * (issue #194). Optional: without it the applicant still receives the token in the create
   * response and the confirmation page works, but the cancellation link cannot be mailed, so
   * the send is skipped and logged rather than mailed pointing at a relative path.
   */
  @IsOptional()
  @IsString()
  PUBLIC_APP_URL?: string;

  /**
   * Which peers may report the client address, for `RateLimitGuard` (#250, FR-048).
   *
   * Optional: unset trusts the private ranges (`trust-proxy.ts`), which is correct for both
   * shipped topologies. Accepts a hop count, a comma-separated list of addresses or named ranges,
   * or `false` to trust nobody. `true` is refused below rather than here, because the reason is
   * longer than a constraint message should be.
   */
  @IsOptional()
  @IsString()
  TRUST_PROXY?: string;

  /**
   * The origins that may call the API from a browser (#252). Optional and unset by default: the
   * shipped topologies proxy `/api` through the UI, so every request is same-origin. A wildcard
   * is refused in `validateEnv` rather than here, because the reason is longer than a constraint
   * message should be — see `response-policy.ts`.
   */
  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;
}

/**
 * Values that this repository publishes as documentation, plus the one it once committed.
 *
 * Every one of them is long enough to satisfy the length rule, which is exactly the problem: a
 * copy-pasted placeholder is a signing key anybody can read, and `RolesGuard` trusts whatever
 * the token claims. `JWT_SECRET` is the only variable where "it boots" and "it is safe" are
 * different questions, so the placeholder list is a boot-time check rather than a comment.
 */
const PLACEHOLDER_SECRETS = new Set([
  'dev-only-placeholder-replace-with-openssl-rand-hex-32',
  'change-me-to-a-long-random-value-at-least-32-chars',
  'changeme',
  'change-me',
  'jwt-secret',
  'password',
  'replace-me',
  'secret',
  'your-secret',
  // The value committed in the first revision of `apps/server/.env` and removed in #60
  // (docs/operations.md, "Credentials in git history (#255)"). It is a typed phrase rather
  // than a key, and it is listed so that restoring that file from history fails at boot
  // instead of signing tokens with a value every clone carries.
  'replace_with_a_long_random_secret',
]);

/** The submitted secret in the form the placeholder check compares: trimmed, lower-cased. */
const normalisedSecret = (secret: unknown): string =>
  typeof secret === 'string' ? secret.trim().toLowerCase() : '';

/**
 * Validates the merged environment at startup. Without this, a missing variable
 * is passed to JwtModule/Mongoose as `undefined` and the app boots in a state
 * that only fails once a request arrives.
 */
export function validateEnv(config: Record<string, unknown>) {
  const validated = plainToInstance(EnvironmentVariables, config, {enableImplicitConversion: true});
  const errors = validateSync(validated, {skipMissingProperties: false});

  const details = errors.map(error => Object.values(error.constraints ?? {}).join(', '));

  // `trust proxy: true` trusts the whole chain including its leftmost entry, so a caller that
  // sends `X-Forwarded-For: 1.2.3.4` picks its own rate-limit key and the limiter is decorative.
  // A hop count or an address list says "these peers are proxies"; `true` says "everyone is".
  if ((validated.TRUST_PROXY ?? '').trim().toLowerCase() === 'true') {
    details.push(
      'TRUST_PROXY must be a hop count, a list of trusted addresses, or false; `true` trusts a ' +
        'caller-supplied X-Forwarded-For, which lets any client choose its own rate-limit key'
    );
  }

  // One implementation of the allow-list rule: `resolveCorsOrigins` is what `configureApp`
  // calls, so a value that boots is a value that behaves.
  try {
    resolveCorsOrigins(validated.CORS_ORIGINS);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  if (PLACEHOLDER_SECRETS.has(normalisedSecret(validated.JWT_SECRET))) {
    details.push(
      'JWT_SECRET is a placeholder published in this repository, so anyone could sign a token ' +
        'with it; generate a real secret with `openssl rand -hex 32`'
    );
  }

  if (details.length > 0) {
    throw new Error(
      `Invalid environment configuration: ${details.join('; ')}. ` +
        'Copy apps/server/.env.example to apps/server/.env and fill in the values.'
    );
  }

  return config;
}
