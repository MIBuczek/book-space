import {HttpException, Injectable, NotFoundException, UnprocessableEntityException} from '@nestjs/common';
import {InjectModel} from '@nestjs/mongoose';
import {Model} from 'mongoose';
import {Client} from '../../clients/schemas/client.schema';
import {Booking} from '../../bookings/schemas/booking.schema';
import {IClient} from '@models/client.model';
import {IClientSummary, TCSVRow} from '@models/reporting.model';
import {ISummaryBooking, ISummaryRange, summariseClient} from '../summary/summary';
import {resolveSummaryRange} from '../summary/range';
import {clientCsvRows, toCsv} from '../csv/csv';
import {buildReportDocument} from '../pdf/report-document';
import {renderReportPdf} from '../pdf/report-pdf';
import {errorMessage, errorStatus} from '../../utility/http-error';

/** The range query shared by the summary and the CSV, already parsed by the DTO. */
interface IReportRequest {
  clientId?: string;
  fromMonth?: Date;
  toMonth?: Date;
  fromTheBeginning?: boolean;
}

/**
 * The fields the summary and CSV read off a booking. Projected explicitly rather than reading
 * the whole document: the report is a read model, and selecting only what it uses keeps the
 * query covered by the same indexes the booking list uses and avoids shipping the personal
 * fields the report does not print.
 */
const BOOKING_PROJECTION = {
  clientId: 1,
  accepted: 1,
  place: 1,
  size: 1,
  paymentMethod: 1,
  discount: 1,
  extraOptions: 1,
  selectedOptions: 1,
  comments: 1,
  bookedTimes: 1,
} as const;

/**
 * The database filter for "a slot falls inside the range" (#257).
 *
 * The report means the **slot day** — that is what `summariseClient` and `clientCsvRows` filter
 * on — so the slot day is what bounds the query, not `createdAt`.
 *
 * `$elemMatch` rather than `{'bookedTimes.day': {$gte, $lte}}`, for two reasons, and the second
 * was measured against a real `mongod`:
 *
 *  - It is what the report means: **one slot** inside the window. The dotted form is a weaker
 *    condition — it is satisfied by a slot before the window and a different slot after it — so
 *    it can return a booking that produces no rows.
 *  - It is the only form MongoDB can bound. `bookedTimes` is multikey, and with a dotted range the
 *    planner keeps the upper bound but drops the lower one (`indexBounds` came back as
 *    `[MinKey, to]`), because it cannot express "the same element satisfies both" — so it fetched
 *    every booking up to the end of the month. Measured on 432 bookings over three years: 324
 *    examined dotted, 12 with `$elemMatch`, for the same 12 rows.
 *
 * `fromTheBeginning` is the one case that legitimately reads the whole history, and the caller
 * (an office or administrator) is the only one allowed to ask.
 */
const rangeFilter = (range: ISummaryRange): Record<string, unknown> =>
  range.fromTheBeginning
    ? {}
    : {bookedTimes: {$elemMatch: {day: {$gte: range.from, $lte: range.to}}}};

@Injectable()
export class ReportingService {
  constructor(
    @InjectModel('Booking') private bookingModel: Model<Booking>,
    @InjectModel('Client') private clientModel: Model<Client>
  ) {}

  /**
   * One client's summary (FR-027). Throws `404` when the client id does not resolve: a summary
   * with a `null` client would be a report about nobody, and the caller named a client, so the
   * honest answer is that it was not found.
   */
  async summary(request: IReportRequest): Promise<IClientSummary> {
    const client = await this.requireClient(request.clientId);
    const range = this.resolveRange(request);
    const bookings = await this.acceptedBookings([client._id], range);
    return summariseClient(client, bookings, range);
  }

  /**
   * The CSV for one client, or for every client with accepted bookings in range (FR-028,
   * FR-029). A missing `clientId` means "all clients", which is the combined export; the
   * controller has already refused that for the single-client route.
   */
  async csv(request: IReportRequest): Promise<string> {
    const range = this.resolveRange(request);

    if (request.clientId !== undefined) {
      const client = await this.requireClient(request.clientId);
      const bookings = await this.acceptedBookings([client._id], range);
      return toCsv(clientCsvRows(client, bookings, range));
    }

    const clients = (await this.clientModel.find().lean()) as unknown as IClient[];
    if (clients.length === 0) {
      // No client can have a booking, so the query is skipped rather than sent with an empty
      // `$in`. The output is the header, which is what the loop produced.
      return toCsv([]);
    }

    // One query for every client's bookings in range, grouped in memory (#257). The N+1 this
    // replaces asked once per client, so the export's cost grew with the client list rather than
    // with the data it prints.
    const bookings = await this.acceptedBookings(
      clients.map((client) => client._id),
      range
    );
    const byClient = new Map<string, ISummaryBooking[]>();
    for (const booking of bookings) {
      const key = String(booking.clientId);
      byClient.set(key, [...(byClient.get(key) ?? []), booking]);
    }

    // Iterated in the order the client list came back, so the rows are the same bytes the
    // per-client loop produced.
    const rows: TCSVRow[] = clients.flatMap((client) =>
      clientCsvRows(client, byClient.get(String(client._id)) ?? [], range)
    );
    return toCsv(rows);
  }

  /**
   * The PDF for one client (#199, FR-030).
   *
   * The content is the summary's own view model — `summariseClient` runs here exactly as it does
   * for `GET /reporting/summary` — so the document, the on-screen report and the CSV cannot
   * describe the same period differently. A `clientId` is required, matching the summary read: a
   * "PDF of every client" would be a different document, and the issue's contract is the summary.
   */
  async pdf(request: IReportRequest): Promise<Uint8Array<ArrayBuffer>> {
    const range = this.resolveRange(request);
    const client = await this.requireClient(request.clientId);
    const bookings = await this.acceptedBookings([client._id], range);
    return renderReportPdf(buildReportDocument(summariseClient(client, bookings, range), range));
  }

  private resolveRange(request: IReportRequest) {
    try {
      return resolveSummaryRange(request.fromMonth, request.toMonth, request.fromTheBeginning === true);
    } catch (e) {
      // `resolveSummaryRange` rejects a partial or inverted range; both are client errors, so
      // they answer 422 rather than surfacing as a 500. The DTO catches the malformed-date case
      // first; this is the defence that survives a caller bypassing the pipe.
      throw new UnprocessableEntityException(errorMessage(e));
    }
  }

  private async requireClient(clientId: string | undefined): Promise<IClient> {
    if (clientId === undefined) {
      throw new UnprocessableEntityException('A client id is required for a single-client summary');
    }
    let client: IClient | null;
    try {
      client = (await this.clientModel.findOne({_id: clientId}).lean()) as unknown as IClient | null;
    } catch (e) {
      throw new HttpException(errorMessage(e), errorStatus(e));
    }
    if (!client) {
      throw new NotFoundException('Client not found');
    }
    return client;
  }

  /**
   * The accepted bookings in range for one client, or for several in one query, as the summary
   * needs to read them.
   *
   * Filtered in the database by `clientId`, `accepted` and the slot day (#257), matching the
   * legacy `findAllClientReservation` for the first two and narrowing the third. The projection
   * drops everything the report does not print.
   *
   * `$in` rather than equality for a single id as well: one filter for both callers means the
   * range cannot be applied on one path and forgotten on the other, and a single-value `$in`
   * is the same index bound as an equality.
   */
  private async acceptedBookings(
    clientIds: string[],
    range: ISummaryRange
  ): Promise<ISummaryBooking[]> {
    try {
      const bookings = await this.bookingModel
        .find({clientId: {$in: clientIds}, accepted: true, ...rangeFilter(range)}, BOOKING_PROJECTION)
        .lean();
      return bookings as unknown as ISummaryBooking[];
    } catch (e) {
      throw new HttpException(errorMessage(e), errorStatus(e));
    }
  }
}
