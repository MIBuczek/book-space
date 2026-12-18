import {readCookie} from '@models/session.model';
import {
  SESSION_TTL_SECONDS,
  clearCsrfCookieOptions,
  clearSessionCookieOptions,
  csrfCookieOptions,
  sessionCookieOptions
} from './cookies';

/**
 * The session model's wire attributes (#254). Each one is a decision a reviewer would otherwise
 * have to take on trust, so each is asserted rather than described.
 */
describe('session cookies', () => {
  describe('sessionCookieOptions', () => {
    it('is httpOnly, so no script can read the credential', () => {
      expect(sessionCookieOptions(false).httpOnly).toBe(true);
    });

    it('is same-site strict, which is what keeps a cross-site request from carrying it', () => {
      expect(sessionCookieOptions(false).sameSite).toBe('strict');
    });

    it('is scoped to the API, so the document request never carries it', () => {
      expect(sessionCookieOptions(false).path).toBe('/api');
    });

    it('lasts as long as the token it carries', () => {
      expect(sessionCookieOptions(false).maxAge).toBe(SESSION_TTL_SECONDS * 1000);
    });

    it('is Secure only when the request arrived over TLS', () => {
      // Not a `NODE_ENV` check: webpack bakes that in, so the built code would mark the cookie
      // Secure even when the e2e run serves it over http — and the browser would drop it.
      expect(sessionCookieOptions(true).secure).toBe(true);
      expect(sessionCookieOptions(false).secure).toBe(false);
    });
  });

  describe('csrfCookieOptions', () => {
    it('is readable, because the client has to echo it back', () => {
      expect(csrfCookieOptions(false).httpOnly).toBe(false);
    });

    // The trap this pins: `document.cookie` returns only the cookies whose path matches the
    // *document's*, and the app's documents are at `/` and `/sign-in`. Scoped to `/api`, the
    // interceptor could not read it and every write from the UI would be a 403.
    it('is scoped to the whole origin, so a script on any page can read it', () => {
      expect(csrfCookieOptions(false).path).toBe('/');
    });

    it('shares the lifetime and the other attributes of the session cookie it protects', () => {
      expect(csrfCookieOptions(true)).toEqual({
        secure: true,
        sameSite: 'strict',
        path: '/',
        maxAge: SESSION_TTL_SECONDS * 1000,
        httpOnly: false
      });
    });
  });

  describe('the clear options', () => {
    it('name the path each cookie was set on, or the browser keeps it', () => {
      // Express matches a clear on name *and* path, so one shared clear object would leave one of
      // the two cookies behind — the session one, if it used `/`.
      expect(clearSessionCookieOptions()).toEqual({path: '/api', httpOnly: true});
      expect(clearCsrfCookieOptions()).toEqual({path: '/', httpOnly: true});
    });
  });

  describe('readCookie', () => {
    it('reads the named cookie out of a header with several', () => {
      expect(readCookie('a=1; book-space.csrf=token-1; b=2', 'book-space.csrf')).toBe('token-1');
    });

    it('returns null when the header is absent', () => {
      expect(readCookie(undefined, 'book-space.csrf')).toBeNull();
      expect(readCookie(null, 'book-space.csrf')).toBeNull();
    });

    it('returns null when the name is absent', () => {
      expect(readCookie('a=1; b=2', 'book-space.csrf')).toBeNull();
    });

    it('ignores a part with no separator', () => {
      expect(readCookie('malformed; book-space.csrf=token-1', 'book-space.csrf')).toBe('token-1');
    });

    it('does not match a name that merely ends with the one asked for', () => {
      // A prefix/suffix match here would let a caller plant `xbook-space.csrf` and have it read
      // as the real cookie.
      expect(readCookie('xbook-space.csrf=forged', 'book-space.csrf')).toBeNull();
    });

    it('tolerates a value that is not valid percent-encoding', () => {
      // A crafted header must not throw inside a guard.
      expect(readCookie('book-space.csrf=%E0%A4%A', 'book-space.csrf')).toBe('%E0%A4%A');
    });

    it('decodes a percent-encoded value', () => {
      expect(readCookie('book-space.csrf=a%20b', 'book-space.csrf')).toBe('a b');
    });
  });
});
