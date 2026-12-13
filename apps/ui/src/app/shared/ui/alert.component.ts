import { Component, computed, input } from '@angular/core';
import { IconComponent } from './icon.component';
import { IconName } from './icons';

/** An alert's tones. `danger` is the error tone; the name matches the colour token. */
export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

/** The icon each tone carries, from the shared set. */
const TONE_ICONS: Record<AlertTone, IconName> = {
  info: 'circle-info',
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'circle-x',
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
  imports: [IconComponent],
  template: `
    <div class="bs-alert" [attr.data-tone]="tone()" [attr.role]="resolvedRole()">
      <book-space-icon class="bs-alert__icon" [name]="iconName()" />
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
        font-size: var(--bs-font-size-20);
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

  readonly iconName = computed(() => TONE_ICONS[this.tone()]);

  readonly resolvedRole = computed(
    () => this.role() ?? (this.tone() === 'info' || this.tone() === 'success' ? 'status' : 'alert')
  );
}
