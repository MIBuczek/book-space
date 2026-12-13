import {existsSync} from 'fs';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import {IClient} from '@models/client.model';
import {IClientSummary} from '@models/reporting.model';
import {resolveSummaryRange} from '../summary/range';
import {ISummaryBooking, summariseClient} from '../summary/summary';
import {IReportDocument, buildReportDocument} from './report-document';
import {fontPath, renderReportPdf} from './report-pdf';

/**
 * The renderer, proved against the bytes it produces.
 *
 * `pdf-parse` (a dev dependency, test-only) extracts the text back out of the file, so these
 * assertions are about what a reader sees rather than about a function's return value: the
 * Polish labels survive the embedded font, the totals reach the page, and a long report
 * paginates and numbers its pages.
 */

const client = {
  _id: 'client-1',
  type: 'COMPANY',
  name: 'Klub Sportowy',
  contactPerson: 'Jan Kowalski',
  phone: '609996064',
  email: 'klub@example.com',
  street: 'ul. Sportowa 1',
  city: 'siechnice',
  zipCode: '55-010',
  nip: '1234567890',
} as IClient;

const slot = (day: string, status: 'DONE' | 'INITIAL' = 'DONE') => ({
  day: new Date(day),
  startHours: new Date(day),
  endHours: new Date(new Date(day).getTime() + 60 * 60 * 1000),
  status,
  participants: 10,
  comments: 'Trening',
});

const booking = (overrides: Partial<ISummaryBooking> = {}): ISummaryBooking => ({
  clientId: 'client-1',
  accepted: true,
  place: {place: 'hala-sportowa', city: 'siechnice'},
  size: '1/2',
  paymentMethod: 'CASH',
  discount: '10%',
  extraOptions: true,
  selectedOptions: [
    {
      options: [{lights: true}, {toilets: true}],
      fromHour: new Date('2026-03-04T10:00:00Z'),
      toHour: new Date('2026-03-04T11:00:00Z'),
    },
  ],
  comments: 'Trening',
  bookedTimes: [slot('2026-03-04T10:00:00Z')],
  ...overrides,
});

const march = resolveSummaryRange(new Date('2026-03-01T00:00:00Z'), new Date('2026-03-01T00:00:00Z'), false);

const documentFor = (bookings: ISummaryBooking[]): IReportDocument =>
  buildReportDocument(summariseClient(client, bookings, march), march);

/**
 * The extracted text, plus the bytes.
 *
 * The copy into a fresh `Uint8Array` is load-bearing: `Buffer.concat` returns a view into a
 * pooled 64 KB buffer, and the pdf.js build inside `pdf-parse` (1.10) ignores a typed array's
 * `byteOffset`, so it reads from the start of the pool and rejects the file with "bad XRef
 * entry". The same bytes parsed from a file work, which is what makes this look like a corrupt
 * PDF when it is not.
 */
const textOf = async (document: IReportDocument) => {
  const pdf = await renderReportPdf(document);
  return {pdf, ...(await pdfParse(new Uint8Array(pdf)))};
};

describe('the report PDF', () => {
  it('resolves the bundled font', () => {
    // A missing asset would otherwise be a `500` at report time and nothing else in the suite
    // would notice: the renderer is the only consumer.
    expect(existsSync(fontPath())).toBe(true);
    expect(fontPath()).toMatch(/Inter-Regular\.ttf$/);
  });

  it('refuses to render a report it cannot letter, naming every path it tried', async () => {
    // A deploy that shipped the bundle without its assets. The path list is a parameter so this
    // is the real resolver failing rather than a stubbed filesystem: without the error, PDFKit
    // raises a bare `ENOENT` that names no path and reads like a code fault.
    await expect(
      renderReportPdf(documentFor([booking()]), ['/nonexistent/Inter-Regular.ttf'])
    ).rejects.toThrow(
      'The report font is missing; looked in: /nonexistent/Inter-Regular.ttf'
    );
  });

  it('produces a PDF file rather than an HTML page', async () => {
    const {pdf} = await textOf(documentFor([booking()]));

    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
    expect(new TextDecoder('latin1').decode(pdf)).toContain('%%EOF');
  });

  it('prints the title, the period and the client block', async () => {
    const {text} = await textOf(documentFor([booking()]));

    expect(text).toContain('Podsumowanie najmów');
    expect(text).toContain('Okres: 03.2026 – 03.2026');
    expect(text).toContain('Imie i nazwisko: Klub Sportowy');
    expect(text).toContain('NIP: 1234567890');
  });

  it('prints the city, the totals line and the booking details', async () => {
    const {text} = await textOf(
      documentFor([booking(), booking({bookedTimes: [slot('2026-03-05T10:00:00Z', 'INITIAL')]})])
    );

    expect(text).toContain('Siechnice');
    expect(text).toContain('2 rezerwacji, w tym 1 zrealizowanych.');
    expect(text).toContain('Budynek: Hala sportowa');
    expect(text).toContain('Wynajmowana powierzchnia: 50%');
    expect(text).toContain('Metoda płatności: Gotówka');
    expect(text).toContain('Dodatkowe opcje: Tak');
  });

  it('prints the Polish characters, which the built-in fonts cannot', async () => {
    // PDFKit's standard fonts are WinAnsi-encoded and have no `ń`, `ś`, `ź` or `ż`; a report
    // rendered with them prints `Zako?czona`. The extraction proves the embedded font and its
    // ToUnicode map are both present.
    const {text} = await textOf(documentFor([booking()]));

    expect(text).toContain('Zakończona');
    expect(text).toContain('Światła,Zaplecze sanitarne');
    expect(text).toContain('Dodatkowe informacje: Trening');
  });

  it('prints one line per slot with the CSV formatting', async () => {
    const {text} = await textOf(documentFor([booking()]));

    expect(text).toContain('Data: 2026-03-04');
    expect(text).toContain('Godziny: 11:00–12:00');
    expect(text).toContain('Liczba uczestników: 10');
    expect(text).toContain('Status: Zakończona');
  });

  it('says the period is empty rather than printing an empty page', async () => {
    const {text} = await textOf(documentFor([]));

    expect(text).toContain('Brak rezerwacji w wybranym okresie.');
    expect(text).not.toContain('Siechnice');
  });

  it('paginates a long report and numbers every page', async () => {
    const many = Array.from({length: 40}, (_, index) =>
      booking({
        bookedTimes: [slot(`2026-03-${String((index % 28) + 1).padStart(2, '0')}T10:00:00Z`)],
      })
    );

    const {pdf, numpages, text} = await textOf(documentFor(many));

    expect(numpages).toBeGreaterThan(1);
    expect(text).toContain(`Strona 1 z ${numpages}`);
    expect(text).toContain(`Strona ${numpages} z ${numpages}`);
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
