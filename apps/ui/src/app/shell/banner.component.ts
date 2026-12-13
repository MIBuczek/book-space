import { Component, computed, inject, input, output } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { DEFAULT_TENANT_NAME } from '@models/tenant.model';
import { AuthService } from '../core/auth.service';
import { SessionStore } from '../core/session.store';
import { TenantStore } from '../core/tenant.store';
import { ButtonComponent, IconComponent } from '../shared/ui';
import { LanguageSwitchComponent } from './language-switch.component';

/**
 * The top banner: the midnight bar carrying the brand, the drawer toggle and the session
 * controls (the language switch, the signed-in address and sign-out, or the sign-in link).
 *
 * The brand falls back to the product name until the tenant read resolves, so an unconfigured
 * deployment renders a name rather than an empty link (FR-007). The drawer toggle is always in
 * the DOM and `aria-expanded` is bound to the real state; the stylesheet hides it from 960px up,
 * where the sidebar is static and there is nothing to open.
 *
 * The banner holds no session logic of its own: `signOut` delegates to `AuthService`, which is
 * the one place a token is cleared.
 */
@Component({
  selector: 'book-space-banner',
  imports: [ButtonComponent, IconComponent, LanguageSwitchComponent, RouterLink, TranslatePipe],
  template: `
    <header class="bs-banner">
      <button
        type="button"
        class="bs-banner__menu"
        aria-controls="bs-sidebar"
        [attr.aria-expanded]="drawerOpen()"
        (click)="menuToggled.emit()"
      >
        {{ 'nav.menu' | translate }}
      </button>
      <a class="bs-banner__brand" routerLink="/">
        {{ 'nav.brand' | translate: { tenant: brand() } }}
      </a>
      <div class="bs-banner__session">
        <book-space-language-switch />
        @if (session.isAuthenticated()) {
          <span class="bs-banner__user">{{ session.user()?.email }}</span>
          <book-space-button variant="secondary" (pressed)="signOut()">
            <book-space-icon name="log-out" />
            {{ 'nav.signOut' | translate }}
          </book-space-button>
        } @else {
          <a class="bs-banner__sign-in" routerLink="/sign-in">{{ 'nav.signIn' | translate }}</a>
        }
      </div>
    </header>
  `,
  styles: [
    `
      .bs-banner {
        display: flex;
        align-items: center;
        gap: var(--bs-space-4);
        min-height: var(--bs-banner-height);
        padding: 0 var(--bs-space-6);
        background: var(--bs-color-midnight);
        color: var(--bs-color-surface);
      }
      .bs-banner__brand {
        color: var(--bs-color-surface);
        font-weight: 700;
        text-decoration: none;
        /* The brand is the one element that may give up width: a long tenant name truncates
           instead of pushing the session controls off a 360px screen. */
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .bs-banner__menu {
        font: inherit;
        color: var(--bs-color-surface);
        background: transparent;
        border: 1px solid var(--bs-color-surface);
        border-radius: var(--bs-radius-sm);
        padding: 0.25rem 0.5rem;
        cursor: pointer;
      }
      .bs-banner__session {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.75rem;
      }
      .bs-banner__sign-in {
        color: var(--bs-color-brand);
      }
      .bs-banner__user {
        font-size: 0.875rem;
      }
      @media (min-width: 960px) {
        .bs-banner__menu {
          display: none;
        }
      }
      /* Below the tablet breakpoint the signed-in address goes: it is decoration, and it is the
         widest thing in the row that nobody needs to act on. The language switch and the
         sign-out control stay (#219). */
      @media (max-width: 959px) {
        .bs-banner__user {
          display: none;
        }
      }
      /* Phone (#219): the brand is the third thing competing for 345px. Hidden rather than
         truncated — an ellipsis where the product name should be reads as a layout bug, and the
         drawer's "Kalendarz" link and the footer both lead home. */
      @media (max-width: 639px) {
        .bs-banner {
          gap: var(--bs-space-2);
          padding: 0 var(--bs-space-3);
        }
        .bs-banner__brand {
          display: none;
        }
      }
    `,
  ],
})
export class BannerComponent {
  private readonly tenants = inject(TenantStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly session = inject(SessionStore);
  readonly drawerOpen = input(false);
  readonly menuToggled = output<void>();

  /** The configured brand, or the product name until the tenant read resolves (FR-007). */
  readonly brand = computed(() => this.tenants.tenant()?.name ?? DEFAULT_TENANT_NAME);

  signOut(): void {
    this.auth.signOut().subscribe(() => void this.router.navigate(['/']));
  }
}
