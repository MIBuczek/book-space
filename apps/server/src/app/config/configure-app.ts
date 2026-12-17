import {INestApplication, ValidationPipe} from '@nestjs/common';
import compression from 'compression';
import {HttpAdapterHost} from '@nestjs/core';
import {NextFunction, Request, Response} from 'express';
import {ErrorExceptionFilter} from './error-exception.filter';
import {resolveTrustProxy} from './trust-proxy';
import {VALIDATION_PIPE_OPTIONS} from './validation-options';
import {API_SECURITY_HEADERS, corsPolicy, resolveCorsOrigins} from './response-policy';

/** The one Express setting this function touches, typed rather than reached through `any`. */
interface IExpressSettings {
  set(setting: string, value: unknown): void;
}

/**
 * Applies the request-handling behaviour that must be identical in every
 * environment: strict validation of request payloads and a single error shape.
 *
 * This lives outside `main.ts` on purpose. Integration tests boot the real
 * `AppModule` through `createMongoTestContext`, which does not run `main.ts`; if
 * the pipe and filter were registered only in `main.ts`, every test would
 * exercise an application configured differently from the one that serves
 * traffic, and a regression that dropped them from `main.ts` would still pass.
 * Both entry points call this function instead. The proxy setting below is here
 * for the same reason: a rate-limit test is only meaningful against the address
 * resolution the deployed app uses.
 */
export function configureApp(app: INestApplication): void {
  // Which peer may report the client address (#250). Without this, `request.ip` is the socket
  // peer — the UI's nginx in every topology this project ships — so the public rate limit keys
  // the whole world into one bucket. See `trust-proxy.ts` for why the default is a range list
  // rather than a hop count.
  const express = app.getHttpAdapter().getInstance() as IExpressSettings;
  express.set('trust proxy', resolveTrustProxy(process.env.TRUST_PROXY));

  // Compression is registered first so every response below it — including one written by the
  // error filter — is compressed. nginx compresses the document it serves, but the API is also
  // reachable without that proxy, and its JSON is the bulk of what crosses the wire (#256).
  app.use(compression());

  // Registered before the CORS middleware so a preflight response carries them too: the `cors`
  // package answers `OPTIONS` itself and never reaches a middleware registered after it.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      response.setHeader(name, value);
    }
    next();
  });

  // Cross-origin callers are opt-in (#252). The shipped topologies proxy `/api` from the UI, so
  // every request is same-origin and this does nothing; a deployment that serves the UI
  // elsewhere names its origin in `CORS_ORIGINS`.
  const cors = corsPolicy(resolveCorsOrigins(process.env.CORS_ORIGINS));
  if (cors !== null) {
    app.enableCors(cors);
  }

  app.useGlobalPipes(
    new ValidationPipe(VALIDATION_PIPE_OPTIONS),
  );

  // The filter needs the HTTP adapter to write a response for errors raised
  // outside the normal request pipeline. Reading it from the app rather than
  // importing a concrete adapter keeps this working under the test harness,
  // which uses the same Express adapter but a different server instance.
  const {httpAdapter} = app.get(HttpAdapterHost);
  app.useGlobalFilters(new ErrorExceptionFilter(httpAdapter));
}
