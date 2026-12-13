import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertComponent, AlertTone } from './alert.component';

@Component({
  imports: [AlertComponent],
  template: `
    <book-space-alert [tone]="tone()" [role]="role()">Nie udało się zapisać.</book-space-alert>
  `,
})
class HostComponent {
  readonly tone = signal<AlertTone>('info');
  readonly role = signal<'alert' | 'status' | undefined>(undefined);
}

describe('AlertComponent', () => {
  const render = () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return fixture;
  };

  const alert = (fixture: ReturnType<typeof render>) =>
    fixture.nativeElement.querySelector('.bs-alert') as HTMLElement;

  it('renders the projected message', () => {
    expect(alert(render()).textContent?.trim()).toBe('Nie udało się zapisać.');
  });

  it('announces a failure immediately and a confirmation when the reader is free', () => {
    const fixture = render();

    // `alert` interrupts, `status` waits: a failure nobody hears is the defect worth
    // defaulting away, so the tone decides and the caller only overrides deliberately.
    expect(alert(fixture).getAttribute('role')).toBe('status');

    fixture.componentInstance.tone.set('success');
    fixture.detectChanges();
    expect(alert(fixture).getAttribute('role')).toBe('status');

    for (const tone of ['warning', 'danger'] as AlertTone[]) {
      fixture.componentInstance.tone.set(tone);
      fixture.detectChanges();
      expect(alert(fixture).getAttribute('role')).toBe('alert');
    }
  });

  it('honours an explicit role over the tone', () => {
    const fixture = render();
    fixture.componentInstance.tone.set('danger');
    fixture.componentInstance.role.set('status');
    fixture.detectChanges();

    expect(alert(fixture).getAttribute('role')).toBe('status');
  });

  it('draws an icon per tone, hidden from assistive technology', () => {
    const fixture = render();
    const icon = () => alert(fixture).querySelector('svg') as SVGElement;
    const paths = new Set<string>();

    for (const tone of ['info', 'success', 'warning', 'danger'] as AlertTone[]) {
      fixture.componentInstance.tone.set(tone);
      fixture.detectChanges();
      // Decorative: the text is what is announced, so the icon must not be read twice.
      expect(icon().getAttribute('aria-hidden')).toBe('true');
      paths.add(icon().querySelector('path')?.getAttribute('d') ?? '');
    }

    expect(paths.size).toBe(4);
    expect(paths.has('')).toBe(false);
  });

  it('carries the tone as an attribute', () => {
    const fixture = render();
    fixture.componentInstance.tone.set('warning');
    fixture.detectChanges();

    expect(alert(fixture).getAttribute('data-tone')).toBe('warning');
  });
});
