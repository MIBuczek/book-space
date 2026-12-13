import { Component, computed, input } from '@angular/core';

/** An alert's tones. `danger` is the error tone; the name matches the colour token. */
export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

/** One path per tone, drawn on a 20×20 viewBox and filled with `currentColor`. */
const ICONS: Record<AlertTone, string> = {
  info: 'M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 3.4a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM8.8 9h2.4v6H8.8z',
  success: 'M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-1.3 11.3L5.5 10l1.3-1.3 1.9 1.9 4.5-4.5L14.5 7.4z',
  warning: 'M10 2 1 18h18zM9 7h2v6H9zm0 7h2v2H9z',
  danger: 'M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM7.4 6 10 8.6 12.6 6 14 7.4 11.4 10 14 12.6 12.6 14 10 11.4 7.4 14 6 12.6 8.6 10 6 7.4z',
};

/**
 * A message with a semantic tone — the app's one alert/toast surface.
 *
 * Every alert carries an **icon and text** as well as a colour, because the colour alone is the
 * defect NFR-006 names: a red border says "error" to a sighted reader and nothing to anyone
 * else. The icon is decorative (`aria-hidden`) — the text is what is announced — and the role
 * is what decides *when*: `alert` interrupts (a failure the user must notice), `status` waits its
 * turn (a confirmation). The default follows the tone, since a warning nobody hears is the
 * failure mode worth defaulting away; a caller may override it.
 */
@Component({
  selector: 'book-space-alert',
  template: `
    <div class="bs-alert" [attr.data-tone]="tone()" [attr.role]="resolvedRole()">
      <svg class="bs-alert__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path [attr.d]="iconPath()" fill="currentColor" />
      </svg>
      <div class="bs-alert__text"><ng-content /></div>
    </div>
  `,
  styles: [
    `
      .bs-alert {
        display: flex;
        align-items: flex-start;
        gap: var(--bs-space-2);
        padding: var(--bs-space-3) var(--bs-space-4);
        border: 1px solid transparent;
        border-radius: var(--bs-radius-md);
      }
      .bs-alert__icon {
        flex: none;
        width: var(--bs-font-size-20);
        height: var(--bs-font-size-20);
        margin-top: 0.1em;
      }
      .bs-alert__text {
        min-width: 0;
      }
      .bs-alert[data-tone='info'] {
        background: var(--bs-color-info-bg);
        border-color: var(--bs-color-info);
        color: var(--bs-color-info);
      }
      .bs-alert[data-tone='success'] {
        background: var(--bs-color-success-bg);
        border-color: var(--bs-color-success);
        color: var(--bs-color-success);
      }
      .bs-alert[data-tone='warning'] {
        background: var(--bs-color-warning-bg);
        border-color: var(--bs-color-warning);
        color: var(--bs-color-warning);
      }
      .bs-alert[data-tone='danger'] {
        background: var(--bs-color-danger-bg);
        border-color: var(--bs-color-danger);
        color: var(--bs-color-danger);
      }
    `,
  ],
})
export class AlertComponent {
  readonly tone = input<AlertTone>('info');
  /** Overrides the role the tone implies; leave it unset to follow the tone. */
  readonly role = input<'alert' | 'status' | undefined>(undefined);

  readonly iconPath = computed(() => ICONS[this.tone()]);

  readonly resolvedRole = computed(
    () => this.role() ?? (this.tone() === 'info' || this.tone() === 'success' ? 'status' : 'alert')
  );
}
