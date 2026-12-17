/** Whether the API can reach MongoDB right now. */
export type DatabaseStatus = 'up' | 'down';

/**
 * The body of `GET /api/health` (contracts/openapi.yaml).
 *
 * Two fields and no more: a probe reads the status code, and an operator reads `db` to tell "the
 * process is up but the database is not" from "nothing is listening". Nothing here can carry a
 * connection string or a driver message.
 */
export interface IHealth {
  status: 'ok' | 'degraded';
  db: DatabaseStatus;
}
