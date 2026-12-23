import {Component, computed, inject, linkedSignal, signal, viewChild} from '@angular/core';
import {rxResource} from '@angular/core/rxjs-interop';
import {TranslatePipe} from '@ngx-translate/core';
import {LanguageStore, injectTranslate} from '@booking/i18n';
import {IPublicBuilding} from '@models/building.model';
import {
  CalendarOptions,
  DatesSetInfo,
  EventClickInfo,
  EventDisplayInfo,
  EventInput,
} from '@fullcalendar/angular';
import {FullCalendarComponent, FullCalendarModule} from '@fullcalendar/angular';
import dayGridPlugin from '@fullcalendar/angular/daygrid';
import interactionPlugin from '@fullcalendar/angular/interaction';
import listPlugin from '@fullcalendar/angular/list';
import timeGridPlugin from '@fullcalendar/angular/timegrid';
import classicThemePlugin from '@fullcalendar/angular/themes/classic';
import plLocale from '@fullcalendar/angular/locales/pl';
import {BookingsApi} from '../../core/bookings.api';
import {FacilitiesApi} from '../../core/facilities.api';
import {SessionStore} from '../../core/session.store';
import {ButtonComponent, ISelectOption, ModalComponent, SelectComponent} from '../../shared/ui';
import {
  ICalendarEvent,
  TCalendarView,
  bookingsToEvents,
  dayColumn,
  monthLabel,
  periodFor,
  shiftAnchor,
  statusLabel,
  weekColumns,
} from './calendar-events';

import {cityOptions as buildCityOptions, keepSelected} from '../../core/city-options';

/**
 * The public calendar (FR-037, FR-038).
 *
 * The legacy `Calender.tsx` rendered FullCalendar with week, day and list views, Polish
 * locale, `06:00`–`24:00`, Monday first, event colouring by state and `QUIT` slots hidden.
 * This renders FullCalendar with those semantics, driven by signals: the booking read follows the
 * view on screen, and the period it asks for is facility-local.
 *
 * The city and facility selectors need the facility list, which `GET /buildings` serves to a
 * public caller (T034). The list is fetched once and filtered in the browser rather than
 * re-fetched per city, because a city change is a filter over twelve records, not a read.
 *
 * The bookings read is `GET /bookings`, which is public and redacts the tenant's personal
 * fields for an anonymous caller. The period the view loads is the week, day or month on
 * screen, facility-local (R4): an anonymous caller must name a period, and the calendar
 * always has one. Staff see the same calendar with the tenant's name on each event — the
 * label rule is `eventLabel`, and the redaction is the API's, so the client cannot show what
 * it was not given.
 *
 * Every label, heading and notice is translated (FR-001), so no user-facing text is hardcoded
 * in the template.
 */
@Component({
  selector: 'book-space-public-calendar',
  imports: [SelectComponent, ButtonComponent, ModalComponent, TranslatePipe, FullCalendarModule],
  template: `
    <section class="bs-page">
      <h1>{{ 'calendar.title' | translate }}</h1>

      <div class="bs-calendar__controls">
        <book-space-select
          [label]="'calendar.city' | translate"
          [options]="cityOptions()"
          [value]="city()"
          (valueChange)="onCity($event)"
        />
        <book-space-select
          [label]="'calendar.facility' | translate"
          [options]="buildingOptions()"
          [value]="building()"
          [placeholder]="'calendar.facilityPlaceholder' | translate"
          (valueChange)="onBuilding($event)"
        />
        <div class="bs-calendar__views" role="group" [attr.aria-label]="'calendar.viewAria' | translate">
          @for (option of views(); track option.value) {
            <book-space-button
              [variant]="view() === option.value ? 'primary' : 'secondary'"
              [attr.aria-pressed]="view() === option.value"
              (pressed)="onView(option.value)"
            >
              {{ option.label }}
            </book-space-button>
          }
        </div>
      </div>

      <div class="bs-calendar__period">
        <book-space-button variant="secondary" (pressed)="step(-1)">{{ 'calendar.previous' | translate }}</book-space-button>
        <book-space-button variant="secondary" (pressed)="today()">{{ 'calendar.today' | translate }}</book-space-button>
        <book-space-button variant="secondary" (pressed)="step(1)">{{ 'calendar.next' | translate }}</book-space-button>
        <span class="bs-calendar__title">{{ periodLabel() }}</span>
      </div>

      <div class="bs-card bs-calendar__body">
        @if (building() === '') {
          <p>{{ 'calendar.chooseFacility' | translate }}</p>
        } @else if (bookingsResource.isLoading()) {
          <p role="status">{{ 'calendar.loading' | translate }}</p>
        } @else if (bookingsResource.status() === 'error') {
          <p role="alert">{{ 'calendar.loadError' | translate }}</p>
        } @else {
          <full-calendar #calendar [options]="calendarOptions()" />
        }

      </div>

      @if (!isStaff()) {
        <p class="bs-calendar__notice">{{ 'calendar.publicNotice' | translate }}</p>
      }

      <book-space-modal
        [open]="selected() !== null"
        [title]="'calendar.detailsTitle' | translate"
        (closed)="clearSelection()"
      >
        @if (selected(); as event) {
          <div class="bs-calendar__details">
            <dl>
              <dt>{{ 'calendar.fields.name' | translate }}</dt>
              <dd>{{ event.title }}</dd>
              <dt>{{ 'calendar.fields.day' | translate }}</dt>
              <dd>{{ event.day }}</dd>
              <dt>{{ 'calendar.fields.hours' | translate }}</dt>
              <dd>{{ event.start }}–{{ event.end }}</dd>
              <dt>{{ 'calendar.fields.size' | translate }}</dt>
              <dd>{{ event.size }}</dd>
              <dt>{{ 'calendar.fields.status' | translate }}</dt>
              <dd>{{ statusText(event) }}</dd>
              @if (isStaff()) {
                <dt>{{ 'calendar.staffFields.client' | translate }}</dt>
                <dd>{{ event.booking.personName }}</dd>
                <dt>{{ 'calendar.staffFields.email' | translate }}</dt>
                <dd>{{ event.booking.personEmail }}</dd>
                <dt>{{ 'calendar.staffFields.phone' | translate }}</dt>
                <dd>{{ event.booking.personPhone }}</dd>
              }
            </dl>
            <book-space-button variant="secondary" (pressed)="clearSelection()">
              {{ 'common.close' | translate }}
            </book-space-button>
          </div>
        }
      </book-space-modal>
    </section>
  `,
  styles: [
    `
      .bs-page {
        padding: var(--bs-space-6);
      }
      .bs-calendar__controls,
      .bs-calendar__period {
        display: flex;
        align-items: flex-end;
        gap: var(--bs-space-4);
        flex-wrap: wrap;
        margin-bottom: var(--bs-space-4);
      }
      .bs-calendar__views {
        display: flex;
        flex-wrap: wrap;
        gap: var(--bs-space-2);
      }
      .bs-calendar__title {
        font-weight: var(--bs-font-weight-bold);
        align-self: center;
      }
      .bs-calendar__body {
        margin-bottom: var(--bs-space-4);
      }
      .bs-calendar__body {
        overflow-x: auto;
      }
      .bs-calendar__notice {
        margin-top: var(--bs-space-4);
        font-size: var(--bs-font-size-14);
        color: var(--bs-color-text-muted);
      }
      .bs-calendar__details {
        min-width: 0;
      }
      .bs-calendar__details dl {
        display: grid;
        grid-template-columns: minmax(0, auto) minmax(0, 1fr);
        gap: var(--bs-space-2) var(--bs-space-4);
        margin: 0;
      }
      .bs-calendar__details dt {
        font-weight: var(--bs-font-weight-semibold);
      }
      .bs-calendar__details dd {
        min-width: 0;
        margin: 0;
        overflow-wrap: anywhere;
      }
      .bs-calendar__details book-space-button {
        align-self: flex-start;
      }
    `,
  ],
})
export class PublicCalendarComponent {
  readonly calendar = viewChild<FullCalendarComponent>('calendar');
  private readonly facilitiesApi = inject(FacilitiesApi);
  private readonly bookingsApi = inject(BookingsApi);
  private readonly language = inject(LanguageStore);
  private readonly session = inject(SessionStore);
  private readonly t = injectTranslate();

  readonly views = computed<Array<{value: TCalendarView; label: string}>>(() => [
    {value: 'week', label: this.t('calendar.views.week')},
    {value: 'day', label: this.t('calendar.views.day')},
    {value: 'list', label: this.t('calendar.views.list')},
    {value: 'month', label: this.t('calendar.views.month')},
  ]);
  readonly view = signal<TCalendarView>('week');
  /** The day the view is centred on; `now` on first render, matching the legacy initial view. */
  readonly anchor = signal(new Date());
  readonly selected = signal<ICalendarEvent | null>(null);

  /** Whether the caller is staff: the API's answer, not a role re-derived here. */
  readonly isStaff = computed(() => this.session.capabilities()?.staff === true);

  readonly facilitiesResource = rxResource({stream: () => this.facilitiesApi.list()});

  readonly facilities = computed<IPublicBuilding[]>(() =>
    this.facilitiesResource.hasValue() ? this.facilitiesResource.value() : []
  );

  /** The city selector's options: the cities the facilities actually sit in (FR-007). */
  readonly cityOptions = computed<ISelectOption[]>(() => buildCityOptions(this.facilities()));

  /**
   * The selected city.
   *
   * A `linkedSignal` on the facility list: cities are data (spec.md §9 open question 1), so the
   * initial city is the first city the facilities carry rather than a compiled-in default, and
   * the previous choice is kept while it is still valid so a background refresh does not reset
   * it. It stays writable so the selector can set it.
   */
  readonly city = linkedSignal<ISelectOption[], string>({
    source: () => this.cityOptions(),
    computation: (options, previous) => keepSelected(options, previous?.value),
  });

  /** The facilities of the selected city, as the selector's options. */
  readonly buildingOptions = computed<ISelectOption[]>(() =>
    this.facilities()
      .filter((facility) => facility.city === this.city())
      .map((facility) => ({value: facility.property, label: facility.name}))
  );

  /**
   * The selected facility.
   *
   * A `linkedSignal` on the city: when the city changes the facility resets to that city's
   * first one, and it stays writable so the selector can set it. Keeping the previous value
   * when it is still valid stops a background facility-list refresh from resetting a choice
   * the visitor already made.
   */
  readonly building = linkedSignal<{city: string; options: ISelectOption[]}, string>({
    source: () => ({city: this.city(), options: this.buildingOptions()}),
    computation: (source, previous) => {
      if (previous && source.options.some((option) => option.value === previous.value)) {
        return previous.value;
      }
      return source.options[0]?.value ?? '';
    },
  });

  readonly bookingsResource = rxResource({
    params: () => {
      const building = this.building();
      if (building === '') {
        return undefined;
      }
      const period = periodFor(this.view(), this.anchor());
      return {city: this.city(), building, from: period.from, to: period.to};
    },
    stream: ({params}) => this.bookingsApi.list(params),
  });

  readonly events = computed<ICalendarEvent[]>(() =>
    bookingsToEvents(
      this.bookingsResource.hasValue() ? this.bookingsResource.value().items : [],
      this.isStaff(),
      this.t
    )
  );

  readonly calendarOptions = computed<CalendarOptions>(() => ({
    plugins: [classicThemePlugin, dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin],
    initialView: this.fullCalendarView(this.view()),
    initialDate: this.anchor(),
    headerToolbar: false,
    locale: this.language.language() === 'pl' ? plLocale : 'en',
    timeZone: 'Europe/Warsaw',
    firstDay: 1,
    weekends: true,
    allDaySlot: false,
    slotMinTime: '06:00:00',
    slotMaxTime: '24:00:00',
    dayMaxEvents: true,
    // A fixed height, not `'auto'`. With `height: 'auto'` the calendar sizes itself from its
    // content while `dayMaxEvents` measures that content to decide "+N more": each render changes
    // the height that triggered it, Chrome reports `ResizeObserver loop completed with undelivered
    // notifications` (FullCalendar's observer calls back synchronously), and Cypress fails every
    // spec on the page. A fixed height gives the time grid its own scroll area — 18 hours at
    // 3rem/hour is taller than any viewport — and makes the observation converge.
    height: 736,
    events: this.fullCalendarEvents(),
    eventClass: 'bs-event',
    datesSet: (arg) => this.onDatesSet(arg),
    eventClick: (arg) => this.onEventClick(arg),
    eventContent: (arg) => this.renderEventContent(arg),
    noEventsContent: this.t('calendar.empty'),
    dayCellClass: ({isToday}) => (isToday ? 'bs-calendar__today' : ''),
    views: {
      timeGridWeek: {titleFormat: {month: 'short', day: 'numeric', year: 'numeric'}},
      listWeek: {titleFormat: {month: 'short', day: 'numeric', year: 'numeric'}},
      dayGridMonth: {titleFormat: {month: 'long', year: 'numeric'}},
    },
  }));

  /** The label for the period on screen: the month name, or the period's first day. */
  readonly periodLabel = computed(() => {
    if (this.view() === 'month') {
      return monthLabel(this.anchor(), this.t);
    }
    if (this.view() === 'day') {
      return dayColumn(this.anchor(), this.t).day;
    }
    return weekColumns(this.anchor(), this.t)[0].day;
  });

  onCity(city: string): void {
    this.city.set(city);
  }

  onBuilding(building: string): void {
    this.building.set(building);
  }

  onView(view: TCalendarView): void {
    this.view.set(view);
    this.calendar()?.getApi().changeView(this.fullCalendarView(view));
  }

  step(direction: 1 | -1): void {
    const api = this.calendar()?.getApi();
    if (api) {
      if (direction === -1) {
        api.prev();
      } else {
        api.next();
      }
    } else {
      this.anchor.set(shiftAnchor(this.view(), this.anchor(), direction));
    }
  }

  today(): void {
    const api = this.calendar()?.getApi();
    if (api) {
      api.today();
    } else {
      this.anchor.set(new Date());
    }
  }

  select(event: ICalendarEvent): void {
    this.selected.set(event);
  }

  statusText(event: ICalendarEvent): string {
    return statusLabel(event.accepted, event.status, this.t);
  }

  clearSelection(): void {
    this.selected.set(null);
  }

  private fullCalendarView(view: TCalendarView): string {
    return {
      week: 'timeGridWeek',
      day: 'timeGridDay',
      list: 'listWeek',
      month: 'dayGridMonth',
    }[view];
  }

  private fullCalendarEvents(): EventInput[] {
    return this.events().map((event) => ({
      id: event.id,
      title: event.title,
      start: new Date(event.booking.bookedTimes[event.slotIndex].startHours),
      end: new Date(event.booking.bookedTimes[event.slotIndex].endHours),
      backgroundColor: event.color,
      borderColor: event.color,
      extendedProps: {calendarEvent: event},
    }));
  }

  private onDatesSet(arg: DatesSetInfo): void {
    const view = this.viewFromFullCalendar(arg.view.type);
    if (view !== this.view()) {
      this.view.set(view);
    }
    const anchor = this.calendar()?.getApi().getDate() ?? arg.view.currentStart;
    if (anchor.getTime() !== this.anchor().getTime()) {
      this.anchor.set(anchor);
    }
  }

  private viewFromFullCalendar(view: string): TCalendarView {
    switch (view) {
      case 'timeGridDay':
        return 'day';
      case 'listWeek':
        return 'list';
      case 'dayGridMonth':
        return 'month';
      default:
        return 'week';
    }
  }

  private onEventClick(arg: EventClickInfo): void {
    arg.jsEvent.preventDefault();
    const event = arg.event.extendedProps['calendarEvent'] as ICalendarEvent | undefined;
    if (event) {
      this.select(event);
    }
  }

  private renderEventContent(arg: EventDisplayInfo): {domNodes: HTMLElement[]} {
    const event = arg.event.extendedProps['calendarEvent'] as ICalendarEvent;
    const content = document.createElement('span');
    content.className = 'bs-calendar__event-content';
    const title = document.createElement('span');
    title.textContent = event.title;
    const time = document.createElement('span');
    time.textContent = `${event.start}–${event.end}`;
    const status = document.createElement('span');
    status.className = 'bs-calendar__event-status';
    status.setAttribute('aria-label', statusLabel(event.accepted, event.status, this.t));
    if (event.status === 'DONE') {
      content.classList.add('bs-calendar__event-content--done');
      status.textContent = statusLabel(event.accepted, event.status, this.t);
    } else {
      content.classList.add('bs-calendar__event-content--default');
      status.classList.add(
        'bs-calendar__event-status--corner',
        event.accepted ? 'bs-calendar__event-status--accepted' : 'bs-calendar__event-status--pending',
      );
      status.textContent = event.accepted ? '✓' : '?';
    }
    content.append(title, time, status);
    return {domNodes: [content]};
  }
}
