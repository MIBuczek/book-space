/**
 * The response policy every deployment shares (#252): who may call the API cross-origin, and the
 * headers it sets on every response.
 *
 * Both halves live here rather than in `main.ts` for the reason `configure-app.ts` documents: the
 * integration harness boots `AppModule` without running `main.ts`, so a policy registered only
 * there would be absent from every test and could be removed without a failure.
 */

/**
 * The headers set on every API response.
 *
 * A JSON API has no markup to protect, so the interesting ones are the browser behaviours:
 * `nosniff` stops a response being re-interpreted as a type it is not, `DENY` stops the API being
 * framed (there is no reason to frame it, and a framed JSON response is a clickjacking surface
 * for whatever page does the framing), and `no-referrer` keeps the API's URL — which carries a
 * booking id — out of a third party's logs when a response is followed by a link.
 *
 * The UI's own policy (CSP, HSTS) is set by nginx, because nginx is what serves the HTML.
 */
export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** The origins a cross-origin caller may come from. Empty means "same origin only". */
export type TCorsOrigins = string[];

const ORIGIN_PATTERN = /^https?:\/\/[^/\s]+$/;

/**
 * Parses `CORS_ORIGINS` — a comma-separated list of origins — and refuses anything that would
 * not do what the operator meant.
 *
 * Unset or blank is the shipped topology: the UI proxies `/api`, so every request is
 * same-origin and no CORS response is needed at all. That default is the fix for the defect this
 * replaces — `cors: true` answered `Access-Control-Allow-Origin: *`, which let any site read the
 * API's responses from a visitor's browser.
 *
 * `*` is refused rather than accepted as "any", because a wildcard is the setting that was the
 * defect; a bare `example.com` is refused because an `Origin` header always carries a scheme and
 * a value without one silently never matches, which reads as "CORS is broken" rather than "the
 * setting is wrong".
 */
export function resolveCorsOrigins(raw: string | undefined): TCorsOrigins {
  const origins = (raw ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');

  for (const origin of origins) {
    if (origin === '*') {
      throw new Error(
        "CORS_ORIGINS must list the origins that may call the API, not '*': a wildcard lets any " +
          'site read the API from a visitor’s browser'
      );
    }

    if (!ORIGIN_PATTERN.test(origin)) {
      throw new Error(
        `CORS_ORIGINS entry '${origin}' is not an origin: write it as scheme://host[:port], ` +
          'for example https://booking.example.com'
      );
    }
  }

  return origins;
}

/** The CORS options for a resolved allow-list, or `null` when there is nothing to allow. */
export function corsPolicy(origins: TCorsOrigins) {
  if (origins.length === 0) {
    return null;
  }

  return {
    origin: origins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization'],
    // The API authenticates with a bearer token, never a cookie, so a cross-origin caller has
    // nothing to gain from credentials — and allowing them would make the allow-list the only
    // thing standing between a listed origin and a signed-in session.
    credentials: false as const,
    maxAge: 600,
  };
}
