import {Injectable, NestMiddleware} from '@nestjs/common';
import {NextFunction, Request, Response} from 'express';
import {MetricsRegistry} from './metrics.registry';

/**
 * Counts every request and times it (#261).
 *
 * A **middleware**, not an interceptor, and that is the whole design. Nest runs guards *before*
 * interceptors, so a request a guard refuses — `401`, `403`, and the `429` from the rate limiter —
 * never reaches an interceptor and would be invisible. Those are precisely the statuses the
 * alerts are built on: a metrics endpoint that cannot see its own `429` cannot answer "is someone
 * hammering the public form".
 *
 * Middleware runs before the guards and the response reports its own final status, so the record
 * is taken from `res.statusCode` in the `finish` handler: one record per request, whatever path it
 * took through the stack, including the exception filter's.
 *
 * The label is the **route pattern** (`/api/bookings/:id`), read at `finish` — by then Express has
 * matched the route, and it is still undefined for a request that matched nothing, which is
 * labelled `unmatched`. The URL is never a label: it carries ids and query strings, so labelling
 * with it would create a series per record, and `?search=` is exactly the caller-supplied string
 * that would do it.
 */
@Injectable()
export class HttpMetricsMiddleware implements NestMiddleware {
  constructor(private readonly metrics: MetricsRegistry) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = process.hrtime.bigint();
    const {method} = request;

    response.on('finish', () => {
      const route = (request.route as {path?: string} | undefined)?.path ?? 'unmatched';
      const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9;

      this.metrics.counter('http_requests_total', {method, route, status: response.statusCode});
      this.metrics.observe('http_request_duration_seconds', seconds, {method, route});
    });

    next();
  }
}
