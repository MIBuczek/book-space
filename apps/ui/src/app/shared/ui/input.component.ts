import { Component, computed, input, output } from '@angular/core';
import { fieldDescribedBy } from './field';

let nextInputId = 0;

/**
 * A labelled text input in the Horizon form style (#213).
 *
 * The label wraps the control, so the accessible name and the hit target are the same element
 * and no caller has to invent an id — `label-has-associated-control` is an error and a kit
 * control that could be used unlabelled would be a trap. The hint and the error sit *outside*
 * the label on purpose: inside it they would join the field's accessible name, and a reader
 * would hear "E-mail Required" as the name rather than as the message.
 *
 * `required` marks the field visually (`*`, `aria-hidden`) and to assistive tech
 * (`aria-required`): the asterisk alone is a convention a screen reader cannot see. `hint` is
 * described-by rather than placeholder text, so it survives typing, and both ids go into one
 * `aria-describedby` so neither message is dropped when the other appears.
 */
@Component({
  selector: 'book-space-input',
  template: `
    <div class="bs-field">
      <label class="bs-field__label">
        <span class="bs-field__label-text">
          {{ label() }}
          @if (required()) {
            <span class="bs-field__required" aria-hidden="true">*</span>
          }
        </span>
        <input
          [id]="id"
          [type]="type()"
          [value]="value()"
          [placeholder]="placeholder()"
          [attr.aria-required]="required() ? 'true' : null"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [disabled]="disabled()"
          [readOnly]="readOnly()"
          (input)="handleInput($event)"
        />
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
export class InputComponent {
  readonly label = input.required<string>();
  readonly value = input('');
  readonly type = input<'text' | 'email' | 'password' | 'number'>('text');
  readonly placeholder = input('');
  readonly hint = input('');
  readonly error = input<string | null>(null);
  readonly required = input(false);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly valueChange = output<string>();

  readonly id = `bs-input-${nextInputId++}`;
  readonly describedBy = computed(() => fieldDescribedBy(this.id, this.hint(), this.error()));

  handleInput(event: Event): void {
    this.valueChange.emit((event.target as HTMLInputElement).value);
  }
}
