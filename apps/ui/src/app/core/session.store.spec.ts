import { TestBed } from '@angular/core/testing';
import { SessionStore } from './session.store';
import { adminUser } from '../../testing/fixtures';

const user = adminUser();

describe('SessionStore', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  afterEach(() => localStorage.clear());

  it('starts empty when storage holds nothing', () => {
    const store = TestBed.inject(SessionStore);
    expect(store.user()).toBeNull();
    expect(store.isAuthenticated()).toBe(false);
    expect(store.role()).toBeNull();
  });

  it('exposes the user, role and authenticated flag after set', () => {
    const store = TestBed.inject(SessionStore);
    store.set(user);

    expect(store.user()).toEqual(user);
    expect(store.role()).toBe('ADMIN');
    expect(store.isAuthenticated()).toBe(true);
  });

  it('exposes the capabilities the API resolved', () => {
    const store = TestBed.inject(SessionStore);
    store.set(user);

    expect(store.capabilities()).toEqual(user.capabilities);
  });

  it('reports no capabilities when there is no user', () => {
    expect(TestBed.inject(SessionStore).capabilities()).toBeNull();
  });

  // #254: the credential is an httpOnly cookie, so nothing here may be replayable. A token in
  // storage is exactly what an XSS was able to lift before this change.
  it('stores no token in localStorage', () => {
    TestBed.inject(SessionStore).set(user);

    const keys = Object.keys(localStorage);
    expect(keys).toEqual(['book-space.user']);
    expect(keys.some((key) => key.includes('token'))).toBe(false);
  });

  it('persists the session so a reload restores it', () => {
    TestBed.inject(SessionStore).set(user);

    // A fresh instance is what a reload builds; it must read storage, not
    // share the previous instance's signals.
    const restored = new SessionStore();
    expect(restored.user()).toEqual(user);
    expect(restored.isAuthenticated()).toBe(true);
  });

  it('refreshes the user without ending the session', () => {
    const store = TestBed.inject(SessionStore);
    store.set(user);
    const promoted = {...user, role: 'OFFICE' as const};

    store.set(promoted);

    expect(store.user()).toEqual(promoted);
    // A restore that cleared the session would sign the caller out by refreshing them.
    expect(store.isAuthenticated()).toBe(true);
  });

  it('clears both the signal and storage', () => {
    const store = TestBed.inject(SessionStore);
    store.set(user);
    store.clear();

    expect(store.user()).toBeNull();
    expect(store.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('book-space.user')).toBeNull();
  });

  it('treats a corrupt stored user as no session rather than throwing', () => {
    localStorage.setItem('book-space.user', '{not json');

    const store = TestBed.inject(SessionStore);
    expect(store.user()).toBeNull();
    expect(store.isAuthenticated()).toBe(false);
  });

  describe('when storage is unavailable', () => {
    // A sandboxed iframe or a browser with storage disabled throws on access. Each of the three
    // paths is exercised on its own: they fail independently, and a store that only survives one
    // of them still takes the shell down on the other two (#254, AC 5).
    let getItem: jest.SpyInstance;
    let setItem: jest.SpyInstance;
    let removeItem: jest.SpyInstance;

    beforeEach(() => {
      getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
      setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
      removeItem = jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
    });

    afterEach(() => {
      getItem.mockRestore();
      setItem.mockRestore();
      removeItem.mockRestore();
    });

    it('starts with no session rather than throwing on read', () => {
      expect(TestBed.inject(SessionStore).isAuthenticated()).toBe(false);
    });

    it('keeps the session in memory when it cannot persist it', () => {
      const store = TestBed.inject(SessionStore);

      expect(() => store.set(user)).not.toThrow();
      // The signal is the source of truth for the running tab; persistence is best-effort.
      expect(store.isAuthenticated()).toBe(true);
      expect(store.user()).toEqual(user);
    });

    it('clears the in-memory session when it cannot clear storage', () => {
      const store = TestBed.inject(SessionStore);
      store.set(user);

      expect(() => store.clear()).not.toThrow();
      expect(store.isAuthenticated()).toBe(false);
    });
  });
});
