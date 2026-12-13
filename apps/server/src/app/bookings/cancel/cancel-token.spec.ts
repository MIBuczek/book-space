import {
  CANCEL_TOKEN_LENGTH,
  CANCEL_TOKEN_PATTERN,
  cancelRefusal,
  cancelTokenMatches,
  cancelledSlots,
  hashCancelToken,
  newCancelToken,
} from './cancel-token';

describe('cancel token', () => {
  it('issues a base64url token of the documented length', () => {
    const token = newCancelToken();

    expect(token).toHaveLength(CANCEL_TOKEN_LENGTH);
    expect(token).toMatch(CANCEL_TOKEN_PATTERN);
  });

  it('does not issue the same token twice', () => {
    const tokens = new Set(Array.from({length: 200}, () => newCancelToken()));

    expect(tokens.size).toBe(200);
  });

  it('hashes deterministically and never returns the token itself', () => {
    const token = newCancelToken();
    const hash = hashCancelToken(token);

    expect(hash).toHaveLength(64);
    expect(hash).toBe(hashCancelToken(token));
    expect(hash).not.toContain(token);
    expect(hash).not.toBe(hashCancelToken(newCancelToken()));
  });

  it('accepts only the token the hash was made from', () => {
    const token = newCancelToken();
    const other = newCancelToken();
    const hash = hashCancelToken(token);

    expect(cancelTokenMatches(token, hash)).toBe(true);
    expect(cancelTokenMatches(other, hash)).toBe(false);
    // A prefix of the right token is not the token, which is what a `startsWith`
    // comparison would have accepted.
    expect(cancelTokenMatches(token.slice(0, -1), hash)).toBe(false);
  });

  it('refuses an absent or malformed stored hash rather than throwing', () => {
    const token = newCancelToken();

    expect(cancelTokenMatches(token, undefined)).toBe(false);
    expect(cancelTokenMatches(token, null)).toBe(false);
    // `timingSafeEqual` throws on a length mismatch, so the guard is what keeps a
    // corrupted stored value a `404` instead of a `500`.
    expect(cancelTokenMatches(token, 'abc')).toBe(false);
  });

  it('allows a booking that is neither accepted nor settled', () => {
    expect(cancelRefusal({accepted: false, bookedTimes: [{status: 'INITIAL'}]})).toBeNull();
    expect(cancelRefusal({bookedTimes: [{status: 'CANCELED'}]})).toBeNull();
    expect(cancelRefusal({})).toBeNull();
  });

  it('refuses an accepted booking', () => {
    expect(cancelRefusal({accepted: true, bookedTimes: [{status: 'INITIAL'}]})).toBe('accepted');
  });

  it('refuses a booking with a settled slot, accepted or not', () => {
    expect(cancelRefusal({accepted: false, bookedTimes: [{status: 'INITIAL'}, {status: 'DONE'}]})).toBe('resolved');
  });

  it('cancels every unsettled slot and leaves a settled one alone', () => {
    const slots = [
      {day: 'a', startHours: 'x', endHours: 'y', status: 'INITIAL', participants: 4, comments: 'uwaga'},
      {day: 'b', startHours: 'x', endHours: 'y', status: 'CANCELED'},
      {day: 'c', startHours: 'x', endHours: 'y', status: 'DONE', participants: 9},
    ];

    const result = cancelledSlots(slots);

    expect(result.map((slot) => slot.status)).toEqual(['CANCELED', 'CANCELED', 'DONE']);
    // The settlement context the office entered survives, and the input is not mutated.
    expect(result[0]).toEqual({...slots[0], status: 'CANCELED'});
    expect(slots[0].status).toBe('INITIAL');
    expect(result[2]).toBe(slots[2]);
  });
});
