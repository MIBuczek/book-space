import {CookieOptions, Response} from 'express';

/**
 * The session model (#254, `specs/001-booking-platform-rewrite/session-model.md`).
 *
 * The credential is a cookie the page's own scripts cannot read. That is the whole point of the
 * change: a token in `localStorage` is readable by any script that gets a foothold on the page, so
 * an XSS was a session theft with a 24-hour shelf life. A script can still *act* as the signed-in
 * user while it runs — no design prevents that — but it cannot obtain a credential it can replay
 * somewhere else.
 */
import {CSRF_COOKIE, SESSION_COOKIE} from '@models/session.model';

export {CSRF_COOKIE, SESSION_COOKIE, readCookie} from '@models/session.model';

/** Matches the JWT's own lifetime, so the cookie and the token expire together. */
export const SESSION_TTL_SECONDS = 24 * 60 * 60;

/**
 * The attributes both cookies share.
 *
 * `sameSite: 'strict'` is the primary CSRF control — a cross-site request does not carry either
 * cookie at all — and the double-submit token is the second, for the case where a browser's
 * `SameSite` handling differs. The two paths differ on purpose; see each builder.
 *
 * `secure` is the request's own scheme rather than a setting: behind the shipped nginx the
 * `X-Forwarded-Proto` header makes `request.secure` true, and a developer on `http://localhost`
 * gets a cookie their browser will actually keep. A `NODE_ENV` check would be wrong here — webpack
 * bakes `process.env.NODE_ENV` into the bundle, so the built code would mark the cookie `Secure`
 * even when the e2e run serves it over http and the browser silently drops it.
 */
const sharedOptions = (secure: boolean): CookieOptions => ({
  secure,
  sameSite: 'strict',
  maxAge: SESSION_TTL_SECONDS * 1000
});

/**
 * The credential. `path: '/api'` rather than `/`: it is only ever sent to the API, so the document
 * request that renders the app never carries it.
 */
export const sessionCookieOptions = (secure: boolean): CookieOptions => ({
  ...sharedOptions(secure),
  path: '/api',
  httpOnly: true
});

/**
 * The double-submit token.
 *
 * `path: '/'`, **not** `/api`, and the difference is load-bearing: `document.cookie` only returns
 * the cookies whose path matches the *document's* path, and the app's documents live at `/` and
 * `/sign-in`. A CSRF cookie scoped to `/api` is invisible to the interceptor that has to read it,
 * so every state-changing request from the UI would answer `403` — a defect a server-side spec
 * cannot see and the e2e journey does.
 *
 * Sending it to the document request too costs nothing: it is not a credential.
 */
export const csrfCookieOptions = (secure: boolean): CookieOptions => ({
  ...sharedOptions(secure),
  path: '/',
  httpOnly: false
});

/**
 * What `res.clearCookie` needs to find the cookie it is clearing: the same name and path. Express
 * matches on those, so a clear with the wrong path leaves the cookie in the browser — which is why
 * each cookie has its own.
 */
export const clearSessionCookieOptions = (): CookieOptions => ({path: '/api', httpOnly: true});

export const clearCsrfCookieOptions = (): CookieOptions => ({path: '/', httpOnly: true});

/**
 * Drops both cookies when the credential they carry is refused.
 *
 * A browser keeps sending a cookie until it expires or is replaced, so a rejected one has to be
 * removed at the moment it is refused. Left in place, every later request presents it again and
 * answers `401` — the public calendar included, which an anonymous visitor is entitled to read.
 */
export const clearSessionCookies = (response: Response): void => {
  response.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
  response.clearCookie(CSRF_COOKIE, clearCsrfCookieOptions());
};
