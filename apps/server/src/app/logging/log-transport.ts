import {Logger} from '@nestjs/common';

/**
 * One structured record, already redacted (#261, AC 4).
 *
 * A transport never sees the raw field values: `StructuredLogger` builds the record once, applies
 * `redact` once, and hands the same object to every transport. That ordering is the whole point —
 * a second logging implementation for the sink would be a second place that has to remember to
 * redact, and the one that forgets is the one that ships a password to a third party.
 */
export interface ILogRecord {
  timestamp: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  correlationId?: string;
  [field: string]: unknown;
}

/** A sink for structured records: stdout, a file, an HTTP collector, a vendor SDK. */
export interface ILogTransport {
  write(record: ILogRecord): void;
}

/** The DI token for the transport list. A list, so a deployment can add a sink without replacing one. */
export const LOG_TRANSPORTS = Symbol('LOG_TRANSPORTS');

/**
 * The default transport: one JSON object per line through Nest's `Logger`.
 *
 * Through Nest rather than `process.stdout` so the application's configured logger still decides
 * where a line goes, which is the behaviour every existing log consumer already relies on.
 */
export class ConsoleLogTransport implements ILogTransport {
  private readonly logger = new Logger('app');

  write(record: ILogRecord): void {
    this.logger[record.level](JSON.stringify(record));
  }
}
