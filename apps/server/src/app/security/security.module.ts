import {Global, Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {RateLimitStore} from './rate-limit/rate-limit.store';
import {RateLimitGuard} from './rate-limit/rate-limit.guard';
import {HoneypotGuard} from './honeypot/honeypot.guard';
import {OutboundQuotaService} from './quota/outbound-quota.service';
import {SignInThrottle} from './rate-limit/sign-in-throttle.service';
import {CsrfGuard} from './csrf/csrf.guard';

/**
 * The abuse-protection primitives for the public endpoints (T057, FR-048–FR-050).
 *
 * `@Global` so the two guards can be attached to a route in any module — a guard listed in
 * `@UseGuards` is resolved from the *controller's* module context, so a bookings route needs
 * `RateLimitGuard` to be reachable from `BookingsModule` without every module re-importing
 * this one. The store is a single instance for the process (the counters only mean something
 * if every route shares them), which `@Global` plus a single provider gives for free.
 *
 * `ConfigService` is used by the guard and the quota service and is already global (registered
 * by `ConfigModule.forRoot({isGlobal: true})`), so it needs no import here.
 *
 * `CsrfGuard` is the one guard registered as an `APP_GUARD` rather than attached per route
 * (#254): the rule it enforces is "any state-changing request that carries the session cookie
 * needs the CSRF token", and a route-by-route list would be a list somebody forgets to extend.
 * The rate-limit and honeypot guards stay per route, because they belong to two specific public
 * endpoints and must not run on the authenticated reads.
 */
@Global()
@Module({
  providers: [
    RateLimitStore,
    RateLimitGuard,
    SignInThrottle,
    HoneypotGuard,
    OutboundQuotaService,
    {provide: APP_GUARD, useClass: CsrfGuard}
  ],
  exports: [RateLimitStore, RateLimitGuard, SignInThrottle, HoneypotGuard, OutboundQuotaService]
})
export class SecurityModule {}
