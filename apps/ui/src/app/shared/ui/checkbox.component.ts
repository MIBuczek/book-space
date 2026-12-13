import { Component, computed, input, output } from '@angular/core';
import { fieldDescribedBy } from './field';

let nextCheckboxId = 0;

/**
 * A labelled native checkbox in the Horizon form style (#213).
 *
 * The label wraps the control, so the accessible name and the click target are the same element
 * — a common source of "the label does nothing" bugs when they are siblings. That is the one
 * place this control differs from `InputComponent`, which names its control with `for`/`id`: a
 * checkbox's label belongs beside the box, not above it.
 *
 * It carries the same hint, required marker and error association as the other controls, and the
 * wrapper is `bs-checkbox-field` rather than `bs-field` on purpose — the shared `.bs-field input`
 * rule would give the box a text field's border and full width.
 */
@Component({
  selector: 'book-space-checkbox',
  template: `
    <div class="bs-checkbox-field">
      <label class="bs-checkbox">
        <input
          [id]="id"
          type="checkbox"
          [checked]="checked()"
          [disabled]="disabled()"
          [attr.aria-required]="required() ? 'true' : null"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          (change)="handleChange($event)"
        />
        <span class="bs-checkbox__label">
          {{ label() }}
          @if (required()) {
            <span class="bs-field__required" aria-hidden="true">*</span>
          }
        </span>
      </label>
      @if (hint() !== '') {
        <span class="bs-field__hint" [id]="id + '-hint'">{{ hint() }}</span>
      }
      @if (error()) {
        <span class="bs-field__error" [id]="id + '-error'" role="alert">{{ error() }}</span>
      }
    </div>
  `,
  styles: [
    `
      .bs-checkbox-field {
        display: flex;
        flex-direction: column;
        gap: var(--bs-space-1);
      }
      .bs-checkbox {
        display: flex;
        align-items: center;
        gap: var(--bs-space-2);
      }
      .bs-checkbox input {
        accent-color: var(--bs-color-primary);
        width: 1rem;
        height: 1rem;
        cursor: pointer;
      }
      .bs-checkbox input:disabled {
        cursor: not-allowed;
      }
    `,
  ],
})
export class CheckboxComponent {
  readonly label = input.required<string>();
  readonly checked = input(false);
  readonly hint = input('');
  readonly error = input<string | null>(null);
  readonly required = input(false);
  readonly disabled = input(false);
  readonly checkedChange = output<boolean>();

  readonly id = `bs-checkbox-${nextCheckboxId++}`;
  readonly describedBy = computed(() => fieldDescribedBy(this.id, this.hint(), this.error()));

  handleChange(event: Event): void {
    this.checkedChange.emit((event.target as HTMLInputElement).checked);
  }
}
