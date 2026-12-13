import {HttpClient} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {IBooking, IBookingCreated, IBookingRequest} from '@models/booking.model';
import {Observable} from 'rxjs';

/**
 * The booking write the request form uses.
 *
 * `POST /bookings` is public (T023): an anonymous visitor may submit a request, and the
 * server stores it unapproved (`accepted: false`) and unarchived. The service takes the
 * request body the shared model declares rather than a hand-built object, so the form cannot
 * send a field the contract does not allow — `whitelist`/`forbidNonWhitelisted` would reject
 * it, and the failure would surface as a generic `422` after the visitor had filled the form.
 *
 * The RODO acknowledgement travels in the body; the server requires it for a public caller and
 * records it on the booking. It is part of `IBookingRequest`, so a form cannot forget it and
 * still type-check.
 */
@Injectable({providedIn: 'root'})
export class BookingRequestsApi {
  private readonly http = inject(HttpClient);

  create(request: IBookingRequest): Observable<IBookingCreated> {
    return this.http.post<IBookingCreated>('/api/bookings', request);
  }

  /**
   * Cancels a request the applicant submitted (issue #194).
   *
   * The token is the credential, so it travels in the body and never in the URL: a capability
   * in a path is written to every access log and proxy between here and the server. The link
   * the applicant keeps puts it in the *fragment* for the same reason — a fragment is not sent
   * to a server and is not carried in a `Referer`.
   *
   * A wrong, missing or foreign token is a `404`, deliberately the same answer as an unknown
   * id: the caller must not be able to tell which booking ids exist.
   */
  cancel(id: string, token: string): Observable<IBooking> {
    return this.http.post<IBooking>(`/api/bookings/${id}/cancel`, {token});
  }
}
