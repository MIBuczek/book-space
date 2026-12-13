import { TSingleBookingStatus } from '@models/booked-time.model';
import { BadgeTone } from './badge.component';

/**
 * A slot status as a badge tone.
 *
 * The text is what carries the meaning; the tone is only the at-a-glance cue, so this mapping
 * may be re-coloured without changing what a slot says. `INITIAL` is `info` rather than
 * `warning`: an unstarted slot is normal, and warning is reserved for the approval warning and
 * the conflict counter, where the operator has something to do.
 */
export const bookingStatusTone = (status: TSingleBookingStatus): BadgeTone =>
  status === 'DONE' ? 'success' : status === 'CANCELED' ? 'neutral' : 'info';
