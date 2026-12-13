import {IMailMessage, IMailTransport} from './mail-transport';

/**
 * The ACS Email REST API version. Pinned rather than configurable: the request shape below is
 * this version's, and an operator raising it silently would be running an unverified body
 * against a live provider.
 */
const ACS_API_VERSION = '2025-09-01';

/**
 * The Azure Communication Services resource the token is requested for.
 *
 * It is the app ID URI, not a scope: the App Service identity endpoint takes a `resource` and
 * returns a token whose audience is this value, which is what ACS checks. The MSAL spelling of
 * the same thing is `https://communication.azure.com/.default`, which is what a manual
 * `az account get-access-token` uses (see `docs/operations.md`).
 */
const ACS_RESOURCE = 'https://communication.azure.com';

/** How long before expiry a cached token is replaced, so a send never races the clock. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** Where the ACS Email API lives and who the message claims to be from. */
interface IAcsConfig {
  /** The communication resource endpoint, e.g. `https://bookspace.polandcentral.communication.azure.com`. */
  endpoint: string;
  /** A sender on the tenant's verified domain. ACS refuses an unverified one. */
  sender: string;
}

/** Supplies the bearer token for the ACS resource, however the deployment obtains it. */
type TTokenProvider = () => Promise<string>;

/** The two variables App Service injects when the site has a managed identity. */
interface IIdentityEnv {
  IDENTITY_ENDPOINT?: string;
  IDENTITY_HEADER?: string;
}

/** The subset of `fetch` the transports use, so a spec can drive them without a provider. */
type TFetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Sends through Azure Communication Services Email.
 *
 * The request is ACS's own shape — `{senderAddress, content: {subject, plainText}, recipients:
 * {to: [{address}]}}` — not the generic `{from, to, subject, text}` the HTTP transport posts, so
 * it cannot be reached by pointing `MAIL_ENDPOINT` at ACS. That is why this is a separate
 * transport rather than a different body in the existing one.
 *
 * Authentication is an Entra ID bearer token, never an ACS access key (issue #197): the App
 * Service already has a federated identity, so the sending credential is one the platform
 * manages and rotates rather than a long-lived secret in the environment. A failed token
 * request fails the send, which the notification service surfaces as a `502` (FR-036).
 *
 * ACS answers `202 Accepted` with an `Operation-Location` for the delivery operation; the send
 * is queued, not delivered, so a `2xx` here means "accepted", not "delivered". Delivery status
 * is Azure Monitor's, not this transport's.
 */
class AcsMailTransport implements IMailTransport {
  constructor(
    private readonly config: IAcsConfig,
    private readonly token: TTokenProvider,
    private readonly fetchImpl: TFetch = fetch,
    private readonly timeoutMs = 10_000
  ) {}

  async send(message: IMailMessage): Promise<void> {
    const authorization = await this.token();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${authorization}`,
        },
        body: JSON.stringify({
          senderAddress: this.config.sender,
          content: {subject: message.subject, plainText: message.text},
          recipients: {to: [{address: message.to}]},
        }),
        signal: controller.signal,
      });
    } catch (e) {
      throw new Error(
        `ACS Email request failed: ${e instanceof Error ? e.message : String(e)}`
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new Error(`ACS Email answered ${response.status}`);
    }
  }

  private url(): string {
    return `${this.config.endpoint.replace(/\/+$/, '')}/emails:send?api-version=${ACS_API_VERSION}`;
  }
}

/**
 * A token provider that asks the App Service managed identity for a token, caching it until
 * shortly before it expires.
 *
 * App Service injects `IDENTITY_ENDPOINT` and `IDENTITY_HEADER` into a site that has an
 * identity; nothing has to be configured, and no secret is stored. When they are absent — a
 * local run, or a site with no identity — the provider throws rather than sending
 * unauthenticated, so the operator sees a `502` naming the cause instead of a provider `401`.
 *
 * `fetchImpl` and `now` are parameters so the spec can drive the real caching logic against a
 * local server and a fake clock, rather than asserting on a mock.
 */
function managedIdentityToken(
  env: IIdentityEnv,
  fetchImpl: TFetch = fetch,
  now: () => number = Date.now
): TTokenProvider {
  let cached: {token: string; expiresAt: number} | null = null;

  return async () => {
    if (cached !== null && cached.expiresAt - REFRESH_MARGIN_MS > now()) {
      return cached.token;
    }

    const endpoint = env.IDENTITY_ENDPOINT;
    const header = env.IDENTITY_HEADER;
    if (!endpoint || !header) {
      throw new Error(
        'ACS Email needs a managed identity: IDENTITY_ENDPOINT and IDENTITY_HEADER are unset. ' +
          'Give the app a system-assigned identity, or set MAIL_ACS_TOKEN for a local run.'
      );
    }

    const response = await fetchImpl(
      `${endpoint}?resource=${encodeURIComponent(ACS_RESOURCE)}&api-version=2019-08-01`,
      {headers: {'X-IDENTITY-HEADER': header}}
    );
    if (!response.ok) {
      throw new Error(`The managed identity token request answered ${response.status}`);
    }

    const body = (await response.json()) as {access_token?: string; expires_on?: string};
    if (!body.access_token) {
      throw new Error('The managed identity token response carried no access_token');
    }

    // `expires_on` is epoch seconds as a string. An absent value reads as `NaN`, which fails
    // the freshness test above and re-requests the token on the next send — slower, never wrong.
    cached = {token: body.access_token, expiresAt: Number(body.expires_on) * 1000};
    return cached.token;
  };
}

/** A fixed token, for a local run or a test that supplies its own. */
function staticToken(token: string): TTokenProvider {
  return async () => token;
}

export {AcsMailTransport, managedIdentityToken, staticToken, ACS_API_VERSION, ACS_RESOURCE};
export type {IAcsConfig, IIdentityEnv, TFetch, TTokenProvider};
