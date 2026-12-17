import {API_SECURITY_HEADERS} from '../config/response-policy';
import {ReferenceDataService} from '../buildings/seed/reference-data.service';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The response policy over real HTTP (#252).
 *
 * `cors: true` answered `Access-Control-Allow-Origin: *`, so any site could read the API's
 * responses from a visitor's browser. The policy is now an allow-list, and it is applied by
 * `configureApp` — which this harness runs — so what is asserted here is the response the deployed
 * application produces, not a unit-level reconstruction of it.
 *
 * The allow-list is set *before* `createMongoTestContext`, because `ConfigModule.forRoot`
 * captures the environment when `AppModule` is first imported.
 */
describe('the response policy over HTTP', () => {
  let ctx: MongoTestContext;

  const ALLOWED = 'https://admin.example.com';
  const REFUSED = 'https://attacker.example.com';

  beforeAll(async () => {
    process.env.CORS_ORIGINS = ALLOWED;
    ctx = await createMongoTestContext();
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
    // `process.env` is process-wide and Jest reuses the worker.
    delete process.env.CORS_ORIGINS;
  });

  const get = (path: string, origin?: string) =>
    fetch(`${ctx.baseUrl}${path}`, {
      headers: origin === undefined ? {} : {origin},
    });

  const preflight = (path: string, origin: string, method = 'POST') =>
    fetch(`${ctx.baseUrl}${path}`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': method,
        'access-control-request-headers': 'content-type',
      },
    });

  it('answers the allow-listed origin and no other', async () => {
    expect((await get('/buildings', ALLOWED)).headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect((await get('/buildings', REFUSED)).headers.get('access-control-allow-origin')).toBeNull();
  });

  // A request with no `Origin` is same-origin (the UI's proxy), so there is nothing to negotiate.
  it('sends no CORS header to a same-origin request', async () => {
    expect((await get('/buildings')).headers.get('access-control-allow-origin')).toBeNull();
  });

  // The API authenticates with a bearer token, so a cross-origin caller has nothing to gain from
  // credentials — and allowing them would make the allow-list the only thing protecting a session.
  it('never allows credentials', async () => {
    expect((await get('/buildings', ALLOWED)).headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('answers a preflight from an allowed origin with the permitted methods', async () => {
    const response = await preflight('/bookings', ALLOWED);

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('answers a preflight from a refused origin without an allow header', async () => {
    const response = await preflight('/bookings', REFUSED);

    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  // Set on every response, including the error path: the headers are applied by middleware that
  // runs before the route, so a `401` and a `404` carry them too.
  it('sets the API security headers on a success, a refusal and a missing route', async () => {
    const responses = [
      await get('/buildings'),
      await fetch(`${ctx.baseUrl}/users`),
      await get('/no-such-route'),
    ];

    expect(responses.map((response) => response.status)).toEqual([200, 401, 404]);

    for (const response of responses) {
      for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
        expect(response.headers.get(name)).toBe(value);
      }
    }
  });

  // The preflight is answered by the CORS middleware rather than by a handler, so the header
  // middleware has to be registered before it or the policy would be missing from the one response
  // a browser inspects before it sends the real request.
  it('sets the API security headers on a preflight response too', async () => {
    const response = await preflight('/bookings', ALLOWED);

    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });
});

/**
 * The API compresses its JSON (#256).
 *
 * nginx compresses the document it serves, but the API is also reachable without that proxy — and
 * a middleware registered only in `main.ts` would be absent here, which is why this runs through
 * `configureApp` like every other request-handling rule.
 */
describe('API compression over HTTP', () => {
  let ctx: MongoTestContext;

  beforeAll(async () => {
    ctx = await createMongoTestContext();
    // The seed is what gives the response a body worth compressing: an empty collection answers
    // `[]`, two bytes, which the middleware leaves alone and which would make a broken install
    // look like a passing test.
    await ctx.app.get(ReferenceDataService).seedFacilities();
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  const get = (encoding?: string) =>
    fetch(`${ctx.baseUrl}/buildings`, {
      headers: encoding === undefined ? {} : {'accept-encoding': encoding},
    });

  it('gzips a JSON body for a caller that accepts it', async () => {
    const response = await get('gzip');

    // The seeded facility list is well past the 1 kB threshold, so a body that arrives uncompressed
    // means the middleware is not installed rather than that the response was too small to bother.
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('vary')).toContain('Accept-Encoding');
  });

  it('sends an uncompressed body to a caller that does not accept one', async () => {
    const response = await get('identity');

    expect(response.headers.get('content-encoding')).toBeNull();
  });

  it('does not compress a body below the threshold', async () => {
    // A tiny response is left alone: the gzip header costs more than it saves.
    const response = await fetch(`${ctx.baseUrl}/`, {headers: {'accept-encoding': 'gzip'}});

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBeNull();
  });
});
