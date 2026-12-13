import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PageHeaderComponent } from './page-header.component';
import { provideTestI18n } from '../../../testing/i18n-testing';

@Component({
  selector: 'book-space-page-header-host',
  imports: [PageHeaderComponent],
  template: `
    <book-space-page-header title="bookings.title" [subtitle]="subtitle()">
      <button type="button">Akcja</button>
    </book-space-page-header>
  `,
})
class HostComponent {
  readonly subtitle = signal('');
}

describe('PageHeaderComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideTestI18n()],
    }).compileComponents();
  });

  const render = () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('renders the title from its catalogue key, not from text passed in', () => {
    const element: HTMLElement = render().nativeElement;

    expect(element.querySelector('h1')?.textContent?.trim()).toBe('Lista rezerwacji');
  });

  it('omits the subtitle element when the caller gives none', () => {
    const element: HTMLElement = render().nativeElement;

    expect(element.querySelector('.bs-page-header__subtitle')).toBeNull();
  });

  it('renders the subtitle when the caller gives a key', () => {
    const fixture = render();
    fixture.componentInstance.subtitle.set('clients.caption');
    fixture.detectChanges();

    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.bs-page-header__subtitle')
        ?.textContent?.trim()
    ).toBe('Klienci');
  });

  it('projects the primary action, so the tab keeps its own button', () => {
    const element: HTMLElement = render().nativeElement;
    const action = element.querySelector('.bs-page-header__actions button');

    expect(action?.textContent?.trim()).toBe('Akcja');
  });
});
