import * as os from 'os';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import {facilityWallClock} from '@booking/date-time';
import {DEMO_PASSWORD, demoId} from './dataset';
import {seedDemoData} from './seed';
import {createDemoTestContext} from '../testing/mongo-test-context';
import type {IDemoTestContext} from '../testing/mongo-test-context';

/**
 * The seed against a real `mongod`.
 *
 * The tool's whole claim is that the documents it writes are the ones the API reads, so a
 * stub would prove nothing: the password has to be a real `bcrypt` hash produced by the
 * schema's hook, the slots have to be real instants, and a re-run has to leave the same
 * documents. Everything below is asserted through the database rather than through the
 * dataset module, which `dataset.spec.ts` covers.
 */
const TODAY = new Date('2026-06-10T10:00:00.000Z');

// The same escape hatch the server's harness uses: Jest's `vm` sandbox rejects the driver's
// dynamic `import('os')`, so the adapter is passed explicitly.
const connect = (uri: string): Promise<mongoose.Connection> =>
  mongoose.createConnection(uri, {autoCreate: false, autoIndex: false, runtimeAdapters: {os}}).asPromise();

const counts = async (context: IDemoTestContext): Promise<Record<string, number>> => ({
  users: await context.connection.collection('users').countDocuments(),
  clients: await context.connection.collection('clients').countDocuments(),
  buildings: await context.connection.collection('buildings').countDocuments(),
  bookings: await context.connection.collection('bookings').countDocuments()
});

describe('seedDemoData', () => {
  let context: IDemoTestContext;

  beforeAll(async () => {
    context = await createDemoTestContext();
  });

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    await context.reset();
  });

  it('writes the dataset into an empty database', async () => {
    const summary = await seedDemoData(
      context.uri,
      {dryRun: false, reset: false, today: TODAY},
      {connect}
    );

    expect(summary).toEqual({users: 4, clients: 6, facilities: 12, bookings: 22});
    expect(await counts(context)).toEqual({users: 4, clients: 6, buildings: 12, bookings: 22});
  });

  it('stores a bcrypt hash, because the write goes through the schema hook', async () => {
    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});

    const stored = await context.connection
      .collection('users')
      .findOne({email: 'demo.admin@example.com'});

    expect(stored?.['password']).not.toBe(DEMO_PASSWORD);
    expect(await bcrypt.compare(DEMO_PASSWORD, String(stored?.['password']))).toBe(true);
  });

  it('stores the slots as the facility wall clock they were declared at', async () => {
    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});

    const stored = await context.connection
      .collection('bookings')
      .findOne({_id: demoId('booking:past-1')});
    const slot = (stored?.['bookedTimes'] as Array<{startHours: Date; endHours: Date; day: Date}>)[0];

    expect(facilityWallClock(slot.startHours)).toMatchObject({hour: 8, minute: 0});
    expect(facilityWallClock(slot.endHours)).toMatchObject({hour: 10, minute: 0});
    expect(facilityWallClock(slot.day)).toMatchObject({hour: 0, minute: 0});
  });

  it('leaves the same documents behind when it runs twice', async () => {
    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});
    const first = await context.connection.collection('bookings').findOne({_id: demoId('booking:past-1')});

    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});

    expect(await counts(context)).toEqual({users: 4, clients: 6, buildings: 12, bookings: 22});
    expect(await context.connection.collection('bookings').findOne({_id: demoId('booking:past-1')})).toEqual(first);
  });

  it('leaves a changed password alone when it runs again without --reset', async () => {
    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});
    const changed = await bcrypt.hash('a-new-password', 10);
    await context.connection
      .collection('users')
      .updateOne({email: 'demo.office@example.com'}, {$set: {password: changed}});

    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});

    const stored = await context.connection
      .collection('users')
      .findOne({email: 'demo.office@example.com'});
    expect(stored?.['password']).toBe(changed);
  });

  it('replaces what a previous run wrote when asked to reset', async () => {
    await seedDemoData(context.uri, {dryRun: false, reset: false, today: TODAY}, {connect});
    await context.connection
      .collection('bookings')
      .updateOne({_id: demoId('booking:past-1')}, {$set: {nick: 'Zmieniona nazwa'}});

    await seedDemoData(context.uri, {dryRun: false, reset: true, today: TODAY}, {connect});

    const stored = await context.connection
      .collection('bookings')
      .findOne({_id: demoId('booking:past-1')});
    expect(stored?.['nick']).toBe('Liga szkolna');
    expect(await counts(context)).toEqual({users: 4, clients: 6, buildings: 12, bookings: 22});
  });

  it('writes nothing in a dry run', async () => {
    const summary = await seedDemoData(
      context.uri,
      {dryRun: true, reset: false, today: TODAY},
      {connect}
    );

    expect(summary).toEqual({users: 4, clients: 6, facilities: 12, bookings: 22});
    expect(await counts(context)).toEqual({users: 0, clients: 0, buildings: 0, bookings: 0});
  });
});
