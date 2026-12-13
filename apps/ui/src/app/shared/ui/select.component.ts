import { Component, computed, input, output } from '@angular/core';
import { fieldDescribedBy } from './field';

interface ISelectOption {
  value: string;
  label: string;
}

let nextSelectId = 0;

/**
 * A labelled native `<select>` in the Horizon form style (#213).
 *
 * Native rather than a custom listbox: it is keyboard accessible, mobile friendly and
 * screen-reader correct without any of that being re-implemented. `options` is a plain array
 * because the value/label pair is the whole contract and a component instance per option would
 * be more machinery for less.
 *
 * The label, hint, required marker and error association follow `InputComponent` — the field
 * chrome is one decision on every control, which is why the styles are shared and the
 * described-by ids come from one function.
 */
@Component({
  selector: 'book-space-select',
  template: `
    <div class="bs-field">
      <label class="bs-field__label">
        <span class="bs-field__label-text">
          {{ label() }}
          @if (required()) {
            <span class="bs-field__required" aria-hidden="true">*</span>
          }
        </span>
        <select
          [id]="id"
          [value]="value()"
          [attr.aria-required]="required() ? 'true' : null"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [disabled]="disabled()"
          (change)="handleChange($event)"
        >
          @if (placeholder()) {
            <option value="">{{ placeholder() }}</option>
          }
          @for (option of options(); track option.value) {
            <option [value]="option.value">{{ option.label }}</option>
          }
        </select>
      </label>
      @if (hint() !== '') {
        <span class="bs-field__hint" [id]="id + '-hint'">{{ hint() }}</span>
      }
      @if (error()) {
        <span class="bs-field__error" [id]="id + '-error'" role="alert">{{ error() }}</span>
      }
    </div>
  `,
})
export class SelectComponent {
  readonly label = input.required<string>();
  readonly options = input.required<ISelectOption[]>();
  readonly value = input('');
  readonly placeholder = input('');
  readonly hint = input('');
  readonly error = input<string | null>(null);
  readonly required = input(false);
  readonly disabled = input(false);
  readonly valueChange = output<string>();

  readonly id = `bs-select-${nextSelectId++}`;
  readonly describedBy = computed(() => fieldDescribedBy(this.id, this.hint(), this.error()));

  handleChange(event: Event): void {
    this.valueChange.emit((event.target as HTMLSelectElement).value);
  }
}

export type { ISelectOption };
