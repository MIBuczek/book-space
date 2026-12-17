import {Module} from '@nestjs/common';
import {HealthController} from './controller/health.controller';
import {HealthService} from './service/health.service';

/**
 * The readiness probe (#259). `MongooseModule.forRoot` in `AppModule` registers the connection
 * provider globally, so `@InjectConnection()` resolves here without importing it again.
 */
@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
