import {Injectable} from '@nestjs/common';
import {InjectConnection} from '@nestjs/mongoose';
import {Connection} from 'mongoose';
import {StructuredLogger} from '../../logging/structured-logger';
import {DatabaseStatus} from '../models/health.model';

/**
 * How long a ping may take before the probe reports the database as down.
 *
 * A constant rather than a setting: the probe has to answer inside App Service's own health-check
 * timeout, and a deployment that raised this would only keep a dead database looking healthy for
 * longer. Two seconds is three orders of magnitude above a ping over the private endpoint.
 */
export const PING_TIMEOUT_MS = 2000;

/**
 * The database half of the health check (#259).
 *
 * The check is a real round trip, not `readyState` alone: a connection that the driver still
 * believes is open is exactly the state a dropped VNet route or a paused cluster leaves behind,
 * and that instance answers every real request with a `500`. `readyState` is read first only to
 * fail fast — a closed connection would otherwise spend the whole timeout failing to select a
 * server — and it is not trusted as evidence that the database is reachable.
 */
@Injectable()
export class HealthService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly logger: StructuredLogger
  ) {}

  async database(): Promise<DatabaseStatus> {
    const db = this.connection.db;
    // `db` is undefined until the driver has connected; the guard fails closed rather than
    // throwing, because a probe must answer even when the app is half-initialised.
    if (this.connection.readyState !== 1 || !db) {
      return 'down';
    }

    try {
      await withTimeout(db.admin().ping(), PING_TIMEOUT_MS);
      return 'up';
    } catch (error) {
      // The response carries no cause on purpose, so this log line is the operator's only account
      // of *why* the probe degraded — there is no alerting above the logs yet (#261).
      this.logger.warn('health.probe.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return 'down';
    }
  }
}

/**
 * Rejects when `operation` has not settled within `timeoutMs`.
 *
 * The driver's own per-operation `timeoutMS` cannot do this: it is deprecated and documented as
 * having no effect in MongoDB driver 7, so a ping to an unreachable server would wait for the
 * socket timeout instead — longer than the platform waits before it calls the instance unhealthy.
 */
async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`ping did not complete within ${timeoutMs} ms`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    // Without this the timer outlives a fast ping and holds the process open for two seconds
    // after every probe.
    clearTimeout(timer);
  }
}
