import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ISelectOption, SelectComponent } from './select.component';

@Component({
  imports: [SelectComponent],
  template: `<book-space-select
    label="City"
    [options]="options"
    [placeholder]="placeholder"
    [hint]="hint"
    [error]="error"
    [required]="required"
    [disabled]="disabled"
    (valueChange)="onChange($event)"
  />`,
})
class HostComponent {
  options: ISelectOption[] = [
    { value: 'SIECHNICE', label: 'Siechnice' },
    { value: 'KAMIENIEC', label: 'Kamieniec' },
  ];
  placeholder = 'Pick one';
  hint = '';
  error: string | null = null;
  required = false;
  disabled = false;
  value = '';
  onChange(value: string): void {
    this.value = value;
  }
}

describe('SelectComponent', () => {
  const create = async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    return TestBed.createComponent(HostComponent);
  };

  const control = (fixture: { nativeElement: HTMLElement }): HTMLSelectElement =>
    fixture.nativeElement.querySelector('select') as HTMLSelectElement;

  it('renders a labelled control with the placeholder and every option', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const select = control(fixture);

    expect(select.id).not.toBe('');
    expect(fixture.nativeElement.textContent).toContain('City');
    expect(select.querySelectorAll('option').length).toBe(3);
    expect(select.options[0].textContent).toContain('Pick one');
  });

  it('emits the chosen value', async () => {
    const fixture = await create();
    fixture.detectChanges();
    const select = control(fixture);

    select.value = 'KAMIENIEC';
    select.dispatchEvent(new Event('change'));

    expect(fixture.componentInstance.value).toBe('KAMIENIEC');
  });

  it('announces an error and marks the control invalid (NFR-006)', async () => {
    const fixture = await create();
    fixture.componentInstance.error = 'Pick a city';
    fixture.detectChanges();
    const select = control(fixture);
    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;

    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe(`${select.id}-error`);
    expect(alert.textContent).toContain('Pick a city');
  });

  it('describes the control by the hint and the error together', async () => {
    const fixture = await create();
    fixture.componentInstance.hint = 'Miasto, w którym znajduje się obiekt.';
    fixture.componentInstance.error = 'Pick a city';
    fixture.detectChanges();
    const select = control(fixture);

    expect(select.getAttribute('aria-describedby')).toBe(`${select.id}-hint ${select.id}-error`);
    expect(fixture.nativeElement.querySelector('.bs-field__hint').textContent).toContain('Miasto');
  });

  it('marks a required, disabled field for both audiences', async () => {
    const fixture = await create();
    fixture.componentInstance.required = true;
    fixture.componentInstance.disabled = true;
    fixture.detectChanges();
    const select = control(fixture);

    expect(select.getAttribute('aria-required')).toBe('true');
    expect(select.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.bs-field__required')).not.toBeNull();
  });

  it('omits described-by and the required marker by default', async () => {
    const fixture = await create();
    fixture.detectChanges();

    expect(control(fixture).hasAttribute('aria-describedby')).toBe(false);
    expect(control(fixture).hasAttribute('aria-required')).toBe(false);
    expect(fixture.nativeElement.querySelector('.bs-field__required')).toBeNull();
  });
});
