import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { axe } from 'jest-axe';
import { provideTestI18n } from '../testing/i18n-testing';
import { AlertComponent } from './shared/ui/alert.component';
import { BadgeComponent } from './shared/ui/badge.component';
import { ButtonComponent } from './shared/ui/button.component';
import { IconComponent } from './shared/ui/icon.component';
import { InputComponent } from './shared/ui/input.component';
import { ModalComponent } from './shared/ui/modal.component';
import { PaginationComponent } from './shared/ui/pagination.component';
import { SelectComponent } from './shared/ui/select.component';
import { TableComponent } from './shared/ui/table.component';

/**
 * The automated accessibility guard (NFR-006, #220).
 *
 * `jest-axe` runs axe-core over the rendered page, which is the only check that can see a defect
 * spanning several components — an unlabelled control, a table whose headers do not describe its
 * cells, a dialog with no accessible name. A per-component assertion cannot: each component is
 * correct on its own and the page is not.
 *
 * Three things about how this runs are load-bearing:
 *
 *  - **The fixture is appended to `document.body`.** axe scans a tree it can see, and a detached
 *    subtree is a subtree whose rules mostly do not apply.
 *  - **The modal is audited open, in a second run.** While a modal dialog is open axe treats
 *    everything outside it as hidden — which is correct, and which means one run cannot cover
 *    both the page and the dialog. Verified: with the dialog open, a deliberately unlabelled
 *    input elsewhere on the page is *not* reported.
 *  - **`color-contrast` is off.** jsdom does not paint, so axe reports the rule as incomplete
 *    rather than passing it; a rule that cannot fail is worse than no rule. Contrast is measured
 *    from the tokens by `contrast.spec.ts`, and the ratios in `docs/ui-style-guide.md` come from
 *    that measurement. The two specs are the audit: one reads the page, the other the palette.
 */
@Component({
  imports: [
    AlertComponent,
    BadgeComponent,
    ButtonComponent,
    IconComponent,
    InputComponent,
    ModalComponent,
    PaginationComponent,
    SelectComponent,
    TableComponent,
  ],
  template: `
    <main class="bs-page">
      <h1>Rezerwacje</h1>

      <book-space-alert tone="info">Zapisano.</book-space-alert>
      <book-space-alert tone="warning">Termin się nakłada.</book-space-alert>

      <p>
        <book-space-badge tone="neutral">Wersja robocza</book-space-badge>
        <book-space-badge tone="success">Zaakceptowana</book-space-badge>
      </p>

      <form>
        <book-space-input
          label="Nazwa w kalendarzu"
          hint="Widoczna publicznie."
          [required]="true"
        />
        <book-space-input label="E-mail" type="email" error="Nieprawidłowy adres." />
        <book-space-select label="Obiekt" placeholder="Wybierz obiekt" [options]="options" />
        <book-space-button type="submit">Zapisz</book-space-button>
        <book-space-button variant="secondary">Anuluj</book-space-button>
        <book-space-button variant="tertiary">Wyczyść</book-space-button>
        <book-space-button variant="accent">Podświetl</book-space-button>
        <book-space-button variant="danger">Usuń</book-space-button>
        <book-space-button variant="tertiary" [iconOnly]="true" label="Odśwież">
          <book-space-icon name="refresh" />
        </book-space-button>
        <book-space-button [disabled]="true">Niedostępne</book-space-button>
      </form>

      <book-space-table caption="Lista rezerwacji" [columns]="columns" [rows]="rows" />

      <book-space-pagination [page]="1" [total]="3" [limit]="20" />

      <book-space-modal [open]="confirmOpen()" title="Potwierdź usunięcie">
        <p>Czy na pewno usunąć rezerwację?</p>
        <div class="bs-modal__actions">
          <book-space-button variant="secondary">Anuluj</book-space-button>
          <book-space-button variant="danger">Usuń</book-space-button>
        </div>
      </book-space-modal>
    </main>
  `,
})
class PageComponent {
  readonly confirmOpen = signal(false);
  readonly options = [
    { value: 'hala', label: 'Hala sportowa' },
    { value: 'sala', label: 'Sala konferencyjna' },
  ];
  readonly columns = [
    { key: 'nick', label: 'Nazwa' },
    { key: 'status', label: 'Status' },
  ];
  readonly rows: Record<string, unknown>[] = [{ nick: 'KS Siechnice', status: 'Zaakceptowana' }];
}

describe('the rendered page', () => {
  beforeAll(() => {
    // The app's `index.html` declares both; the test document has to as well, or the
    // document-level rules fail for a reason the page does not have.
    document.documentElement.lang = 'pl';
    document.title = 'Book Space';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const render = async (confirmOpen = false) => {
    await TestBed.configureTestingModule({
      imports: [PageComponent],
      providers: [provideTestI18n()],
    }).compileComponents();
    const fixture = TestBed.createComponent(PageComponent);
    fixture.componentInstance.confirmOpen.set(confirmOpen);
    fixture.detectChanges();
    await fixture.whenStable();
    document.body.append(fixture.nativeElement);
    return fixture;
  };

  /** Every rule axe can evaluate in jsdom; only the one it cannot is disabled. */
  const audit = async () =>
    axe(document.body, { rules: { 'color-contrast': { enabled: false } } });

  it('has no axe violation', async () => {
    await render();

    const results = await audit();

    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  }, 15_000);

  it('has no axe violation with a modal dialog open', async () => {
    await render(true);

    const results = await audit();

    // axe scans the open dialog only, so this is the dialog's audit: a confirmation whose
    // accessible name, button labels and role are the whole of its usability.
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    expect(results.passes.length).toBeGreaterThan(0);
  }, 15_000);

  it('gives every focusable element a native control to draw the ring on', async () => {
    await render();

    const focusable = [...document.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]'
    )];

    expect(focusable.length).toBeGreaterThan(0);
    // The ring is the global `:focus-visible` rule, which reaches a native control by element
    // type. A `<div role="button" tabindex="0">` is focusable and gets no ring, which is the
    // defect this asserts against — not that a particular CSS file contains a particular line.
    const native = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA']);
    expect(focusable.filter((element) => !native.has(element.tagName))).toEqual([]);
  });

  it('names the dialog after its heading', async () => {
    const fixture = await render(true);
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).not.toBeNull();
    expect(dialog.querySelector(`#${labelledBy}`)?.textContent?.trim()).toBe(
      'Potwierdź usunięcie'
    );
  });
});
