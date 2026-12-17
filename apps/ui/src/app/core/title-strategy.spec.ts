import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, Routes, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { DEFAULT_TENANT_NAME, ITenant } from '@models/tenant.model';
import { provideTestI18n } from '../../testing/i18n-testing';
import { provideTestTenant, testTenant } from '../../testing/tenant-testing';
import { I18nTitleStrategy } from './title-strategy';
import { appConfig } from '../app.config';

@Component({ selector: 'book-space-title-host', template: '<router-outlet />', imports: [] })
class HostComponent {}

@Component({ selector: 'book-space-title-page', template: 'page' })
class PageComponent {}

/**
 * The real router is driven rather than a hand-built `RouterStateSnapshot`: `buildTitle` walks
 * `children` and reads the title out of `data` under a private symbol, so a fake snapshot would
 * have to reproduce an internal representation — and would then pass whatever the strategy did
 * with it. Navigating is the shape the application actually takes.
 */
const ROUTES: Routes = [
  { path: 'titled', title: 'calendar.title', component: PageComponent },
  // An admin tab declares its key as `data.title`, which is where `ADMIN_TABS` keeps its label.
  { path: 'tabbed', data: { title: 'admin.tabs.calendar' }, component: PageComponent },
  { path: 'untitled', component: PageComponent },
  // A `data.title` that is not a string is not a key; the route falls back like an untitled one.
  { path: 'odd-title', data: { title: 42 }, component: PageComponent },
];

const setup = async (tenant: ITenant | null = testTenant()) => {
  TestBed.configureTestingModule({
    providers: [
      provideTestI18n('pl'),
      provideRouter(ROUTES),
      // The same override `app.config.ts` applies; the assertion below proves that file carries it.
      { provide: TitleStrategy, useClass: I18nTitleStrategy },
      ...provideTestTenant(tenant),
    ],
  });

  const fixture = TestBed.createComponent(HostComponent);
  await fixture.whenStable();

  return {
    title: TestBed.inject(Title),
    translate: TestBed.inject(TranslateService),
    navigate: async (path: string) => {
      await TestBed.inject(Router).navigateByUrl(path);
      TestBed.tick();
    },
  };
};

describe('I18nTitleStrategy', () => {
  it('is the strategy the application configures', async () => {
    // The router's own default writes the raw key into the tab (`calendar.title`), so the override
    // is what makes the title translated at all — and a spec that provided it only here would keep
    // passing if `app.config.ts` dropped it.
    expect(appConfig.providers).toContainEqual({
      provide: TitleStrategy,
      useClass: I18nTitleStrategy,
    });

    await setup();

    expect(TestBed.inject(TitleStrategy)).toBeInstanceOf(I18nTitleStrategy);
  });

  it('translates the route key and appends the tenant name', async () => {
    const { title, navigate } = await setup();

    await navigate('/titled');

    expect(title.getTitle()).toBe('Kalendarz rezerwacji obiektów · Example Sports');
  });

  // A strategy that read only `route.title` would leave every admin tab showing the parent's name.
  it('reads a data.title, which is how an admin tab declares its key', async () => {
    const { title, navigate } = await setup();

    await navigate('/tabbed');

    expect(title.getTitle()).toBe('Kalendarz · Example Sports');
  });

  it('falls back to the tenant name alone for a route that declares no key', async () => {
    const { title, navigate } = await setup();

    await navigate('/untitled');

    expect(title.getTitle()).toBe('Example Sports');
  });

  it('ignores a data.title that is not a string', async () => {
    const { title, navigate } = await setup();

    await navigate('/odd-title');

    expect(title.getTitle()).toBe('Example Sports');
  });

  // Every navigation replaces the subscription, so the tab cannot keep the previous page's name.
  it('replaces the previous title on a later navigation', async () => {
    const { title, navigate } = await setup();

    await navigate('/titled');
    expect(title.getTitle()).toBe('Kalendarz rezerwacji obiektów · Example Sports');

    await navigate('/tabbed');
    expect(title.getTitle()).toBe('Kalendarz · Example Sports');
  });

  it('uses the product name when no tenant is configured', async () => {
    const { title, navigate } = await setup(null);

    await navigate('/untitled');

    expect(title.getTitle()).toBe(DEFAULT_TENANT_NAME);
  });

  // The language can change without a navigation, so the title cannot be written once per route:
  // it is derived from the catalogue in an effect, which is what this pins.
  it('follows a language switch without another navigation', async () => {
    const { title, translate, navigate } = await setup();

    await navigate('/titled');
    expect(title.getTitle()).toContain('Kalendarz');

    translate.use('en');
    TestBed.tick();

    expect(title.getTitle()).toBe('Facility booking calendar · Example Sports');
  });
});
