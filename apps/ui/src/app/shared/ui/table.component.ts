import { Component, computed, contentChild, input, TemplateRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { injectTranslate } from '@booking/i18n';

interface ITableColumn {
  key: string;
  /** A translation key, or text that needs no translation — the header renders it through the pipe. */
  label: string;
}

/**
 * A data table over a row of `Record<string, unknown>`.
 *
 * Cell values are read by key, so a plain list (clients, facilities) needs nothing more than
 * the columns. The two projected templates cover what a key cannot express:
 *
 *  - `rowActions` adds a trailing cell per row, rendered with the row as `$implicit`, so the
 *    caller puts real buttons there. A table whose only "action" is a link does not need it.
 *  - `rowDetails` adds a full-width detail row under each row when `expandAll` is set,
 *    rendered with the row as `$implicit`. The caller owns the flag, so the expansion state
 *    stays in the feature.
 *
 * `track` is the caller-supplied identity key, because a table with no stable row identity
 * re-creates every row on each render.
 *
 * The table sits in a scrolling wrapper and carries a `min-width` floor (#214): below it the
 * wrapper scrolls rather than squeezing every column to one word per line, so a 360px screen gets
 * a horizontal scroll and readable cells instead of clipped ones. The floor is a layout decision,
 * not a colour, which is why it is a literal rather than a token.
 */
@Component({
  selector: 'book-space-table',
  imports: [NgTemplateOutlet, TranslatePipe],
  template: `
    <div class="bs-table__scroll">
      <table class="bs-table">
        <caption class="bs-table__caption">{{ caption() }}</caption>
        <thead>
          <tr>
            @for (column of columns(); track column.key) {
              <th scope="col">{{ column.label | translate }}</th>
            }
            @if (rowActions()) {
              <th scope="col">{{ resolvedActionsLabel() }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track rowKey(row)) {
            <tr>
              @for (column of columns(); track column.key) {
                <td>{{ cell(row, column.key) }}</td>
              }
              @if (rowActions(); as actions) {
                <td>
                  <ng-container [ngTemplateOutlet]="actions" [ngTemplateOutletContext]="{$implicit: row}" />
                </td>
              }
            </tr>
            @if (expandAll()) {
              @if (rowDetails(); as details) {
                <tr class="bs-table__details">
                  <td [attr.colspan]="columnCount()">
                    <ng-container [ngTemplateOutlet]="details" [ngTemplateOutletContext]="{$implicit: row}" />
                  </td>
                </tr>
              }
            }
          } @empty {
            <tr class="bs-table__empty">
              <td [attr.colspan]="columnCount()">{{ resolvedEmptyMessage() }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: [
    `
      .bs-table__scroll {
        width: 100%;
        overflow-x: auto;
      }
      .bs-table {
        width: 100%;
        min-width: 32rem;
        border-collapse: collapse;
        font-size: var(--bs-font-size-14);
      }
      .bs-table th,
      .bs-table td {
        border-bottom: 1px solid var(--bs-color-border);
        padding: var(--bs-space-2) var(--bs-space-3);
        text-align: left;
        vertical-align: top;
      }
      .bs-table thead th {
        background: var(--bs-color-surface-muted);
        font-weight: var(--bs-font-weight-semibold);
        white-space: nowrap;
      }
      .bs-table tbody tr:hover td {
        background: var(--bs-color-gray-50);
      }
      .bs-table tbody tr.bs-table__details:hover td,
      .bs-table tbody tr.bs-table__empty:hover td {
        background: var(--bs-color-surface-muted);
      }
      .bs-table__caption {
        text-align: left;
        font-weight: var(--bs-font-weight-semibold);
        padding-bottom: var(--bs-space-2);
      }
      .bs-table__details td {
        background: var(--bs-color-surface-muted);
      }
      .bs-table__empty td {
        padding: var(--bs-space-6);
        text-align: center;
        color: var(--bs-color-text-muted);
      }
    `,
  ],
})
export class TableComponent {
  private readonly t = injectTranslate();
  readonly columns = input.required<ITableColumn[]>();
  readonly rows = input.required<Record<string, unknown>[]>();
  readonly caption = input('');
  /** The empty-state text; the caller overrides it, so it is not translated here. */
  readonly emptyMessage = input('');
  /** The row property whose value identifies the row, normally `_id`. */
  readonly trackKey = input('_id');
  /** The label for the projected action column; only rendered when `rowActions` is given. */
  readonly actionsLabel = input('');
  /** The translated default empty message, used when the caller supplies none. */
  readonly resolvedEmptyMessage = computed(
    () => this.emptyMessage() || this.t('shared.table.empty')
  );
  /** The translated default action-column label, used when the caller supplies none. */
  readonly resolvedActionsLabel = computed(
    () => this.actionsLabel() || this.t('shared.table.actions')
  );
  /** Whether every row's `rowDetails` template is rendered. */
  readonly expandAll = input(false);

  readonly rowActions = contentChild<TemplateRef<unknown>>('rowActions');
  readonly rowDetails = contentChild<TemplateRef<unknown>>('rowDetails');

  /** Every column plus the action column when one is projected — the detail/empty span. */
  readonly columnCount = () => this.columns().length + (this.rowActions() ? 1 : 0);

  rowKey(row: Record<string, unknown>): unknown {
    return row[this.trackKey()];
  }

  cell(row: Record<string, unknown>, key: string): unknown {
    return row[key];
  }
}

export type { ITableColumn };
