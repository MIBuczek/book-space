import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BadgeComponent, BadgeTone } from './badge.component';

@Component({
  imports: [BadgeComponent],
  template: `<book-space-badge [tone]="tone()">Zakończona</book-space-badge>`,
})
class HostComponent {
  readonly tone = signal<BadgeTone>('neutral');
}

describe('BadgeComponent', () => {
  const render = () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return fixture;
  };

  const badge = (fixture: ReturnType<typeof render>) =>
    fixture.nativeElement.querySelector('.bs-badge') as HTMLElement;

  it('renders the projected text, which is what carries the meaning', () => {
    expect(badge(render()).textContent?.trim()).toBe('Zakończona');
  });

  it('defaults to the neutral tone', () => {
    expect(badge(render()).getAttribute('data-tone')).toBe('neutral');
  });

  it('carries the tone as an attribute, one per semantic tone', () => {
    const fixture = render();
    const tones: BadgeTone[] = ['info', 'success', 'warning', 'danger'];

    for (const tone of tones) {
      fixture.componentInstance.tone.set(tone);
      fixture.detectChanges();
      expect(badge(fixture).getAttribute('data-tone')).toBe(tone);
    }
  });

  it('keeps the text when the tone changes, so a re-colour never changes the label', () => {
    const fixture = render();
    fixture.componentInstance.tone.set('danger');
    fixture.detectChanges();

    expect(badge(fixture).textContent?.trim()).toBe('Zakończona');
  });
});
