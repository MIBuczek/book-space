import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * The page header every admin tab opens with: the title, an optional subtitle and the tab's
 * primary action.
 *
 * The title and subtitle are translation *keys* (FR-001), not text, so the header re-renders on
 * a language switch without the caller subscribing to anything. The action is projected, so the
 * tab keeps its own button and the header owns only the layout — the same split `ModalComponent`
 * uses for its body.
 */
@Component({
  selector: 'book-space-page-header',
  imports: [TranslatePipe],
  template: `
    <header class="bs-page-header">
      <div class="bs-page-header__text">
        <h1 class="bs-page-header__title">{{ title() | translate }}</h1>
        @if (subtitle() !== '') {
          <p class="bs-page-header__subtitle">{{ subtitle() | translate }}</p>
        }
      </div>
      <div class="bs-page-header__actions">
        <ng-content />
      </div>
    </header>
  `,
  styles: [
    `
      .bs-page-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--bs-space-4);
        margin-bottom: var(--bs-space-6);
      }
      .bs-page-header__title {
        margin: 0;
        font-size: 1.5rem;
        line-height: 1.25;
        color: var(--bs-color-text);
      }
      .bs-page-header__subtitle {
        margin: 0.25rem 0 0;
        color: var(--bs-color-text-muted);
      }
      .bs-page-header__actions {
        display: flex;
        align-items: center;
        gap: var(--bs-space-2);
      }
    `,
  ],
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input('');
}
