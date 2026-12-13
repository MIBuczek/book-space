import { Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { CookieNoticeStore } from '../../core/cookie-notice.store';
import { ButtonComponent } from '../../shared/ui';
import { TenantStore } from '../../core/tenant.store';

/**
 * The cookie notice (FR-039, FR-040, issue #44).
 *
 * A fixed panel that hides once acknowledged and stays hidden on reload. It is
 * rendered by the shell so it appears on every page, matching the legacy
 * `Cookies.tsx`, which was mounted once at the app root. The persistence lives in
 * `CookieNoticeStore`, which stores the acknowledgement as `'true'` rather than
 * the legacy `'false'`.
 *
 * The text is translated (FR-001). The "learn more" link points at the tenant's configured
 * privacy policy (FR-007), so it is the same URL the footer renders; an unset value hides the
 * link rather than rendering one with no destination (SC-005).
 */
@Component({
  selector: 'book-space-cookie-notice',
  imports: [TranslatePipe, ButtonComponent],
  template: `
    @if (!cookies.acknowledged()) {
      <aside class="bs-cookies" [attr.aria-label]="'cookieNotice.ariaLabel' | translate">
        <h2 class="bs-cookies__header">{{ 'cookieNotice.heading' | translate }}</h2>
        <p class="bs-cookies__text">
          {{ 'cookieNotice.text' | translate }}
          @if (privacyUrl(); as privacy) {
            <a [href]="privacy" target="_blank" rel="noopener">{{
              'cookieNotice.learnMore' | translate
            }}</a>
          }
        </p>
        <book-space-button variant="accent" (pressed)="cookies.acknowledge()">
          {{ 'cookieNotice.accept' | translate }}
        </book-space-button>
      </aside>
    }
  `,
  styles: [
    `
      .bs-cookies {
        position: fixed;
        right: 20px;
        bottom: 6%;
        z-index: 100;
        width: 260px;
        padding: 15px 20px;
        border-radius: var(--bs-radius-sm);
        background: var(--bs-color-surface);
        box-shadow: var(--bs-elevation-3);
      }
      .bs-cookies__header {
        margin: 5px 0 0;
        font-size: var(--bs-font-size-24);
        font-weight: var(--bs-font-weight-regular);
      }
      .bs-cookies__text {
        margin: 0;
        color: var(--bs-color-text-muted);
        font-size: var(--bs-font-size-14);
        line-height: 1.4;
      }
      .bs-cookies book-space-button {
        display: block;
        margin-top: var(--bs-space-3);
      }
    `,
  ],
})
export class CookieNoticeComponent {
  readonly cookies = inject(CookieNoticeStore);
  private readonly tenants = inject(TenantStore);

  readonly privacyUrl = computed(() => this.tenants.tenant()?.privacyUrl ?? null);
}
