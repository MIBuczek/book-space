import {createHash} from 'node:crypto';
import {ObjectId} from 'mongodb';
import {addFacilityDays, atFacilityTime, facilityWallClock, startOfFacilityDay} from '@booking/date-time';
import {TClientType, TPayment} from '@models/booking.model';
import {TSingleBookingStatus} from '@models/booked-time.model';
import {TUserRole} from '@models/user.model';
import {FACILITY_SEED, TSeedFacility} from '@server/buildings/seed/facility-seed';

/**
 * The demo dataset (issue #235).
 *
 * A local setup is otherwise empty: the reference seed creates the facilities and
 * `bootstrap-admin` creates one account, so the calendar, the bookings table, the clients list,
 * the conflicts counter and the summary report have nothing to show. This module is the data
 * those screens need, declared as plain documents.
 *
 * It is deliberately pure and deterministic — no database, no clock of its own, no randomness.
 * Every document is derived from a fixed key and the `today` the caller passes, so a spec can
 * assert exactly what will be written and a re-run writes the same ids. The database half is
 * `seed.ts`; this half is what a test can read without starting a server.
 *
 * Nothing here is a runtime fallback. It ships in no image and the API never imports it: demo
 * records must not be reachable from a deployment, which is the same reason the migration and
 * the bootstrap tool live under `tools/`.
 */

/** The namespace every demo id is derived from, so a real record cannot collide by accident. */
const DEMO_NAMESPACE = 'book-space-demo';

/** The password every demo account shares. */
const DEMO_PASSWORD = 'demo1234';

/**
 * A document id that is stable across runs.
 *
 * The seed's idempotency rests on this: a re-run writes the same `_id`, so `replaceOne` updates
 * the document it wrote last time instead of adding a second copy, and `--reset` can name
 * exactly the records the tool owns. A random id would make both impossible without a marker
 * field on every document, and a marker field would then travel in the API's responses.
 */
const demoId = (key: string): ObjectId =>
  new ObjectId(createHash('sha1').update(`${DEMO_NAMESPACE}:${key}`).digest('hex').slice(0, 24));

interface IDemoUser {
  _id: ObjectId;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  role: TUserRole;
  city?: string;
  buildings?: string[];
  active: boolean;
}

/**
 * The accounts the UI needs to be worked on: one per role, plus a deactivated one.
 *
 * Three roles because the navigation is capability-driven — an employee sees the staff tabs, an
 * office account also sees Clients and Facilities, and an administrator additionally sees
 * Summary and the approve/archive actions. The deactivated account exists so the users list's
 * status column and the sign-in refusal are visible without editing a record first.
 */
const DEMO_USERS: readonly Omit<IDemoUser, '_id' | 'password'>[] = [
  {
    email: 'demo.admin@example.com',
    firstName: 'Ada',
    lastName: 'Administrator',
    role: 'ADMIN',
    active: true
  },
  {
    email: 'demo.office@example.com',
    firstName: 'Olga',
    lastName: 'Biuro',
    role: 'OFFICE',
    city: 'siechnice',
    active: true
  },
  {
    email: 'demo.employee@example.com',
    firstName: 'Emil',
    lastName: 'Pracownik',
    role: 'EMPLOYEE',
    city: 'siechnice',
    buildings: ['hala-sportowa'],
    active: true
  },
  {
    email: 'demo.inactive@example.com',
    firstName: 'Iwona',
    lastName: 'Nieaktywna',
    role: 'EMPLOYEE',
    city: 'siechnice',
    active: false
  }
];

const demoUsers = (): IDemoUser[] =>
  DEMO_USERS.map((user) => ({
    ...user,
    _id: demoId(`user:${user.email}`),
    password: DEMO_PASSWORD
  }));

interface IDemoClient {
  _id: ObjectId;
  type: TClientType;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  street: string;
  city: string;
  zipCode: string;
  nip?: string;
  active: boolean;
}

/**
 * The clients the reports are *about*: the summary and the CSV export take a client id, and the
 * bookings below point at these so a report has rows.
 *
 * Four companies, one individual and one deactivated company. The individual carries no `nip`
 * (the schema's conditional rule), and the deactivated one is the state the delete route's
 * `409` points at — the record has to exist in the shape that path produces.
 */
const DEMO_CLIENTS: readonly Omit<IDemoClient, '_id'>[] = [
  {
    type: 'COMPANY',
    name: 'Klub Sportowy Ślęża',
    contactPerson: 'Anna Kowalska',
    phone: '601 234 567',
    email: 'klub@example.com',
    street: 'ul. Sportowa 1',
    city: 'siechnice',
    zipCode: '55-011',
    nip: '8991234567',
    active: true
  },
  {
    type: 'COMPANY',
    name: 'Szkoła Podstawowa nr 3',
    contactPerson: 'Piotr Nowak',
    phone: '602 345 678',
    email: 'szkola@example.com',
    street: 'ul. Szkolna 12',
    city: 'siechnice',
    zipCode: '55-011',
    nip: '8991112223',
    active: true
  },
  {
    type: 'COMPANY',
    name: 'Fundacja Aktywni',
    contactPerson: 'Marta Wiśniewska',
    phone: '603 456 789',
    email: 'fundacja@example.com',
    street: 'ul. Polna 8',
    city: 'swieta-katarzyna',
    zipCode: '55-010',
    nip: '9112223344',
    active: true
  },
  {
    type: 'INDIVIDUAL',
    name: 'Tomasz Zieliński',
    contactPerson: 'Tomasz Zieliński',
    phone: '604 567 890',
    email: 'tomasz.zielinski@example.com',
    street: 'ul. Ogrodowa 3',
    city: 'siechnice',
    zipCode: '55-011',
    active: true
  },
  {
    type: 'COMPANY',
    name: 'Przedsiębiorstwo Handlowe ALFA',
    contactPerson: 'Grzegorz Lewandowski',
    phone: '605 678 901',
    email: 'alfa@example.com',
    street: 'ul. Przemysłowa 21',
    city: 'radwanice',
    zipCode: '55-010',
    nip: '9123456789',
    active: true
  },
  {
    type: 'COMPANY',
    name: 'Zakład Usług Komunalnych',
    contactPerson: 'Barbara Szymańska',
    phone: '606 789 012',
    email: 'zuk@example.com',
    street: 'ul. Gminna 5',
    city: 'siechnice',
    zipCode: '55-011',
    nip: '8995556667',
    active: false
  }
];

const demoClients = (): IDemoClient[] =>
  DEMO_CLIENTS.map((client) => ({...client, _id: demoId(`client:${client.name}`)}));

/**
 * The twelve facilities, from the same constant the server's reference seed writes.
 *
 * Imported rather than copied: a demo facility that differed from the seeded one would be a
 * second source of truth for data the application cannot invent. The tool upserts on
 * `{city, property}`, the key that seed already uses, so running both is harmless.
 */
const demoFacilities = (): TSeedFacility[] => FACILITY_SEED.map((facility) => ({...facility}));

interface IDemoBookingSlot {
  /**
   * A deterministic id for the embedded slot.
   *
   * Mongoose assigns a random `_id` to every subdocument, so without this a re-run would
   * rewrite the same booking with different slot ids and the tool would not be idempotent
   * below the document level. The schema's own `_id` is kept — real records carry one — this
   * only makes the value stable.
   */
  _id: ObjectId;
  day: Date;
  startHours: Date;
  endHours: Date;
  status: TSingleBookingStatus;
}

interface IDemoBooking {
  _id: ObjectId;
  type: TClientType;
  place: {place: string; city: string};
  size: string;
  clientId?: string;
  nick: string;
  personName: string;
  personCompany?: string;
  personEmail: string;
  personPhone: string;
  month: number;
  bookedTimes: IDemoBookingSlot[];
  accepted: boolean;
  archive: boolean;
  rodoAcknowledgement: boolean;
  comments?: string;
  paymentMethod: TPayment;
  discount?: string;
  extraOptions: boolean;
  selectedOptions: Array<{
    options: Array<{lights: true} | {toilets: true}>;
    fromHour: Date;
    toHour: Date;
  }>;
  createdBy?: string;
  createdAt: Date;
  modifiedBy?: string;
  modifiedAt?: Date;
}

/** One row of the booking table below: what varies between demo bookings. */
interface IBookingEntry {
  /** Stable key the id is derived from. */
  key: string;
  /** Calendar label. */
  nick: string;
  /** Days from `today` in the facility calendar; negative is the past. */
  dayOffset: number;
  /** Facility-local hours of each slot; more than one means a multi-slot booking. */
  slots: ReadonlyArray<{from: number; to: number; status?: TSingleBookingStatus}>;
  facility?: string;
  city?: string;
  size?: string;
  accepted?: boolean;
  archive?: boolean;
  type?: TClientType;
  payment?: TPayment;
  /** Index into the demo clients, for the bookings a report is built from. */
  client?: number;
  discount?: string;
  options?: ReadonlyArray<'lights' | 'toilets'>;
  /** The demo account that created it, for the ownership rule. */
  createdBy?: 'office' | 'employee';
  personName?: string;
  comments?: string;
}

/**
 * The bookings, as a table rather than a generator.
 *
 * The spread is the point, because the screens read different slices. Archived past bookings
 * are what the summary, the CSV export and the printable report have rows for; the current week
 * is what the calendar opens on; unaccepted bookings are the administrator's approval queue;
 * and the `conflict-a`/`conflict-b` pair overlaps on one facility-day so the conflicts counter
 * reports something instead of a permanent zero. Every slot is built at a facility wall-clock
 * hour, so the stored instants are the ones a real submission would produce.
 */
const BOOKINGS: readonly IBookingEntry[] = [
  // The academic year so far: archived, done, and the subject of the reports.
  {
    key: 'past-1',
    nick: 'Liga szkolna',
    dayOffset: -120,
    slots: [{from: 8, to: 10, status: 'DONE'}],
    archive: true,
    payment: 'TRANSFER',
    client: 1
  },
  {
    key: 'past-2',
    nick: 'Trening koszykówki',
    dayOffset: -95,
    slots: [{from: 16, to: 18, status: 'DONE'}],
    archive: true,
    payment: 'CASH'
  },
  {
    key: 'past-3',
    nick: 'Turniej siatkówki',
    dayOffset: -70,
    slots: [
      {from: 9, to: 13, status: 'DONE'},
      {from: 14, to: 17, status: 'DONE'}
    ],
    archive: true,
    payment: 'TRANSFER',
    client: 0,
    discount: '10%',
    options: ['lights', 'toilets']
  },
  {
    key: 'past-4',
    nick: 'Zajęcia fitness',
    dayOffset: -45,
    slots: [{from: 18, to: 19, status: 'DONE'}],
    facility: 'sala-fitness',
    size: '1/1',
    archive: true,
    payment: 'FREE'
  },
  {
    key: 'past-5',
    nick: 'Mecz rewanżowy',
    dayOffset: -30,
    slots: [{from: 10, to: 12, status: 'DONE'}],
    city: 'radwanice',
    size: '1/1',
    archive: true,
    payment: 'CASH'
  },
  {
    key: 'past-canceled',
    nick: 'Odwołany turniej',
    dayOffset: -20,
    slots: [{from: 12, to: 14, status: 'CANCELED'}],
    archive: true,
    payment: 'CASH'
  },

  // The current week, which is what the calendar opens on.
  {
    key: 'now-1',
    nick: 'Trening piłki nożnej',
    dayOffset: -2,
    slots: [{from: 17, to: 19, status: 'DONE'}],
    accepted: true,
    payment: 'TRANSFER'
  },
  {
    key: 'now-2',
    nick: 'Zajęcia szkolne',
    dayOffset: 0,
    slots: [
      {from: 8, to: 10, status: 'DONE'},
      {from: 11, to: 13}
    ],
    accepted: true,
    payment: 'CASH',
    client: 1
  },
  {
    key: 'now-3',
    nick: 'Rezerwacja odwołana',
    dayOffset: 1,
    slots: [{from: 15, to: 16, status: 'CANCELED'}],
    accepted: true,
    payment: 'CASH',
    type: 'INDIVIDUAL'
  },
  {
    key: 'now-4',
    nick: 'Sparing koszykówki',
    dayOffset: 2,
    slots: [{from: 19, to: 21}],
    accepted: true,
    payment: 'TRANSFER',
    options: ['lights']
  },

  // The approval queue: unaccepted, so the administrator has something to decide.
  {key: 'pending-1', nick: 'Turniej tenisa', dayOffset: 5, slots: [{from: 9, to: 11}], client: 2},
  {
    key: 'pending-2',
    nick: 'Wynajem komercyjny',
    dayOffset: 7,
    slots: [{from: 12, to: 15}],
    discount: '15%',
    payment: 'TRANSFER'
  },
  {
    key: 'pending-3',
    nick: 'Zajęcia dla seniorów',
    dayOffset: 9,
    slots: [{from: 10, to: 11}],
    facility: 'sala-fitness',
    size: '1/1'
  },
  {
    key: 'pending-4',
    nick: 'Trening lekkoatletyczny',
    dayOffset: 12,
    slots: [{from: 16, to: 18}],
    city: 'swieta-katarzyna',
    size: '1/2'
  },
  {
    key: 'pending-5',
    nick: 'Mecz ligowy',
    dayOffset: 14,
    slots: [{from: 18, to: 20}],
    options: ['toilets'],
    payment: 'TRANSFER'
  },
  {
    key: 'pending-6',
    nick: 'Zawody sportowe',
    dayOffset: 16,
    slots: [
      {from: 8, to: 12},
      {from: 13, to: 16}
    ],
    facility: 'boisko-sztuczna-nawierzchnia',
    size: '1/2',
    client: 3,
    discount: '5%'
  },
  // The overlapping pair: same facility and day, one hour of overlap, both unaccepted — so the
  // conflicts counter reports them rather than a permanent zero.
  {
    key: 'conflict-a',
    nick: 'Konflikt A',
    dayOffset: 20,
    slots: [{from: 10, to: 12}],
    payment: 'CASH'
  },
  {
    key: 'conflict-b',
    nick: 'Konflikt B',
    dayOffset: 20,
    slots: [{from: 11, to: 13}],
    payment: 'CASH'
  },

  // Accepted future bookings; two created by a staff account so ownership is visible.
  {
    key: 'future-1',
    nick: 'Rezerwacja stała',
    dayOffset: 25,
    slots: [{from: 17, to: 19}],
    accepted: true,
    payment: 'TRANSFER',
    client: 4,
    createdBy: 'office'
  },
  {
    key: 'future-2',
    nick: 'Trening poranny',
    dayOffset: 32,
    slots: [{from: 7, to: 8}],
    accepted: true,
    payment: 'CASH',
    createdBy: 'employee'
  },
  {
    key: 'future-3',
    nick: 'Turniej młodzieżowy',
    dayOffset: 45,
    slots: [{from: 9, to: 14}],
    accepted: true,
    payment: 'TRANSFER',
    client: 0,
    options: ['lights', 'toilets']
  },
  {
    key: 'future-4',
    nick: 'Wynajem okazjonalny',
    dayOffset: 60,
    slots: [{from: 15, to: 17}],
    accepted: true,
    payment: 'FREE'
  }
];

const PERSON_NAMES = [
  'Anna Kowalska',
  'Piotr Nowak',
  'Marta Wiśniewska',
  'Tomasz Zieliński',
  'Grzegorz Lewandowski',
  'Barbara Szymańska'
];

/**
 * Builds one booking document from its table row.
 *
 * The derived fields are the ones the API's create path derives, so a seeded record and a
 * submitted one are the same shape: `month` from the first slot in the *facility* calendar (not
 * `getUTCMonth()`, which reads the previous UTC day for a slot late in the local evening),
 * `extraOptions` from `selectedOptions`, and a `createdAt` before the booking so the list's
 * period filter contains it.
 */
const buildBooking = (
  entry: IBookingEntry,
  index: number,
  today: Date,
  clients: readonly IDemoClient[],
  users: readonly IDemoUser[]
): IDemoBooking => {
  const day = addFacilityDays(today, entry.dayOffset);
  const bookedTimes = entry.slots.map((slot, slotIndex) => ({
    _id: demoId(`slot:${entry.key}:${slotIndex}`),
    day: startOfFacilityDay(day),
    startHours: atFacilityTime(day, slot.from),
    endHours: atFacilityTime(day, slot.to),
    status: slot.status ?? 'INITIAL'
  }));
  const firstSlot = bookedTimes[0];

  // A past booking was created a week before it was played; a future one had to be requested
  // recently, or its `createdAt` would sit in the future and the list's period filter would
  // place it outside every range.
  const weekBefore = addFacilityDays(firstSlot.day, -7);
  const createdAt = weekBefore.getTime() < today.getTime() ? weekBefore : addFacilityDays(today, -2);

  const client = entry.client === undefined ? undefined : clients[entry.client];
  const createdBy =
    entry.createdBy === undefined
      ? undefined
      : users.find((user) => user.email === `demo.${entry.createdBy}@example.com`);
  const options = entry.options ?? [];

  return {
    _id: demoId(`booking:${entry.key}`),
    type: entry.type ?? client?.type ?? 'COMPANY',
    place: {place: entry.facility ?? 'hala-sportowa', city: entry.city ?? 'siechnice'},
    size: entry.size ?? '1/1',
    clientId: client?._id.toHexString(),
    nick: entry.nick,
    personName: entry.personName ?? PERSON_NAMES[index % PERSON_NAMES.length],
    personCompany: client?.type === 'COMPANY' ? client.name : undefined,
    personEmail: `osoba${index + 1}@example.com`,
    personPhone: `600 100 ${String(index + 1).padStart(3, '0')}`,
    month: facilityWallClock(firstSlot.day).month - 1,
    bookedTimes,
    accepted: entry.accepted ?? false,
    archive: entry.archive ?? false,
    // A staff-entered booking is exempt from the RODO acknowledgement (FR-011); a public one
    // records it, which is what makes the consent provable.
    rodoAcknowledgement: createdBy === undefined,
    comments: entry.comments,
    paymentMethod: entry.payment ?? 'CASH',
    discount: entry.discount,
    extraOptions: options.length > 0,
    selectedOptions:
      options.length === 0
        ? []
        : [
            {
              options: options.map(
                (option) => ({[option]: true}) as {lights: true} | {toilets: true}
              ),
              fromHour: firstSlot.startHours,
              toHour: firstSlot.endHours
            }
          ],
    createdBy: createdBy?._id.toHexString(),
    createdAt,
    modifiedBy: entry.archive === true ? 'demo.office@example.com' : undefined,
    modifiedAt: entry.archive === true ? addFacilityDays(firstSlot.day, 1) : undefined
  };
};

const demoBookings = (today: Date = new Date()): IDemoBooking[] => {
  const clients = demoClients();
  const users = demoUsers();
  return BOOKINGS.map((entry, index) => buildBooking(entry, index, today, clients, users));
};

export {DEMO_PASSWORD, demoId, demoUsers, demoClients, demoFacilities, demoBookings};
export type {IDemoUser, IDemoClient, IDemoBooking, IDemoBookingSlot};
