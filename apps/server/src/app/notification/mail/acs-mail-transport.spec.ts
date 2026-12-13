import {createServer, IncomingMessage, Server, ServerResponse} from 'node:http';
import {AddressInfo} from 'node:net';
import {
  ACS_API_VERSION,
  ACS_RESOURCE,
  AcsMailTransport,
  managedIdentityToken,
  staticToken,
} from './acs-mail-transport';

/**
 * Both halves of the transport are asserted against a real local HTTP server rather than a
 * stubbed `fetch`: the request shape ACS expects and the identity handshake are exactly the
 * things a mock would agree with whatever the code did.
 */
interface IReceived {
  url?: string;
  authorization?: string;
  identityHeader?: string;
  body?: Record<string, unknown>;
}

describe('AcsMailTransport', () => {
  let server: Server;
  let endpoint: string;
  let received: IReceived[];
  let status = 202;

  beforeAll(async () => {
    received = [];
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        received.push({
          url: req.url,
          authorization: req.headers.authorization,
          identityHeader: req.headers['x-identity-header'] as string | undefined,
          body: raw ? JSON.parse(raw) : undefined,
        });
        res.writeHead(status, {'content-type': 'application/json'});
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const {port} = server.address() as AddressInfo;
    endpoint = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    received.length = 0;
    status = 202;
  });

  const transport = (
    overrides: Partial<{endpoint: string; sender: string; timeoutMs: number}> = {}
  ) =>
    new AcsMailTransport(
      {
        endpoint: overrides.endpoint ?? endpoint,
        sender: overrides.sender ?? 'rezerwacje@example.com',
      },
      staticToken('token-value'),
      fetch,
      overrides.timeoutMs
    );

  it('posts the ACS Email body with the sender, the recipients and the plain text', async () => {
    await transport().send({to: 'klient@example.com', subject: 'Temat', text: 'Treść'});

    expect(received).toHaveLength(1);
    expect(received[0].body).toEqual({
      senderAddress: 'rezerwacje@example.com',
      content: {subject: 'Temat', plainText: 'Treść'},
      recipients: {to: [{address: 'klient@example.com'}]},
    });
  });

  it('calls the send operation at the pinned API version', async () => {
    await transport().send({to: 'klient@example.com', subject: 'Temat', text: 'Treść'});
    expect(received[0].url).toBe(`/emails:send?api-version=${ACS_API_VERSION}`);
  });

  it('sends the token as a bearer credential', async () => {
    await transport().send({to: 'klient@example.com', subject: 'Temat', text: 'Treść'});
    expect(received[0].authorization).toBe('Bearer token-value');
  });

  it('does not double the slash when the endpoint carries a trailing one', async () => {
    await transport({endpoint: `${endpoint}/`}).send({to: 'a@example.com', subject: 'S', text: 'T'});
    expect(received[0].url).toBe(`/emails:send?api-version=${ACS_API_VERSION}`);
  });

  it('fails the send when ACS answers a non-2xx status', async () => {
    status = 401;
    await expect(
      transport().send({to: 'a@example.com', subject: 'S', text: 'T'})
    ).rejects.toThrow('ACS Email answered 401');
  });

  it('fails the send when the endpoint is unreachable', async () => {
    await expect(
      transport({endpoint: 'http://127.0.0.1:1'}).send({to: 'a@example.com', subject: 'S', text: 'T'})
    ).rejects.toThrow('ACS Email request failed');
  });

  it('aborts a send that exceeds the timeout', async () => {
    const silent = createServer(() => undefined);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const {port} = silent.address() as AddressInfo;

    await expect(
      transport({endpoint: `http://127.0.0.1:${port}`, timeoutMs: 50}).send({
        to: 'a@example.com',
        subject: 'S',
        text: 'T',
      })
    ).rejects.toThrow('ACS Email request failed');

    await new Promise<void>((resolve) => silent.close(() => resolve()));
  });

  it('fails the send when the token cannot be obtained, before posting anything', async () => {
    const failing = new AcsMailTransport({endpoint, sender: 'a@example.com'}, async () => {
      throw new Error('no identity');
    });

    await expect(failing.send({to: 'b@example.com', subject: 'S', text: 'T'})).rejects.toThrow(
      'no identity'
    );
    expect(received).toHaveLength(0);
  });

  // `fetch` only ever rejects with an Error in practice, but the arm exists so a rejection that
  // is not one still names its cause instead of throwing `[object Object]` into the log.
  it('names a non-Error rejection from the request', async () => {
    const transport = new AcsMailTransport(
      {endpoint, sender: 'a@example.com'},
      staticToken('token-value'),
      async () => {
        throw 'plain string';
      }
    );

    await expect(
      transport.send({to: 'b@example.com', subject: 'S', text: 'T'})
    ).rejects.toThrow('ACS Email request failed: plain string');
  });

  it('reports a non-Error rejection from the token provider without losing the cause', async () => {
    const failing = new AcsMailTransport({endpoint, sender: 'a@example.com'}, async () => {
      throw 'plain string';
    });

    await expect(failing.send({to: 'b@example.com', subject: 'S', text: 'T'})).rejects.toBe(
      'plain string'
    );
  });
});

describe('managedIdentityToken', () => {
  let server: Server;
  let endpoint: string;
  let requests: Array<{url?: string; header?: string}>;
  let status = 200;
  let body: Record<string, unknown> = {};

  beforeAll(async () => {
    requests = [];
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      req.resume();
      req.on('end', () => {
        requests.push({
          url: req.url,
          header: req.headers['x-identity-header'] as string | undefined,
        });
        res.writeHead(status, {'content-type': 'application/json'});
        res.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const {port} = server.address() as AddressInfo;
    endpoint = `http://127.0.0.1:${port}/msi/token`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    requests.length = 0;
    status = 200;
    body = {access_token: 'from-identity', expires_on: '2000000000'};
  });

  it('asks the identity endpoint for the ACS resource and returns the token', async () => {
    const token = managedIdentityToken({IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'});

    await expect(token()).resolves.toBe('from-identity');
    expect(requests[0].header).toBe('secret');
    expect(requests[0].url).toBe(
      `/msi/token?resource=${encodeURIComponent(ACS_RESOURCE)}&api-version=2019-08-01`
    );
  });

  it('reuses a cached token until shortly before it expires', async () => {
    let clock = 1_000_000;
    const token = managedIdentityToken(
      {IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'},
      fetch,
      () => clock
    );

    await token();
    clock += 60_000;
    await token();
    expect(requests).toHaveLength(1);
  });

  it('requests a new token once the cached one is close to expiry', async () => {
    // `expires_on` is epoch seconds, so 2_000_000_000 is in 2033 — the clock starts past the
    // refresh margin rather than the test waiting for the real expiry.
    let clock = 2_000_000_000_000 - 60_000;
    body = {access_token: 'first', expires_on: '2000000000'};
    const token = managedIdentityToken(
      {IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'},
      fetch,
      () => clock
    );

    await expect(token()).resolves.toBe('first');
    body = {access_token: 'second', expires_on: '2000000000'};
    clock += 30_000;
    await expect(token()).resolves.toBe('second');
    expect(requests).toHaveLength(2);
  });

  it('refreshes on every send when the response carries no expiry', async () => {
    body = {access_token: 'no-expiry'};
    const token = managedIdentityToken({IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'});

    await token();
    await token();
    expect(requests).toHaveLength(2);
  });

  it('fails loudly when the site has no identity', async () => {
    const token = managedIdentityToken({});
    await expect(token()).rejects.toThrow(/IDENTITY_ENDPOINT and IDENTITY_HEADER are unset/);
    expect(requests).toHaveLength(0);
  });

  it('fails loudly when the endpoint is present but its header is not', async () => {
    const token = managedIdentityToken({IDENTITY_ENDPOINT: endpoint});
    await expect(token()).rejects.toThrow(/IDENTITY_ENDPOINT and IDENTITY_HEADER are unset/);
  });

  it('fails when the identity endpoint answers a non-2xx status', async () => {
    status = 500;
    const token = managedIdentityToken({IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'});
    await expect(token()).rejects.toThrow('The managed identity token request answered 500');
  });

  it('fails when the identity response carries no token', async () => {
    body = {expires_on: '2000000000'};
    const token = managedIdentityToken({IDENTITY_ENDPOINT: endpoint, IDENTITY_HEADER: 'secret'});
    await expect(token()).rejects.toThrow(/no access_token/);
  });
});

describe('staticToken', () => {
  it('returns the token it was given', async () => {
    await expect(staticToken('fixed')()).resolves.toBe('fixed');
  });
});
