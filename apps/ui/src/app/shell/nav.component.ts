import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { BannerComponent } from './banner.component';
import { SidebarComponent } from './sidebar.component';

/**
 * The application's navigation frame: the top banner, the left sidebar and the page the caller
 * projects into it.
 *
 * The drawer state lives here because it is shared between two components — the banner's toggle
 * and the sidebar's `open` class — and neither should own the other. Navigation closes it: the
 * user has chosen a destination, so leaving the drawer over the new page would hide the content
 * they just asked for. `NavigationEnd` rather than `NavigationStart` so a cancelled navigation
 * (a guard that refuses) does not close it for no reason.
 *
 * The page is projected rather than routed inside this component so `AppComponent` keeps owning
 * the route outlet, and the navigation stays what it is today: a shell around the page, not a
 * route.
 */
@Component({
  selector: 'book-space-nav',
  imports: [BannerComponent, SidebarComponent],
  template: `
    <div class="bs-nav">
      <book-space-banner [drawerOpen]="drawerOpen()" (menuToggled)="toggleDrawer()" />
      <div class="bs-nav__body">
        <book-space-sidebar [open]="drawerOpen()" />
        <div class="bs-nav__page"><ng-content /></div>
      </div>
    </div>
  `,
  styles: [
    `
      .bs-nav {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
      }
      .bs-nav__body {
        display: flex;
        flex: 1;
        align-items: stretch;
      }
      .bs-nav__page {
        flex: 1;
        min-width: 0;
        min-height: calc(100vh - 8rem);
      }
      /* Wide (#219): a 1920px monitor should show a document, not a 1.9-metre table row. The
         cap is the third breakpoint, so the layout changes at the width the convention names. */
      @media (min-width: 1280px) {
        .bs-nav__page {
          max-width: 80rem;
          margin-inline: auto;
        }
      }
    `,
  ],
})
export class NavComponent {
  private readonly router = inject(Router);

  readonly drawerOpen = signal(false);

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(() => this.drawerOpen.set(false));
  }

  toggleDrawer(): void {
    this.drawerOpen.update((open) => !open);
  }
}
