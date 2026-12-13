import { Component, input } from '@angular/core';

/** The semantic tones a badge and an alert share. */
export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/**
 * A pill that labels a state — a booking slot's status, an account's active flag.
 *
 * The text is projected and the tone only colours it, so the meaning never rests on the
 * colour: "Zakończona" reads as done whether the pill is green or grey. That is NFR-006 — a
 * state conveyed by colour alone is invisible to a colour-blind reader and to a screen reader,
 * which announces the text and nothing else.
 *
 * The tone is a `data-tone` attribute rather than a class, so the component has one class to
 * document and a spec can assert the tone without parsing a class list.
 */
@Component({
  selector: 'book-space-badge',
  template: `<span class="bs-badge" [attr.data-tone]="tone()"><ng-content /></span>`,
  styles: [
    `
      .bs-badge {
        display: inline-block;
        padding: 0 var(--bs-space-2);
        border-radius: var(--bs-radius-pill);
        font-size: var(--bs-font-size-12);
        font-weight: var(--bs-font-weight-medium);
        line-height: var(--bs-line-height-relaxed);
        white-space: nowrap;
      }
      .bs-badge[data-tone='neutral'] {
        background: var(--bs-color-gray-100);
        color: var(--bs-color-text);
      }
      .bs-badge[data-tone='info'] {
        background: var(--bs-color-info-bg);
        color: var(--bs-color-info);
      }
      .bs-badge[data-tone='success'] {
        background: var(--bs-color-success-bg);
        color: var(--bs-color-success);
      }
      .bs-badge[data-tone='warning'] {
        background: var(--bs-color-warning-bg);
        color: var(--bs-color-warning);
      }
      .bs-badge[data-tone='danger'] {
        background: var(--bs-color-danger-bg);
        color: var(--bs-color-danger);
      }
    `,
  ],
})
export class BadgeComponent {
  readonly tone = input<BadgeTone>('neutral');
}
