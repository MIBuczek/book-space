import { computed, Injectable, signal } from '@angular/core';
import { IAuthenticatedUser, IUserCapabilities, TUserRole } from '@models/user.model';

const USER_KEY = 'book-space.user';

/**
 * Holds the signed-in user, and nothing that could be replayed as a credential (#254).
 *
 * The credential is an `httpOnly` cookie the browser attaches on its own, so there is no token
 * here to read: a script that gets a foothold on the page can act as the signed-in user while it
 * runs — no design prevents that — but it cannot lift a credential out of this store,
 * `localStorage` or the DOM and use it somewhere else.
 *
 * What is persisted is the user: role, city, buildings and the capability flags. That is what
 * lets the navigation render correctly on the first paint after a reload, before `/auth/me`
 * answers. It is not a credential either — the server re-resolves every one of those values from
 * the database on every request, so a tampered cache changes what this screen shows and nothing
 * the API will let the caller do.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly userSignal = signal<IAuthenticatedUser | null>(readJson<IAuthenticatedUser>(USER_KEY));

  readonly user = this.userSignal.asReadonly();
  /**
   * Whether the client believes it has a session.
   *
   * Belief, not proof: the cookie may have expired, and the first request answers `401`, which
   * `errorInterceptor` turns into a cleared session and a redirect. `AuthService.restore()` is
   * what turns the belief into evidence at start-up.
   */
  readonly isAuthenticated = computed(() => this.userSignal() !== null);
  readonly role = computed<TUserRole | null>(() => this.userSignal()?.role ?? null);
  readonly capabilities = computed<IUserCapabilities | null>(
    () => this.userSignal()?.capabilities ?? null
  );

  /**
   * Records the user the API answered with.
   *
   * Called from sign-in and from `restore()`, which are the same write now that the credential is
   * not part of the session state: `/auth/me` refreshes the user without touching the cookie, so a
   * restore cannot sign the caller out by succeeding.
   */
  set(user: IAuthenticatedUser): void {
    this.userSignal.set(user);
    writeStorage(USER_KEY, JSON.stringify(user));
  }

  clear(): void {
    this.userSignal.set(null);
    removeStorage(USER_KEY);
  }
}

// Storage is read defensively: a sandboxed iframe or a browser with storage
// disabled throws on access, and a session store must not take the app down with
// it. A missing session is the correct fallback in every one of those cases.
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const raw = readStorage(key);
  if (raw === null) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    // A corrupt value is treated as no session rather than crashing the shell.
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Persistence is best-effort; the in-memory signal is already updated.
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // See `writeStorage`.
  }
}
