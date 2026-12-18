import {Connection} from 'mongoose';
import {StructuredLogger} from '../../logging/structured-logger';
import {MetricsRegistry} from '../../metrics/metrics.registry';
import {HealthService, PING_TIMEOUT_MS} from './health.service';

/**
 * The arms a real `mongod` cannot be made to take on demand: a connection that is still open to
 * the driver while the server is unreachable, and a ping that never answers. The integration spec
 * proves the two states a test can produce (`200` and `503` over HTTP); this one proves the
 * timeout, which is what keeps a hung database from hanging the probe.
 */
const stubLogger = () => ({log: jest.fn(), warn: jest.fn(), error: jest.fn()});

const serviceWith = (connection: {readyState: number; db?: unknown}, logger = stubLogger()) => {
  const metrics = new MetricsRegistry();
  return {
    service: new HealthService(
      connection as unknown as Connection,
      logger as unknown as StructuredLogger,
      metrics
    ),
    logger,
    metrics,
  };
};

const connectedTo = (ping: jest.Mock, logger?: ReturnType<typeof stubLogger>) =>
  serviceWith({readyState: 1, db: {admin: () => ({ping})}}, logger);

describe('HealthService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('answers up when a ping succeeds, and records the dependency', async () => {
    const ping = jest.fn().mockResolvedValue({ok: 1});
    const {service, logger, metrics} = connectedTo(ping);

    await expect(service.database()).resolves.toBe('up');
    expect(ping).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
    // The probe is the sampler: one gauge sample and one latency observation per poll (#261).
    expect(metrics.render()).toContain('db_up 1');
    expect(metrics.render()).toContain('db_ping_duration_seconds_count 1');
  });

  // `readyState` alone is not evidence: it stays 1 while the driver cannot reach a server.
  it('answers down and logs why when the ping rejects', async () => {
    const {service, logger} = connectedTo(jest.fn().mockRejectedValue(new Error('no primary')));

    await expect(service.database()).resolves.toBe('down');
    expect(logger.warn).toHaveBeenCalledWith('health.probe.failed', {error: 'no primary'});
  });

  it('records the failed round trip too, so the latency does not look healthy', async () => {
    const {service, metrics} = connectedTo(jest.fn().mockRejectedValue(new Error('no primary')));

    await expect(service.database()).resolves.toBe('down');

    expect(metrics.render()).toContain('db_up 0');
    expect(metrics.render()).toContain('db_ping_duration_seconds_count 1');
  });

  // A driver rejection is not always an `Error`; the log line must still carry something.
  it('logs a non-Error rejection', async () => {
    const {service, logger} = connectedTo(jest.fn().mockRejectedValue('boom'));

    await expect(service.database()).resolves.toBe('down');
    expect(logger.warn).toHaveBeenCalledWith('health.probe.failed', {error: 'boom'});
  });

  it('answers down without pinging a closed connection', async () => {
    const ping = jest.fn();
    const {service, logger, metrics} = serviceWith({readyState: 0, db: {admin: () => ({ping})}});

    await expect(service.database()).resolves.toBe('down');
    expect(ping).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
    // Down without a round trip: the gauge still reports it, and no latency is invented.
    expect(metrics.render()).toContain('db_up 0');
    expect(metrics.render()).not.toContain('db_ping_duration_seconds_count');
  });

  it('answers down when the connection has no database handle yet', async () => {
    const {service} = serviceWith({readyState: 1});

    await expect(service.database()).resolves.toBe('down');
  });

  it('answers down when the ping does not settle within the timeout', async () => {
    jest.useFakeTimers();
    const {service, logger} = connectedTo(jest.fn().mockReturnValue(new Promise(() => undefined)));

    const pending = service.database();
    await jest.advanceTimersByTimeAsync(PING_TIMEOUT_MS);

    await expect(pending).resolves.toBe('down');
    expect(logger.warn).toHaveBeenCalledWith('health.probe.failed', {
      error: `ping did not complete within ${PING_TIMEOUT_MS} ms`,
    });
  });

  // The timer must not outlive the ping, or every probe holds the process open for its length.
  it('clears the timeout once the ping settles', async () => {
    jest.useFakeTimers();

    await expect(
      connectedTo(jest.fn().mockResolvedValue({ok: 1})).service.database()
    ).resolves.toBe('up');

    expect(jest.getTimerCount()).toBe(0);
  });
});
