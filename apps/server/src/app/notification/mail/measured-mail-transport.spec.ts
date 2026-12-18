import {MetricsRegistry} from '../../metrics/metrics.registry';
import {MeasuredMailTransport} from './measured-mail-transport';
import {IMailMessage, IMailTransport} from './mail-transport';

const MESSAGE: IMailMessage = {to: 'jan@example.com', subject: 'Temat', text: 'Treść'};

describe('MeasuredMailTransport', () => {
  let registry: MetricsRegistry;

  beforeEach(() => {
    registry = new MetricsRegistry();
  });

  const wrap = (inner: IMailTransport) => new MeasuredMailTransport(inner, registry);

  it('passes the message through and counts a delivered send', async () => {
    const sent: IMailMessage[] = [];

    await wrap({send: async (message) => void sent.push(message)}).send(MESSAGE);

    expect(sent).toEqual([MESSAGE]);
    expect(registry.render()).toContain('mail_send_total{outcome="sent"} 1');
    expect(registry.render()).toContain('mail_send_duration_seconds_count 1');
  });

  it('counts a failed send and rethrows the original error', async () => {
    const failure = new Error('provider said no');

    await expect(wrap({send: async () => Promise.reject(failure)}).send(MESSAGE)).rejects.toBe(
      failure
    );

    expect(registry.render()).toContain('mail_send_total{outcome="failed"} 1');
    // The latency is recorded for the failure too, or a hanging provider would look fast.
    expect(registry.render()).toContain('mail_send_duration_seconds_count 1');
  });
});
