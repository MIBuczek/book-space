import { bookingStatusTone } from './status-tone';

describe('bookingStatusTone', () => {
  it('tones a finished slot as success and an unstarted one as info', () => {
    expect(bookingStatusTone('DONE')).toBe('success');
    expect(bookingStatusTone('INITIAL')).toBe('info');
  });

  it('tones a cancelled slot as neutral, not as an error', () => {
    // A cancelled slot is a decision, not a failure: danger is the approval warning and the
    // conflict counter, where the operator has something to do.
    expect(bookingStatusTone('CANCELED')).toBe('neutral');
  });
});
