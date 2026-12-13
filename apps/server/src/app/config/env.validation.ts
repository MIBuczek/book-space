import {plainToInstance} from 'class-transformer';
import {IsNotEmpty, IsOptional, IsString, Matches, MinLength, validateSync} from 'class-validator';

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
   * The outbound-mail provider settings (FR-035). All optional: with no endpoint and no sender
   * the notification module installs a transport that fails every send, so a missing
   * configuration is a surfaced failure rather than a silently dropped message. The endpoint is
   * a URL and the API key is a credential, so both are server-only and must never be exposed to
   * the client bundle (SC-007).
   */
  @IsOptional()
  @IsString()
  MAIL_ENDPOINT?: string;

  @IsOptional()
  @IsString()
  MAIL_API_KEY?: string;

  @IsOptional()
  @IsString()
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
}

/**
 * Validates the merged environment at startup. Without this, a missing variable
 * is passed to JwtModule/Mongoose as `undefined` and the app boots in a state
 * that only fails once a request arrives.
 */
export function validateEnv(config: Record<string, unknown>) {
  const validated = plainToInstance(EnvironmentVariables, config, {enableImplicitConversion: true});
  const errors = validateSync(validated, {skipMissingProperties: false});

  if (errors.length > 0) {
    const details = errors.map(error => Object.values(error.constraints ?? {}).join(', ')).join('; ');
    throw new Error(
      `Invalid environment configuration: ${details}. ` +
        'Copy apps/server/.env.example to apps/server/.env and fill in the values.'
    );
  }

  return config;
}
