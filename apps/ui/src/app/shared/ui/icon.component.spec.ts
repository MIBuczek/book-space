import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IconComponent } from './icon.component';
import { ICONS, IconName } from './icons';

@Component({
  imports: [IconComponent],
  template: `<book-space-icon [name]="name()" [label]="label()" />`,
})
class HostComponent {
  readonly name = signal<IconName>('circle-check');
  readonly label = signal('');
}

describe('IconComponent', () => {
  const render = () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return fixture;
  };

  const svg = (fixture: ReturnType<typeof render>) =>
    fixture.nativeElement.querySelector('svg') as SVGElement;

  it('draws the named icon from the shared set', () => {
    const fixture = render();
    expect(svg(fixture).querySelector('path')?.getAttribute('d')).toBe(ICONS['circle-check']);

    fixture.componentInstance.name.set('log-out');
    fixture.detectChanges();
    expect(svg(fixture).querySelector('path')?.getAttribute('d')).toBe(ICONS['log-out']);
  });

  it('draws every icon in the set, each a distinct non-empty path', () => {
    const fixture = render();
    const paths = new Set<string>();

    for (const name of Object.keys(ICONS) as IconName[]) {
      fixture.componentInstance.name.set(name);
      fixture.detectChanges();
      const d = svg(fixture).querySelector('path')?.getAttribute('d') ?? '';
      expect(d.length).toBeGreaterThan(0);
      paths.add(d);
    }

    expect(paths.size).toBe(Object.keys(ICONS).length);
  });

  it('is decorative by default, so an icon beside its label is not announced twice', () => {
    const el = svg(render());

    expect(el.getAttribute('aria-hidden')).toBe('true');
    // No role and no name: assistive technology skips it entirely.
    expect(el.getAttribute('role')).toBeNull();
    expect(el.getAttribute('aria-label')).toBeNull();
  });

  it('takes an accessible name when the icon is the only carrier of the meaning', () => {
    const fixture = render();
    fixture.componentInstance.label.set('Wyloguj');
    fixture.detectChanges();

    const el = svg(fixture);
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-label')).toBe('Wyloguj');
    expect(el.getAttribute('aria-hidden')).toBeNull();
  });

  it('treats a whitespace label as no label', () => {
    const fixture = render();
    fixture.componentInstance.label.set('   ');
    fixture.detectChanges();

    expect(svg(fixture).getAttribute('aria-hidden')).toBe('true');
    expect(svg(fixture).getAttribute('aria-label')).toBeNull();
  });

  it('keeps itself out of the tab order in both modes', () => {
    const fixture = render();
    expect(svg(fixture).getAttribute('focusable')).toBe('false');

    fixture.componentInstance.label.set('Wyloguj');
    fixture.detectChanges();
    expect(svg(fixture).getAttribute('focusable')).toBe('false');
  });
});
