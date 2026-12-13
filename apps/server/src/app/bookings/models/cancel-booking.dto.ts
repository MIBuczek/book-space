import * as Validator from 'class-validator';
import {CANCEL_TOKEN_LENGTH, CANCEL_TOKEN_PATTERN} from '../cancel/cancel-token';

/**
 * The body of `POST /bookings/{_id}/cancel` (issue #194, contracts/openapi.yaml).
 *
 * The token travels in the body, never in the path: a capability in a URL is written to
 * every access log, proxy and browser history on the way, and the token is the whole
 * credential. The client puts it in the fragment of the cancellation link for the same
 * reason — a fragment is not sent to a server and not carried in a `Referer`.
 *
 * A concrete class, so the global pipe validates it rather than seeing `Object`. The shape
 * is pinned to the exact length and alphabet `newCancelToken` produces, so a malformed
 * value is a `422` at the boundary rather than a hash comparison against every record's
 * stored hash.
 */
export class CancelBookingDto {
  @Validator.IsString({
    message: 'Cancel token need to be a string.'
  })
  @Validator.Length(CANCEL_TOKEN_LENGTH, CANCEL_TOKEN_LENGTH, {
    message: 'Cancel token has an invalid length.'
  })
  @Validator.Matches(CANCEL_TOKEN_PATTERN, {
    message: 'Cancel token has an invalid format.'
  })
  token!: string;
}
