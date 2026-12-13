import { Component, computed, input } from '@angular/core';
import { ICONS, IconName } from './icons';

/**
 * One inline SVG from the shared set (`icons.ts`), sized to the text around it.
 *
 * The mode is the caller's decision and it is expressed by `label`:
 *
 *  - **Decorative** (no `label`) — `aria-hidden="true"`, because the adjacent text already says
 *    what the icon shows. An icon that repeats its label is announced twice; that is why this is
 *    the default rather than something a caller has to remember.
 *  - **Meaningful** (`label`) — `role="img"` and `aria-label`, for an icon that is the only
 *    carrier of the meaning. A glyph-only control must pass a label: it has no text to name it,
 *    the same rule `ButtonComponent`'s `iconOnly` carries.
 *
 * `focusable="false"` is not decoration either: IE/old Edge put an inline SVG in the tab order,
 * and a decorative icon that can take focus is a keyboard trap with no visible reason.
 */
@Component({
  selector: 'book-space-icon',
  template: `
    <svg
      class="bs-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
      [attr.aria-hidden]="decorative() ? 'true' : null"
      [attr.role]="decorative() ? null : 'img'"
      [attr.aria-label]="decorative() ? null : label()"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: [
    `
      .bs-icon {
        width: 1em;
        height: 1em;
        vertical-align: -0.125em;
        flex: none;
      }
    `,
  ],
})
export class IconComponent {
  readonly name = input.required<IconName>();
  /** The accessible name. Absent means decorative: the icon repeats nearby text. */
  readonly label = input('');

  readonly path = computed(() => ICONS[this.name()]);
  readonly decorative = computed(() => this.label().trim() === '');
}
