import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The client address the rate limiter keys on, over real HTTP (#250, FR-048).
 *
 * `RateLimitGuard` counts per `request.ip`, and `request.ip` is only the client when Express is
 * told which peers may report it. Before #250 nothing set `trust proxy`, so in every topology
 * this project ships — browser → UI's nginx → API — the guard counted the nginx address and the
 * whole world shared one bucket: twelve booking requests per ten minutes, and twelve junk
 * requests to lock the public form for everyone.
 *
 * The unit specs cover the resolution (`resolveTrustProxy`) and the guard's counting. What only
 * a real request shows is that the setting reaches the running application through
 * `configureApp`, which is where both entry points — `main.ts` and the test harness — apply it.
 * A green unit run looks identical whether the setting is applied or merely computed.
 *
 * The limit is one request per window and is set *before* `createMongoTestContext`, because
 * `ConfigModule.forRoot` captures the environment when `AppModule` is first imported.
 */
describe('rate-limit keying behind a proxy', () => {
  let ctx: MongoTestContext;

  const RATE_LIMIT = 1;

  beforeAll(async () => {
    process.env.PUBLIC_RATE_LIMIT = String(RATE_LIMIT);
    process.env.PUBLIC_RATE_LIMIT_WINDOW_MS = '600000';

    ctx = await createMongoTestContext();
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();

    // `process.env` is process-wide and Jest reuses the worker, so a limit of one would leak
    // into every later spec file and turn its first request into a `429`.
    delete process.env.PUBLIC_RATE_LIMIT;
    delete process.env.PUBLIC_RATE_LIMIT_WINDOW_MS;
  });

  beforeEach(async () => {
    // `reset()` clears the rate-limit store as well as the database, so each case starts with
    // empty windows.
    await ctx.reset();
  });

  /** A valid public booking body; the size rule is skipped for a facility that does not exist. */
  const bookingBody = (email: string) => ({
    type: 'INDIVIDUAL',
    place: {place: 'hala', city: 'siechnice'},
    size: '1/1',
    nick: 'Rezerwacja Kowalscy',
    personName: 'Jan Kowalski',
    personEmail: email,
    personPhone: '500100200',
    month: 3,
    bookedTimes: [
      {
        day: '2026-03-04T00:00:00.000Z',
        startHours: '2026-03-04T08:00:00.000Z',
        endHours: '2026-03-04T10:00:00.000Z',
        status: 'INITIAL',
      },
    ],
    paymentMethod: 'CASH',
    rodoAcknowledgement: true,
  });

  const post = (email: string, forwardedFor?: string) =>
    fetch(`${ctx.baseUrl}/bookings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(forwardedFor === undefined ? {} : {'x-forwarded-for': forwardedFor}),
      },
      body: JSON.stringify(bookingBody(email)),
    });

  it('treats two forwarded client addresses as two callers', async () => {
    const first = await post('a@example.com', '203.0.113.10');
    const second = await post('b@example.com', '203.0.113.11');

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
  });

  it('treats a repeated forwarded address as the same caller', async () => {
    const first = await post('c@example.com', '203.0.113.12');
    const second = await post('d@example.com', '203.0.113.12');

    expect(first.status).toBe(201);
    expect(second.status).toBe(429);
  });

  // Without a forwarded header there is nothing to resolve, so the socket address is the key.
  // This is the direct-caller case, and it must keep working rather than collapse to "unknown".
  it('falls back to the socket address when no forwarded header is present', async () => {
    const first = await post('e@example.com');
    const second = await post('f@example.com');

    expect(first.status).toBe(201);
    expect(second.status).toBe(429);
  });

  // The submitted e-mail is the second key, and it is independent of the address: two callers
  // that rotate their address but reuse one contact address still share that allowance.
  it('keeps the submitted e-mail as a separate key', async () => {
    const first = await post('same@example.com', '203.0.113.20');
    const second = await post('same@example.com', '203.0.113.21');

    expect(first.status).toBe(201);
    expect(second.status).toBe(429);
  });
});
