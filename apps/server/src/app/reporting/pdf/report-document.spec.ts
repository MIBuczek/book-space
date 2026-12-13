import {IClient} from '@models/client.model';
import {IClientSummary} from '@models/reporting.model';
import {CSV_COLUMNS} from '../csv/csv-columns';
import {clientCsvRows} from '../csv/csv';
import {resolveSummaryRange} from '../summary/range';
import {ISummaryBooking, ISummaryRange, summariseClient} from '../summary/summary';
import {
  buildReportDocument,
  entryLines,
  label,
  monthLabel,
  periodText,
  slotLine,
} from './report-document';

/**
 * The PDF's content, proved without a PDF.
 *
 * The document model is where every word and number on the page comes from, so this is where the
 * "the PDF and the CSV cannot disagree" claim is testable: the CSV's own row builder runs here
 * too, and the two are compared field by field. `report-pdf.spec.ts` then proves the renderer
 * prints what the model holds.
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

const slot = (overrides: Record<string, unknown> = {}) => ({
  day: new Date('2026-03-04T10:00:00Z'),
  startHours: new Date('2026-03-04T10:00:00Z'),
  endHours: new Date('2026-03-04T11:00:00Z'),
  status: 'DONE' as const,
  participants: 10,
  comments: 'Trening',
  ...overrides,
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
    {options: [{lights: true}, {toilets: true}], fromHour: new Date('2026-03-04T10:00:00Z'), toHour: new Date('2026-03-04T11:00:00Z')},
  ],
  comments: 'Trening',
  bookedTimes: [slot()],
  ...overrides,
});

// The real range resolver, not a hand-built pair: `to` is the last instant of the month in the
// *facility* calendar, which is `2026-03-31T22:00:00Z` — a UTC midnight here would report April.
const march: ISummaryRange = resolveSummaryRange(
  new Date('2026-03-01T00:00:00Z'),
  new Date('2026-03-01T00:00:00Z'),
  false
);

const documentFor = (bookings: ISummaryBooking[], range: ISummaryRange = march) =>
  buildReportDocument(summariseClient(client, bookings, range), range);

describe('the report document', () => {
  it('titles the page and names the period', () => {
    const document = documentFor([booking()]);

    expect(document.title).toBe('Podsumowanie najmów');
    expect(document.period).toBe('03.2026 – 03.2026');
  });

  it('prints the client block with the CSV column labels', () => {
    const document = documentFor([booking()]);

    expect(document.client).toEqual([
      {label: 'Imie i nazwisko', value: 'Klub Sportowy'},
      {label: 'Typ', value: 'COMPANY'},
      {label: 'Osoba kontaktowa', value: 'Jan Kowalski'},
      {label: 'Telefon', value: '609996064'},
      {label: 'Email', value: 'klub@example.com'},
      {label: 'Ulica', value: 'ul. Sportowa 1'},
      {label: 'Miasto', value: 'siechnice'},
      {label: 'Kod pocztowy', value: '55-010'},
      {label: 'NIP', value: '1234567890'},
    ]);
    // Every label on the page is the CSV's, not a second copy of the same words.
    for (const row of document.client) {
      expect(CSV_COLUMNS.map((column) => column.label)).toContain(row.label);
    }
  });

  it('drops a client field with no value rather than printing it blank', () => {
    const withoutNip = {...client, nip: undefined};
    const summary = summariseClient(withoutNip as IClient, [booking()], march);

    const document = buildReportDocument(summary, march);

    expect(document.client.map((row) => row.label)).not.toContain('NIP');
  });

  it('groups the bookings by facility city with the shared totals line', () => {
    const document = documentFor([
      booking(),
      booking({bookedTimes: [slot({status: 'INITIAL'})]}),
      booking({place: {place: 'orlik', city: 'radwanice'}}),
    ]);

    expect(document.cities.map((city) => city.label)).toEqual(['Siechnice', 'Radwanice']);
    expect(document.cities[0].total).toBe('2 rezerwacji, w tym 1 zrealizowanych.');
    expect(document.cities[1].total).toBe('1 rezerwacji, w tym 1 zrealizowanych.');
  });

  it('drops a city whose bookings all fall outside the period', () => {
    const may = booking({
      place: {place: 'orlik', city: 'radwanice'},
      bookedTimes: [slot({day: new Date('2026-05-04T10:00:00Z')})],
    });

    const document = documentFor([booking(), may]);

    expect(document.cities.map((city) => city.label)).toEqual(['Siechnice']);
  });

  it('leaves an unaccepted booking out', () => {
    const document = documentFor([booking({accepted: false})]);

    expect(document.cities).toEqual([]);
  });

  it('prints the same values as the CSV row for the same booking', () => {
    const bookings = [booking()];

    const csv = clientCsvRows(client, bookings, march)[0];
    const entry = documentFor(bookings).cities[0].entries[0];

    // The booking-level cells.
    expect(entry.building).toBe(csv.building);
    expect(entry.size).toBe(csv.size);
    expect(entry.payment).toBe(csv.payment);
    expect(entry.discount).toBe(csv.discount);
    expect(entry.extraOptions).toBe(csv.extraOptions);
    expect(entry.selectedOptions).toBe(csv.selectedOptions);
    expect(entry.comments).toBe(csv.message);
    // The slot cells.
    expect(entry.slots[0].day).toBe(csv.day);
    expect(entry.slots[0].hours).toBe(`${csv.startHour}–${csv.endHour}`);
    expect(entry.slots[0].participants).toBe(csv.participants);
    expect(entry.slots[0].status).toBe(csv.status);
    expect(entry.slots[0].comments).toBe(csv.message);

    // And the words themselves are the report vocabulary, not the raw stored values.
    expect(entry.building).toBe('Hala sportowa');
    expect(entry.size).toBe('50%');
    expect(entry.payment).toBe('Gotówka');
    expect(entry.extraOptions).toBe('Tak');
    expect(entry.selectedOptions).toBe('Światła,Zaplecze sanitarne');
    expect(entry.slots[0].status).toBe('Zakończona');
  });

  it('omits an empty selected-options list and an absent comment', () => {
    const bare = booking({selectedOptions: [], comments: undefined});

    const entry = documentFor([bare]).cities[0].entries[0];

    expect(entry.selectedOptions).toBe('');
    expect(entry.comments).toBe('');
  });

  it('names the column label or refuses a key the CSV does not have', () => {
    expect(label('building')).toBe('Budynek');
    expect(() => label('nope')).toThrow('No CSV column named "nope"');
  });

  it('formats a month in the facility calendar', () => {
    // 23:30Z on the last day of March is 01:30 on 1 April in Warsaw, so the month is April.
    expect(monthLabel(new Date('2026-03-31T23:30:00Z'))).toBe('04.2026');
  });

  it('says "od początku" when the period is unbounded', () => {
    expect(periodText({fromTheBeginning: true})).toBe('od początku');
    // A partial range cannot reach the report (resolveSummaryRange refuses one), but the
    // fallback must not print `undefined` if it ever does.
    expect(periodText({fromTheBeginning: false, from: march.from})).toBe('od początku');
  });

  it('builds the entry and slot lines from the CSV labels', () => {
    const entry = documentFor([booking()]).cities[0].entries[0];

    expect(entry.lines).toEqual([
      'Budynek: Hala sportowa · Wynajmowana powierzchnia: 50% · Metoda płatności: Gotówka · Udzielony Rabat: 10% · Dodatkowe opcje: Tak',
      'Wybrane Opcje: Światła,Zaplecze sanitarne',
      'Dodatkowe informacje: Trening',
    ]);
    // The facility's wall clock: 10:00Z is 11:00 in Warsaw in March.
    expect(entry.slots[0].line).toBe(
      'Data: 2026-03-04 · Godziny: 11:00–12:00 · Liczba uczestników: 10 · Status: Zakończona · Dodatkowe informacje: Trening'
    );
  });

  it('prints an absent participant count as blank rather than "undefined"', () => {
    const withoutCount = booking({bookedTimes: [{...slot(), participants: undefined}]});

    const entry = documentFor([withoutCount]).cities[0].entries[0];

    expect(entry.slots[0].participants).toBe('');
    expect(entry.slots[0].line).toContain('Liczba uczestników:  ·');
  });

  it('leaves out the optional lines when the booking has neither options nor a comment', () => {
    const entry = documentFor([booking({selectedOptions: [], comments: undefined})]).cities[0].entries[0];

    // One line, not three: an empty option list and an absent comment are omitted rather than
    // printed as a label with nothing after it.
    expect(entry.lines).toEqual([
      'Budynek: Hala sportowa · Wynajmowana powierzchnia: 50% · Metoda płatności: Gotówka · Udzielony Rabat: 10% · Dodatkowe opcje: Tak',
    ]);
  });

  it('builds a line from its parts, including the empty ones', () => {
    expect(
      entryLines({
        building: 'Hala sportowa',
        size: '50%',
        payment: 'Gotówka',
        discount: '',
        extraOptions: 'Nie',
        selectedOptions: '',
        comments: '',
      })
    ).toEqual([
      'Budynek: Hala sportowa · Wynajmowana powierzchnia: 50% · Metoda płatności: Gotówka · Udzielony Rabat:  · Dodatkowe opcje: Nie',
    ]);
    expect(
      slotLine({day: '2026-03-04', hours: '11:00–12:00', participants: '', status: 'Zakończona', comments: ''})
    ).toBe(
      'Data: 2026-03-04 · Godziny: 11:00–12:00 · Liczba uczestników:  · Status: Zakończona · Dodatkowe informacje: '
    );
  });

  it('builds a document with no sections when the client has no booking', () => {
    const empty: IClientSummary = {client};

    const document = buildReportDocument(empty, march);

    expect(document.cities).toEqual([]);
  });
});
