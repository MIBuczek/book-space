import {getModelToken} from '@nestjs/mongoose';
import {performance} from 'node:perf_hooks';
import {createMongoTestContext, MongoTestContext} from '../../testing/mongo-test-context';

/**
 * The combined export against years of history (#257, SC-006).
 *
 * The regression this guards is not "the export is slow" but "the export reads a client's whole
 * history to print one month, once per client". At six clients that is invisible; the point of
 * the spec is to make the two shapes measurable side by side:
 *
 *  - the report query **with** the slot-day bound, which is what the service now sends;
 *  - the same query without it, which is the shape #257 replaced.
 *
 * The load-bearing assertion is the second one: if the day bound stops reaching the database (or
 * the index that serves it is dropped), the first number rises to the second and the test fails.
 * The wall clock is asserted against SC-006's own 3 s target, an order of magnitude above the
 * measured value, so a failure means a structural regression rather than a slow runner.
 */
describe('combined export performance (#257)', () => {
  let ctx: MongoTestContext;

  /**
   * The driver surface this spec drives, declared locally rather than as `Model<Booking>`:
   * `insertMany` takes plain literals and `explain` returns a plan the hydrated-document
   * overloads do not describe (the same reason the T050 and index specs declare their own).
   */
  let bookingModel: {
    insertMany: (docs: Array<Record<string, unknown>>) => Promise<unknown>;
    createIndexes: () => Promise<unknown>;
    find: (filter: Record<string, unknown>) => {explain: (verbosity: string) => Promise<unknown>};
  };
  let clientModel: {create: (doc: Record<string, unknown>) => Promise<{_id: {toString: () => string}}>};
  let userModel: {create: (doc: Record<string, unknown>) => Promise<unknown>};

  const PASSWORD = 'correct horse battery';

  // Four clients, three years, three bookings a month each: 432 bookings, of which 12 fall in
  // the month the report is taken over. The ratio is the point — 1/36 of the history is in range.
  const CLIENTS = 4;
  const MONTHS = 36;
  const PER_MONTH = 3;
  const TOTAL = CLIENTS * MONTHS * PER_MONTH;
  const RANGE = 'fromMonth=2026-03-01&toMonth=2026-03-31';

  const clientIds: string[] = [];

  beforeAll(async () => {
    ctx = await createMongoTestContext();
    bookingModel = ctx.app.get(getModelToken('Booking'));
    clientModel = ctx.app.get(getModelToken('Client'));
    userModel = ctx.app.get(getModelToken('User'));

    await ctx.reset();
    // `reset()` drops the database, and the indexes with it: without this the contrast below
    // would compare two collection scans and prove nothing.
    await bookingModel.createIndexes();

    const docs: Array<Record<string, unknown>> = [];
    for (let index = 0; index < CLIENTS; index += 1) {
      const client = await clientModel.create({
        type: 'COMPANY',
        name: `Klub ${String.fromCharCode(65 + index)}`,
        contactPerson: 'Jan Kowalski',
        phone: '609996064',
        email: `klub-${index}@example.com`,
        street: 'ul. Sportowa 1',
        city: 'siechnice',
        zipCode: '55-010',
        nip: '1234567890',
      });
      const clientId = client._id.toString();
      clientIds.push(clientId);

      for (let month = 0; month < MONTHS; month += 1) {
        for (let slot = 0; slot < PER_MONTH; slot += 1) {
          // Months run from January 2024, so the reported month is 26 months in.
          const day = new Date(
            Date.UTC(2024, month, 5 + slot * 10, 10, 0, 0)
          );
          docs.push({
            type: 'COMPANY',
            place: {place: 'hala-sportowa', city: 'siechnice'},
            size: '1/2',
            nick: `Klub ${String.fromCharCode(65 + index)}`,
            personName: 'Jan Kowalski',
            personEmail: 'klub@example.com',
            personPhone: '609996064',
            month: day.getUTCMonth(),
            clientId,
            accepted: true,
            archive: false,
            paymentMethod: 'CASH',
            bookedTimes: [
              {
                day,
                startHours: day,
                endHours: new Date(day.getTime() + 3_600_000),
                status: 'DONE',
                participants: 10,
              },
            ],
            createdAt: day,
          });
        }
      }
    }
    await bookingModel.insertMany(docs);
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  const signIn = async (email: string, role: 'OFFICE'): Promise<string> => {
    await userModel.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      password: PASSWORD,
      role,
      city: 'siechnice',
      active: true,
    });
    const response = await fetch(`${ctx.baseUrl}/auth/sign-in`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({email, password: PASSWORD}),
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as {token: string}).token;
  };

  /** Walks the whole plan, because the index scan sits under several stages. */
  const stagesOf = (explained: unknown): string[] => {
    const stages: string[] = [];
    let stage = (explained as {queryPlanner: {winningPlan: {stage: string; inputStage?: unknown}}})
      .queryPlanner.winningPlan as {stage: string; inputStage?: unknown} | undefined;
    while (stage) {
      stages.push(stage.stage);
      stage = stage.inputStage as {stage: string; inputStage?: unknown} | undefined;
    }
    return stages;
  };

  const examined = (explained: unknown): number =>
    (explained as {executionStats: {totalDocsExamined: number}}).executionStats.totalDocsExamined;

  it('exports every client for one month inside SC-006\'s 3 s, reading only the month', async () => {
    const token = await signIn('office-perf@example.com', 'OFFICE');

    const started = performance.now();
    const response = await fetch(`${ctx.baseUrl}/reporting/summary.csv?${RANGE}`, {
      headers: {authorization: `Bearer ${token}`},
    });
    const body = await response.text();
    const ms = performance.now() - started;

    // Printed rather than only asserted: the acceptance criterion is that the numbers are
    // recorded, and a CI log is where a reviewer reads them.
    console.log(`[#257] combined export, ${CLIENTS} clients over ${MONTHS} months: ${ms.toFixed(1)} ms`);

    expect(response.status).toBe(200);
    expect(ms).toBeLessThan(3000);
    for (let index = 0; index < CLIENTS; index += 1) {
      expect(body).toContain(`Klub ${String.fromCharCode(65 + index)}`);
    }
    // Header plus three rows per client: the export really is one month, not the history.
    expect(body.trimEnd().split('\r\n')).toHaveLength(1 + CLIENTS * PER_MONTH);
  });

  it('bounds the read by the slot day, and the unbounded shape reads the whole history', async () => {
    const from = new Date('2026-03-01T00:00:00Z');
    const to = new Date('2026-03-31T23:59:59.999Z');

    const bounded = await bookingModel
      .find({clientId: {$in: clientIds}, accepted: true, bookedTimes: {$elemMatch: {day: {$gte: from, $lte: to}}}})
      .explain('executionStats');
    const unbounded = await bookingModel
      .find({clientId: {$in: clientIds}, accepted: true})
      .explain('executionStats');

    console.log(
      `[#257] examined: ${examined(bounded)} of ${TOTAL} with the day bound, ` +
        `${examined(unbounded)} without it`
    );

    // Both are index-served; only one of them stops at the month.
    expect(stagesOf(bounded)).toContain('IXSCAN');
    expect(stagesOf(unbounded)).toContain('IXSCAN');
    // Exactly the month: the `$elemMatch` bound is what makes the index earn its place. The
    // dotted range the first draft used examined 324 of the 432 — it keeps the upper bound and
    // loses the lower one, which is why the shape matters and not just the key.
    expect(examined(bounded)).toBeLessThanOrEqual(CLIENTS * PER_MONTH * 2);
    // The shape #257 replaced: every accepted booking of every client, for one month's report.
    expect(examined(unbounded)).toBeGreaterThanOrEqual(TOTAL * 0.9);
  });
});
