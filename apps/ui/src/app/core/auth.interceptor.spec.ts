import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { authInterceptor } from './auth.interceptor';

/**
 * The interceptor is the client half of the CSRF defence (#254).
 *
 * There is no bearer token to attach any more: the session cookie is `httpOnly`, so the browser
 * sends it and this app cannot read it. What the interceptor does instead is echo the readable
 * CSRF cookie back in a header, which is what proves to the server that the request came from a
 * page that could see this site's cookies.
 */
describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;

  const setCookies = (value: string) => {
    // `document.cookie` is the browser's own store; the interceptor reads it directly.
    for (const part of value.split('; ')) {
      if (part !== '') {
        document.cookie = part;
      }
    }
  };

  beforeEach(() => {
    document.cookie = 'book-space.csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    document.cookie = 'book-space.csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('echoes the CSRF cookie on a state-changing API request', () => {
    setCookies('book-space.csrf=csrf-1');

    http.post('/api/bookings', {}).subscribe();

    const request = httpMock.expectOne('/api/bookings');
    expect(request.request.headers.get('X-CSRF-Token')).toBe('csrf-1');
    request.flush({});
  });

  it('leaves a GET alone, because it changes no state', () => {
    setCookies('book-space.csrf=csrf-1');

    http.get('/api/bookings').subscribe();

    const request = httpMock.expectOne('/api/bookings');
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({});
  });

  it('sends no header when the cookie is absent, so an anonymous write still works', () => {
    http.post('/api/bookings', {}).subscribe();

    const request = httpMock.expectOne('/api/bookings');
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({});
  });

  it('does not send the token to a third-party origin', () => {
    setCookies('book-space.csrf=csrf-1');

    http.post('https://example.com/collect', {}).subscribe();

    const request = httpMock.expectOne('https://example.com/collect');
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({});
  });

  it('never attaches an Authorization header, because the app holds no token', () => {
    setCookies('book-space.csrf=csrf-1');

    http.post('/api/bookings', {}).subscribe();

    const request = httpMock.expectOne('/api/bookings');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({});
  });
});
