import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of, tap } from 'rxjs';
import { IAuthenticatedUser } from '@models/user.model';
import { SessionStore } from './session.store';

/**
 * The API's sign-in answer.
 *
 * `token` is present on the wire — a non-browser client has nowhere to keep a cookie — and
 * deliberately not read here: the browser's credential is the `httpOnly` cookie the response set,
 * and putting the token in this app's state would put it back within reach of a script (#254).
 */
interface ISignInResponse {
  user: IAuthenticatedUser;
}

interface ISignInRequest {
  email: string;
  password: string;
}

/**
 * Sign-in, sign-out and session restoration against the API.
 *
 * The service owns the request shape and the session write; a component only
 * collects the credentials and reacts to the result. The credential is the cookie the
 * response sets (#254), so nothing here stores a token: `SessionStore` holds the user.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  signIn(request: ISignInRequest): Observable<IAuthenticatedUser> {
    return this.http.post<ISignInResponse>('/api/auth/sign-in', request).pipe(
      tap((response) => this.session.set(response.user)),
      map((response) => response.user)
    );
  }

  /**
   * Fetches the current user with the capabilities resolved from the database.
   *
   * The token is already attached by `authInterceptor`, so this takes no argument.
   */
  me(): Observable<IAuthenticatedUser> {
    return this.http.get<IAuthenticatedUser>('/api/auth/me');
  }

  /**
   * Refreshes the stored user from `/auth/me` on application start.
   *
   * Called from an app initializer so the session is revalidated before the first route
   * resolves: a token that has expired or belongs to a deactivated account is discarded
   * here, and a role change is reflected in the navigation immediately. It
   * completes rather than errors when the token is rejected — `errorInterceptor` already
   * clears the session and routes to sign-in, and an initializer that threw would abort
   * bootstrap and blank the page.
   */
  restore(): Observable<IAuthenticatedUser | null> {
    if (!this.session.isAuthenticated()) {
      return of(null);
    }

    return this.me().pipe(
      tap((user) => this.session.set(user)),
      catchError(() => {
        // The interceptor clears the session for a 401; clearing here too covers a
        // network failure, so a stale token cannot leave the app half signed in.
        this.session.clear();
        return of(null);
      })
    );
  }

  /**
   * Ends the session on the server and clears it here.
   *
   * `POST`, because it revokes: the server moves the account's session epoch forward, so every
   * token issued before this call stops verifying, and clears the cookies (#254). The local state
   * is cleared whatever the response says — a network failure must not leave a screen that looks
   * signed in — and `errorInterceptor` does not need to see the rejection for that to hold.
   */
  signOut(): Observable<unknown> {
    const done = this.http.post<{ message: string }>('/api/auth/sign-out', {});
    return done.pipe(
      tap({ complete: () => this.session.clear(), error: () => this.session.clear() })
    );
  }
}
