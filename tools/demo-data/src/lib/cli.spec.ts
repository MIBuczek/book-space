import mongoose from 'mongoose';
import {parseArgs, run, describe as describeSummary, USAGE} from './cli';

/**
 * The CLI half: argument parsing and the exit code.
 *
 * The database half is `seed.integration.spec.ts`; here the seed is replaced by a dependency
 * that resolves, so the assertions are about the flags and the reporting, not about MongoDB.
 */
const connection = {close: jest.fn()} as unknown as mongoose.Connection;

const dependencies = {connect: jest.fn().mockResolvedValue(connection)};

describe('parseArgs', () => {
  it('reads the target and defaults both switches to off', () => {
    expect(parseArgs(['--target', 'mongodb://localhost:27017/book_space'])).toEqual({
      target: 'mongodb://localhost:27017/book_space',
      options: {dryRun: false, reset: false}
    });
  });

  it('reads the inline form and both switches', () => {
    expect(parseArgs(['--target=mongodb://db/book_space', '--dry-run', '--reset'])).toEqual({
      target: 'mongodb://db/book_space',
      options: {dryRun: true, reset: true}
    });
  });

  it('ignores a positional argument', () => {
    expect(parseArgs(['serve', '--target', 'mongodb://db/x']).target).toBe('mongodb://db/x');
  });

  it('refuses to run without a target, so it cannot seed whatever DB_URI happens to hold', () => {
    expect(() => parseArgs(['--dry-run'])).toThrow(USAGE);
  });

  it('refuses an unknown flag rather than silently ignoring it', () => {
    expect(() => parseArgs(['--target', 'mongodb://db/x', '--dry-runn'])).toThrow(
      'Unknown flag --dry-runn'
    );
  });

  it('refuses a value flag with no value', () => {
    expect(() => parseArgs(['--target'])).toThrow('--target needs a value');
    expect(() => parseArgs(['--target', '--reset'])).toThrow('--target needs a value');
  });

  it('refuses a value given to a switch', () => {
    expect(() => parseArgs(['--target', 'mongodb://db/x', '--dry-run=yes'])).toThrow(
      '--dry-run takes no value'
    );
  });
});

describe('describe', () => {
  const summary = {users: 4, clients: 6, facilities: 12, bookings: 22};

  it('says what would be written in a dry run', () => {
    expect(describeSummary(summary, true)).toBe(
      'Would seed 4 users, 6 clients, 12 facilities and 22 bookings'
    );
  });

  it('says what was written otherwise', () => {
    expect(describeSummary(summary, false)).toBe('Seeded 4 users, 6 clients, 12 facilities and 22 bookings');
  });
});

describe('run', () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

  beforeEach(() => {
    log.mockClear();
    error.mockClear();
    dependencies.connect.mockReset().mockResolvedValue(connection);
  });

  it('returns 0 and reports the counts', async () => {
    const code = await run({target: 'mongodb://db/x', options: {dryRun: true, reset: false}}, dependencies);

    expect(code).toBe(0);
    expect(log).toHaveBeenCalledWith('Would seed 4 users, 6 clients, 12 facilities and 22 bookings');
  });

  it('returns 1 and prints the reason when the seed fails', async () => {
    dependencies.connect.mockRejectedValue(new Error('connection refused'));

    const code = await run({target: 'mongodb://db/x', options: {dryRun: false, reset: false}}, dependencies);

    expect(code).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('connection refused'));
  });
});
