import { DestroyRef, inject, Injectable, Injector } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Observable, of, Subscription } from 'rxjs';
import { DEFAULT_TENANT_NAME, ITenant } from '@models/tenant.model';
import { TenantStore } from './tenant.store';

/**
 * The document title, derived from the route and the active language (#256).
 *
 * `index.html` can only carry one static title, and a translated one cannot live there: the build
 * is shared by every language. The route declares a *key* (`title` on a public route, `data.title`
 * on an admin tab, which is where `ADMIN_TABS` already put its label key), and this strategy
 * resolves it through the catalogue and appends the tenant's name.
 *
 * Three details are load-bearing, and each was found by watching the built bundle rather than the
 * unit tests:
 *
 * - The services are resolved through the injector on use, never in a field initializer. The
 *   router builds its `TitleStrategy` while the `HttpClient` that needs it is still under
 *   construction — an interceptor injects the `Router`, so `HttpClient → interceptor → Router →
 *   TitleStrategy` — and anything that reaches `HttpClient` from here (the tenant store, the
 *   translate service's loader) closes that loop. The cycle surfaces as `NG0200` inside the
 *   catalogue load, which the loader swallows, so the page renders raw keys and nothing says why.
 *   `Title` and `DestroyRef` are safe; they reach only the document.
 * - The key is resolved with `stream`, not `instant`. `instant` answers with the key itself while
 *   a catalogue is loading and never re-emits, so the tab would keep the key it was first given —
 *   and the first call happens before the language initializer has loaded anything.
 * - The page name is written from its own subscription, not from one that also waits for the
 *   tenant. The tenant arrives through a signal, and a zoneless app only flushes an effect on a
 *   change-detection pass — a navigation that changes no component state schedules none, so a
 *   combined subscription would leave the tab on the previous page's title. The tenant is applied
 *   when it arrives instead, and the title is re-rendered then.
 */
@Injectable({ providedIn: 'root' })
export class I18nTitleStrategy extends TitleStrategy {
  private readonly injector = inject(Injector);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);
  private page = '';
  private tenant: ITenant | null = null;
  private pageSubscription: Subscription | null = null;
  private tenantSubscription: Subscription | null = null;

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot) ?? this.dataTitle(snapshot.root);
    const page$ =
      key === null ? of('') : this.injector.get(TranslateService).stream(key);

    this.tenantSubscription ??= this.tenants().subscribe((tenant) => {
      this.tenant = tenant;
      this.render();
    });
    this.pageSubscription?.unsubscribe();
    this.pageSubscription = page$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((page) => {
        this.page = page;
        this.render();
      });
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

  private tenants(): Observable<ITenant | null> {
    return toObservable(this.injector.get(TenantStore).tenant, { injector: this.injector });
  }

  private render(): void {
    const brand = this.tenant?.name ?? DEFAULT_TENANT_NAME;

    this.title.setTitle(this.page === '' ? brand : `${this.page} · ${brand}`);
  }
}
