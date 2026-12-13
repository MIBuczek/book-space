import {IClient} from '@models/client.model';
import {IBookedTimeSummary, IClientSummary, cityBookings} from '@models/reporting.model';
import {facilityWallClock} from '@booking/date-time';
import {
  displayBoolean,
  displaySelectedOptions,
  displayValue,
  summaryTotalBookingsNumber,
  toPercentage,
} from '@booking/reporting';
import {CSV_COLUMNS} from '../csv/csv-columns';
import {formatDate, formatTime} from '../csv/display';

/**
 * The PDF report's document model (#199, FR-030).
 *
 * It is the *same* view model the CSV uses, deliberately: every label comes from `CSV_COLUMNS`
 * and every value from the `@booking/reporting` helper the CSV calls, so the two artefacts
 * cannot disagree on a word or a number (T028 acceptance criterion 2). What this module adds is
 * the shape a page needs — a title, the period, the client block, then one section per city —
 * and the totals, from the shared `summaryTotalBookingsNumber`.
 *
 * Keeping it pure (no PDFKit, no database) is what makes the content testable: the renderer
 * below it only decides where a line goes.
 */

/** One labelled value, as the page prints it. */
interface ILabelledValue {
  label: string;
  value: string;
}

/** One booked slot, in the CSV's own formatting. */
interface IReportSlot {
  day: string;
  hours: string;
  participants: string;
  status: string;
  comments: string;
  /** The whole slot as one printable line; the renderer only indents it. */
  line: string;
}

/** One booking's details plus its slots. */
interface IReportEntry {
  building: string;
  size: string;
  payment: string;
  discount: string;
  extraOptions: string;
  selectedOptions: string;
  comments: string;
  slots: IReportSlot[];
  /** The booking-level lines, in print order; an empty option or comment is left out. */
  lines: string[];
}

/** One facility city's section. */
interface IReportCity {
  label: string;
  total: string;
  entries: IReportEntry[];
}

interface IReportDocument {
  title: string;
  period: string;
  client: ILabelledValue[];
  cities: IReportCity[];
}

/** The period the report covers, resolved to instants by `resolveSummaryRange`. */
interface IReportPeriod {
  fromTheBeginning: boolean;
  from?: Date;
  to?: Date;
}

/**
 * The column labels, keyed by the CSV's key. A missing key is a programming error rather than a
 * blank label: a page with an unlabelled row is worse than a build failure.
 */
const labels = new Map(CSV_COLUMNS.map((column) => [column.key, column.label]));

const label = (key: string): string => {
  const found = labels.get(key);
  if (found === undefined) {
    throw new Error(`No CSV column named "${key}"; the PDF report prints the CSV's labels`);
  }
  return found;
};

/**
 * The client fields the report prints, in the CSV's order. `nick` is absent from the CSV (the
 * export carries the full name) and `active` is a status flag rather than a report field.
 */
const CLIENT_FIELDS = [
  'name',
  'type',
  'contactPerson',
  'phone',
  'email',
  'street',
  'city',
  'zipCode',
  'nip',
];

/** One instant as `MM.yyyy` in the facility's calendar, matching the on-screen report. */
const monthLabel = (month: Date): string => {
  const wall = facilityWallClock(month);
  return `${String(wall.month).padStart(2, '0')}.${wall.year}`;
};

/**
 * The period as the page prints it. A partial range cannot reach here — `resolveSummaryRange`
 * refuses one — but the fallback keeps the function total rather than printing `undefined`.
 */
const periodText = (period: IReportPeriod): string => {
  if (period.fromTheBeginning || period.from === undefined || period.to === undefined) {
    return 'od początku';
  }
  return `${monthLabel(period.from)} – ${monthLabel(period.to)}`;
};

/** The client block, with empty fields dropped as the legacy report did. */
const clientRows = (client: IClient): ILabelledValue[] =>
  CLIENT_FIELDS.flatMap((key) => {
    const value = client[key as keyof IClient];
    if (value === undefined || value === null || value === '') {
      return [];
    }
    return [{label: label(key), value: String(value)}];
  });

/**
 * The booking-level line. The four fields that describe the booking rather than a slot sit on one
 * line; the selected options and the comment are long and get a line each, and are omitted when
 * empty rather than printed as `Wybrane Opcje: `.
 */
const entryLines = (entry: Omit<IReportEntry, 'slots' | 'lines'>): string[] => {
  const lines = [
    [
      `${label('building')}: ${entry.building}`,
      `${label('size')}: ${entry.size}`,
      `${label('payment')}: ${entry.payment}`,
      `${label('discount')}: ${entry.discount}`,
      `${label('extraOptions')}: ${entry.extraOptions}`,
    ].join(' · '),
  ];
  if (entry.selectedOptions !== '') {
    lines.push(`${label('selectedOptions')}: ${entry.selectedOptions}`);
  }
  if (entry.comments !== '') {
    lines.push(`${label('message')}: ${entry.comments}`);
  }
  return lines;
};

/** One slot's line, in the CSV's labels and formatting. */
const slotLine = (slot: Omit<IReportSlot, 'line'>): string =>
  [
    `${label('day')}: ${slot.day}`,
    `Godziny: ${slot.hours}`,
    `${label('participants')}: ${slot.participants}`,
    `${label('status')}: ${slot.status}`,
    `${label('message')}: ${slot.comments}`,
  ].join(' · ');

/** One booking as the page prints it: the booking-level rows, then its slots. */
const reportEntry = (booking: IBookedTimeSummary): IReportEntry => {
  const details = booking.generalBookingDetails;
  const slots = booking.bookingTimeDetails.map((slot) => {
    const fields = {
      day: formatDate(slot.day),
      hours: `${formatTime(slot.startHours)}–${formatTime(slot.endHours)}`,
      participants: slot.participants === undefined ? '' : String(slot.participants),
      status: displayValue(slot.status),
      comments: slot.comments ?? '',
    };
    return {...fields, line: slotLine(fields)};
  });
  const entry = {
    building: displayValue(details.building),
    size: toPercentage(details.size),
    payment: displayValue(details.payment),
    discount: details.discount,
    extraOptions: displayBoolean(details.extraOptions),
    selectedOptions: displaySelectedOptions(details.selectedOptions),
    comments: details.comments ?? '',
  };
  return {...entry, slots, lines: entryLines(entry)};
};

/**
 * The whole document for one client's summary.
 *
 * The city sections keep the order `summariseClient` produced, and a city with no booking is
 * absent rather than printed empty — the same rule the summary follows, since the summary is
 * keyed by the cities the data names.
 */
const buildReportDocument = (summary: IClientSummary, period: IReportPeriod): IReportDocument => {
  const cities = Object.keys(summary)
    .filter((key) => key !== 'client')
    .map((city) => {
      const bookings = cityBookings(summary, city);
      return {
        label: displayValue(city),
        total: summaryTotalBookingsNumber(bookings),
        entries: bookings.map(reportEntry),
      };
    })
    .filter((section) => section.entries.length > 0);

  return {
    title: 'Podsumowanie najmów',
    period: periodText(period),
    client: clientRows(summary.client),
    cities,
  };
};

export {buildReportDocument, entryLines, label, monthLabel, periodText, slotLine};
export type {
  IReportDocument,
  IReportPeriod,
  IReportCity,
  IReportEntry,
  IReportSlot,
  ILabelledValue,
};
