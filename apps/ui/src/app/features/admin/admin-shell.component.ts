import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../core/auth.service';
import { SessionStore } from '../../core/session.store';
import { ButtonComponent, IconComponent } from '../../shared/ui';
import { visibleAdminTabs } from '../../shell/navigation';

/**
 * The admin area's frame: the role-derived tab navigation and the routed tab.
 *
 * The tabs come from `visibleAdminTabs(session.capabilities())` — the capabilities the API
 * resolved — so a hidden tab is hidden because the server said the account may not use it,
 * not because of a role check repeated here. The same capability guards each tab's route, so
 * the menu and the routes cannot disagree.
 *
 * A caller with no session never reaches this component: `authGuard` and
 * `capabilityGuard('staff')` on the parent route run first.
 */
@Component({
  selector: 'book-space-admin-shell',
  imports: [ButtonComponent, IconComponent, RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe],
  template: `
    <div class="bs-admin">
      <nav class="bs-admin__tabs" [attr.aria-label]="'admin.sectionsAria' | translate">
        <ul>
          @for (tab of tabs(); track tab.path) {
            <li>
              <a
                [routerLink]="tab.path"
                routerLinkActive="active"
                ariaCurrentWhenActive="page"
                [routerLinkActiveOptions]="{ exact: false }"
              >
                {{ tab.label | translate }}
              </a>
            </li>
          }
        </ul>
        <book-space-button variant="secondary" (pressed)="signOut()">
          <book-space-icon name="log-out" />
          {{ 'admin.signOut' | translate }}
        </book-space-button>
      </nav>
      <section class="bs-admin__content">
        <router-outlet />
      </section>
    </div>
  `,
  styles: [
    `
      .bs-admin {
        padding: var(--bs-space-6);
      }
      /*
        The bar owns the rule and each tab owns a 2px indicator. The list is pulled down by a
        pixel so the indicator sits *on* the rule instead of above it — otherwise an active tab
        reads as a 2px stripe floating over a 1px line, which is the detail that makes a tab bar
        look unfinished.
      */
      .bs-admin__tabs {
        display: flex;
        align-items: flex-end;
        gap: var(--bs-space-4);
        border-bottom: 1px solid var(--bs-color-border);
        margin-bottom: var(--bs-space-4);
      }
      .bs-admin__tabs ul {
        display: flex;
        gap: var(--bs-space-1);
        list-style: none;
        margin: 0 0 -1px;
        padding: 0;
        /* Six tabs do not fit 360px. They scroll sideways rather than wrapping (a wrapped
           underline bar reads as two bars) or pushing the page wide, which would give every
           screen a horizontal scrollbar because of the navigation. */
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: thin;
      }
      .bs-admin__tabs a {
        white-space: nowrap;
      }
      .bs-admin__tabs a {
        display: inline-block;
        padding: var(--bs-space-2) var(--bs-space-3);
        border-bottom: 2px solid transparent;
        border-radius: var(--bs-radius-sm) var(--bs-radius-sm) 0 0;
        color: var(--bs-color-text);
        font-weight: var(--bs-font-weight-medium);
        text-decoration: none;
        /* The M3 secondary-tab state layer (003 #304): the hover tints the tab and the active
           indicator stays an underline, so "which tab" never rests on the tint alone. */
        transition:
          background-color var(--bs-motion-duration-fast) var(--bs-motion-easing-standard),
          border-color var(--bs-motion-duration-fast) var(--bs-motion-easing-standard);
      }
      .bs-admin__tabs a:hover {
        background: var(--bs-color-surface-muted);
        border-bottom-color: var(--bs-color-gray-300);
      }
      .bs-admin__tabs a:focus-visible {
        outline: 2px solid var(--bs-color-focus);
        /* Inward: the tab list scrolls sideways (#219), so an outward ring is clipped by the
           scroll container at the first and last tab — a ring nobody can see on the tab the
           keyboard user is on (#220). */
        outline-offset: -2px;
      }
      .bs-admin__tabs a.active {
        border-bottom-color: var(--bs-color-primary);
        color: var(--bs-color-primary);
        font-weight: var(--bs-font-weight-semibold);
      }
      .bs-admin__tabs book-space-button {
        margin-left: auto;
        align-self: center;
        flex: none;
      }
      /* Phone (#219): the sign-out control drops to its own line and the gutter halves, so the
         content keeps the width the tabs are not using. */
      @media (max-width: 639px) {
        .bs-admin {
          padding: var(--bs-space-4);
        }
        .bs-admin__tabs {
          flex-wrap: wrap;
          row-gap: var(--bs-space-2);
        }
        .bs-admin__tabs book-space-button {
          margin-left: 0;
        }
      }
    `,
  ],
})
export class AdminShellComponent {
  private readonly session = inject(SessionStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly tabs = computed(() => visibleAdminTabs(this.session.capabilities()));

  /**
   * Signs out and leaves the admin area (US2 scenario 6).
   *
   * Navigating away is part of the action, not a nicety: `authGuard` is a `CanMatchFn`, so it
   * runs on navigation and not when the session changes. Clearing the session without moving
   * therefore leaves the administrator on the admin route with the tabs gone and the loaded
   * tab still rendered — a stranded state the top navigation's sign-out (which navigates to
   * `/`) does not have. Both controls now behave the same way.
   */
  signOut(): void {
    this.auth.signOut().subscribe(() => void this.router.navigate(['/']));
  }
}
