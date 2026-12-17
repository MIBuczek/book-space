/**
 * This is not a production server yet!
 * This is only a minimal backend to get started.
 */

import {Logger} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import cookieParser from 'cookie-parser';
import {AppModule} from './app/app.module';
import {configureApp} from './app/config/configure-app';

async function bootstrap() {
  // No `cors` option here: the allow-list is part of `configureApp`, so the policy the tests
  // exercise is the policy that serves traffic (#252).
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  // Validation and error mapping live in one place so the test harness applies
  // exactly the same behaviour as this entry point.
  configureApp(app);
  const port = process.env.PORT || 3000;
  await app.listen(port);
  Logger.log(`🚀 Application is running on: http://localhost:${port}/${globalPrefix}`);
}

bootstrap();
