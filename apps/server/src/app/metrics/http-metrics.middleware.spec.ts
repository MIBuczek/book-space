import {EventEmitter} from 'node:events';
import {NextFunction, Request, Response} from 'express';
import {HttpMetricsMiddleware} from './http-metrics.middleware';
import {MetricsRegistry} from './metrics.registry';

/**
 * Asserted against a real registry and the rendered exposition, not a spy: the contract is the
 * text a scraper parses, and a spy on `counter()` would pass while the labels were wrong.
 *
 * The response is an `EventEmitter` because the record is written from the `finish` handler —
 * which is the point of using middleware: a request a guard refuses still finishes, and its
 * status is the one the caller received.
 */
describe('HttpMetricsMiddleware', () => {
  let registry: MetricsRegistry;
  let middleware: HttpMetricsMiddleware;

  const run = (request: Partial<Request>, statusCode: number, finish = true): void => {
    const response = new EventEmitter() as unknown as Response;
    (response as unknown as {statusCode: number}).statusCode = statusCode;

    middleware.use(request as Request, response, (() => undefined) as NextFunction);
    if (finish) {
      response.emit('finish');
    }
  };

  beforeEach(() => {
    registry = new MetricsRegistry();
    middleware = new HttpMetricsMiddleware(registry);
  });

  it('calls next without waiting for the response', () => {
    const next = jest.fn();

    middleware.use(
      {method: 'GET'} as Request,
      new EventEmitter() as unknown as Response,
      next as unknown as NextFunction
    );

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('records the route pattern and the status the response finished with', () => {
    run({method: 'GET', route: {path: '/api/bookings/:id'}, url: '/api/bookings/64f0aa'}, 200);

    const body = registry.render();
    expect(body).toContain(
      'http_requests_total{method="GET",route="/api/bookings/:id",status="200"} 1'
    );
    // The id must not become a label, or every record would be its own series.
    expect(body).not.toContain('64f0aa');
    expect(body).toContain(
      'http_request_duration_seconds_count{method="GET",route="/api/bookings/:id"} 1'
    );
  });

  it('records a status a guard produced, which is why this is not an interceptor', () => {
    // A refused request never reaches an interceptor; it does reach `finish`.
    run({method: 'POST', route: {path: '/api/bookings'}}, 429);

    expect(registry.render()).toContain(
      'http_requests_total{method="POST",route="/api/bookings",status="429"} 1'
    );
  });

  it('labels a request that matched no route as unmatched rather than by its URL', () => {
    run({method: 'GET', url: '/api/nope?q=secret'}, 404);

    const body = registry.render();
    expect(body).toContain('route="unmatched",status="404"');
    expect(body).not.toContain('secret');
  });

  it('records nothing for a response that never finished', () => {
    run({method: 'GET', route: {path: '/api/bookings'}}, 200, false);

    expect(registry.render()).toBe('');
  });
});
