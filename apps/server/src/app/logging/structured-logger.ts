import {Inject, Injectable, Optional} from '@nestjs/common';
import {currentCorrelationId} from './request-context';
import {redact} from './redact';
import {ConsoleLogTransport, ILogRecord, ILogTransport, LOG_TRANSPORTS} from './log-transport';

type TLogFields = Record<string, unknown>;

/**
 * Emits one JSON object per record on stdout, which is what a log collector
 * expects. Nest's default logger prints a colourised line intended for a
 * terminal, which cannot be queried by field.
 *
 * Context is attached in one place — the correlation id from the ambient
 * request, and the redaction of any sensitive field — so a call site only
 * names what happened.
 *
 * The record is built once and handed to every transport (#261, AC 4). Redaction
 * happens before the fan-out, so a sink added for error tracking or a collector
 * cannot receive a field the console record does not have. `transports` is
 * optional so a spec can construct the logger directly and so a module that
 * forgets the provider still logs, rather than losing every record.
 */
@Injectable()
export class StructuredLogger {
  private readonly transports: ILogTransport[];

  constructor(
    @Optional() @Inject(LOG_TRANSPORTS) transports: ILogTransport[] = [new ConsoleLogTransport()]
  ) {
    this.transports = transports.length > 0 ? transports : [new ConsoleLogTransport()];
  }

  private write(level: 'log' | 'warn' | 'error', message: string, fields: TLogFields = {}): void {
    const record: ILogRecord = {
      timestamp: new Date().toISOString(),
      level,
      message,
      correlationId: currentCorrelationId(),
      ...(redact(fields) as TLogFields),
    };

    for (const transport of this.transports) {
      transport.write(record);
    }
  }

  log(message: string, fields?: TLogFields): void {
    this.write('log', message, fields);
  }

  warn(message: string, fields?: TLogFields): void {
    this.write('warn', message, fields);
  }

  error(message: string, fields?: TLogFields): void {
    this.write('error', message, fields);
  }

  /**
   * A notification that could not be delivered. The provider response and the
   * booking it belonged to are both recorded, because a failure is only
   * actionable if the record says which send failed and what the provider
   * replied. The recipient address is deliberately left to `redact`.
   */
  notificationFailure(fields: {bookingId?: string; provider?: string; response?: string}): void {
    this.write('error', 'notification.failed', fields);
  }
}
