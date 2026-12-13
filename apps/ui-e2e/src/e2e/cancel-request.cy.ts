/**
 * A public visitor cancels their own request (issue #194, spec.md §9 Q2).
 *
 * The whole point of the feature is that the applicant has no account, so the journey is the
 * only proof that the flow works end to end: the token comes back once on the create response,
 * the link carries it in the fragment, the page posts it, and the stored record changes. A
 * unit test can hold each of those; only this run shows the link the browser actually renders
 * is the one the server accepts.
 */
describe('US2 — a public visitor cancels the request they submitted', () => {
  beforeEach(() => {
    cy.resetBackend();
  });

  /** Fills and submits the public request form, returning the nickname it was saved under. */
  const submitRequest = (nick: string) => {
    cy.visit('/booking-request');

    cy.selectByLabel('Miasto', 'siechnice');
    cy.selectByLabel('Obiekt', 'hala-sportowa');
    cy.selectByLabel('Rozmiar', '1/1');
    cy.selectByLabel('Typ', 'Osoba prywatna');
    cy.typeByLabel('Nazwa w kalendarzu', nick);
    cy.typeByLabel('Imię i nazwisko', 'Jan Nowak');
    cy.typeByLabel('E-mail', 'jan.nowak@example.com');
    cy.typeByLabel('Telefon', '600700800');
    cy.selectByLabel('Płatność', 'Przelew');

    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    cy.setDateByLabel('Dzień', iso);
    cy.selectByLabel('Od godziny', '9');
    cy.selectByLabel('Do godziny', '10');
    cy.contains('button', 'Dodaj termin').click();

    cy.checkByLabel('Akceptuję klauzulę informacyjną RODO');
    cy.contains('button', 'Wyślij prośbę o rezerwację').click();
    cy.get('.bs-alert[data-tone="success"]').should('contain', 'oczekuje na zatwierdzenie');
  };

  it('offers the cancellation link once, with the token in the fragment', () => {
    submitRequest('E2E Anulowanie');

    cy.contains('Zapisz ten link');
    cy.get('a[href^="/cancel-booking/"]')
      .should('have.attr', 'href')
      .and('match', /^\/cancel-booking\/[0-9a-f]{24}#token=[A-Za-z0-9_-]{43}$/);
  });

  it('cancels the booking through the link and stores every slot as cancelled', () => {
    submitRequest('E2E Anulowanie');

    cy.get('a[href^="/cancel-booking/"]').click();
    cy.location('pathname').should('match', /^\/cancel-booking\/[0-9a-f]{24}$/);
    // The capability is in the fragment, so it never reaches the server as part of a request.
    cy.location('hash').should('match', /^#token=[A-Za-z0-9_-]{43}$/);

    cy.contains('button', 'Anuluj prośbę').click();
    cy.get('.bs-alert[data-tone="success"]').should('contain', 'została anulowana');

    // The record survives as a status transition, which is what staff and reporting read.
    cy.task<Record<string, unknown> | null>('backend:findBookingByNick', 'E2E Anulowanie').then(
      (booking) => {
        expect(booking, 'the cancelled booking is still stored').to.not.equal(null);
        const slots = booking?.bookedTimes as Array<{status: string}> | undefined;
        expect(slots?.map((slot) => slot.status)).to.deep.equal(['CANCELED']);
        expect(booking).to.include({accepted: false, archive: false});
      }
    );
  });

  it('refuses a link that carries no token', () => {
    cy.visit('/cancel-booking/507f1f77bcf86cd799439011');

    cy.get('.bs-alert[data-tone="danger"]').should('contain', 'Ten link jest niekompletny');
    cy.contains('button', 'Anuluj prośbę').should('not.exist');
  });

  it('reports an unusable link when the token does not match', () => {
    cy.visit(`/cancel-booking/507f1f77bcf86cd799439011#token=${'A'.repeat(43)}`);

    cy.contains('button', 'Anuluj prośbę').click();
    cy.get('.bs-alert[data-tone="danger"]').should('contain', 'Nie znaleźliśmy rezerwacji');
  });
});
