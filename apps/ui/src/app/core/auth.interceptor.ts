import { HttpInterceptorFn } from '@angular/common/http';
import { CSRF_COOKIE, CSRF_HEADER, readCookie } from '@models/session.model';

/** Methods that change state, and therefore need the CSRF token (#254). */
const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Echoes the CSRF cookie back as a header on every state-changing API request.
 *
 * There is no bearer token to attach any more: the session cookie is `httpOnly`, so the browser
 * sends it and no script — this one included — can read it. What the server needs instead is proof
 * that the request came from a page that could see this site's cookies, and the readable
 * `book-space.csrf` cookie is that proof, compared server-side against `X-CSRF-Token`.
 *
 * `GET` requests are left alone: they carry no state change, and the server ignores the header
 * there anyway.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (!STATE_CHANGING.has(request.method) || !isApiRequest(request.url)) {
    return next(request);
  }

  const token = readCookie(document.cookie, CSRF_COOKIE);
  if (token === null) {
    return next(request);
  }

  return next(request.clone({ setHeaders: { [CSRF_HEADER]: token } }));
};

const isApiRequest = (url: string): boolean => url.startsWith('/api') || url.includes('/api/');
