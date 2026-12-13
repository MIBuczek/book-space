import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { DEFAULT_TENANT_NAME } from '@models/tenant.model';
import { SessionStore } from '../core/session.store';
import { BannerComponent } from './banner.component';
import { adminUser } from '../../testing/fixtures';
import { provideTestI18n } from '../../testing/i18n-testing';
import { provideTestTenant } from '../../testing/tenant-testing';

describe('BannerComponent', () => {
  let httpMock: HttpTestingController;

  const configure = async (): Promise<void> => {
    await TestBed.configureTestingModule({
      imports: [BannerComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestI18n(),
        provideTestTenant(),
      ],
    }).compileComponents();
  };

  beforeEach(async () => {
    localStorage.clear();
    await configure();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  const render = () => {
    const fixture = TestBed.createComponent(BannerComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('offers sign-in to an anonymous visitor', () => {
    const element: HTMLElement = render().nativeElement;

    expect(element.textContent).toContain('Zaloguj');
    expect(element.querySelector('a[href="/sign-in"]')).not.toBeNull();
    expect(element.querySelector('.bs-banner__user')).toBeNull();
  });

  it('falls back to the product name before the tenant read resolves', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [BannerComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestI18n(),
        provideTestTenant(null),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);

    const element: HTMLElement = render().nativeElement;

    expect(element.querySelector('.bs-banner__brand')?.textContent).toContain(
      DEFAULT_TENANT_NAME
    );
  });

  it('reports the drawer state on the toggle and emits when it is pressed', () => {
    const fixture = render();
    const toggle = (fixture.nativeElement as HTMLElement).querySelector(
      '.bs-banner__menu'
    ) as HTMLButtonElement;
    let toggles = 0;
    fixture.componentInstance.menuToggled.subscribe(() => (toggles += 1));

    // Closed and open are both reported, because the toggle is the only control that says
    // whether the drawer is showing.
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('bs-sidebar');

    toggle.click();
    expect(toggles).toBe(1);

    fixture.componentRef.setInput('drawerOpen', true);
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the signed-in address and clears the session on sign-out', () => {
    const session = TestBed.inject(SessionStore);
    session.set('token-1', adminUser());
    const fixture = render();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.bs-banner__user')?.textContent).toContain(
      'admin@example.com'
    );

    const signOut = Array.from(element.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Wyloguj')
    ) as HTMLButtonElement;
    signOut.click();

    httpMock.expectOne('/api/auth/sign-out').flush({ message: 'Signed out' });

    expect(session.isAuthenticated()).toBe(false);
  });
});
