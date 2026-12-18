import {Global, MiddlewareConsumer, Module, NestModule} from '@nestjs/common';
import {MetricsRegistry} from './metrics.registry';
import {HttpMetricsMiddleware} from './http-metrics.middleware';
import {MetricsController} from './metrics.controller';

/**
 * Global so a service can record a domain counter (`auth_sign_in_total`, the mail send) without
 * every module importing this one — the same reason `LoggingModule` is global, and the same
 * reason a module added later is covered without opting in.
 *
 * The registry is exported rather than re-provided per module: a second instance would be a
 * second, emptier exposition.
 */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [MetricsRegistry, HttpMetricsMiddleware],
  exports: [MetricsRegistry],
})
export class MetricsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route, like the correlation-id middleware: a request counted only on the routes that
    // opted in would be a dashboard with holes. Applied here rather than as an interceptor so a
    // guard's `401`/`403`/`429` is counted too.
    consumer.apply(HttpMetricsMiddleware).forRoutes('*');
  }
}
