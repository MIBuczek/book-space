import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CheckboxComponent } from './checkbox.component';

@Component({
  imports: [CheckboxComponent],
  template: `<book-space-checkbox
    label="Accept"
    [hint]="hint"
    [error]="error"
    [required]="required"
    (checkedChange)="onChange($event)"
  />`,
})
class HostComponent {
  hint = '';
  error: string | null = null;
  required = false;
  checked = false;
  onChange(checked: boolean): void {
    this.checked = checked;
  }
}

describe('CheckboxComponent', () => {
  const create = async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    return TestBed.createComponent(HostComponent);
  };

  it('labels the control and reports toggles', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;

    expect(fixture.nativeElement.textContent).toContain('Accept');
    input.checked = true;
    input.dispatchEvent(new Event('change'));

    expect(fixture.componentInstance.checked).toBe(true);
  });

  it('carries the field chrome: required marker, hint and error', async () => {
    const fixture = await create();
    fixture.componentInstance.hint = 'Wymagane do wysłania.';
    fixture.componentInstance.error = 'Zaakceptuj regulamin';
    fixture.componentInstance.required = true;
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;

    expect(input.getAttribute('aria-required')).toBe('true');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(`${input.id}-hint ${input.id}-error`);
    expect(fixture.nativeElement.querySelector('.bs-field__required')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Zaakceptuj regulamin',
    );
  });

  it('omits described-by and the marker by default', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;

    expect(input.hasAttribute('aria-describedby')).toBe(false);
    expect(input.hasAttribute('aria-required')).toBe(false);
    expect(fixture.nativeElement.querySelector('.bs-field__required')).toBeNull();
  });
});
