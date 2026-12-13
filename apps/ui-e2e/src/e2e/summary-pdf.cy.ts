/**
 * The server-generated PDF (#199, FR-030), over the real stack.
 *
 * The unit specs render the document from the source tree, where the font is resolved through a
 * `cwd`-relative path. This spec runs against the *built* `dist/apps/server/main.js`, so it is
 * the only place the bundled font's location (`<bundle>/assets/fonts/`) is proved: a deploy that
 * shipped the bundle without its assets answers `500` here and nowhere else.
 */
describe('the summary PDF', () => {
  beforeEach(() => {
    cy.resetBackend();
  });

  it('serves a PDF file for a seeded client', () => {
    cy.request('POST', '/api/auth/sign-in', {
      email: 'office@example.com',
      password: 'password123',
    })
      .its('body.token')
      .then((token: string) => {
        const authorization = `Bearer ${token}`;
        cy.request<{items: Array<{_id: string}>}>({
          url: '/api/clients',
          headers: {authorization},
        }).then((clients) => {
          const clientId = clients.body.items[0]._id;
          cy.request({
            url: `/api/reporting/summary.pdf?clientId=${clientId}&fromTheBeginning=true`,
            headers: {authorization},
            encoding: 'binary',
          }).then((response) => {
            expect(response.status).to.eq(200);
            expect(response.headers['content-type']).to.contain('application/pdf');
            // The bytes, not the status: a `Buffer` returned from a Nest handler would answer
            // `200` with a JSON body, which is the failure a status-only assertion misses.
            expect(String(response.body).slice(0, 5)).to.eq('%PDF-');
          });
        });
      });
  });
});
