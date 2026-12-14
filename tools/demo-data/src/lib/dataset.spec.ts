import {slotsOverlap} from '@booking/rules';
import {facilityWallClock, startOfFacilityDay} from '@booking/date-time';
import {FACILITY_SEED} from '@server/buildings/seed/facility-seed';
import {
  DEMO_PASSWORD,
  demoBookings,
  demoClients,
  demoFacilities,
  demoId,
  demoUsers
} from './dataset';

/**
 * The dataset is what the UI will show, so these assertions are about the properties the
 * screens depend on: stable ids, real facility-local slot instants, a spread across the
 * statuses and the approval state, and the derived fields the API's own create path derives.
 *
 * A fixed `today` keeps the expectations independent of the day the suite runs.
 */
const TODAY = new Date('2026-06-10T10:00:00.000Z');

describe('demoId', () => {
  it('derives the same id from the same key', () => {
    expect(demoId('booking:past-1').equals(demoId('booking:past-1'))).toBe(true);
  });

  it('derives a different id for a different key', () => {
    expect(demoId('booking:past-1').equals(demoId('booking:past-2'))).toBe(false);
  });
});

describe('demoUsers', () => {
  it('covers every role and includes a deactivated account', () => {
    const users = demoUsers();

    expect(users).toHaveLength(4);
    expect(users.map((user) => user.role)).toEqual(['ADMIN', 'OFFICE', 'EMPLOYEE', 'EMPLOYEE']);
    expect(users.filter((user) => !user.active)).toHaveLength(1);
  });

  it('shares one password and gives the employee a facility', () => {
    const employee = demoUsers().find((user) => user.role === 'EMPLOYEE' && user.active);

    expect(demoUsers().every((user) => user.password === DEMO_PASSWORD)).toBe(true);
    expect(employee?.buildings).toEqual(['hala-sportowa']);
  });

  it('gives every account a distinct id and address', () => {
    const users = demoUsers();

    expect(new Set(users.map((user) => user._id.toHexString())).size).toBe(users.length);
    expect(new Set(users.map((user) => user.email)).size).toBe(users.length);
  });
});

describe('demoClients', () => {
  it('carries a NIP for every company and none for an individual', () => {
    const clients = demoClients();

    for (const client of clients.filter((entry) => entry.type === 'COMPANY')) {
      expect(client.nip).toMatch(/^\d{10}$/);
    }
    expect(clients.filter((entry) => entry.type === 'INDIVIDUAL').every((entry) => entry.nip === undefined)).toBe(true);
  });

  it('includes a deactivated client, which is the state the delete route points at', () => {
    expect(demoClients().filter((client) => !client.active)).toHaveLength(1);
  });
});

describe('demoFacilities', () => {
  it('is the reference seed, not a second copy of the facility list', () => {
    expect(demoFacilities()).toEqual(FACILITY_SEED);
  });
});

describe('demoBookings', () => {
  const bookings = demoBookings(TODAY);
  const clients = demoClients();
  const users = demoUsers();

  it('places every slot at the facility wall-clock hour it declares', () => {
    for (const booking of bookings) {
      for (const slot of booking.bookedTimes) {
        expect(facilityWallClock(slot.startHours).hour).toBeGreaterThanOrEqual(7);
        expect(slot.endHours.getTime()).toBeGreaterThan(slot.startHours.getTime());
        expect(slot.day.getTime()).toBe(startOfFacilityDay(slot.startHours).getTime());
      }
    }
  });

  it('names a specific facility-local hour, so a DST or UTC mistake would show', () => {
    const morning = bookings.find((booking) => booking.nick === 'Liga szkolna');

    expect(facilityWallClock(morning?.bookedTimes[0].startHours as Date)).toMatchObject({
      hour: 8,
      minute: 0
    });
  });

  it('derives the month from the first slot in the facility calendar', () => {
    for (const booking of bookings) {
      const firstSlotDay = booking.bookedTimes[0].day;
      expect(booking.month).toBe(facilityWallClock(firstSlotDay).month - 1);
    }
  });

  it('spreads the bookings across the statuses the screens filter on', () => {
    const statuses = new Set(bookings.flatMap((booking) => booking.bookedTimes.map((slot) => slot.status)));

    expect([...statuses].sort()).toEqual(['CANCELED', 'DONE', 'INITIAL']);
  });

  it('gives the administrator something to approve and the calendar something to show', () => {
    expect(bookings.some((booking) => !booking.accepted && !booking.archive)).toBe(true);
    expect(bookings.some((booking) => booking.accepted && !booking.archive)).toBe(true);
    expect(bookings.filter((booking) => booking.archive)).toHaveLength(6);
  });

  it('derives extraOptions from the selected options', () => {
    const withOptions = bookings.find((booking) => booking.nick === 'Turniej siatkówki');
    const withoutOptions = bookings.find((booking) => booking.nick === 'Liga szkolna');

    expect(withOptions?.extraOptions).toBe(true);
    expect(withOptions?.selectedOptions[0].options).toEqual([{lights: true}, {toilets: true}]);
    expect(withoutOptions?.extraOptions).toBe(false);
    expect(withoutOptions?.selectedOptions).toEqual([]);
  });

  it('links the reportable bookings to a client, and only a company gets a company name', () => {
    const company = bookings.find((booking) => booking.nick === 'Liga szkolna');
    const individual = bookings.find((booking) => booking.nick === 'Zawody sportowe');

    expect(company?.clientId).toBe(clients[1]._id.toHexString());
    expect(company?.personCompany).toBe(clients[1].name);
    expect(individual?.clientId).toBe(clients[3]._id.toHexString());
    expect(individual?.type).toBe('INDIVIDUAL');
    expect(individual?.personCompany).toBeUndefined();
  });

  it('records the RODO acknowledgement only for a booking no staff account created', () => {
    const staff = bookings.find((booking) => booking.nick === 'Rezerwacja stała');
    const publicSubmission = bookings.find((booking) => booking.nick === 'Liga szkolna');

    expect(staff?.createdBy).toBe(users[1]._id.toHexString());
    expect(staff?.rodoAcknowledgement).toBe(false);
    expect(publicSubmission?.createdBy).toBeUndefined();
    expect(publicSubmission?.rodoAcknowledgement).toBe(true);
  });

  it('stamps the archive decision so the audit columns have a value', () => {
    const archived = bookings.find((booking) => booking.nick === 'Liga szkolna');
    const pending = bookings.find((booking) => booking.nick === 'Turniej tenisa');

    expect(archived?.modifiedBy).toBe('demo.office@example.com');
    expect(archived?.modifiedAt?.getTime()).toBeGreaterThan(archived?.bookedTimes[0].day.getTime() as number);
    expect(pending?.modifiedBy).toBeUndefined();
  });

  it('creates every booking before today, so the list period contains it', () => {
    for (const booking of bookings) {
      expect(booking.createdAt.getTime()).toBeLessThanOrEqual(TODAY.getTime());
    }
  });

  it('contains exactly one overlapping pair, so the conflicts counter is not a zero', () => {
    const overlapping: string[] = [];
    for (let one = 0; one < bookings.length; one += 1) {
      for (let other = one + 1; other < bookings.length; other += 1) {
        const a = bookings[one];
        const b = bookings[other];
        if (a.place.place !== b.place.place || a.place.city !== b.place.city) {
          continue;
        }
        const overlaps = a.bookedTimes.some((slotA) =>
          b.bookedTimes.some((slotB) => slotsOverlap(slotA, slotB))
        );
        if (overlaps) {
          overlapping.push(`${a.nick} / ${b.nick}`);
        }
      }
    }

    expect(overlapping).toEqual(['Konflikt A / Konflikt B']);
  });

  it('is stable across calls, so a re-run replaces rather than duplicates', () => {
    expect(demoBookings(TODAY).map((booking) => booking._id.toHexString())).toEqual(
      bookings.map((booking) => booking._id.toHexString())
    );
  });

  it('defaults the reference date to now', () => {
    expect(demoBookings()).toHaveLength(bookings.length);
  });
});
