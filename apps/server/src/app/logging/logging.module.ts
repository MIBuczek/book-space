import {Global, MiddlewareConsumer, Module, NestModule} from '@nestjs/common';
import {APP_INTERCEPTOR} from '@nestjs/core';
import {StructuredLogger} from './structured-logger';
import {ConsoleLogTransport, LOG_TRANSPORTS} from './log-transport';
import {RequestLoggingInterceptor} from './request-logging.interceptor';
import {correlationIdMiddleware} from './correlation-id.middleware';

/**
 * Registered globally so every route is covered without each module opting in,
 * which is what makes "every request produces one log line" hold for a module
 * added later.
 */
@Global()
@Module({
  providers: [
    StructuredLogger,
    {provide: APP_INTERCEPTOR, useClass: RequestLoggingInterceptor},
    // The default sink. A deployment that wants a collector replaces this provider rather than
    // the logger, so the record and its redaction stay in one place (#261, AC 4).
    {provide: LOG_TRANSPORTS, useValue: [new ConsoleLogTransport()]},
  ],
  exports: [StructuredLogger, LOG_TRANSPORTS],
})
export class LoggingModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(correlationIdMiddleware).forRoutes('*');
  }
}
