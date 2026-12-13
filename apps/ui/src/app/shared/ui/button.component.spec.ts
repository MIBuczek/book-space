import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ButtonComponent } from './button.component';

describe('ButtonComponent', () => {
  const create = async (): Promise<ComponentFixture<ButtonComponent>> => {
    await TestBed.configureTestingModule({ imports: [ButtonComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ButtonComponent);
    fixture.detectChanges();
    return fixture;
  };

  const button = (fixture: ComponentFixture<ButtonComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button') as HTMLButtonElement;

  it('defaults to a non-submitting button with the primary variant', async () => {
    const fixture = await create();

    expect(button(fixture).type).toBe('button');
    expect(button(fixture).classList).toContain('bs-button--primary');
  });

  it('emits the click event on press', async () => {
    const fixture = await create();
    const events: MouseEvent[] = [];
    fixture.componentInstance.pressed.subscribe((event) => events.push(event));

    button(fixture).click();

    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(MouseEvent);
  });

  it('applies every Horizon variant through its own class', async () => {
    const fixture = await create();

    for (const variant of ['primary', 'secondary', 'tertiary', 'accent', 'danger'] as const) {
      fixture.componentRef.setInput('variant', variant);
      fixture.detectChanges();
      expect(button(fixture).classList).toContain(`bs-button--${variant}`);
    }
  });

  it('honours the submit type for a form action', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('type', 'submit');
    fixture.detectChanges();

    expect(button(fixture).type).toBe('submit');
  });

  it('disables the control', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    // The platform suppresses the activation; jsdom does not model that, so the attribute is
    // what this asserts rather than a click that no browser would deliver.
    expect(button(fixture).disabled).toBe(true);
  });

  it('squares the padding for an icon-only control and names it from the label', async () => {
    const fixture = await create();
    fixture.componentRef.setInput('iconOnly', true);
    fixture.componentRef.setInput('label', 'Usuń rezerwację');
    fixture.detectChanges();

    expect(button(fixture).classList).toContain('bs-button--icon');
    expect(button(fixture).getAttribute('aria-label')).toBe('Usuń rezerwację');
  });

  it('leaves the accessible name to the projected text when there is one', async () => {
    const fixture = await create();

    expect(button(fixture).classList).not.toContain('bs-button--icon');
    expect(button(fixture).hasAttribute('aria-label')).toBe(false);
  });
});
