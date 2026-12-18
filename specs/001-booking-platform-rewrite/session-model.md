# Session model — decision record (#254)

Status: **decided and implemented**. Supersedes the T013 note in
`contracts/authorization-matrix.md` that described sign-out as stateless.

## The question

The rewrite shipped the simplest session that works: a 24-hour JWT in `localStorage`, sent as a
bearer header, with no refresh and no revocation. Three consequences of that were named in the
issue, and an auditor would ask about all three:

1. **Any XSS was a full session theft.** The token sat in `localStorage`, so any script on the page
   could read it, and it was valid for a day. The XSS surface was small — no `innerHTML`, no
   `bypassSecurityTrust`, Angular escapes templates — which is what kept the risk Medium.
2. **Nothing revoked anything.** `GET /auth/sign-out` cleared a cookie the sign-in never set. A
   dismissed employee's token kept working until it expired; `validateUser` re-checking `active` was
   the only revocation path, and it only fires on the *next* request after deactivation.
3. **The token named no issuer and no audience.** A token minted by any other service sharing
   `JWT_SECRET` was accepted here.

## The options

**(a) Keep 24 h bearer tokens in `localStorage` and accept the risk, with the reasoning.**

Cheapest, and honest if the reasoning held. It does not: the deployment is a single-origin app
behind the UI's own proxy, which is exactly the topology where a cookie costs nothing — no CORS, no
cross-site flows, no third-party callers to keep working. "Accept the risk" is the right answer when
mitigation is expensive; here it is cheaper than the documentation that would have to justify it.
Rejected.

**(b) An `httpOnly`, `Secure`, `SameSite=Strict` cookie, with CSRF protection.**

Removes the theft vector at its root: the credential never enters the document's scope, so a script
that gets a foothold can act as the user *while it runs* — which no design prevents — but cannot
lift a credential it can replay later or elsewhere. Chosen.

**(c) A short access token plus refresh rotation.**

The most machinery: a session table, rotation, reuse detection, a refresh endpoint, and a client
that retries on expiry. Its benefit is bounding the window in which a *stolen* token is useful —
but under (b) there is no token to steal from the browser, and the 24-hour window is already bounded
by revocation (below). Paying for a session table to protect a credential that is no longer
reachable is the wrong trade at this scale. Rejected for now, not forever: the decision record names
what would bring it back (a second client type that cannot hold cookies, or per-device sessions).

## The decision

### The credential is a cookie

`book-space.session`, set by `POST /auth/sign-in`:

| Attribute | Value | Why |
| --------- | ----- | --- |
| `HttpOnly` | yes | The whole point: no script can read it. |
| `Secure` | `request.secure` | Set whenever the request arrived over TLS, including behind the nginx proxy (`X-Forwarded-Proto`). Not `NODE_ENV`: webpack bakes that in, so the built bundle would mark the cookie `Secure` even when the e2e run serves it over http, and the browser would silently drop it. |
| `SameSite` | `Strict` | The primary CSRF control: a cross-site request does not carry the cookie at all. |
| `Path` | `/api` | The credential is only ever sent to the API, so the document request that renders the app never carries it. The **CSRF** cookie is the exception: it is `Path=/`, because `document.cookie` only returns the cookies whose path matches the *document's* path, and the app's documents are at `/` and `/sign-in`. Scoped to `/api`, the interceptor could not read it and every write from the UI would be a `403` — a defect no server-side spec sees and the e2e journey does. |
| `Max-Age` | 24 h | Matches the token. |

The JWT is still the credential — the cookie is its transport. That keeps `JwtStrategy` the one
place that decides whether a caller is authenticated.

### CSRF is two independent controls

`SameSite=Strict` is the first. The second is a double-submit token: sign-in also sets
`book-space.csrf`, a fresh random value that is deliberately **readable**, and the client echoes it
in `X-CSRF-Token`. `CsrfGuard` refuses any state-changing request that carries the session cookie
without a matching header.

Three details that are the design, not incidental:

- **A readable cookie is not a credential.** It proves the request came from a page that could see
  this site's cookies. It is not the session token, and it is not a copy of it — a readable copy
  would undo the point of `HttpOnly`.
- **The guard is scoped to cookie-authenticated requests.** A browser never attaches an
  `Authorization` header on its own, so a bearer caller cannot be tricked into one; requiring a
  CSRF token there would break every API client for no gain.
- **The guard is global (`APP_GUARD`), not per route.** The rule is "any state-changing request that
  carries the session cookie", and a route-by-route list is a list somebody forgets to extend. It
  is the opposite of the rate-limit and honeypot guards, which belong to two named public endpoints.

Sign-out moved from `GET` to `POST` for the same reason it is now guarded: it changes state, and a
`GET` that logs a user out is a link an attacker can put in an `<img>` tag.

### Sign-out revokes, by moving a session epoch

Every token carries `tokenVersion`, read from the user document at sign-in. `validateUser` refuses
a token whose value no longer matches the stored one, and `POST /auth/sign-out` increments it
(`$inc`, so two concurrent sign-outs cannot write the same next value).

This is the only revocation a stateless token has, and it costs one field, one write and one
comparison on a document the request already loads.

**It ends every session the account holds, not just the caller's.** That is a deliberate trade: a
per-device list is a session table, and this deployment has one administrator per office, not one
per browser. The consequence is stated in the contract rather than left to be discovered: signing
out on a phone also ends the desktop session.

**A deploy revokes nothing.** A token minted before the field existed carries no `tokenVersion`, and
a document written before it reads `undefined`; `validateUser` treats both as `0`. Everyone keeps
their session across the upgrade, and the first sign-out invalidates the old tokens.

### The token names its audience

`JwtModule` signs with `issuer: book-space` and `audience: book-space-api`; `JwtStrategy` verifies
both. A signature says *who* minted a token, not *which service* it is for — two services sharing
`JWT_SECRET` accept each other's tokens until the token says otherwise. The claims are constants,
not settings: they identify the API, so a per-environment value would make a staging token valid in
production.

### The bearer header stays, for non-browser clients

`JwtStrategy` reads the cookie first and falls back to `Authorization: Bearer`. The sign-in body
still carries a token. A script, curl or an integration spec has nowhere to keep a cookie and no
page for an XSS to run in, and the header is not a CSRF vector because a browser never sends it on
its own.

The UI ignores the token entirely: `SessionStore` holds the user and nothing else. What it persists
is the non-secret user — role, city, buildings, capability flags — so the navigation renders
correctly on the first paint after a reload. Those values are re-resolved from the database on every
request, so a tampered cache changes what a screen shows and nothing the API will allow.

## Consequences

- **An XSS still acts as the user while it runs.** No session model prevents that; what (b) removes
  is the *persisted* credential — the thing that made one XSS a 24-hour takeover that could be
  replayed from another machine. This is the honest bound of the improvement, and the reason the
  remaining XSS surface (no `innerHTML`, no `bypassSecurityTrust`) is still worth keeping small.
- **Sign-out is account-wide.** Documented above; a per-device list is the upgrade path if the
  product ever grows one.
- **Same-origin is the supported topology.** Both shipped deployments proxy `/api` through the UI,
  so the cookie is first-party. A UI on a different origin would need `SameSite=None` plus a CORS
  allow-list, and `SameSite=None` removes the primary CSRF control — so the answer is "use the
  proxy", not "relax the cookie".
- **The cookie is only as secure as the TLS termination.** `Secure` follows `request.secure`, which
  follows `X-Forwarded-Proto` and the `trust proxy` setting. A proxy that drops that header
  downgrades the cookie silently; `trust-proxy.ts` and the nginx template are the two places to
  check.
- **The vestigial `jwt` cookie is gone.** It was cleared and never set; it is now the real
  `book-space.session`, so a reader is not left wondering which cookie matters.

## What is covered by tests

- `auth.integration.spec.ts` — sign-in sets both cookies with the right attributes; a request
  carrying only the cookie authenticates; a cookie-only caller is served the **staff** view of a
  route that is also public (`GET /bookings` keeps `personName`); a refused cookie is `401` *and*
  cleared; a state-changing request with the cookie and no CSRF header is `403`; sign-out revokes
  the token it was called with *and* a second token from the same account; the same account can
  sign in again; a token minted for another audience or issuer is `401`.
- `csrf.guard.spec.ts` — every arm of the rule, including the bearer and anonymous exemptions.
- `cookies.spec.ts` — each attribute, and the parser's edges (no header, no match, a forged suffix,
  a malformed escape).
- `authorization.service.spec.ts` — epoch match, mismatch, absent-on-both-sides, and `$inc`.
- `session.store.spec.ts` (UI) — nothing replayable is persisted, and each storage-failure path.
- `staff-auth.cy.ts` (e2e) — sign in through the real form, reach the admin area, sign out, and be
  refused afterwards. This is the only test that exercises the browser's own cookie handling.

## The defect the e2e journey caught

The first implementation of this model passed 1315 unit and integration tests and failed the P1
`admin-approval` journey: the administrator's bookings table showed only the approved booking, with
no approve button. The cause was not the cookie — it was `JwtStrategy.validate` calling
`done(null, user, iat)` *and* returning. `@nestjs/passport` wraps `validate` as passport's verify
callback and calls `done(null, ...result)` with what it returns, so the callback ran twice: once
with the user, once with `undefined`. Passport reads the second call as a failure and calls
`OptionalJwtAuthGuard.handleRequest` again with no user, which sets `request.isPublic = true` while
`request.user` still holds the user — so `GET /bookings` served the public, redacted, approved-only
view to an administrator.

It was invisible before this change because `handleRequest` threw on the second call when a bearer
header was present, and the throw landed in an already-resolved promise. A cookie is not a header,
so the second call took the "no credential presented" branch instead. `validate` now **returns**
`[user, iat]`, which the wrapper turns into a single `done(null, user, iat)`.

Two lessons are recorded in `AGENTS.md`: the verify callback must be invoked exactly once, and a
cookie-authenticated route needs its own test — `/auth/me` proves the cookie authenticates, but it
never reads `request.isPublic`, so it cannot see this class of defect.
