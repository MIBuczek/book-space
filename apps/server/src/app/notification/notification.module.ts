import {Module} from '@nestjs/common';
import {MongooseModule} from '@nestjs/mongoose';
import {ConfigService} from '@nestjs/config';
import {JwtStrategy} from '../strategy/jwt.strategy';
import {AuthorizationModule} from '../authorization/authorization.module';
import {BookingSchema} from '../bookings/schemas/booking.schema';
import {BuildingSchema} from '../buildings/schemas/building.schema';
import {StructuredLogger} from '../logging/structured-logger';
import {NotificationService} from './service/notification.service';
import {NotificationController} from './controller/notification.controller';
import {IMailTransport, MAIL_TRANSPORT} from './mail/mail-transport';
import {selectMailTransport} from './mail/mail-transport.factory';
import {MeasuredMailTransport} from './mail/measured-mail-transport';
import {MetricsRegistry} from '../metrics/metrics.registry';

/**
 * Chooses the mail transport at construction, from `selectMailTransport`'s rules: ACS Email
 * when `MAIL_PROVIDER=acs` (or only `MAIL_ACS_ENDPOINT` is set), the generic HTTP relay when
 * `MAIL_ENDPOINT` is set, and a transport that fails every send otherwise (issue #197). The
 * choice is made once here rather than inside the service, so the service depends only on the
 * `IMailTransport` interface and the tests can substitute a real local server by overriding
 * this provider.
 *
 * The settings come from the server environment (FR-035) and nothing here reaches the client
 * bundle (SC-007). ACS authenticates with the App Service managed identity, so the deployment
 * stores no provider secret at all.
 */
const mailTransportProvider = {
  provide: MAIL_TRANSPORT,
  useFactory: (
    configService: ConfigService,
    logger: StructuredLogger,
    metrics: MetricsRegistry
  ): IMailTransport =>
    new MeasuredMailTransport(
      selectMailTransport(
        {
          provider: configService.get<string>('MAIL_PROVIDER'),
          from: configService.get<string>('MAIL_FROM'),
          httpEndpoint: configService.get<string>('MAIL_ENDPOINT'),
          httpApiKey: configService.get<string>('MAIL_API_KEY'),
          acsEndpoint: configService.get<string>('MAIL_ACS_ENDPOINT'),
          acsToken: configService.get<string>('MAIL_ACS_TOKEN')
        },
        logger
      ),
      // Wraps whichever transport was selected, so ACS, the HTTP relay and the unconfigured one
      // are all measured through the one seam (#261).
      metrics
    ),
  inject: [ConfigService, StructuredLogger, MetricsRegistry]
};

@Module({
  imports: [
    AuthorizationModule,
    MongooseModule.forFeature([
      {name: 'Booking', schema: BookingSchema},
      {name: 'Building', schema: BuildingSchema}
    ])
  ],
  providers: [JwtStrategy, NotificationService, mailTransportProvider],
  // Exported for the booking create path, which mails the applicant their cancellation link
  // (issue #194). It is the one booking write that notifies on its own, because the token it
  // hands back is useless if the page carrying it is closed.
  exports: [NotificationService],
  controllers: [NotificationController]
})
export class NotificationModule {}
