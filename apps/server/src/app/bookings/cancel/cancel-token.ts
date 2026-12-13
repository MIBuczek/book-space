import {createHash, randomBytes, timingSafeEqual} from 'crypto';

/**
 * The self-cancellation token (issue #194, spec.md §9 Q2).
 *
 * A public booking is submitted with no identity — `POST /bookings` runs
 * `OptionalJwtAuthGuard` — so there is nothing to authenticate a later cancellation with.
 * The answer is a capability: 32 random bytes handed to the submitter once, and only the
 * SHA-256 of them stored. Holding the token *is* the proof, the same way a password-reset
 * link is, which is why it is high-entropy and single-purpose rather than a derived value
 * (an id, an e-mail, a hash of one): a guessable token turns the cancel route into an
 * unauthenticated delete keyed on a guess.
 *
 * The hash is stored rather than the token so a database read cannot mint a cancellation.
 * A fast hash is correct here — unlike a password, the input has 256 bits of entropy, so
 * there is nothing to brute-force and a slow KDF would only cost latency on every cancel.
 */

/** The token's entropy. 32 bytes is the floor TLS uses for a session secret. */
const CANCEL_TOKEN_BYTES = 32;

/**
 * The token as it travels: base64url, so it survives a URL fragment and an e-mail link
 * without escaping. 32 bytes encode to exactly 43 characters.
 */
const CANCEL_TOKEN_LENGTH = 43;

const CANCEL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A fresh token. Called once, on create, and returned to the submitter exactly once. */
const newCancelToken = (): string => randomBytes(CANCEL_TOKEN_BYTES).toString('base64url');

/** What is stored. Deterministic, so verification is a hash comparison rather than a scan. */
const hashCancelToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Whether a presented token is the one the booking was issued.
 *
 * `timingSafeEqual` rather than `===`: a byte-by-byte comparison leaks how much of the
 * value matched, which is enough to reconstruct a secret one byte at a time given enough
 * requests. The length guard runs first because `timingSafeEqual` throws on a length
 * mismatch, and an absent or malformed stored hash must read as "no match", not as a 500.
 */
const cancelTokenMatches = (presented: string, storedHash: string | undefined | null): boolean => {
  if (!storedHash) {
    return false;
  }
  // Hex is ASCII, so `TextEncoder` gives the same bytes as a hex decode without the
  // `Buffer<ArrayBufferLike>` / `Uint8Array<ArrayBuffer>` type split that `timingSafeEqual`'s
  // signature does not accept.
  const encoder = new TextEncoder();
  const presentedHash = encoder.encode(hashCancelToken(presented));
  const stored = encoder.encode(storedHash);
  if (presentedHash.length !== stored.length) {
    return false;
  }
  return timingSafeEqual(presentedHash, stored);
};

/** The reasons a booking may not be self-cancelled, or `null` when it may. */
type TCancelRefusal = 'accepted' | 'resolved';

/**
 * Whether the applicant may still cancel this booking (issue #194 points 3 and 4).
 *
 * Two refusals, both about settled money rather than about the token:
 *
 * - `accepted` — an approved booking is a commitment the office has already acted on. The
 *   spec's rule is that every change to an accepted booking goes through staff, so the
 *   applicant is told to contact them instead of silently releasing a confirmed slot.
 * - `resolved` — a `DONE` slot carries settlement data (participants, comments) that
 *   reporting reads (FR-018). Cancelling the booking around it would leave a settled slot
 *   inside a cancelled record, which is a reporting contradiction rather than a
 *   cancellation.
 *
 * Already-cancelled is *not* a refusal: a repeated click asks for the state the record
 * already holds, so it is an idempotent success. Only a `DONE` slot is `resolved`; a
 * `CANCELED` slot is skipped by `cancelledSlots`, so re-cancelling a partly-cancelled
 * booking is allowed.
 */
const cancelRefusal = (booking: {accepted?: boolean; bookedTimes?: Array<{status?: string}>}): TCancelRefusal | null => {
  if (booking.accepted === true) {
    return 'accepted';
  }
  const slots = booking.bookedTimes ?? [];
  return slots.some((slot) => slot.status === 'DONE') ? 'resolved' : null;
};

/**
 * The slot list with every unsettled slot cancelled.
 *
 * The stored slot objects are copied, not rebuilt: `participants`, `comments` and the
 * instants must survive a cancellation unchanged, or the record would lose the settlement
 * context the office entered. A `DONE` slot is left alone rather than rewritten — the
 * service refuses the whole cancellation when one exists, so this is only reached on a
 * record where every non-`INITIAL` slot is already `CANCELED`.
 */
const cancelledSlots = <T extends {status: string}>(slots: T[]): T[] =>
  slots.map((slot) => (slot.status === 'DONE' ? slot : {...slot, status: 'CANCELED'}));

export {
  CANCEL_TOKEN_LENGTH,
  CANCEL_TOKEN_PATTERN,
  newCancelToken,
  hashCancelToken,
  cancelTokenMatches,
  cancelRefusal,
  cancelledSlots,
};
export type {TCancelRefusal};
