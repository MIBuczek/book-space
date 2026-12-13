import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ActivatedRoute, provideRouter} from '@angular/router';
import {Subject} from 'rxjs';
import {provideTestI18n} from '../../../testing/i18n-testing';
import {CancelBookingComponent} from './cancel-booking.component';

const TOKEN = 'T'.repeat(43);

describe('CancelBookingComponent', () => {
  let httpMock: HttpTestingController;
  let fragment: Subject<string | null>;

  beforeEach(async () => {
    localStorage.clear();
    fragment = new Subject<string | null>();
    await TestBed.configureTestingModule({
      imports: [CancelBookingComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideTestI18n(),
        {provide: ActivatedRoute, useValue: {fragment}},
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  const render = async (fragmentValue: string | null = `token=${TOKEN}`) => {
    const fixture = TestBed.createComponent(CancelBookingComponent);
    fixture.componentRef.setInput('id', 'b1');
    fragment.next(fragmentValue);
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
    return fixture;
  };

  type Fixture = Awaited<ReturnType<typeof render>>;

  const element = (fixture: Fixture): HTMLElement => fixture.nativeElement as HTMLElement;

  const text = (fixture: Fixture): string => element(fixture).textContent ?? '';

  const confirmButton = (fixture: Fixture): HTMLButtonElement | null =>
    element(fixture).querySelector('button');

  const press = (fixture: Fixture): void => {
    confirmButton(fixture)?.click();
    fixture.detectChanges();
  };

  const cancelRequest = (fixture: Fixture) => {
    const request = httpMock.expectOne('/api/bookings/b1/cancel');
    expect(request.request.method).toBe('POST');
    // The token travels in the body, never in the URL.
    expect(request.request.body).toEqual({token: TOKEN});
    return request;
  };

  it('offers to cancel and posts the token from the fragment', async () => {
    const fixture = await render();
    expect(text(fixture)).toContain('Czy chcesz anulować');
    expect(element(fixture).querySelector('button')?.textContent).toContain('Anuluj prośbę');

    press(fixture);
    cancelRequest(fixture).flush({_id: 'b1', bookedTimes: []});
    fixture.detectChanges();

    expect(text(fixture)).toContain('została anulowana');
    expect(
      element(fixture).querySelector('.bs-alert[data-tone="success"]')?.getAttribute('role')
    ).toBe('status');
    // Nothing left to confirm, so the button is gone.
    expect(confirmButton(fixture)).toBeNull();
  });

  it('does not send anything until the applicant confirms', async () => {
    await render();

    // A link that cancelled on load would let a mail scanner cancel a booking by fetching it.
    httpMock.expectNone('/api/bookings/b1/cancel');
  });

  it('reads the token from a fragment that carries other parameters', async () => {
    const fixture = await render(`utm=mail&token=${TOKEN}`);

    press(fixture);
    cancelRequest(fixture).flush({_id: 'b1', bookedTimes: []});
  });

  it('refuses a link with no token at all', async () => {
    const fixture = await render(null);

    expect(text(fixture)).toContain('Ten link jest niekompletny');
    expect(confirmButton(fixture)).toBeNull();
    // Nothing to send, and no request is made even if the handler is reached directly.
    fixture.componentInstance.confirm();
    httpMock.expectNone('/api/bookings/b1/cancel');
  });

  it('refuses a fragment that names no token', async () => {
    const fixture = await render('utm=mail');

    expect(text(fixture)).toContain('Ten link jest niekompletny');
    expect(confirmButton(fixture)).toBeNull();
  });

  it('sends only one request when the button is pressed twice', async () => {
    const fixture = await render();

    press(fixture);
    // The second press happens while the first is in flight.
    fixture.componentInstance.confirm();
    fixture.detectChanges();

    cancelRequest(fixture).flush({_id: 'b1', bookedTimes: []});
    fixture.detectChanges();
    httpMock.expectNone('/api/bookings/b1/cancel');
    expect(text(fixture)).toContain('została anulowana');
  });

  it('explains an approved booking cannot be cancelled online (409 accepted)', async () => {
    const fixture = await render();

    press(fixture);
    cancelRequest(fixture).flush(
      {statusCode: 409, message: 'This booking can no longer be cancelled online', reason: 'accepted'},
      {status: 409, statusText: 'Conflict'}
    );
    fixture.detectChanges();

    expect(text(fixture)).toContain('została już zatwierdzona');
    expect(element(fixture).querySelector('.bs-alert[data-tone="warning"]')).not.toBeNull();
  });

  it('explains a partly settled booking cannot be cancelled online (409 resolved)', async () => {
    const fixture = await render();

    press(fixture);
    cancelRequest(fixture).flush(
      {statusCode: 409, message: 'This booking can no longer be cancelled online', reason: 'resolved'},
      {status: 409, statusText: 'Conflict'}
    );
    fixture.detectChanges();

    expect(text(fixture)).toContain('została już rozliczona');
  });

  it('treats a 409 with no reason as an approved booking', async () => {
    const fixture = await render();

    press(fixture);
    cancelRequest(fixture).flush(null, {status: 409, statusText: 'Conflict'});
    fixture.detectChanges();

    expect(text(fixture)).toContain('została już zatwierdzona');
  });

  it('reports an unusable link for a 404', async () => {
    const fixture = await render();

    press(fixture);
    cancelRequest(fixture).flush(null, {status: 404, statusText: 'Not Found'});
    fixture.detectChanges();

    // A wrong token, a foreign token and an unknown id are the same answer on purpose.
    expect(text(fixture)).toContain('Nie znaleźliśmy rezerwacji');
  });

  it('reports a failure the applicant can retry for anything else', async () => {
    const fixture = await render();

    press(fixture);
    cancelRequest(fixture).flush(null, {status: 500, statusText: 'Server Error'});
    fixture.detectChanges();

    expect(text(fixture)).toContain('Nie udało się anulować');
  });

  it('treats a non-HTTP failure as a retryable error', async () => {
    const fixture = await render();

    // Unreachable through `HttpClient` — it always reports an `HttpErrorResponse` — so the
    // arm is driven directly rather than left uncovered.
    const view = (
      fixture.componentInstance as unknown as {failure: (error: unknown) => string}
    ).failure(new Error('boom'));

    expect(view).toBe('error');
  });

  it('offers the way back to the calendar', async () => {
    const fixture = await render();

    expect(element(fixture).querySelector<HTMLAnchorElement>('a[href="/"]')).not.toBeNull();
  });
});
