import {getConnectionToken} from '@nestjs/mongoose';
import {Connection} from 'mongoose';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * Proves the probe over real HTTP (#259, contracts/openapi.yaml `/health`).
 *
 * The two things a unit test of the service cannot show: that the route answers **without a
 * credential** — a probe has none — and that the status code and body are the pair App Service's
 * `healthCheckPath` reads. The closed-connection case runs last: it shuts the shared connection
 * the harness opened, and nothing after it can query the database.
 */
describe('health over HTTP', () => {
  let ctx: MongoTestContext;

  beforeAll(async () => {
    ctx = await createMongoTestContext();
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  it('answers 200 with the database up, to an anonymous caller', async () => {
    const response = await fetch(`${ctx.baseUrl}/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({status: 'ok', db: 'up'});
  });

  // A body that carried the URI would publish the deployment's credentials to anything that can
  // reach the probe. Asserted on the raw text, because a field that is present but `undefined`
  // still travels and `toHaveProperty` would not see it.
  it('publishes nothing but the two fields', async () => {
    const body = await (await fetch(`${ctx.baseUrl}/health`)).text();

    expect(Object.keys(JSON.parse(body)).sort()).toEqual(['db', 'status']);
    expect(body).not.toContain('mongodb');
    expect(body).not.toContain(ctx.uri);
  });

  it('answers 503 degraded once the connection is closed', async () => {
    await ctx.app.get<Connection>(getConnectionToken()).close();

    const response = await fetch(`${ctx.baseUrl}/health`);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({status: 'degraded', db: 'down'});
  });
});
