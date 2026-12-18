import {Controller, Get, Header, UseGuards} from '@nestjs/common';
import {AuthGuard} from '@nestjs/passport';
import {MetricsRegistry} from './metrics.registry';
import {RolesGuard} from '../authorization/guards/roles.guard';
import {Roles} from '../authorization/decorators/roles.decorator';

/**
 * The metrics scrape (#261, `docs/operations.md`).
 *
 * Administrator-only, and deliberately not public: the body names every route, the traffic each
 * one gets and the shape of the failures, which is a map of the system for anyone probing it.
 * The readiness probe is public because it carries one bit; this carries the inventory.
 *
 * A scraper needs a credential of its own when one is introduced — that is a new task, and the
 * endpoint does not have to change for it: the payload holds no personal data, only route
 * patterns and counts.
 *
 * The `Content-Type` is the text format's own version string, which is what a Prometheus scrape
 * negotiates on. `no-store` because a cached scrape is a dashboard that lies.
 */
@Controller('metrics')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('ADMIN')
export class MetricsController {
  constructor(private readonly metrics: MetricsRegistry) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  scrape(): string {
    return this.metrics.render();
  }
}
