import {MetricsRegistry} from '../../metrics/metrics.registry';
import {IMailMessage, IMailTransport} from './mail-transport';

/**
 * Records every send as a counter and a latency observation (#261).
 *
 * A decorator rather than a change to each transport: ACS, the generic HTTP relay and the
 * unconfigured one all go through this seam, so a transport added later is measured without
 * being touched. The send is rethrown unchanged — a measurement must not alter what the
 * notification service sees, and it is that service which maps a failure to a `502` (FR-036).
 *
 * The provider's failure is counted separately from its latency: "the provider is rejecting" and
 * "the provider is slow" are different incidents with different first moves, and a single
 * histogram cannot tell them apart.
 */
export class MeasuredMailTransport implements IMailTransport {
  constructor(
    private readonly inner: IMailTransport,
    private readonly metrics: MetricsRegistry
  ) {}

  async send(message: IMailMessage): Promise<void> {
    const startedAt = process.hrtime.bigint();

    try {
      await this.inner.send(message);
      this.metrics.counter('mail_send_total', {outcome: 'sent'});
    } catch (error) {
      this.metrics.counter('mail_send_total', {outcome: 'failed'});
      throw error;
    } finally {
      // The duration is recorded on both paths, so a failing send that takes the full 10 s
      // timeout shows up as the latency spike it is.
      this.metrics.observe(
        'mail_send_duration_seconds',
        Number(process.hrtime.bigint() - startedAt) / 1e9
      );
    }
  }
}
