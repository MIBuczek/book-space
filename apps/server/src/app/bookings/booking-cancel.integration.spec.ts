import {getModelToken} from '@nestjs/mongoose';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';
import {hashCancelToken} from './cancel/cancel-token';

/**
 * Self-cancellation over real HTTP (issue #194, spec.md §9 Q2).
 *
 * The unit specs cover the token maths and the service's decisions with stubs. What only a
 * real request shows is that the route is *reachable without a credential*, that the hash
 * never leaves the API, and that a wrong token is the same `404` as a missing booking — the
 * three claims the issue's acceptance criteria are written as.
 */
describe('public self-cancellation over HTTP', () => {
  let ctx: MongoTestContext;
  /**
   * The driver surface this spec drives, declared locally rather than as `Model<Booking>`:
   * the `select('+cancelTokenHash')` read and the raw count are shapes the hydrated-document
   * overloads describe differently, and the spec only needs these three.
   */
  let bookingModel: {
    findOne: (filter: Record<string, unknown>) => {
      select: (fields: string) => Promise<{cancelTokenHash?: string; bookedTimes: Array<{status: string}>} | null>;
    };
    countDocuments: () => Promise<number>;
    create: (doc: Record<string, unknown>) => Promise<{_id: unknown}>;
  };
  let userModel: {create: (doc: Record<string, unknown>) => Promise<{_id: unknown}>};

  const PASSWORD = 'correct horse battery';

  /** A token of the shape `newCancelToken` issues; the value is irrelevant to the API. */
  const TOKEN = 'A'.repeat(43);

  beforeAll(async () => {
    ctx = await createMongoTestContext();
    bookingModel = ctx.app.get(getModelToken('Booking'));
    userModel = ctx.app.get(getModelToken('User'));
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  /** A body that passes the global pipe's `BookingDto` validation for a public submission. */
  const bookingRequest = () => ({
    type: 'INDIVIDUAL',
    place: {place: 'hala', city: 'siechnice'},
    size: '1/1',
    nick: 'Rezerwacja Kowalscy',
    personName: 'Jan Kowalski',
    personCompany: '',
    personEmail: 'jan@example.com',
    personPhone: '500100200',
    month: 3,
    bookedTimes: [
      {
        day: '2026-03-04T10:00:00.000Z',
        startHours: '2026-03-04T10:00:00.000Z',
        endHours: '2026-03-04T11:00:00.000Z',
        status: 'INITIAL',
      },
    ],
    comments: '',
    paymentMethod: 'CASH',
    rodoAcknowledgement: true,
  });

  const createPublic = async (): Promise<{_id: string; cancelToken?: string}> => {
    const response = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(bookingRequest()),
    });
    expect(response.status).toBe(201);
    return (await response.json()) as {_id: string; cancelToken?: string};
  };

  const cancel = (id: string, body: Record<string, unknown> = {token: TOKEN}) =>
    fetch(`${ctx.baseUrl}/bookings/${id}/cancel`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(body),
    });

  const signInAdmin = async (): Promise<string> => {
    const email = 'admin@example.com';
    await userModel.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      password: PASSWORD,
      role: 'ADMIN',
      active: true,
    });
    const response = await fetch(`${ctx.baseUrl}/auth/sign-in`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({email, password: PASSWORD}),
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as {token: string}).token;
  };

  /** The booking as stored, including the field the API never selects. */
  const stored = async (id: string) => bookingModel.findOne({_id: id}).select('+cancelTokenHash');

  /** A booking seeded straight into the database, with a token the test knows. */
  const seed = async (overrides: Record<string, unknown> = {}) => {
    const created = await bookingModel.create({
      ...bookingRequest(),
      bookedTimes: [
        {
          day: new Date('2026-03-04T10:00:00Z'),
          startHours: new Date('2026-03-04T10:00:00Z'),
          endHours: new Date('2026-03-04T11:00:00Z'),
          status: 'INITIAL',
        },
      ],
      accepted: false,
      archive: false,
      cancelTokenHash: hashCancelToken(TOKEN),
      ...overrides,
    });
    return String(created._id);
  };

  it('issues a cancellation token on a public create and stores only its hash', async () => {
    const created = await createPublic();

    expect(created.cancelToken).toHaveLength(43);
    const record = await stored(created._id);
    expect(record?.cancelTokenHash).toBe(hashCancelToken(created.cancelToken ?? ''));
    // The hash is a hash: the token itself is not recoverable from what was stored.
    expect(record?.cancelTokenHash).not.toContain(created.cancelToken);
  });

  it('does not issue a token to a staff member creating a booking', async () => {
    const token = await signInAdmin();
    const response = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: {'content-type': 'application/json', authorization: `Bearer ${token}`},
      body: JSON.stringify(bookingRequest()),
    });

    expect(response.status).toBe(201);
    const record = (await response.json()) as {_id: string; cancelToken?: string};
    expect(record.cancelToken).toBeUndefined();
    expect((await stored(record._id))?.cancelTokenHash).toBeUndefined();
  });

  it('never returns the hash or the token on a read', async () => {
    const created = await createPublic();
    const token = await signInAdmin();

    const response = await fetch(`${ctx.baseUrl}/bookings/${created._id}`, {
      headers: {authorization: `Bearer ${token}`},
    });
    const text = await response.text();

    expect(response.status).toBe(200);
    // The raw text, not the parsed object: a field present but `undefined` still travels,
    // and `toHaveProperty` would not see it.
    expect(text).not.toContain('cancelTokenHash');
    expect(text).not.toContain('cancelToken');
    expect(text).not.toContain(hashCancelToken(created.cancelToken ?? ''));
  });

  it('cancels every slot and keeps the record', async () => {
    const created = await createPublic();

    const response = await cancel(created._id, {token: created.cancelToken});
    expect(response.status).toBe(200);

    const body = (await response.json()) as {bookedTimes: Array<{status: string}>; accepted: boolean; modifiedBy?: string};
    expect(body.bookedTimes.map((slot) => slot.status)).toEqual(['CANCELED']);
    // A status transition, not a delete: the booking is still there for staff and reporting.
    expect(await bookingModel.countDocuments()).toBe(1);
    expect(body.accepted).toBe(false);
    // The route carries no identity, so the stamp names the applicant rather than a blank.
    expect(body.modifiedBy).toBe('applicant');
  });

  it('refuses a wrong token with 404 and leaves the slots alone', async () => {
    const id = await seed();

    const response = await cancel(id, {token: 'B'.repeat(43)});
    expect(response.status).toBe(404);
    expect((await stored(id))?.bookedTimes.map((slot) => slot.status)).toEqual(['INITIAL']);
  });

  it('refuses another booking’s token with 404', async () => {
    const mine = await createPublic();
    const other = await createPublic();

    const response = await cancel(other._id, {token: mine.cancelToken});
    expect(response.status).toBe(404);
    expect((await stored(other._id))?.bookedTimes.map((slot) => slot.status)).toEqual(['INITIAL']);
  });

  it('answers the same 404 for an unknown id', async () => {
    const response = await cancel('507f1f77bcf86cd799439011', {token: TOKEN});

    expect(response.status).toBe(404);
  });

  it('refuses a malformed token at the boundary with 422', async () => {
    const id = await seed();

    expect((await cancel(id, {token: 'too-short'})).status).toBe(422);
    expect((await cancel(id, {})).status).toBe(422);
  });

  it('refuses an accepted booking with 409 and names the reason', async () => {
    const id = await seed({accepted: true});

    const response = await cancel(id);
    expect(response.status).toBe(409);
    expect(((await response.json()) as {reason?: string}).reason).toBe('accepted');
    expect((await stored(id))?.bookedTimes.map((slot) => slot.status)).toEqual(['INITIAL']);
  });

  it('refuses a booking with a settled slot with 409 and names the reason', async () => {
    const id = await seed({
      bookedTimes: [
        {
          day: new Date('2026-03-04T10:00:00Z'),
          startHours: new Date('2026-03-04T10:00:00Z'),
          endHours: new Date('2026-03-04T11:00:00Z'),
          status: 'DONE',
        },
      ],
    });

    const response = await cancel(id);
    expect(response.status).toBe(409);
    expect(((await response.json()) as {reason?: string}).reason).toBe('resolved');
    expect((await stored(id))?.bookedTimes.map((slot) => slot.status)).toEqual(['DONE']);
  });

  it('refuses a booking that carries no token, whatever the caller sends', async () => {
    const token = await signInAdmin();
    const created = await fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: {'content-type': 'application/json', authorization: `Bearer ${token}`},
      body: JSON.stringify(bookingRequest()),
    });
    const {_id} = (await created.json()) as {_id: string};

    expect((await cancel(_id, {token: TOKEN})).status).toBe(404);
  });

  it('is idempotent: a second cancel answers 200 and changes nothing further', async () => {
    const created = await createPublic();

    expect((await cancel(created._id, {token: created.cancelToken})).status).toBe(200);
    const second = await cancel(created._id, {token: created.cancelToken});

    expect(second.status).toBe(200);
    expect(((await second.json()) as {bookedTimes: Array<{status: string}>}).bookedTimes.map((s) => s.status)).toEqual([
      'CANCELED',
    ]);
  });
});
