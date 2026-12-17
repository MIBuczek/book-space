import { effect, inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { DEFAULT_TENANT_NAME } from '@models/tenant.model';
import { injectTranslate } from '@booking/i18n';
import { TenantStore } from './tenant.store';

/**
 * The document title, derived from the route and the active language (#256).
 *
 * `index.html` can only carry one static title, and a translated one cannot live there: the build
 * is shared by every language. The route declares a *key* (`title` on a public route, `data.title`
 * on an admin tab, which is where `ADMIN_TABS` already put its label key), and this strategy
 * resolves it through the catalogue and appends the tenant's name.
 *
 * The title is written from an `effect` rather than directly in `updateTitle` because the language
 * can change without a navigation. `instant` reads the translation service's signals, so the
 * effect re-runs when a catalogue loads or the language switches, and the tab follows the page
 * instead of keeping the language it was first rendered in.
 */
@Injectable({ providedIn: 'root' })
export class I18nTitleStrategy extends TitleStrategy {
  // `TitleStrategy` itself carries no `Title` in Angular 22 — the default strategy injects its own
  // — so this one does the same rather than assuming a protected member.
  private readonly title = inject(Title);
  private readonly t = injectTranslate();
  private readonly tenant = inject(TenantStore);
  private readonly key = signal<string | null>(null);

  constructor() {
    super();
    effect(() => this.title.setTitle(this.compose(this.key())));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key.set(this.buildTitle(snapshot) ?? this.dataTitle(snapshot.root));
  }

  /** The deepest `data.title` on the activated route, which is how an admin tab declares its key. */
  private dataTitle(root: ActivatedRouteSnapshot | null): string | null {
    for (let route = root; route !== null; route = route.firstChild) {
      const declared: unknown = route.data['title'];
      if (typeof declared === 'string') {
        return declared;
      }
    }
    return null;
  }

  private compose(key: string | null): string {
    const brand = this.tenant.tenant()?.name ?? DEFAULT_TENANT_NAME;
    const page = key === null ? '' : this.t(key);

    return page === '' ? brand : `${page} · ${brand}`;
  }
}
