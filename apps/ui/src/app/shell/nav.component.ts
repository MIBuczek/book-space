import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { DEFAULT_TENANT_NAME } from '@models/tenant.model';
import { AuthService } from '../core/auth.service';
import { SessionStore } from '../core/session.store';
import { TenantStore } from '../core/tenant.store';
import { ButtonComponent } from '../shared/ui';
import { LanguageSwitchComponent } from './language-switch.component';

/**
 * The top navigation, shared by the public and admin areas.
 *
 * The admin link is offered when the account has the `staff` capability — the API's answer,
 * not a role re-derived here — so a role change reaches the menu without a
 * redeploy. This is presentation, not enforcement: the server decides what a request may do
 * (constitution: server-side enforcement), so a hidden link is a courtesy, not a control.
 *
 * The labels are translation keys (FR-001), so the navigation re-renders on a language switch
 * without a rebuild. The language switch itself is hosted here, so it is reachable from every
 * page including the sign-in one.
 */
@Component({
  selector: 'book-space-nav',
  imports: [RouterLink, RouterLinkActive, ButtonComponent, TranslatePipe, LanguageSwitchComponent],
  template: `
    <nav class="bs-nav" [attr.aria-label]="'nav.ariaLabel' | translate">
      <a class="bs-nav__brand" routerLink="/">{{ 'nav.brand' | translate: { tenant: brand() } }}</a>
      <ul class="bs-nav__links">
        <li>
          <a
            routerLink="/"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: true }"
          >
            {{ 'nav.calendar' | translate }}
          </a>
        </li>
        <li>
          <a routerLink="/booking-request" routerLinkActive="active" ariaCurrentWhenActive="page">
            {{ 'nav.bookingRequest' | translate }}
          </a>
        </li>
        <li>
          <a routerLink="/contact" routerLinkActive="active" ariaCurrentWhenActive="page">
            {{ 'nav.contact' | translate }}
          </a>
        </li>
        @if (session.capabilities()?.staff) {
          <li>
            <a routerLink="/admin" routerLinkActive="active" ariaCurrentWhenActive="page">
              {{ 'nav.admin' | translate }}
            </a>
          </li>
        }
      </ul>
      <div class="bs-nav__session">
        <book-space-language-switch />
        @if (session.isAuthenticated()) {
          <span class="bs-nav__user">{{ session.user()?.email }}</span>
          <book-space-button variant="secondary" (pressed)="signOut()">
            {{ 'nav.signOut' | translate }}
          </book-space-button>
        } @else {
          <a routerLink="/sign-in">{{ 'nav.signIn' | translate }}</a>
        }
      </div>
    </nav>
  `,
  styles: [
    `
      .bs-nav {
        display: flex;
        align-items: center;
        gap: var(--bs-space-6);
        padding: var(--bs-space-4) var(--bs-space-6);
        border-bottom: 1px solid var(--bs-color-border);
      }
      .bs-nav__links {
        display: flex;
        gap: var(--bs-space-4);
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .bs-nav__links a.active {
        font-weight: var(--bs-font-weight-bold);
        color: var(--bs-color-primary);
      }
      .bs-nav__brand {
        font-weight: var(--bs-font-weight-bold);
      }
      .bs-nav__session {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: var(--bs-space-3);
      }
    `,
  ],
})
export class NavComponent {
  private readonly tenants = inject(TenantStore);

  /** The configured brand, or the product name until the tenant read resolves (FR-007). */
  readonly brand = computed(() => this.tenants.tenant()?.name ?? DEFAULT_TENANT_NAME);
  readonly session = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  signOut(): void {
    this.auth.signOut().subscribe(() => void this.router.navigate(['/']));
  }
}
