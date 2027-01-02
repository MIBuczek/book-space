import { Component, computed, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { SessionStore } from '../core/session.store';
import { visibleAdminTabs } from './navigation';

/**
 * The left navigation: the public links, plus the admin tabs for an account that may use them.
 *
 * The admin section is derived from `visibleAdminTabs(session.capabilities())` — the capabilities
 * the API resolved — so a tab the server withholds is absent here without the client re-deriving
 * a role. It is rendered as a labelled group rather than an "Administracja" link because each tab
 * is its own route; `/admin` only redirects to the calendar.
 *
 * The tabs appear in the sidebar *and* in the admin shell's tab bar. That is the Next Experience
 * shape: the sidebar says which section of the app you are in, the tab bar switches the panel
 * inside it. Both read `ADMIN_TABS`, so the two lists cannot disagree, and each sits in its own
 * `<nav>` landmark, which is what keeps `aria-current` meaningful in both.
 *
 * Below 960px the element is an off-canvas drawer and `open` is what slides it in; from 960px up
 * the stylesheet makes it static and `open` has no visual effect. The state itself lives in
 * `NavComponent`, which also closes it on navigation — a drawer left open over the page the user
 * just navigated to is the usual failure of this pattern.
 */
@Component({
  selector: 'book-space-sidebar',
  imports: [RouterLink, RouterLinkActive, TranslatePipe],
  template: `
    <nav
      id="bs-sidebar"
      class="bs-sidebar"
      [class.bs-sidebar--open]="open()"
      [attr.aria-label]="'nav.ariaLabel' | translate"
    >
      <ul class="bs-sidebar__list bs-sidebar__public">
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
      </ul>

      @if (tabs().length > 0) {
        <p class="bs-sidebar__section" id="bs-sidebar-admin">{{ 'nav.admin' | translate }}</p>
        <ul class="bs-sidebar__list bs-sidebar__admin" aria-labelledby="bs-sidebar-admin">
          @for (tab of tabs(); track tab.path) {
            <li>
              <a
                [routerLink]="['/admin', tab.path]"
                routerLinkActive="active"
                ariaCurrentWhenActive="page"
              >
                {{ tab.label | translate }}
              </a>
            </li>
          }
        </ul>
      }
    </nav>
  `,
  styles: [
    `
      .bs-sidebar {
        flex: 0 0 15rem;
        padding: var(--bs-space-4);
        background: var(--bs-color-surface);
        border-right: 1px solid var(--bs-color-border);
      }
      .bs-sidebar__list {
        list-style: none;
        margin: 0 0 var(--bs-space-4);
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }
      .bs-sidebar__list a {
        display: block;
        padding: 0.375rem 0.5rem;
        border-radius: var(--bs-radius-sm);
        color: var(--bs-color-text);
        text-decoration: none;
        /* The M3 state layer (003 #304): a hover tints the row without relabelling it, so a
           mouse user sees where a link begins and ends before the page moves. */
        transition: background-color var(--bs-motion-duration-fast) var(--bs-motion-easing-standard);
      }
      .bs-sidebar__list a:hover {
        background: var(--bs-color-surface-muted);
      }
      .bs-sidebar__list a.active {
        background: var(--bs-color-midnight);
        color: var(--bs-color-surface);
      }
      .bs-sidebar__section {
        margin: 0 0 0.25rem;
        padding: 0 0.5rem;
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--bs-color-text-muted);
      }
      @media (max-width: 959px) {
        .bs-sidebar {
          position: fixed;
          top: var(--bs-banner-height);
          bottom: 0;
          left: 0;
          z-index: 10;
          overflow-y: auto;
          transform: translateX(-100%);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
        }
        .bs-sidebar--open {
          transform: translateX(0);
        }
      }
    `,
  ],
})
export class SidebarComponent {
  private readonly session = inject(SessionStore);

  readonly open = input(false);
  readonly tabs = computed(() => visibleAdminTabs(this.session.capabilities()));
}
