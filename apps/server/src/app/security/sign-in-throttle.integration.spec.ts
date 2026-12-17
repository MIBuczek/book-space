import {getModelToken} from '@nestjs/mongoose';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The sign-in throttle over real HTTP (#251).
 *
 * A password is guessable at machine speed, and sign-in is the one route where a correct guess
 * hands out a token — so it carries its own budget, separate from the public write one. These
 * cases are the ones only a real request can show: that the guard is attached to this route,
 * that the refusal is a `429` with a `retryAfterSeconds` hint, that both keys are counted, and
 * that a successful sign-in clears the caller's counters.
 *
 * The limit is set *before* `createMongoTestContext`, because `ConfigModule.forRoot` captures
 * the environment when `AppModule` is first imported.
 */
describe('sign-in throttling over HTTP', () => {
  let ctx: MongoTestContext;
  let userModel: {create: (doc: Record<string, unknown>) => Promise<unknown>};

  const PASSWORD = 'correct horse battery';
  const EMAIL = 'ada@example.com';
  const LIMIT = 3;

  beforeAll(async () => {
    process.env.SIGN_IN_RATE_LIMIT = String(LIMIT);
    process.env.SIGN_IN_RATE_LIMIT_WINDOW_MS = '900000';

    ctx = await createMongoTestContext();
    userModel = ctx.app.get(getModelToken('User'));
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();

    // `process.env` is process-wide and Jest reuses the worker, so a limit of three would leak
    // into every later spec file that signs in.
    delete process.env.SIGN_IN_RATE_LIMIT;
    delete process.env.SIGN_IN_RATE_LIMIT_WINDOW_MS;
  });

  beforeEach(async () => {
    await ctx.reset();
    // The schema's pre-save hook hashes the password, so the plaintext is what sign-in sends.
    await userModel.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: EMAIL,
      password: PASSWORD,
      role: 'OFFICE',
      city: 'siechnice',
      buildings: ['building-1'],
      active: true,
    });
  });

  const postSignIn = (body: unknown, forwardedFor?: string) =>
    fetch(`${ctx.baseUrl}/auth/sign-in`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(forwardedFor === undefined ? {} : {'x-forwarded-for': forwardedFor}),
      },
      body: JSON.stringify(body),
    });

  const wrongPassword = (email = EMAIL) => ({email, password: 'not the password'});

  it('refuses the attempt past the limit with 429, after answering 401 to the ones before', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await postSignIn(wrongPassword())).status).toBe(401);
    }

    expect((await postSignIn(wrongPassword())).status).toBe(429);
  });

  it('carries a retryAfterSeconds hint on the 429', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      await postSignIn(wrongPassword());
    }

    const response = await postSignIn(wrongPassword());
    expect(response.status).toBe(429);
    const body = (await response.json()) as {retryAfterSeconds?: number};
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
  });

  // The address key is what stops one machine trying every address it can think of: rotating
  // the e-mail must not buy extra attempts.
  it('counts the client address, so rotating the e-mail does not evade the limit', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await postSignIn(wrongPassword(`nobody${i}@example.com`))).status).toBe(401);
    }

    expect((await postSignIn(wrongPassword('nobody-again@example.com'))).status).toBe(429);
  });

  // The address key alone would let a distributed guesser walk around the limit, so the
  // submitted e-mail is counted too — the second half of FR-048, applied to this route.
  it('counts the submitted e-mail, so rotating the address does not evade the limit', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await postSignIn(wrongPassword(), `203.0.113.${i + 1}`)).status).toBe(401);
    }

    expect((await postSignIn(wrongPassword(), '203.0.113.99')).status).toBe(429);
  });

  // An unknown address must cost the same as a wrong password: if it were cheaper, the limiter
  // would hand back the enumeration oracle the sign-in response deliberately refuses to give.
  it('throttles an unknown address exactly as it throttles a wrong password', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      expect((await postSignIn(wrongPassword('ghost@example.com'))).status).toBe(401);
    }

    expect((await postSignIn(wrongPassword('ghost@example.com'))).status).toBe(429);
  });

  /**
   * The reset is the half that keeps the limiter from punishing the people it protects: two
   * typos, a successful sign-in, and the counter starts again. Without it the next two typos
   * would be attempts four and five — the second of them refused — for a user who has already
   * proved their password.
   */
  it('clears the counters on a successful sign-in', async () => {
    expect((await postSignIn(wrongPassword())).status).toBe(401);
    expect((await postSignIn(wrongPassword())).status).toBe(401);

    const success = await postSignIn({email: EMAIL, password: PASSWORD});
    expect(success.status).toBe(201);

    // Two more typos: attempts three and four of the window if the reset had not happened,
    // so the second of them would be a 429.
    expect((await postSignIn(wrongPassword())).status).toBe(401);
    expect((await postSignIn(wrongPassword())).status).toBe(401);
  });
});
