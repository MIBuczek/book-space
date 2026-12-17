import {Controller, Get, Header, HttpStatus, Res} from '@nestjs/common';
import {Response} from 'express';
import {IHealth} from '../models/health.model';
import {HealthService} from '../service/health.service';

/**
 * The readiness probe (#259, contracts/openapi.yaml `/health`).
 *
 * Unauthenticated on purpose: a probe has no credential, and the body carries nothing a caller
 * could not already infer from whether the API answers. It is the path App Service's
 * `healthCheckPath` polls (`infra/bicep/modules/app-service.bicep`), so a `503` takes the
 * instance out of rotation and blocks a slot swap.
 *
 * The response is written through `@Res()` rather than returned, because the two obvious
 * alternatives both lose the body or the status:
 *
 * - Throwing an `HttpException` with this body does not work: the global `ErrorExceptionFilter`
 *   replaces every 5xx body with `{statusCode, message, error}`, so `{status, db}` would never
 *   reach the probe.
 * - Setting the status on `@Res({passthrough: true})` does not work either: Nest writes the
 *   method's default status (200 for `GET`) after the handler returns, overwriting it.
 *
 * Writing the response directly is the one shape that produces `503 {status: 'degraded', db:
 * 'down'}` exactly. Do not "simplify" it back to a return value.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  // A cached probe result is a probe that cannot see the failure it exists to report.
  @Header('Cache-Control', 'no-store')
  async check(@Res() response: Response): Promise<void> {
    const db = await this.healthService.database();
    const healthy = db === 'up';
    const body: IHealth = healthy ? {status: 'ok', db} : {status: 'degraded', db};

    response.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json(body);
  }
}
