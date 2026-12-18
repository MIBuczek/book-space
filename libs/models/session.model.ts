/**
 * The wire contract of the session (#254): the cookie names and the header that carries the CSRF
 * token. Shared because both sides have to agree on them, and a name that only one side spells
 * correctly is a session that silently never arrives.
 *
 * The cookie *attributes* are not here: `httpOnly`, `Secure`, `SameSite` and `Path` are the
 * server's to set and nobody else's to read.
 */
export const SESSION_COOKIE = 'book-space.session';
export const CSRF_COOKIE = 'book-space.csrf';
export const CSRF_HEADER = 'X-CSRF-Token';

/**
 * Reads one cookie out of a `Cookie` header — the same format in a Node request header and in
 * `document.cookie`, which is why one implementation serves both.
 *
 * No dependency and no `URLSearchParams`: the values are a JWT and a base64url token, so a
 * malformed escape is treated as "not this cookie" rather than throwing inside a guard.
 */
export const readCookie = (header: string | undefined | null, name: string): string | null => {
  if (!header) {
    return null;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
};
