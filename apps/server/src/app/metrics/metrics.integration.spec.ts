import {getModelToken} from '@nestjs/mongoose';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The metrics endpoint over real HTTP (#261): the role matrix, the exposition, and the two
 * counters the alerts read.
 *
 * Integration rather than a unit test of the controller, for the reason the rest of the role
 * matrix is: a unit test with the guard stubbed cannot show whether `@Roles('ADMIN')` is
 * *attached*. An office role is refused here as well as an employee, because office is the role
 * most likely to be admitted by a decorator widened to `('OFFICE', 'ADMIN')`.
 *
 * `PUBLIC_RATE_LIMIT` is lowered to 1 for this suite so the `429` the alert watches for is
 * produced rather than described. It is set in `beforeAll`, before the harness imports `AppModule`
 * — which captures the environment at import time — and removed in `afterAll`, because Jest reuses
 * a worker process across files and a leaked limit of 1 would make an unrelated suite answer
 * `429` partway through.
 */

describe('metrics endpoint', () => {
  let ctx: MongoTestContext;
  let userModel: {create: (doc: Record<string, unknown>) => Promise<unknown>};

  const PASSWORD = 'correct horse battery';

  beforeAll(async () => {
    process.env.PUBLIC_RATE_LIMIT = '1';
    ctx = await createMongoTestContext();
    userModel = ctx.app.get(getModelToken('User'));
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
    delete process.env.PUBLIC_RATE_LIMIT;
  });

  beforeEach(async () => {
    // Drops the database *and* the in-memory registry, so a case that asserts an exact count
    // does not inherit the previous case's requests.
    await ctx.reset();
  });

  const signIn = async (email: string, role: 'ADMIN' | 'OFFICE' | 'EMPLOYEE'): Promise<string> => {
    await userModel.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      password: PASSWORD,
      role,
      city: role === 'ADMIN' ? undefined : 'siechnice',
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

  const scrape = (token?: string) =>
    fetch(`${ctx.baseUrl}/metrics`, {
      headers: token ? {authorization: `Bearer ${token}`} : {},
    });

  it('refuses an unauthenticated scrape with 401, not 403', async () => {
    // The credential is checked before the role, which is the order the contract requires.
    expect((await scrape()).status).toBe(401);
  });

  it.each(['EMPLOYEE', 'OFFICE'] as const)('refuses the %s role with 403', async (role) => {
    const token = await signIn(`${role.toLowerCase()}-metrics@example.com`, role);

    expect((await scrape(token)).status).toBe(403);
  });

  it('answers an administrator with the text exposition', async () => {
    const token = await signIn('admin-metrics@example.com', 'ADMIN');

    const response = await scrape(token);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    // The sign-in that produced the token is counted, which is the cheapest proof that the
    // middleware is wired to the application's registry rather than to a per-request instance.
    // The scrape cannot count *itself*: a record is written when the response finishes, and the
    // body has already been rendered by then.
    expect(body).toContain('http_requests_total{method="POST",route="/api/auth/sign-in",status="201"}');
    expect(body).toContain('# TYPE http_request_duration_seconds histogram');
    expect(body).toContain('auth_sign_in_total{outcome="succeeded"} 1');
  });

  it('counts a 5xx with the status the caller received', async () => {
    const token = await signIn('admin-5xx@example.com', 'ADMIN');

    // A malformed id fails the cast inside the service, which maps it to an opaque 500.
    const failed = await fetch(`${ctx.baseUrl}/bookings/not-an-id`, {
      headers: {authorization: `Bearer ${token}`},
    });
    expect(failed.status).toBe(500);

    const body = await (await scrape(token)).text();
    expect(body).toContain('route="/api/bookings/:_id",status="500"} 1');
  });

  it('counts a 429 from the public write limit', async () => {
    const token = await signIn('admin-429@example.com', 'ADMIN');
    const post = () =>
      fetch(`${ctx.baseUrl}/notifications/message`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({}),
      });

    // `PUBLIC_RATE_LIMIT` is 1, so the second attempt is the one the limiter refuses.
    expect((await post()).status).not.toBe(429);
    expect((await post()).status).toBe(429);

    const body = await (await scrape(token)).text();
    expect(body).toContain('route="/api/notifications/message",status="429"} 1');
  });
});
