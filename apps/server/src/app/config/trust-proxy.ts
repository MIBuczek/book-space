/**
 * The `trust proxy` setting, resolved from the environment (#250, FR-048).
 *
 * Express decides what `request.ip` reports from this setting, and `RateLimitGuard` keys the
 * public-write allowance on that address. With no setting, `request.ip` is the *socket* peer: in
 * every topology this project ships, that is the UI's nginx, so the whole world shares one
 * bucket — twelve booking requests per ten minutes for everybody, and twelve junk requests lock
 * the form for everyone.
 *
 * The default trusts the private ranges rather than a hop count. A hop count has to be kept in
 * step with the deployment (one nginx in compose, an App Service front end plus that nginx in
 * Azure) and silently becomes wrong when a hop is added; a range list answers "is the peer a
 * proxy I run?" for both topologies, and skips every private hop to the first public address —
 * the client. `proxy-addr` walks the chain right to left, so the caller's own `X-Forwarded-For`
 * entry is only reached if every address after it is trusted, which a public peer never is.
 */

/**
 * Trusted peers when `TRUST_PROXY` is unset: loopback, link-local and RFC 1918 / ULA.
 *
 * These are the addresses a container platform and a sidecar proxy talk to each other on, so
 * they are the ones that can be believed about the client address. A public peer is never
 * trusted, which is what keeps a direct caller from choosing its own rate-limit key.
 */
export const DEFAULT_TRUST_PROXY = 'loopback,linklocal,uniquelocal';

/** What Express accepts for `trust proxy`: a flag, a hop count, or a list of trusted addresses. */
export type TrustProxySetting = false | number | string;

/**
 * Turns the configured value into the setting Express expects.
 *
 * `true` is deliberately not passed through. It trusts the whole chain including the leftmost
 * entry, so any caller can send `X-Forwarded-For: 1.2.3.4` and pick its own key; `validateEnv`
 * refuses it at boot, and this function falls back to the default if validation was bypassed —
 * a misconfiguration must not open the limiter.
 */
export function resolveTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = (raw ?? '').trim();
  if (value === '') {
    return DEFAULT_TRUST_PROXY;
  }

  const lower = value.toLowerCase();
  if (lower === 'false' || value === '0') {
    return false;
  }
  if (lower === 'true') {
    return DEFAULT_TRUST_PROXY;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }

  return value;
}
