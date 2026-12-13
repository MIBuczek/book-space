import {Component, computed, inject, input, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {HttpErrorResponse} from '@angular/common/http';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {IBooking} from '@models/booking.model';
import {BookingRequestsApi} from '../../core/booking-requests.api';
import {AlertComponent, ButtonComponent} from '../../shared/ui';

/** The screen the page can be showing. */
type TView = 'missing-token' | 'ready' | 'cancelled' | 'accepted' | 'resolved' | 'invalid' | 'error';

/**
 * The page a public submitter reaches from their cancellation link (issue #194).
 *
 * The link is `/cancel-booking/{id}#token=…`. The token lives in the **fragment**, not the
 * query string: a fragment is never sent to a server and never carried in a `Referer`, so the
 * capability does not land in an access log or an analytics record on the way. The page reads
 * it from `ActivatedRoute.fragment` and posts it in the body, which is the only place the
 * server looks for it.
 *
 * Confirming is a deliberate second step rather than a cancel-on-load: a link that acts when
 * opened would let a mail scanner or a chat preview cancel a booking by fetching it.
 *
 * The copy is the catalogue's, and the server's `409` is read by its `reason` (`accepted` or
 * `resolved`), not by its message — the API is English and never renders in the UI (NFR-005).
 */
@Component({
  selector: 'book-space-cancel-booking',
  imports: [AlertComponent, ButtonComponent, RouterLink, TranslatePipe],
  template: `
    <main class="bs-page bs-cancel">
      <h1>{{ 'cancelBooking.title' | translate }}</h1>

      @switch (view()) {
        @case ('missing-token') {
          <book-space-alert tone="danger">{{ 'cancelBooking.missingToken' | translate }}</book-space-alert>
        }
        @case ('ready') {
          <p>{{ 'cancelBooking.question' | translate }}</p>
          <book-space-button [disabled]="submitting()" (pressed)="confirm()">
            {{ 'cancelBooking.confirm' | translate }}
          </book-space-button>
        }
        @case ('cancelled') {
          <book-space-alert tone="success">{{ 'cancelBooking.done' | translate }}</book-space-alert>
        }
        @case ('accepted') {
          <book-space-alert tone="warning">{{ 'cancelBooking.accepted' | translate }}</book-space-alert>
        }
        @case ('resolved') {
          <book-space-alert tone="warning">{{ 'cancelBooking.resolved' | translate }}</book-space-alert>
        }
        @case ('invalid') {
          <book-space-alert tone="danger">{{ 'cancelBooking.invalid' | translate }}</book-space-alert>
        }
        @case ('error') {
          <book-space-alert tone="danger">{{ 'cancelBooking.error' | translate }}</book-space-alert>
        }
      }

      <p><a routerLink="/">{{ 'common.backToCalendar' | translate }}</a></p>
    </main>
  `,
})
export class CancelBookingComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly requestsApi = inject(BookingRequestsApi);

  /** The booking id, bound from the route by `withComponentInputBinding()`. */
  readonly id = input.required<string>();

  private readonly fragment = toSignal(this.route.fragment, {initialValue: null});

  /**
   * The token from the fragment, or `null` when the link carries none.
   *
   * `URLSearchParams` rather than a regex so an encoded value decodes the way the browser
   * wrote it, and so an unexpected extra parameter is ignored rather than swallowed into the
   * token.
   */
  readonly token = computed(() => {
    const fragment = this.fragment();
    return fragment === null ? null : new URLSearchParams(fragment).get('token');
  });

  /** What happened, or `null` while the applicant has not confirmed yet. */
  private readonly outcome = signal<TView | null>(null);

  readonly submitting = signal(false);

  /**
   * The screen to render. A link with no token never becomes actionable, so the missing-token
   * case wins over anything the request could have produced.
   */
  readonly view = computed<TView>(() =>
    this.token() === null ? 'missing-token' : (this.outcome() ?? 'ready')
  );

  confirm(): void {
    const token = this.token();
    if (token === null || this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.requestsApi.cancel(this.id(), token).subscribe({
      next: (_booking: IBooking) => {
        this.submitting.set(false);
        this.outcome.set('cancelled');
      },
      error: (error: unknown) => {
        this.submitting.set(false);
        this.outcome.set(this.failure(error));
      },
    });
  }

  /**
   * The screen a failed request maps to.
   *
   * `404` is the server's answer for a wrong, missing or foreign token *and* for an unknown
   * id, so the applicant is told the link does not match a booking rather than which of those
   * happened — the same non-disclosure the API keeps. `409` carries a `reason` because the two
   * refusals need different copy: a confirmed booking versus a partly settled one.
   */
  private failure(error: unknown): TView {
    if (!(error instanceof HttpErrorResponse)) {
      return 'error';
    }
    if (error.status === 404) {
      return 'invalid';
    }
    if (error.status === 409) {
      const reason = (error.error as {reason?: string} | null)?.reason;
      return reason === 'resolved' ? 'resolved' : 'accepted';
    }
    return 'error';
  }
}
