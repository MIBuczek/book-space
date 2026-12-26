import { Component, computed, input, output } from '@angular/core';

type TButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger';

/**
 * The one button in the kit, in the five Horizon variants (#212).
 *
 * `primary` is the page's main action, `secondary` the alternative beside it, `tertiary` a
 * low-emphasis action (a reset, a row action) that reads as a link with a hit area, `accent`
 * the brand-green highlight paired with midnight text, and `danger` a destructive action. The
 * shades come from the token layer, so a variant is a semantic name rather than a hex.
 *
 * A real `<button>` so it is keyboard reachable and has an accessible role for free — a
 * styled `<div>` would need all of that re-added, and the accessibility rules reject it
 * anyway. The focus ring is the global tokenised `:focus-visible` rule in `styles.scss`; a
 * component-level copy would be a second place to keep in step.
 *
 * `iconOnly` squares the padding for a glyph-only control such as a row action. Such a button
 * has no text to name it, so the caller passes `label` — the spec pins the pairing, because a
 * nameless control is the failure this variant invites.
 *
 * `type` defaults to `button`: a button inside a form that omits it submits, which is almost
 * never what a caller wants and is a classic silent bug.
 */
@Component({
  selector: 'book-space-button',
  template: `
    <button
      [type]="type()"
      [class]="classes()"
      [disabled]="disabled()"
      [attr.aria-label]="label()"
      (click)="pressed.emit($event)"
    >
      <ng-content />
    </button>
  `,
  styles: [
    `
      .bs-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--bs-space-2);
        font: inherit;
        cursor: pointer;
        border: 1px solid transparent;
        /* The md radius is the M3 small-component corner (003 #304): softer than the
           4px field radius but not the full pill, which would read decorative on a dense
           operational toolbar. */
        border-radius: var(--bs-radius-md);
        padding: var(--bs-space-2) var(--bs-space-4);
        transition:
          background-color var(--bs-motion-duration-fast) var(--bs-motion-easing-standard),
          border-color var(--bs-motion-duration-fast) var(--bs-motion-easing-standard),
          box-shadow var(--bs-motion-duration-fast) var(--bs-motion-easing-standard),
          transform var(--bs-motion-duration-fast) var(--bs-motion-easing-standard);
      }
      .bs-button--icon {
        padding: var(--bs-space-2);
      }
      .bs-button--primary {
        background: var(--bs-color-primary);
        color: var(--bs-color-on-primary);
      }
      .bs-button--primary:hover:not(:disabled) {
        background: var(--bs-color-primary-hover);
      }
      .bs-button--secondary {
        background: var(--bs-color-surface);
        color: var(--bs-color-primary);
        border-color: var(--bs-color-primary);
      }
      .bs-button--tertiary {
        background: transparent;
        color: var(--bs-color-primary);
      }
      .bs-button--secondary:hover:not(:disabled),
      .bs-button--tertiary:hover:not(:disabled) {
        background: var(--bs-color-surface-muted);
      }
      .bs-button--accent {
        background: var(--bs-color-accent);
        color: var(--bs-color-on-accent);
      }
      .bs-button--accent:hover:not(:disabled) {
        background: var(--bs-color-accent-hover);
      }
      .bs-button--danger {
        background: var(--bs-color-danger);
        color: var(--bs-color-on-danger);
      }
      .bs-button--danger:hover:not(:disabled) {
        background: var(--bs-color-danger-hover);
      }
      .bs-button:active:not(:disabled) {
        filter: brightness(0.92);
        /* The M3 press response (003 #304): the control dips under the pointer. The reduced-
           motion kill-switch in the global stylesheet zeroes the transition, so the transform
           still lands while the movement is removed. */
        transform: translateY(1px);
      }
      .bs-button:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    `,
  ],
})
export class ButtonComponent {
  readonly variant = input<TButtonVariant>('primary');
  readonly type = input<'button' | 'submit' | 'reset'>('button');
  readonly disabled = input(false);
  /** The accessible name. Required when `iconOnly` is set, because the content is a glyph. */
  readonly label = input<string | null>(null);
  readonly iconOnly = input(false);
  readonly pressed = output<MouseEvent>();

  readonly classes = computed(
    () => `bs-button bs-button--${this.variant()}${this.iconOnly() ? ' bs-button--icon' : ''}`,
  );
}
