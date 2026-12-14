import {redactUri, seedDemoData} from './seed';

/**
 * The failure the tool sees most often on a first run: nothing is listening on the target.
 *
 * The driver's message for that is `connect ECONNREFUSED ::1:27017` after a 30-second wait,
 * which does not say which tool was connecting or that a database was expected. These are the
 * assertions on what the operator is told instead, and on the credential that must not be
 * printed with it.
 */
describe('redactUri', () => {
  it('removes a user and password', () => {
    expect(redactUri('mongodb+srv://ada:hunter2@cluster.example.net/book_space')).toBe(
      'mongodb+srv://***:***@cluster.example.net/book_space'
    );
  });

  it('leaves a URI with no credentials alone', () => {
    expect(redactUri('mongodb://localhost:27017/book_space')).toBe(
      'mongodb://localhost:27017/book_space'
    );
  });
});

describe('seedDemoData connection failure', () => {
  const refuse = (): Promise<never> =>
    Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:27017'));

  it('names the target, asks about mongod, and keeps the driver detail', async () => {
    await expect(
      seedDemoData(
        'mongodb://localhost:27017/book_space',
        {dryRun: false, reset: false},
        {connect: refuse}
      )
    ).rejects.toThrow(
      'Cannot reach MongoDB at mongodb://localhost:27017/book_space — is a mongod running ' +
        'there? (connect ECONNREFUSED 127.0.0.1:27017)'
    );
  });

  it('does not print the password it was given', async () => {
    await expect(
      seedDemoData(
        'mongodb+srv://ada:hunter2@cluster.example.net/book_space',
        {dryRun: false, reset: false},
        {connect: refuse}
      )
    ).rejects.toThrow('mongodb+srv://***:***@cluster.example.net/book_space');
  });
});
