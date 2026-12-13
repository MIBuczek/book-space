import { Component, computed, input, output } from '@angular/core';
import { instantFromLegacyLocal, formatFacilityDate } from '@booking/date-time';
import { fieldDescribedBy } from './field';

let nextDatePickerId = 0;

/**
 * A date picker that speaks the facility's calendar, not the browser's.
 *
 * A native `<input type="date">` gives the keyboard and mobile behaviour for free. The value is
 * converted on the boundary: the control's `YYYY-MM-DD` is a *civil* date in `Europe/Warsaw`, so
 * it is turned into an instant with the shared `instantFromLegacyLocal` helper rather than
 * `new Date(value)`, which would read it in the browser's zone and shift the day for a user
 * abroad. That is the same defect R4 names for the API.
 *
 * The field chrome (label, required marker, hint, error association) is the kit's, not this
 * control's: `fieldDescribedBy` composes the ids so the date picker cannot drift from the input.
 */
@Component({
  selector: 'book-space-date-picker',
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
          type="date"
          [value]="displayValue()"
          [min]="min()"
          [max]="max()"
          [attr.aria-required]="required() ? 'true' : null"
          [attr.aria-invalid]="error() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          [disabled]="disabled()"
          (change)="handleChange($event)"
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
export class DatePickerComponent {
  readonly label = input.required<string>();
  readonly value = input<Date | null>(null);
  readonly min = input('');
  readonly max = input('');
  readonly hint = input('');
  readonly error = input<string | null>(null);
  readonly required = input(false);
  readonly disabled = input(false);
  readonly valueChange = output<Date>();

  readonly id = `bs-date-${nextDatePickerId++}`;
  readonly describedBy = computed(() => fieldDescribedBy(this.id, this.hint(), this.error()));

  displayValue(): string {
    const value = this.value();
    return value === null ? '' : formatFacilityDate(value);
  }

  handleChange(event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    if (raw !== '') {
      // The control yields a civil date with no time; the facility-local start
      // of that day is the instant the rest of the app expects.
      this.valueChange.emit(instantFromLegacyLocal(`${raw} 00:00`));
    }
  }
}
