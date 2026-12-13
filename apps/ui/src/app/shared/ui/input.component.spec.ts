import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InputComponent } from './input.component';

@Component({
  imports: [InputComponent],
  template: `<book-space-input
    label="E-mail"
    type="email"
    [hint]="hint"
    [error]="error"
    [required]="required"
    [disabled]="disabled"
    [readOnly]="readOnly"
    (valueChange)="onChange($event)"
  />`,
})
class HostComponent {
  hint = '';
  error: string | null = null;
  required = false;
  disabled = false;
  readOnly = false;
  value = '';
  onChange(value: string): void {
    this.value = value;
  }
}

describe('InputComponent', () => {
  const create = async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    return TestBed.createComponent(HostComponent);
  };

  const control = (fixture: { nativeElement: HTMLElement }): HTMLInputElement =>
    fixture.nativeElement.querySelector('input') as HTMLInputElement;

  it('associates the label with the control', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const input = control(fixture);
    const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;

    expect(input.id).not.toBe('');
    expect(label.textContent).toContain('E-mail');
    expect(label.contains(input)).toBe(true);
    expect(input.type).toBe('email');
  });

  it('emits the typed value', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const input = control(fixture);

    input.value = 'a@b.c';
    input.dispatchEvent(new Event('input'));

    expect(fixture.componentInstance.value).toBe('a@b.c');
  });

  it('renders an alert and marks the field invalid when there is an error', async () => {
    const fixture = await create();
    fixture.componentInstance.error = 'Required';
    fixture.detectChanges();
    const input = control(fixture);
    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(`${input.id}-error`);
    expect(alert.textContent).toContain('Required');
    expect(alert.id).toBe(`${input.id}-error`);
  });

  it('describes the control by the hint when there is no error', async () => {
    const fixture = await create();
    fixture.componentInstance.hint = 'Adres, na który wyślemy potwierdzenie.';
    fixture.detectChanges();
    const input = control(fixture);

    expect(input.getAttribute('aria-describedby')).toBe(`${input.id}-hint`);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('keeps both the hint and the error in one described-by', async () => {
    const fixture = await create();
    fixture.componentInstance.hint = 'Adres, na który wyślemy potwierdzenie.';
    fixture.componentInstance.error = 'Nieprawidłowy adres';
    fixture.detectChanges();
    const input = control(fixture);
    const hint = fixture.nativeElement.querySelector('.bs-field__hint') as HTMLElement;
    const error = fixture.nativeElement.querySelector('.bs-field__error') as HTMLElement;

    expect(input.getAttribute('aria-describedby')).toBe(`${input.id}-hint ${input.id}-error`);
    expect(hint.id).toBe(`${input.id}-hint`);
    expect(error.id).toBe(`${input.id}-error`);
  });

  it('omits described-by when there is neither a hint nor an error', async () => {
    const fixture = await create();
    fixture.detectChanges();

    expect(control(fixture).hasAttribute('aria-describedby')).toBe(false);
  });

  it('marks a required field for sight and for assistive tech', async () => {
    const fixture = await create();
    fixture.componentInstance.required = true;
    fixture.detectChanges();
    const marker = fixture.nativeElement.querySelector('.bs-field__required') as HTMLElement;

    expect(control(fixture).getAttribute('aria-required')).toBe('true');
    expect(marker.textContent).toBe('*');
    expect(marker.getAttribute('aria-hidden')).toBe('true');
  });

  it('carries the disabled and read-only states onto the control', async () => {
    const fixture = await create();
    fixture.componentInstance.disabled = true;
    fixture.componentInstance.readOnly = true;
    fixture.detectChanges();

    expect(control(fixture).disabled).toBe(true);
    expect(control(fixture).readOnly).toBe(true);
  });
});
