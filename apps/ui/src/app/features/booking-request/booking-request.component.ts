import {Component, computed, inject, linkedSignal, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HttpErrorResponse} from '@angular/common/http';
import {rxResource} from '@angular/core/rxjs-interop';
import {TranslatePipe} from '@ngx-translate/core';
import {injectTranslate} from '@booking/i18n';
import {IPublicBuilding} from '@models/building.model';
import {IBookingCreated, TClientType, TPayment} from '@models/booking.model';
import {BookingRequestsApi} from '../../core/booking-requests.api';
import {FacilitiesApi} from '../../core/facilities.api';
import {
  AlertComponent,
  ButtonComponent,
  CheckboxComponent,
  DatePickerComponent,
  InputComponent,
  ISelectOption,
  SelectComponent,
} from '../../shared/ui';
import {
  CLIENT_TYPE_LABELS,
  END_HOUR_OPTIONS,
  PAYMENT_LABELS,
  START_HOUR_OPTIONS,
  buildRequest,
  buildSlots,
  maxSelectableDay,
  minSelectableDay,
  sizeOptions,
  slotHoursValid,
  slotOverlapWarning,
  supportsExtraOptions,
  validateForm,
} from './booking-request-form';
import type {ICyclicalEntry, IExtraOptionEntry, IBookingFormValue, ISlotEntry} from './booking-request-form';
import {formatFacilityDate, formatFacilityTime} from '@booking/date-time';
import {cityOptions as buildCityOptions, keepSelected} from '../../core/city-options';

const HOUR_OPTIONS = (hours: number[]): ISelectOption[] =>
  hours.map((hour) => ({value: String(hour), label: `${String(hour).padStart(2, '0')}:00`}));

/**
 * The public booking request form (FR-011, FR-012, FR-013, issue #39).
 *
 * A separate form from the staff one: an anonymous visitor picks a facility, enters the tenant
 * fields, adds one or more time slots (optionally a weekly series) and must tick the RODO
 * clause before the submit button enables. The rules live in `booking-request-form.ts` as pure
 * functions — the component holds the signal state and calls them, so the bounds, the expansion
 * and the overlap warning are unit-tested without a rendered form.
 *
 * The legacy `BookingForm.tsx` mutated its props (`bookingsList[editedItemIndex].clientId = …`)
 * and dispatched through a Redux store; this form holds its own state and posts directly. It is
 * deliberately the *public* shape: no client assignment, no archive flag, no e-mail toggle —
 * those are the staff form's (T036).
 *
 * State is signals because the app is zoneless: a plain field read by the template would not
 * update the view. The city and facility selectors mirror the calendar's: the facility list is
 * fetched once and filtered in the browser, and the facility resets to the city's first when
 * the city changes.
 *
 * Every label, legend and message comes from the shared copy catalogue (NFR-005, T061), so no
 * Polish text is hardcoded in the template.
 */
@Component({
  selector: 'book-space-booking-request',
  imports: [
    AlertComponent,
    ButtonComponent,
    CheckboxComponent,
    DatePickerComponent,
    InputComponent,
    RouterLink,
    SelectComponent,
    TranslatePipe,
  ],
  template: `
    <section class="bs-page">
      <h1>{{ 'bookingRequest.title' | translate }}</h1>

      @if (submitted()) {
        <book-space-alert tone="success">{{ 'bookingRequest.success' | translate }}</book-space-alert>
        @if (cancelToken()) {
          <p>{{ 'bookingRequest.cancelHint' | translate }}</p>
          <a [routerLink]="['/cancel-booking', createdId()]" [fragment]="'token=' + cancelToken()">
            {{ 'bookingRequest.cancelLink' | translate }}
          </a>
        }
      } @else {
        <form class="bs-card" (submit)="submit($event)" novalidate>
          <fieldset>
            <legend>{{ 'bookingRequest.legends.facility' | translate }}</legend>
            <book-space-select
              [label]="'bookingRequest.city' | translate"
              [options]="cityOptions()"
              [value]="city()"
              (valueChange)="onCity($event)"
            />
            <book-space-select
              [label]="'bookingRequest.facility' | translate"
              [options]="buildingOptions()"
              [value]="facilityProperty()"
              [placeholder]="'bookingRequest.facilityPlaceholder' | translate"
              (valueChange)="onFacility($event)"
            />
            @if (selectedFacility(); as facility) {
              <book-space-select
                [label]="'bookingRequest.size' | translate"
                [options]="sizeSelectOptions()"
                [value]="size()"
                (valueChange)="onSize($event)"
              />
            }
          </fieldset>

          <fieldset>
            <legend>{{ 'bookingRequest.legends.requester' | translate }}</legend>
            <book-space-select
              [label]="'bookingRequest.type' | translate"
              [options]="clientOptions()"
              [value]="value().type"
              (valueChange)="onType($event)"
            />
            <book-space-input
              [label]="'bookingRequest.nick' | translate"
              [value]="value().nick"
              [error]="errors().nick ?? null"
              (valueChange)="update({nick: $event})"
            />
            <book-space-input
              [label]="'bookingRequest.personName' | translate"
              [value]="value().personName"
              [error]="errors().personName ?? null"
              (valueChange)="update({personName: $event})"
            />
            @if (value().type === 'COMPANY') {
              <book-space-input
                [label]="'bookingRequest.personCompany' | translate"
                [value]="value().personCompany"
                [error]="errors().personCompany ?? null"
                (valueChange)="update({personCompany: $event})"
              />
            }
            <book-space-input
              [label]="'bookingRequest.email' | translate"
              type="email"
              [value]="value().personEmail"
              [error]="errors().personEmail ?? null"
              (valueChange)="update({personEmail: $event})"
            />
            <book-space-input
              [label]="'bookingRequest.phone' | translate"
              [value]="value().personPhone"
              [error]="errors().personPhone ?? null"
              (valueChange)="update({personPhone: $event})"
            />
            <book-space-select
              [label]="'bookingRequest.payment' | translate"
              [options]="paymentOptions()"
              [value]="value().paymentMethod"
              (valueChange)="onPayment($event)"
            />
            <book-space-input
              [label]="'bookingRequest.discount' | translate"
              [value]="value().discount"
              [error]="errors().discount ?? null"
              (valueChange)="update({discount: $event})"
            />
            <label class="bs-field">
              <span class="bs-field__label">{{ 'bookingRequest.comments' | translate }}</span>
              <textarea
                [value]="value().comments"
                (input)="update({comments: $any($event.target).value})"
              ></textarea>
            </label>
          </fieldset>

          <fieldset>
            <legend>{{ 'bookingRequest.legends.slots' | translate }}</legend>
            <book-space-date-picker
              [label]="'bookingRequest.day' | translate"
              [value]="draftDay()"
              [min]="minDay()"
              [max]="maxDay()"
              (valueChange)="draftDay.set($event)"
            />
            <book-space-select
              [label]="'bookingRequest.fromHour' | translate"
              [options]="startHourOptions"
              [value]="hourValue(draftStartHour())"
              (valueChange)="draftStartHour.set(parseHour($event))"
            />
            <book-space-select
              [label]="'bookingRequest.toHour' | translate"
              [options]="endHourOptions"
              [value]="hourValue(draftEndHour())"
              (valueChange)="draftEndHour.set(parseHour($event))"
            />
            <book-space-button variant="secondary" (pressed)="addSlot()">{{ 'bookingRequest.addSlot' | translate }}</book-space-button>

            <book-space-checkbox
              [label]="'bookingRequest.cyclical' | translate"
              [checked]="cyclical()"
              (checkedChange)="cyclical.set($event)"
            />
            @if (cyclical()) {
              <book-space-date-picker
                [label]="'bookingRequest.untilDay' | translate"
                [value]="cyclicalEndDay()"
                [min]="minDay()"
                [max]="maxDay()"
                (valueChange)="cyclicalEndDay.set($event)"
              />
            }

            <ul class="bs-request__slots">
              @for (slot of slots(); track slot.day.getTime()) {
                <li>
                  {{ formatDay(slot.day) }} {{ formatHour(slot.startHours) }}–{{ formatHour(slot.endHours) }}
                </li>
              } @empty {
                <li>{{ 'bookingRequest.noSlots' | translate }}</li>
              }
            </ul>
            @if (plainSlots().length > 0) {
              <book-space-button variant="secondary" (pressed)="removeSlot(plainSlots().length - 1)">
                {{ 'bookingRequest.removeLastSlot' | translate }}
              </book-space-button>
            }
            @if (overlapWarning(); as day) {
              <book-space-alert tone="warning">
                {{ 'bookingRequest.overlapWarning' | translate: {day: formatDay(day)} }}
              </book-space-alert>
            }
          </fieldset>

          @if (supportsExtras()) {
            <fieldset>
              <legend>{{ 'bookingRequest.legends.extras' | translate }}</legend>
              <book-space-checkbox
                [label]="'bookingRequest.lights' | translate"
                [checked]="extraLights()"
                (checkedChange)="extraLights.set($event)"
              />
              <book-space-checkbox
                [label]="'bookingRequest.toilets' | translate"
                [checked]="extraToilets()"
                (checkedChange)="extraToilets.set($event)"
              />
              <book-space-select
                [label]="'bookingRequest.fromHour' | translate"
                [options]="startHourOptions"
                [value]="hourValue(extraFromHour())"
                (valueChange)="extraFromHour.set(parseHour($event))"
              />
              <book-space-select
                [label]="'bookingRequest.toHour' | translate"
                [options]="endHourOptions"
                [value]="hourValue(extraToHour())"
                (valueChange)="extraToHour.set(parseHour($event))"
              />
              <book-space-button variant="secondary" (pressed)="addExtraOption()">
                {{ 'bookingRequest.addExtra' | translate }}
              </book-space-button>
              <ul class="bs-request__slots">
                @for (option of extraOptions(); track $index) {
                  <li>{{ describeExtraOption(option) }}</li>
                } @empty {
                  <li>{{ 'bookingRequest.noExtras' | translate }}</li>
                }
              </ul>
            </fieldset>
          }

          <div class="bs-request__rodo">
            <book-space-checkbox
              [label]="'bookingRequest.rodo' | translate"
              [checked]="value().rodoAcknowledgement"
              (checkedChange)="update({rodoAcknowledgement: $event})"
            />
            <a [href]="rodoClauseUrl" target="_blank" rel="noopener">{{ 'bookingRequest.rodoLink' | translate }}</a>
          </div>

          @if (formError(); as message) {
            <book-space-alert tone="danger">{{ message }}</book-space-alert>
          }

          <!--
            Bot-mitigation decoy (FR-049). Off-screen, not display:none, so a naive bot that
            skips hidden fields still fills it; a human never sees it and leaves it empty. It is
            aria-hidden and tabindex="-1" so it is invisible to assistive technology and the
            keyboard order, which is what keeps the mitigation accessible (NFR-006).
          -->
          <label class="bs-request__decoy" aria-hidden="true">
            <span>{{ 'bookingRequest.website' | translate }}</span>
            <input
              type="text"
              name="website"
              tabindex="-1"
              autocomplete="off"
              [value]="value().website"
              (input)="update({website: $any($event.target).value})"
            />
          </label>

          <book-space-button type="submit" [disabled]="!canSubmit()">{{ 'bookingRequest.submit' | translate }}</book-space-button>
        </form>
      }
    </section>
  `,
  styles: [
    `
      .bs-page {
        padding: var(--bs-space-6);
        max-width: 40rem;
      }
      /* The card is the panel; a fieldset is a section inside it, so the browser's own
         border and legend-inset are removed and the legend carries the section heading. */
      fieldset {
        display: flex;
        flex-direction: column;
        gap: var(--bs-space-3);
        margin: 0 0 var(--bs-space-6);
        border: none;
        padding: 0;
      }
      legend {
        padding: 0;
        margin-bottom: var(--bs-space-3);
        font-size: var(--bs-font-size-20);
        font-weight: var(--bs-font-weight-semibold);
      }
      .bs-request__slots {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .bs-request__rodo {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        margin-bottom: 1rem;
      }
      /*
        The decoy (FR-049) is positioned off-screen rather than display:none or
        visibility:hidden, so a bot that skips hidden fields still finds and fills it. It is
        not left:-9999px either: some bots skip a value that is obviously off-page, so it sits
        in place, clipped to a single pixel.
      */
      .bs-request__decoy {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
        border: 0;
      }
    `,
  ],
})
export class BookingRequestComponent {
  private readonly facilitiesApi = inject(FacilitiesApi);
  private readonly requestsApi = inject(BookingRequestsApi);
  private readonly t = injectTranslate();

  readonly clientOptions = computed<ISelectOption[]>(() =>
    (Object.keys(CLIENT_TYPE_LABELS) as TClientType[]).map((type) => ({
      value: type,
      label: this.t(CLIENT_TYPE_LABELS[type]),
    }))
  );
  readonly paymentOptions = computed<ISelectOption[]>(() =>
    (Object.keys(PAYMENT_LABELS) as TPayment[]).map((payment) => ({
      value: payment,
      label: this.t(PAYMENT_LABELS[payment]),
    }))
  );
  readonly startHourOptions = HOUR_OPTIONS(START_HOUR_OPTIONS);
  readonly endHourOptions = HOUR_OPTIONS(END_HOUR_OPTIONS);
  readonly rodoClauseUrl = this.t('contact.rodoClauseUrl');

  readonly facilitiesResource = rxResource({stream: () => this.facilitiesApi.list()});

  readonly facilities = computed<IPublicBuilding[]>(() =>
    this.facilitiesResource.hasValue() ? this.facilitiesResource.value() : []
  );

  /** The city selector's options: the cities the facilities actually sit in (FR-007). */
  readonly cityOptions = computed<ISelectOption[]>(() => buildCityOptions(this.facilities()));

  /**
   * The selected city. A `linkedSignal` on the facility list, so the initial city is the first
   * city the facilities carry rather than a compiled-in default (spec.md §9 open question 1).
   */
  readonly city = linkedSignal<ISelectOption[], string>({
    source: () => this.cityOptions(),
    computation: (options, previous) => keepSelected(options, previous?.value),
  });

  readonly buildingOptions = computed<ISelectOption[]>(() =>
    this.facilities()
      .filter((facility) => facility.city === this.city())
      .map((facility) => ({value: facility.property, label: facility.name}))
  );

  readonly facilityProperty = linkedSignal<{city: string; options: ISelectOption[]}, string>({
    source: () => ({city: this.city(), options: this.buildingOptions()}),
    computation: (source, previous) => keepSelected(source.options, previous?.value),
  });

  readonly value = signal<IBookingFormValue>({
    type: 'INDIVIDUAL',
    size: '',
    nick: '',
    personName: '',
    personCompany: '',
    personEmail: '',
    personPhone: '',
    comments: '',
    paymentMethod: 'TRANSFER',
    discount: '',
    rodoAcknowledgement: false,
    website: '',
  });

  readonly draftDay = signal(new Date());
  readonly draftStartHour = signal(START_HOUR_OPTIONS[0]);
  readonly draftEndHour = signal(END_HOUR_OPTIONS[0]);

  readonly cyclical = signal(false);
  readonly cyclicalEndDay = signal(new Date());

  readonly plainSlots = signal<ISlotEntry[]>([]);
  readonly cyclicalSlots = signal<ICyclicalEntry[]>([]);

  readonly extraLights = signal(false);
  readonly extraToilets = signal(false);
  readonly extraFromHour = signal(START_HOUR_OPTIONS[0]);
  readonly extraToHour = signal(END_HOUR_OPTIONS[0]);
  readonly extraOptions = signal<IExtraOptionEntry[]>([]);

  readonly submitted = signal(false);

  /**
   * The created booking's id and its self-cancellation token (issue #194).
   *
   * The token is returned **once**, on this response, and is not on any read — so this page is
   * the only place the applicant can collect it, and the link below is the only copy they get
   * until the e-mail half lands with the mail-provider decision (#197). A reload of this page
   * loses it; the copy says so.
   */
  readonly createdId = signal<string | null>(null);
  readonly cancelToken = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);

  readonly selectedFacility = computed<IPublicBuilding | undefined>(() =>
    this.facilities().find(
      (facility) => facility.property === this.facilityProperty() && facility.city === this.city()
    )
  );

  readonly sizeSelectOptions = computed<ISelectOption[]>(() =>
    sizeOptions(this.selectedFacility()).map((size) => ({value: size, label: size}))
  );

  /**
   * The selected size. A `linkedSignal` on the facility's sizes, so the first valid size is
   * sent even when the visitor leaves the dropdown untouched, and switching to a facility that
   * does not offer the previous choice resets to its first option.
   */
  readonly size = linkedSignal<ISelectOption[], string>({
    source: () => this.sizeSelectOptions(),
    computation: (options, previous) => keepSelected(options, previous?.value),
  });

  readonly supportsExtras = computed(() => supportsExtraOptions(this.selectedFacility()));

  /** The form errors, but only after the first submit, so typing is not punished. */
  readonly errors = computed(() =>
    this.attempted() ? validateForm(this.value(), this.t) : {}
  );

  private readonly attempted = signal(false);

  readonly minDay = computed(() => formatFacilityDate(minSelectableDay(new Date())));
  readonly maxDay = computed(() => formatFacilityDate(maxSelectableDay(new Date())));

  readonly slots = computed(() => buildSlots(this.plainSlots(), this.cyclicalSlots()));

  readonly overlapWarning = computed(() => slotOverlapWarning(this.slots()));

  /** The submit button is enabled only when the RODO clause is accepted and slots exist. */
  readonly canSubmit = computed(
    () => this.value().rodoAcknowledgement && this.slots().length > 0 && !this.submitting()
  );

  onCity(city: string): void {
    this.city.set(city);
  }

  onFacility(property: string): void {
    this.facilityProperty.set(property);
  }

  onSize(size: string): void {
    this.size.set(size);
  }

  onType(type: string): void {
    this.value.update((current) => ({...current, type: type as TClientType}));
  }

  onPayment(payment: string): void {
    this.value.update((current) => ({...current, paymentMethod: payment as TPayment}));
  }

  update(patch: Partial<IBookingFormValue>): void {
    this.value.update((current) => ({...current, ...patch}));
  }

  /** Adds the draft slot: a plain slot, or a cyclical series when the box is ticked. */
  addSlot(): void {
    if (!slotHoursValid(this.draftStartHour(), this.draftEndHour())) {
      this.formError.set(this.t('bookingRequest.endBeforeStart'));
      return;
    }
    if (this.cyclical() && this.cyclicalEndDay().getTime() < this.draftDay().getTime()) {
      // The shared expansion refuses a backwards series with a `RangeError`; refusing it here
      // turns that into a message rather than a broken submit.
      this.formError.set(this.t('bookingRequest.seriesBackwards'));
      return;
    }
    this.formError.set(null);

    if (this.cyclical()) {
      this.cyclicalSlots.update((current) => [
        ...current,
        {
          startDay: this.draftDay(),
          endDay: this.cyclicalEndDay(),
          startHour: this.draftStartHour(),
          endHour: this.draftEndHour(),
        },
      ]);
    } else {
      this.plainSlots.update((current) => [
        ...current,
        {day: this.draftDay(), startHour: this.draftStartHour(), endHour: this.draftEndHour()},
      ]);
    }
  }

  removeSlot(index: number): void {
    this.plainSlots.update((current) => current.filter((_, at) => at !== index));
  }

  addExtraOption(): void {
    this.extraOptions.update((current) => [
      ...current,
      {
        day: this.draftDay(),
        fromHour: this.extraFromHour(),
        toHour: this.extraToHour(),
        lights: this.extraLights(),
        toilets: this.extraToilets(),
      },
    ]);
  }

  removeExtraOption(index: number): void {
    this.extraOptions.update((current) => current.filter((_, at) => at !== index));
  }

  describeExtraOption(option: IExtraOptionEntry): string {
    const parts: string[] = [];
    if (option.lights) {
      parts.push(this.t('bookingRequest.lights'));
    }
    if (option.toilets) {
      parts.push(this.t('bookingRequest.toilets'));
    }
    const hours = `${String(option.fromHour).padStart(2, '0')}:00–${String(option.toHour).padStart(2, '0')}:00`;
    return `${parts.join(', ')} (${hours})`;
  }

  formatDay(day: Date): string {
    return formatFacilityDate(day);
  }

  formatHour(hour: Date): string {
    return formatFacilityTime(hour);
  }

  /** The hour as the select's `value`: the number rendered as a string. */
  hourValue(hour: number): string {
    return String(hour);
  }

  /** The hour from a select's string value. */
  parseHour(value: string): number {
    return Number(value);
  }

  submit(event: Event): void {
    event.preventDefault();
    this.attempted.set(true);
    this.formError.set(null);

    const facility = this.selectedFacility();
    if (!facility) {
      this.formError.set(this.t('bookingRequest.chooseFacility'));
      return;
    }
    if (Object.keys(validateForm(this.value(), this.t)).length > 0 || this.slots().length === 0) {
      return;
    }

    this.submitting.set(true);
    this.requestsApi
      .create(buildRequest({...this.value(), size: this.size()}, facility, this.slots(), this.extraOptions()))
      .subscribe({
        next: (created: IBookingCreated) => {
          this.submitting.set(false);
          this.createdId.set(created._id);
          this.cancelToken.set(created.cancelToken ?? null);
          this.submitted.set(true);
        },
        error: (error: unknown) => {
          this.submitting.set(false);
          this.formError.set(
            error instanceof HttpErrorResponse && error.status === 422
              ? this.t('bookingRequest.sendValidation')
              : this.t('bookingRequest.sendGeneric')
          );
        },
      });
  }
}
