import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { provideTestI18n } from '../testing/i18n-testing';
import { provideTestTenant } from '../testing/tenant-testing';

// Guards the harness and the shell layout. The starter's HttpClient wiring is
// gone: the shell no longer talks to the API, so the spec asserts the four
// layout slots render rather than a hard-coded message.
describe('AppComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideTestI18n(), provideTestTenant()],
    }).compileComponents();
  });

  it('creates the shell', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('renders the navigation, the routed outlet, the footer and the cookie notice', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('book-space-nav')).not.toBeNull();
    expect(element.querySelector('router-outlet')).not.toBeNull();
    expect(element.querySelector('book-space-footer')).not.toBeNull();
    expect(element.querySelector('book-space-cookie-notice')).not.toBeNull();
  });

  it('wraps the routed content in a main landmark', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    const main = (fixture.nativeElement as HTMLElement).querySelector('main');

    // Every routed page relies on this: a screen is audited on its own (see the sign-in spec),
    // and a screen with no landmark of its own is only correct because the shell supplies one.
    expect(main).not.toBeNull();
    expect(main?.querySelector('router-outlet')).not.toBeNull();
  });
});
