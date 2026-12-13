import {StructuredLogger} from '../../logging/structured-logger';
import {HttpMailTransport, UnconfiguredMailTransport} from './mail-transport';
import {AcsMailTransport} from './acs-mail-transport';
import {resolveProvider, selectMailTransport} from './mail-transport.factory';

/**
 * The factory decides which transport the whole notification path uses, so each branch is
 * asserted by class rather than by "it did not throw": a provider that silently falls back to
 * the unconfigured transport looks identical to a working one until a send fails.
 */
describe('selectMailTransport', () => {
  const logger = {
    log: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  } as unknown as StructuredLogger;

  const identity = {IDENTITY_ENDPOINT: 'http://identity/token', IDENTITY_HEADER: 'secret'};

  it('chooses the HTTP transport for MAIL_PROVIDER=http', () => {
    const transport = selectMailTransport(
      {provider: 'http', from: 'a@example.com', httpEndpoint: 'https://relay.example.com/send'},
      logger
    );
    expect(transport).toBeInstanceOf(HttpMailTransport);
  });

  it('chooses the ACS transport for MAIL_PROVIDER=acs', () => {
    const transport = selectMailTransport(
      {provider: 'acs', from: 'a@example.com', acsEndpoint: 'https://acs.example.com'},
      logger,
      identity
    );
    expect(transport).toBeInstanceOf(AcsMailTransport);
  });

  it('accepts the provider name in any case, as an operator will type it', () => {
    expect(resolveProvider({provider: ' ACS '})).toBe('acs');
  });

  it('infers ACS when only the ACS endpoint is set', () => {
    const transport = selectMailTransport(
      {from: 'a@example.com', acsEndpoint: 'https://acs.example.com'},
      logger,
      identity
    );
    expect(transport).toBeInstanceOf(AcsMailTransport);
  });

  it('infers HTTP when only the generic endpoint is set', () => {
    const transport = selectMailTransport(
      {from: 'a@example.com', httpEndpoint: 'https://relay.example.com/send'},
      logger
    );
    expect(transport).toBeInstanceOf(HttpMailTransport);
  });

  it('fails loudly when nothing is configured', () => {
    expect(selectMailTransport({}, logger)).toBeInstanceOf(UnconfiguredMailTransport);
  });

  it('fails loudly when a sender is configured but no provider is', () => {
    expect(selectMailTransport({from: 'a@example.com'}, logger)).toBeInstanceOf(
      UnconfiguredMailTransport
    );
    expect(resolveProvider({})).toBe('');
  });

  it('fails loudly for a provider name it does not implement', () => {
    expect(
      selectMailTransport(
        {provider: 'sendgrid', from: 'a@example.com', httpEndpoint: 'https://relay.example.com'},
        logger
      )
    ).toBeInstanceOf(UnconfiguredMailTransport);
  });

  // `env.validation.ts` refuses to boot either of these, so they are the defensive arms for a
  // caller that skips validation — the send still fails rather than the app sending nowhere.
  it('fails loudly when ACS is named without an endpoint', () => {
    expect(selectMailTransport({provider: 'acs', from: 'a@example.com'}, logger, identity)).toBeInstanceOf(
      UnconfiguredMailTransport
    );
  });

  it('fails loudly when HTTP is named without an endpoint', () => {
    expect(selectMailTransport({provider: 'http', from: 'a@example.com'}, logger)).toBeInstanceOf(
      UnconfiguredMailTransport
    );
  });

  it('does not need an identity when a token is supplied for the ACS transport', async () => {
    const transport = selectMailTransport(
      {
        provider: 'acs',
        from: 'a@example.com',
        acsEndpoint: 'https://acs.invalid',
        acsToken: 'local-token',
      },
      logger,
      {}
    );

    // With no identity endpoint the send would throw about `IDENTITY_ENDPOINT`; with a supplied
    // token it gets as far as the (unresolvable) request, which is the difference being asserted.
    await expect(
      transport.send({to: 'b@example.com', subject: 'S', text: 'T'})
    ).rejects.toThrow(/ACS Email request failed/);
  });
});
