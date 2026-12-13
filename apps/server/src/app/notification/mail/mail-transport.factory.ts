import {StructuredLogger} from '../../logging/structured-logger';
import {HttpMailTransport, IMailTransport, UnconfiguredMailTransport} from './mail-transport';
import {
  AcsMailTransport,
  IIdentityEnv,
  managedIdentityToken,
  staticToken,
} from './acs-mail-transport';

/**
 * The mail settings, as the environment declares them.
 *
 * Every field is optional: a deployment that sets none of them gets a transport that fails
 * every send rather than one that drops messages silently (FR-036).
 */
interface IMailSettings {
  /** `acs` or `http`. Absent means "infer from the endpoint that is set". */
  provider?: string;
  /** The sender both transports send as. Required by either provider. */
  from?: string;
  /** The relay or provider API the generic JSON body is posted to (`http`). */
  httpEndpoint?: string;
  httpApiKey?: string;
  /** The ACS communication resource (`acs`). */
  acsEndpoint?: string;
  /** A bearer token for ACS, for a run that has no managed identity. */
  acsToken?: string;
}

/**
 * Chooses the transport once, at module construction, so every consumer depends on
 * `IMailTransport` and not on a provider.
 *
 * The provider is named explicitly (`MAIL_PROVIDER`) or inferred from the endpoint that is
 * configured, because the two settings are mutually exclusive in practice: an operator who
 * sets `MAIL_ACS_ENDPOINT` means ACS, and one who sets `MAIL_ENDPOINT` means the relay. The
 * inference is what lets an existing `http` deployment keep working without adding a variable.
 *
 * A named provider whose endpoint is missing falls through to the unconfigured transport rather
 * than throwing here: `env.validation.ts` refuses to boot that combination, so this is the
 * defensive arm for a caller that bypasses validation, and failing at the send keeps the
 * failure where FR-036 surfaces it.
 */
function selectMailTransport(
  settings: IMailSettings,
  logger: StructuredLogger,
  identityEnv: IIdentityEnv = {
    IDENTITY_ENDPOINT: process.env.IDENTITY_ENDPOINT,
    IDENTITY_HEADER: process.env.IDENTITY_HEADER,
  }
): IMailTransport {
  if (!settings.from) {
    return new UnconfiguredMailTransport();
  }

  const provider = resolveProvider(settings);

  if (provider === 'acs' && settings.acsEndpoint) {
    const token = settings.acsToken
      ? staticToken(settings.acsToken)
      : managedIdentityToken(identityEnv);
    return new AcsMailTransport({endpoint: settings.acsEndpoint, sender: settings.from}, token);
  }

  if (provider === 'http' && settings.httpEndpoint) {
    return new HttpMailTransport(
      {endpoint: settings.httpEndpoint, from: settings.from, apiKey: settings.httpApiKey},
      logger
    );
  }

  return new UnconfiguredMailTransport();
}

/**
 * The provider name, normalised.
 *
 * The environment variable is lower-cased so `MAIL_PROVIDER=ACS` works; an unrecognised name
 * yields itself and matches neither transport, which ends in the unconfigured one.
 */
function resolveProvider(settings: IMailSettings): string {
  const named = settings.provider?.trim().toLowerCase();
  if (named) {
    return named;
  }
  if (settings.acsEndpoint) {
    return 'acs';
  }
  return settings.httpEndpoint ? 'http' : '';
}

export {selectMailTransport, resolveProvider};
export type {IMailSettings};
