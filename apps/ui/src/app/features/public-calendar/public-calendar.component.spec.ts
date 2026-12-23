import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {LanguageStore} from '@booking/i18n';
import {IPublicBuilding} from '@models/building.model';
import {IBooking} from '@models/booking.model';
import {SessionStore} from '../../core/session.store';
import {employeeUser} from '../../../testing/fixtures';
import {provideTestI18n} from '../../../testing/i18n-testing';
import {PublicCalendarComponent} from './public-calendar.component';

const facility = (
  property: string,
  city: IPublicBuilding['city'],
  name: string
): IPublicBuilding => ({
  _id: property,
  name,
  property,
  city,
  sizes: ['1/1'],
  lighting: true,
  toilets: true,
});

const FACILITIES: IPublicBuilding[] = [
  facility('hala-sportowa', 'siechnice', 'Hala Sportowa'),
  facility('sala-a', 'siechnice', 'Sala A'),
  facility('hala-radwanice', 'radwanice', 'Hala Radwanice'),
];

const booking = (overrides: Partial<IBooking> = {}): IBooking => ({
  _id: 'b1',
  type: 'INDIVIDUAL',
  place: {place: 'hala-sportowa', city: 'siechnice'},
  size: '1/1',
  nick: 'Klub Pływacki',
  personName: 'Jan Kowalski',
  personEmail: 'jan@example.com',
  personPhone: '600100200',
  month: 0,
  bookedTimes: [
    {
      day: new Date('2026-03-10T00:00:00.000Z'),
      startHours: new Date('2026-03-10T08:00:00.000Z'),
      endHours: new Date('2026-03-10T10:00:00.000Z'),
      status: 'INITIAL',
    },
  ],
  accepted: true,
  archive: false,
  paymentMethod: 'CASH',
  extraOptions: false,
  selectedOptions: [],
  ...overrides,
});

const page = (items: IBooking[]) => ({items, total: items.length, page: 1, limit: 50});

describe('PublicCalendarComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [PublicCalendarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTestI18n()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  /**
   * Renders the component and lets the facility list arrive.
   *
   * The bookings request is issued by a resource whose params depend on the selected
   * facility, so it appears one microtask after the facility flush — `await Promise.resolve()`
   * drains that, then `detectChanges` runs the effects. Under zoneless there is no zone to do
   * either for us.
   *
   * The anchor is pinned to noon on 10 March 2026 (a Tuesday) so the loaded week is fixed and
   * the fixture's Tuesday slot falls inside it; the default `now` would make the assertion
   * depend on the day the suite runs.
   */
  const ANCHOR = new Date('2026-03-10T12:00:00.000Z');

  const render = async (facilities: IPublicBuilding[] = FACILITIES) => {
    const fixture = TestBed.createComponent(PublicCalendarComponent);
    fixture.componentInstance.anchor.set(ANCHOR);
    fixture.detectChanges();
    httpMock.expectOne('/api/buildings').flush(facilities);
    await Promise.resolve();
    fixture.detectChanges();
    return fixture;
  };

  const bookingsRequest = () => httpMock.expectOne((request) => request.url === '/api/bookings');

  const settle = async (fixture: ReturnType<typeof TestBed.createComponent<PublicCalendarComponent>>) => {
    await Promise.resolve();
    fixture.detectChanges();
  };

  const buttonByText = (fixture: ReturnType<typeof TestBed.createComponent<PublicCalendarComponent>>, label: string) =>
    Array.from(
      fixture.nativeElement.querySelectorAll('book-space-button') as NodeListOf<HTMLElement>
    )
      .find((button) => button.textContent?.includes(label))
      ?.querySelector('button');

  it('renders the calendar body as a card, including its loading state', async () => {
    const fixture = await render();
    const body = fixture.nativeElement.querySelector('.bs-card.bs-calendar__body') as HTMLElement;

    expect(body).not.toBeNull();
    // The status line is inside the surface, so a loading calendar is a card with a message
    // rather than a message floating above where the card will be.
    expect(body.querySelector('[role="status"]')).not.toBeNull();

    // Drain the pending read so the shared `httpMock.verify()` in afterEach sees a clean slate.
    bookingsRequest().flush(page([]));
  });

  it('loads the facilities and requests the week of the first facility', async () => {
    const fixture = await render();
    const request = bookingsRequest();
    const params = request.request.params;
    expect(params.get('city')).toBe('siechnice');
    expect(params.get('building')).toBe('hala-sportowa');
    expect(params.get('from')).not.toBeNull();
    expect(params.get('to')).not.toBeNull();
    request.flush(page([]));
    await settle(fixture);

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Kalendarz rezerwacji obiektów'
    );
  });

  it('renders the FullCalendar time grid and a booking event', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);

    const body = fixture.nativeElement.querySelector('.bs-card.bs-calendar__body') as HTMLElement;
    expect(body.querySelector('full-calendar')).not.toBeNull();
    expect(body.querySelector('.bs-event')).not.toBeNull();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Klub Pływacki');
    // 08:00Z and 10:00Z are 09:00 and 11:00 in Europe/Warsaw in March (UTC+1).
    expect(text).toContain('09:00–11:00');
  });

  it('shows the nickname to the public and the tenant name to staff', async () => {
    const publicFixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(publicFixture);
    expect((publicFixture.nativeElement as HTMLElement).textContent).toContain('Klub Pływacki');
    expect((publicFixture.nativeElement as HTMLElement).textContent).not.toContain('Jan Kowalski');
  });

  it('reports no events while the bookings read is in flight', async () => {
    const fixture = await render();
    expect(fixture.componentInstance.events()).toEqual([]);
    bookingsRequest().flush(page([]));
    await settle(fixture);
  });

  it('labels a staff event with the tenant name', async () => {
    TestBed.inject(SessionStore).set(employeeUser());
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Jan Kowalski');
  });

  it('configures FullCalendar with Warsaw time and an accessible approved status icon', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);

    const eventContent = fixture.nativeElement.querySelector('.bs-calendar__event-content') as HTMLElement;
    expect(fixture.componentInstance.calendarOptions().timeZone).toBe('Europe/Warsaw');
    const status = eventContent.querySelector('.bs-calendar__event-status') as HTMLElement;
    expect(status.textContent).toBe('✓');
    expect(status.getAttribute('aria-label')).toBe('Zatwierdzona');
    expect(status.classList).toContain('bs-calendar__event-status--accepted');
    expect(status.classList).toContain('bs-calendar__event-status--corner');
    expect(eventContent.classList).toContain('bs-calendar__event-content--default');
  });

  it('shows an accessible grey question mark for a booking awaiting approval', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking({accepted: false})]));
    await settle(fixture);

    const status = fixture.nativeElement.querySelector('.bs-calendar__event-status') as HTMLElement;
    expect(status.textContent).toBe('?');
    expect(status.getAttribute('aria-label')).toBe('Oczekująca');
    expect(status.classList).toContain('bs-calendar__event-status--pending');
    expect(status.classList).toContain('bs-calendar__event-status--corner');
  });

  it('marks completed events for light default text and hover styling', async () => {
    const fixture = await render();
    bookingsRequest().flush(
      page([booking({bookedTimes: [{...booking().bookedTimes[0], status: 'DONE'}]})])
    );
    await settle(fixture);

    const eventContent = fixture.nativeElement.querySelector('.bs-calendar__event-content') as HTMLElement;
    expect(eventContent.classList).toContain('bs-calendar__event-content--done');
  });

  it('synchronizes a FullCalendar view change and styles today cells', async () => {
    const fixture = await render([]);
    await settle(fixture);

    const options = fixture.componentInstance.calendarOptions();
    const dayCellClass = options.dayCellClass as (info: {isToday: boolean}) => string;
    expect(dayCellClass({isToday: true})).toBe('bs-calendar__today');
    expect(dayCellClass({isToday: false})).toBe('');

    const preventDefault = jest.fn();
    options.eventClick?.({
      jsEvent: {preventDefault},
      event: {extendedProps: {}},
    } as never);
    expect(preventDefault).toHaveBeenCalled();
    expect(fixture.componentInstance.selected()).toBeNull();

    options.datesSet?.({
      view: {type: 'listWeek', currentStart: new Date(ANCHOR.getTime() + 7 * 24 * 60 * 60 * 1000)},
    } as never);
    expect(fixture.componentInstance.view()).toBe('list');
    expect(fixture.componentInstance.anchor()).toEqual(
      new Date(ANCHOR.getTime() + 7 * 24 * 60 * 60 * 1000)
    );
    await settle(fixture);
  });

  it('updates FullCalendar locale when the active language changes', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    await TestBed.inject(LanguageStore).set('en');

    expect(fixture.componentInstance.calendarOptions().locale).toBe('en');
  });

  it('supports stepping and today before the FullCalendar view is mounted', async () => {
    const fixture = await render([]);
    const component = fixture.componentInstance;
    const initialAnchor = component.anchor();

    component.onView('list');
    component.step(-1);
    expect(component.anchor().getTime()).toBeLessThan(initialAnchor.getTime());

    component.today();
    expect(component.anchor()).toBeInstanceOf(Date);
  });

  it('resets the facility when the city changes and refetches', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    const selects = fixture.nativeElement.querySelectorAll('select') as NodeListOf<HTMLSelectElement>;
    selects[0].value = 'radwanice';
    selects[0].dispatchEvent(new Event('change'));
    await settle(fixture);

    expect(bookingsRequest().request.params.get('building')).toBe('hala-radwanice');
  });

  it('selects a facility from the second selector', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    const selects = fixture.nativeElement.querySelectorAll('select') as NodeListOf<HTMLSelectElement>;
    selects[1].value = 'sala-a';
    selects[1].dispatchEvent(new Event('change'));
    await settle(fixture);

    expect(bookingsRequest().request.params.get('building')).toBe('sala-a');
  });

  it('keeps the chosen facility when the facility list refreshes', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    const selects = fixture.nativeElement.querySelectorAll('select') as NodeListOf<HTMLSelectElement>;
    selects[1].value = 'sala-a';
    selects[1].dispatchEvent(new Event('change'));
    await settle(fixture);
    bookingsRequest().flush(page([]));
    await settle(fixture);

    fixture.componentInstance.facilitiesResource.reload();
    // `reload()` schedules through RxJS's async scheduler, so a macrotask has to drain
    // before the request is observable (a microtask is enough for the first read). The
    // response is a fresh array, as a real HTTP response is — the same reference would let
    // `buildingOptions` stay memoised and hide the keep-the-selection path.
    await new Promise((resolve) => setTimeout(resolve));
    httpMock.expectOne('/api/buildings').flush(FACILITIES.map((facility) => ({...facility})));
    await settle(fixture);

    expect(fixture.componentInstance.building()).toBe('sala-a');
  });

  it('loads a single facility-local day in the day view', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    buttonByText(fixture, 'Dzień')?.click();
    await settle(fixture);

    // The anchor's facility-local day is 10 March 2026, which is 09 Mar 23:00Z – 10 Mar
    // 22:59:59.999Z in Europe/Warsaw. The day view loads exactly that day.
    const request = bookingsRequest();
    expect(request.request.params.get('from')).toBe('2026-03-09T23:00:00.000Z');
    expect(request.request.params.get('to')).toBe('2026-03-10T22:59:59.999Z');
    expect(fixture.nativeElement.querySelector('.bs-calendar__title')?.textContent).toContain(
      '2026-03-10'
    );
  });

  it('renders the month list with its label', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    buttonByText(fixture, 'Miesiąc')?.click();
    await settle(fixture);
    bookingsRequest().flush(page([]));
    await settle(fixture);

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Brak rezerwacji w wybranym okresie.');
    expect(text).toMatch(
      /styczeń|luty|marzec|kwiecień|maj|czerwiec|lipiec|sierpień|wrzesień|październik|listopad|grudzień/
    );
  });

  it('shows the public notice to an anonymous caller', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'tylko zatwierdzone przez administratora rezerwacje'
    );
  });

  it('hides the public notice from staff', async () => {
    TestBed.inject(SessionStore).set(employeeUser());
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'tylko zatwierdzone przez administratora rezerwacje'
    );
  });

  it('shows the booking details, including client fields, when a staff member selects an event', async () => {
    TestBed.inject(SessionStore).set(employeeUser());
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);

    (fixture.nativeElement.querySelector('.bs-event') as HTMLButtonElement).click();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog.textContent).toContain('Szczegóły rezerwacji');
    expect(dialog.textContent).toContain('2026-03-10');
    expect(dialog.textContent).toContain('09:00–11:00');
    expect(dialog.textContent).toContain('1/1');
    expect(dialog.textContent).toContain('Zatwierdzona');
    expect(dialog.textContent).toContain('jan@example.com');
  });

  it('omits the client fields from the details for a public caller', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);

    (fixture.nativeElement.querySelector('.bs-event') as HTMLButtonElement).click();
    await settle(fixture);

    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('Szczegóły rezerwacji');
    expect(dialog.textContent).not.toContain('Jan Kowalski');
    expect(dialog.textContent).not.toContain('jan@example.com');
    expect(dialog.textContent).not.toContain('600100200');
  });

  it('closes the details modal with its close action and clears the selection', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);
    (fixture.nativeElement.querySelector('.bs-event') as HTMLButtonElement).click();
    await settle(fixture);

    buttonByText(fixture, 'Zamknij')?.click();
    await settle(fixture);

    expect(fixture.componentInstance.selected()).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('dialog')?.textContent).not.toContain(
      'Szczegóły rezerwacji'
    );
  });

  it('clears the selected event when the dialog closes with Escape', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([booking()]));
    await settle(fixture);
    (fixture.nativeElement.querySelector('.bs-event') as HTMLButtonElement).click();
    await settle(fixture);

    (fixture.nativeElement.querySelector('dialog') as HTMLDialogElement).close();
    await settle(fixture);

    expect(fixture.componentInstance.selected()).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('dialog')?.textContent).not.toContain(
      'Szczegóły rezerwacji'
    );
  });

  it('shows an error message when the bookings read fails', async () => {
    const fixture = await render();
    bookingsRequest().flush({}, {status: 500, statusText: 'Internal Server Error'});
    await settle(fixture);

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Nie udało się wczytać rezerwacji');
  });

  it('prompts for a facility when there are no facilities', async () => {
    // Cities derive from the facilities (FR-007), so the only way a selector has no facility to
    // offer is an empty facility list; the prompt is the branch that renders then.
    const fixture = await render([]);
    await settle(fixture);

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Wybierz obiekt, aby zobaczyć kalendarz.'
    );
  });

  it('moves the period forward', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    buttonByText(fixture, 'Następny')?.click();
    await settle(fixture);

    expect(bookingsRequest()).toBeTruthy();
  });

  it('moves the period backward with FullCalendar navigation', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    const initialAnchor = fixture.componentInstance.anchor();
    fixture.componentInstance.step(-1);
    await settle(fixture);

    expect(fixture.componentInstance.anchor().getTime()).toBeLessThan(initialAnchor.getTime());
    bookingsRequest().flush(page([]));
  });

  it('returns to the current period', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);

    buttonByText(fixture, 'Dzisiaj')?.click();
    await settle(fixture);

    expect(bookingsRequest()).toBeTruthy();
  });

  it('switches to the week view from the day view', async () => {
    const fixture = await render();
    bookingsRequest().flush(page([]));
    await settle(fixture);
    buttonByText(fixture, 'Dzień')?.click();
    await settle(fixture);
    bookingsRequest().flush(page([]));
    await settle(fixture);

    buttonByText(fixture, 'Tydzień')?.click();
    await settle(fixture);

    expect(bookingsRequest()).toBeTruthy();
  });
});
