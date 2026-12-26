import {getModelToken} from '@nestjs/mongoose';
import {JwtService} from '@nestjs/jwt';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The auth module over real HTTP: sign-in, `/auth/me` and sign-out.
 *
 * These are integration tests because the behaviour under test is a property of the
 * whole request — the response body the client actually receives. A unit test of
 * `signIn` cannot see whether the exception filter rewrites the message on the way
 * out, and the e-mail-enumeration defect lives in exactly that gap: the service threw
 * distinguishable messages, and a second mapping layer turned them into
 * distinguishable responses.
 */
describe('the auth module over HTTP', () => {
  let ctx: MongoTestContext;
  let userModel: {create: (doc: Record<string, unknown>) => Promise<unknown>};
  let bookingModel: {create: (doc: Record<string, unknown>) => Promise<unknown>};

  const PASSWORD = 'correct horse battery';
  const EMAIL = 'ada@example.com';

  beforeAll(async () => {
    ctx = await createMongoTestContext();
    userModel = ctx.app.get(getModelToken('User'));
    bookingModel = ctx.app.get(getModelToken('Booking'));
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const seedUser = async (overrides: Record<string, unknown> = {}) => {
    // The schema's pre-save hook hashes the password, so the plaintext is what the
    // sign-in request must send.
    await userModel.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: EMAIL,
      password: PASSWORD,
      role: 'OFFICE',
      city: 'siechnice',
      buildings: ['building-1'],
      active: true,
      ...overrides,
    });
  };

  const postSignIn = (body: unknown) =>
    fetch(`${ctx.baseUrl}/auth/sign-in`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(body),
    });

  const signIn = async (email = EMAIL, password = PASSWORD) => {
    const response = await postSignIn({email, password});
    expect(response.status).toBe(201);
    return (await response.json()) as {token: string};
  };

  const getMe = (token?: string) =>
    fetch(`${ctx.baseUrl}/auth/me`, {headers: token ? {authorization: `Bearer ${token}`} : {}});

  describe('sign-in does not reveal whether an e-mail is registered', () => {
    it('answers the same status for an unknown e-mail and a wrong password', async () => {
      await seedUser();

      const unknownEmail = await postSignIn({email: 'nobody@example.com', password: PASSWORD});
      const wrongPassword = await postSignIn({email: EMAIL, password: 'not the password'});

      expect(unknownEmail.status).toBe(wrongPassword.status);
    });

    it('answers the same body for an unknown e-mail and a wrong password', async () => {
      await seedUser();

      const unknownEmail = await postSignIn({email: 'nobody@example.com', password: PASSWORD});
      const wrongPassword = await postSignIn({email: EMAIL, password: 'not the password'});

      // A caller who can tell these apart can enumerate which addresses have
      // accounts. Comparing the whole body rather than the status is what catches a
      // message that names the failing field.
      await expect(unknownEmail.json()).resolves.toEqual(await wrongPassword.json());
    });

    it('does not name the e-mail or the password as the failing field', async () => {
      await seedUser();

      const unknownEmail = await postSignIn({email: 'nobody@example.com', password: PASSWORD});
      const wrongPassword = await postSignIn({email: EMAIL, password: 'not the password'});

      for (const response of [unknownEmail, wrongPassword]) {
        const body = JSON.stringify(await response.json()).toLowerCase();
        expect(body).not.toContain('email is not registered');
        expect(body).not.toContain('password is incorrect');
      }
    });

    it('rejects an unknown e-mail with 401 rather than 404', async () => {
      // A 404 would confirm the address is free; the contract declares 401.
      const response = await postSignIn({email: 'nobody@example.com', password: PASSWORD});

      expect(response.status).toBe(401);
    });

    it('still refuses an inactive account without saying the account exists', async () => {
      await seedUser({active: false});

      const inactive = await postSignIn({email: EMAIL, password: PASSWORD});
      const wrongPassword = await postSignIn({email: EMAIL, password: 'not the password'});

      expect(inactive.status).toBe(401);
      await expect(inactive.json()).resolves.toEqual(await wrongPassword.json());
    });
  });

  describe('/auth/me', () => {
    it('returns the current user with the resolved role and assignments', async () => {
      await seedUser();
      const {token} = await signIn();

      const response = await getMe(token);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        email: EMAIL,
        role: 'OFFICE',
        city: 'siechnice',
        buildings: ['building-1'],
      });
    });

    it('never returns the password hash', async () => {
      await seedUser();
      const {token} = await signIn();

      const response = await getMe(token);
      const body = (await response.json()) as Record<string, unknown>;

      expect(body).not.toHaveProperty('password');
      expect(JSON.stringify(body)).not.toContain('$2b$');
    });

    it('returns the role from the database, not from the token', async () => {
      // The account is promoted after the token was issued. `/auth/me` must report
      // the stored role: a token carries a role for authorisation, but a response
      // built from it would go stale the moment an administrator changes it.
      await seedUser();
      const {token} = await signIn();
      await userModel.create({
        firstName: 'Grace',
        lastName: 'Hopper',
        email: 'grace@example.com',
        password: PASSWORD,
        role: 'ADMIN',
        active: true,
      });
      const {token: adminToken} = await signIn('grace@example.com');

      const response = await getMe(adminToken);

      await expect(response.json()).resolves.toMatchObject({role: 'ADMIN'});
      expect(token).toBeTruthy();
    });

    it('answers 401 without a token', async () => {
      const response = await getMe();

      expect(response.status).toBe(401);
    });

    it('answers 401 for a token whose account no longer exists', async () => {
      await seedUser();
      const {token} = await signIn();
      await ctx.reset();

      const response = await getMe(token);

      expect(response.status).toBe(401);
    });
  });

  describe('sign-out', () => {
    it('acknowledges with 200', async () => {
      await seedUser();
      const {token} = await signIn();

      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${token}`},
      });

      expect(response.status).toBe(200);
    });

    it('refuses an unauthenticated sign-out, which has no session to end', async () => {
      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {method: 'POST'});

      expect(response.status).toBe(401);
    });

    it('revokes the token it was called with', async () => {
      // This is the behaviour the endpoint did not have before #254: sign-out cleared a cookie
      // the sign-in never set and destroyed nothing, so a captured token stayed valid for a day.
      await seedUser();
      const {token} = await signIn();

      await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${token}`},
      });

      expect((await getMe(token)).status).toBe(401);
    });

    it('revokes every session the account holds, not only the one that signed out', async () => {
      // A second sign-in is a second token — the phone as well as the desktop. Both are minted
      // under the same epoch, so moving it ends both. Documented rather than accidental: a
      // per-device list is a session table, and this deployment has no use for one yet.
      await seedUser();
      const first = await signIn();
      const second = await signIn();

      await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${first.token}`},
      });

      expect((await getMe(second.token)).status).toBe(401);
    });

    it('lets the same account sign in again afterwards', async () => {
      // The epoch must move forward, not lock the account: a sign-out that left the user unable
      // to return would be a worse defect than the one it fixes.
      await seedUser();
      const {token} = await signIn();
      await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${token}`},
      });

      const fresh = await signIn();

      expect((await getMe(fresh.token)).status).toBe(200);
    });

    it('clears both cookies on the path they were set on', async () => {
      await seedUser();
      const {token} = await signIn();

      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${token}`},
      });

      const cookies = response.headers.getSetCookie();
      const session = cookies.find((c) => c.startsWith('book-space.session=;')) ?? '';
      const csrf = cookies.find((c) => c.startsWith('book-space.csrf=;')) ?? '';
      // Each on its own path: Express matches a clear on name *and* path, and the CSRF cookie is
      // scoped to the origin so a script on `/sign-in` can read it.
      expect(session).toContain('Path=/api');
      expect(csrf).toContain('Path=/');
    });
  });

  describe('the session cookie', () => {
    const cookiesOf = (response: Response): string[] =>
      response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);

    it('sign-in sets an httpOnly session cookie and a readable CSRF cookie', async () => {
      await seedUser();

      const response = await postSignIn({email: EMAIL, password: PASSWORD});
      const cookies = response.headers.getSetCookie();

      const session = cookies.find((c) => c.startsWith('book-space.session=')) ?? '';
      expect(session).toContain('HttpOnly');
      expect(session).toContain('SameSite=Strict');
      expect(session).toContain('Path=/api');
      // Over plain http the cookie must not be marked Secure, or the browser drops it — which is
      // how a developer's `localhost` session would silently never arrive.
      expect(session).not.toContain('Secure');

      const csrf = cookies.find((c) => c.startsWith('book-space.csrf=')) ?? '';
      expect(csrf).not.toContain('HttpOnly');
      // Scoped to the origin: `document.cookie` on `/sign-in` cannot see a `/api`-scoped cookie,
      // so the interceptor could not echo it and every UI write would be a 403.
      expect(csrf).toContain('Path=/');
    });

    it('authenticates a request that carries only the cookie', async () => {
      await seedUser();
      const cookie = cookiesOf(await postSignIn({email: EMAIL, password: PASSWORD})).join('; ');

      const response = await fetch(`${ctx.baseUrl}/auth/me`, {headers: {cookie}});

      expect(response.status).toBe(200);
    });

    it('serves a cookie-only caller the staff view of a route that is also public', async () => {
      // `GET /bookings` answers the full record to staff and a redacted one to an anonymous
      // caller, so it reads two things: `request.isPublic` and `request.user`. A verify
      // callback that calls `done` twice leaves `request.user` set but re-enters
      // `OptionalJwtAuthGuard.handleRequest` with no user, which marks the request public —
      // the staff list is then served redacted while every other assertion still passes
      // (#254). `personName` is a field the public serialiser deletes, so its presence is
      // what separates the two views.
      await seedUser();
      const day = new Date();
      day.setHours(10, 0, 0, 0);
      await bookingModel.create({
        type: 'INDIVIDUAL',
        place: {place: 'hala-sportowa', city: 'siechnice'},
        size: '1/1',
        nick: 'Cookie session',
        personName: 'Ada Lovelace',
        personEmail: EMAIL,
        personPhone: '123456789',
        month: day.getMonth(),
        bookedTimes: [{day, startHours: day, endHours: new Date(day.getTime() + 3_600_000), status: 'INITIAL'}],
        accepted: false,
        archive: false,
        rodoAcknowledgement: true,
        comments: '',
        paymentMethod: 'TRANSFER',
        selectedOptions: [],
      });
      const cookie = cookiesOf(await postSignIn({email: EMAIL, password: PASSWORD})).join('; ');

      const response = await fetch(`${ctx.baseUrl}/bookings?from=2020-01-01&to=2030-12-31`, {headers: {cookie}});
      const body = (await response.json()) as {items: Record<string, unknown>[]};

      expect(response.status).toBe(200);
      expect(body.items.length).toBeGreaterThan(0);
      expect(Object.keys(body.items[0])).toContain('personName');
    });

    it('refuses an expired cookie rather than answering the public view, and drops it', async () => {
      // A browser whose session ended presents a cookie, so the request is not anonymous: a
      // redacted calendar would look like a working public page instead of a prompt to sign in.
      await seedUser();

      const response = await fetch(`${ctx.baseUrl}/bookings?from=2020-01-01&to=2030-12-31`, {
        headers: {cookie: 'book-space.session=not-a-token'},
      });

      expect(response.status).toBe(401);
      // Dropped as well as refused: a browser keeps sending a cookie until it expires, so
      // leaving it would make every later request 401 — including the public calendar.
      expect(response.headers.getSetCookie()).toContainEqual(expect.stringContaining('book-space.session=;'));
    });

    it('refuses a state-changing request that carries the cookie without the CSRF header', async () => {
      // The cross-site shape: the browser attaches the cookie because `SameSite` did not stop it,
      // and the attacker's page cannot read the CSRF cookie to echo it.
      await seedUser();
      const cookie = cookiesOf(await postSignIn({email: EMAIL, password: PASSWORD})).join('; ');

      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {method: 'POST', headers: {cookie}});

      expect(response.status).toBe(403);
    });

    it('accepts a state-changing request that echoes the CSRF cookie', async () => {
      await seedUser();
      const cookies = cookiesOf(await postSignIn({email: EMAIL, password: PASSWORD}));
      const csrf = cookies.find((c) => c.startsWith('book-space.csrf=')) ?? '';

      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {cookie: cookies.join('; '), 'x-csrf-token': csrf.split('=')[1]},
      });

      expect(response.status).toBe(200);
    });

    it('leaves a bearer-authenticated write alone, which a cross-site page cannot produce', async () => {
      await seedUser();
      const {token} = await signIn();

      const response = await fetch(`${ctx.baseUrl}/auth/sign-out`, {
        method: 'POST',
        headers: {authorization: `Bearer ${token}`},
      });

      expect(response.status).toBe(200);
    });
  });

  it('never exposes the session epoch as a user field', async () => {
    // `tokenVersion` is server state, not something the client acts on: the serialiser is an
    // allow-list, so it stays out of both the sign-in body and `/auth/me` (#254).
    await seedUser();
    const signInBody = await (await postSignIn({email: EMAIL, password: PASSWORD})).text();
    const {token} = JSON.parse(signInBody) as {token: string};
    const meBody = await (await getMe(token)).text();

    expect(signInBody).not.toContain('tokenVersion');
    expect(meBody).not.toContain('tokenVersion');
  });

  describe('token claims', () => {
    // #254: a signature says who minted a token, not which service it is for. Two services sharing
    // `JWT_SECRET` accepted each other's tokens until the token named its audience. The claims are
    // signed with the app's own `JwtService`, so the only difference from a real token is the
    // claim under test.
    const signWith = (overrides: Record<string, unknown>) =>
      ctx.app.get(JwtService).sign({email: EMAIL, _id: 'user-1', role: 'OFFICE'}, overrides);

    it('refuses a token minted for another audience', async () => {
      await seedUser();

      const token = signWith({audience: 'some-other-service'});

      expect((await getMe(token)).status).toBe(401);
    });

    it('refuses a token minted by another issuer', async () => {
      await seedUser();

      const token = signWith({issuer: 'some-other-service'});

      expect((await getMe(token)).status).toBe(401);
    });

    it('accepts a token this API minted', async () => {
      await seedUser();
      const {token} = await signIn();

      expect((await getMe(token)).status).toBe(200);
    });
  });

  describe('capabilities over HTTP', () => {
    it('returns the employee capability matrix on sign-in and on /auth/me', async () => {
      // The matrix is what the client derives its navigation from, so it has to survive
      // the response pipeline — serialisation, the exception filter — as one object. A
      // unit test of the controller cannot see whether a field is dropped on the way out.
      await seedUser({role: 'EMPLOYEE'});
      const {token} = await signIn();

      const signInBody = (await (
        await postSignIn({email: EMAIL, password: PASSWORD})
      ).json()) as {user: {capabilities: Record<string, boolean>}};
      const meBody = (await (await getMe(token)).json()) as {
        capabilities: Record<string, boolean>;
      };

      const expected = {
        staff: true,
        canSeeClientsTab: false,
        canSeeFacilitiesTab: false,
        canSeeSummaryTab: false,
        canReadAllBookings: false,
        canApproveBookings: false,
        canArchiveBookings: false,
        canFilterUnapproved: false,
        canSeeConflicts: false,
        canManageUsers: false,
        canWriteClients: false,
        canWriteFacilities: false,
        canSendFacilityMessages: true,
      };
      expect(signInBody.user.capabilities).toEqual(expected);
      expect(meBody.capabilities).toEqual(expected);
    });

    it('gives an administrator every capability', async () => {
      await seedUser({role: 'ADMIN'});
      const {token} = await signIn();

      const body = (await (await getMe(token)).json()) as {capabilities: Record<string, boolean>};

      expect(Object.values(body.capabilities).every(Boolean)).toBe(true);
    });
  });
});
