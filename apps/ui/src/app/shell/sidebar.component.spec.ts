import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore } from '../core/session.store';
import { SidebarComponent } from './sidebar.component';
import { adminUser, employeeUser } from '../../testing/fixtures';
import { provideTestI18n } from '../../testing/i18n-testing';

@Component({ selector: 'book-space-route-stub', template: '' })
class RouteStubComponent {}

describe('SidebarComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        provideRouter([
          { path: '', component: RouteStubComponent },
          { path: 'booking-request', component: RouteStubComponent },
          { path: 'contact', component: RouteStubComponent },
          { path: 'admin/bookings', component: RouteStubComponent },
        ]),
        provideTestI18n(),
      ],
    }).compileComponents();
  });

  afterEach(() => localStorage.clear());

  const render = () => {
    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();
    return fixture;
  };

  const labels = (element: HTMLElement): (string | undefined)[] =>
    Array.from(element.querySelectorAll('.bs-sidebar__list a')).map((a) =>
      a.textContent?.trim()
    );

  it('renders the three public links', () => {
    const element: HTMLElement = render().nativeElement;

    expect(labels(element)).toEqual(['Kalendarz', 'Rezerwacja', 'Kontakt']);
  });

  it('hides the admin section from a caller with no capabilities', () => {
    const element: HTMLElement = render().nativeElement;

    expect(element.querySelector('.bs-sidebar__section')).toBeNull();
    expect(element.textContent).not.toContain('Administracja');
  });

  it('lists only the staff tabs for an employee', () => {
    TestBed.inject(SessionStore).set('token-1', employeeUser());

    expect(labels(render().nativeElement)).toEqual([
      'Kalendarz',
      'Rezerwacja',
      'Kontakt',
      'Kalendarz',
      'Rezerwacje',
    ]);
  });

  it('lists every tab for an administrator', () => {
    TestBed.inject(SessionStore).set('token-1', adminUser());

    expect(labels(render().nativeElement)).toEqual([
      'Kalendarz',
      'Rezerwacja',
      'Kontakt',
      'Kalendarz',
      'Rezerwacje',
      'Najemcy',
      'Obiekty',
      'Podsumowanie',
      'Użytkownicy',
    ]);
  });

  it('labels the admin group so the two lists are distinguishable', () => {
    TestBed.inject(SessionStore).set('token-1', adminUser());
    const element: HTMLElement = render().nativeElement;
    const section = element.querySelector('.bs-sidebar__section');

    expect(section?.textContent?.trim()).toBe('Administracja');
    expect(element.querySelector('ul[aria-labelledby="bs-sidebar-admin"]')).not.toBeNull();
  });

  it('marks exactly one link current, and it is the routed tab (NFR-006)', async () => {
    TestBed.inject(SessionStore).set('token-1', adminUser());
    const router = TestBed.inject(Router);
    const fixture = render();

    await router.navigateByUrl('/admin/bookings');
    await fixture.whenStable();
    fixture.detectChanges();

    const current = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('a')
    ).filter((a) => a.getAttribute('aria-current') === 'page');

    expect(current).toHaveLength(1);
    expect(current[0].textContent?.trim()).toBe('Rezerwacje');
  });

  it('opens only when the drawer state says so', () => {
    const fixture = render();
    const sidebar = (): HTMLElement =>
      (fixture.nativeElement as HTMLElement).querySelector('.bs-sidebar') as HTMLElement;

    expect(sidebar().classList).not.toContain('bs-sidebar--open');

    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();

    expect(sidebar().classList).toContain('bs-sidebar--open');
  });
});
