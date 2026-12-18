import {Module} from '@nestjs/common';

import {AppController} from './app.controller';
import {AppService} from './app.service';

import {MongooseModule} from '@nestjs/mongoose';
import {ConfigModule} from '@nestjs/config';
import {NotificationModule} from './notification/notification.module';
import {BookingsModule} from './bookings/bookings.module';
import {UsersModule} from './users/users.module';
import {JwtModule} from '@nestjs/jwt';
import {ClientModule} from './clients/client.module';
import {BuildingModule} from './buildings/building.module';
import {ReportingModule} from './reporting/reporting.module';
import {PassportModule} from '@nestjs/passport';
import {AuthorizationModule} from './authorization/authorization.module';
import {validateEnv} from './config/env.validation';
import {LoggingModule} from './logging/logging.module';
import {MetricsModule} from './metrics/metrics.module';
import {SecurityModule} from './security/security.module';
import {TenantModule} from './tenant/tenant.module';
import {HealthModule} from './health/health.module';
import {JWT_AUDIENCE, JWT_ISSUER} from './strategy/jwt.constants';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: '.env',
      isGlobal: true,
      validate: validateEnv
    }),
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET,
      // `issuer`/`audience` are signed claims, so a token minted by another service sharing the
      // secret is refused rather than accepted (#254). `JwtStrategy` verifies both.
      signOptions: {expiresIn: '1d', issuer: JWT_ISSUER, audience: JWT_AUDIENCE}
    }),
    PassportModule.register({session: false}),
    // `validateEnv` throws when DB_URI is absent, and forRoot() runs before this
    // expression is evaluated, so the value is guaranteed by the time it is read.
    MongooseModule.forRoot(process.env.DB_URI!, {dbName: 'book_space'}),
    LoggingModule,
    MetricsModule,
    SecurityModule,
    AuthorizationModule,
    BookingsModule,
    NotificationModule,
    UsersModule,
    ClientModule,
    BuildingModule,
    ReportingModule,
    TenantModule,
    HealthModule
  ],
  controllers: [AppController],
  providers: [AppService]
})
export class AppModule {}
