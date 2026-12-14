import mongoose from 'mongoose';
import {ObjectId} from 'mongodb';
import {BookingSchema} from '@server/bookings/schemas/booking.schema';
import {BuildingSchema} from '@server/buildings/schemas/building.schema';
import {ClientSchema} from '@server/clients/schemas/client.schema';
import {UserSchema} from '@server/users/schemas/user.schema';
import {demoBookings, demoClients, demoFacilities, demoUsers} from './dataset';

/**
 * Writes the demo dataset into a database (issue #235).
 *
 * The tool is out-of-band on purpose: it is not in the server bundle and cannot run on boot, so
 * demo records cannot appear in a deployment because an environment variable was set. It writes
 * through the server's **real** schemas, so a record it creates is one the API can read, and it
 * validates each document before writing it — a schema change that makes the dataset invalid
 * fails the tool rather than leaving a half-written world behind.
 *
 * Two idempotency rules, for two different reasons:
 *
 * - **Clients and bookings are replaced by their deterministic id**, so a re-run updates what
 *   the previous run wrote instead of adding a second copy.
 * - **Users are created only when the e-mail is absent.** The password has to go through the
 *   schema's `pre('save')` hook, and an upsert bypasses hooks — it would store the plaintext
 *   straight to the driver. Leaving an existing account alone also means a re-run does not undo
 *   a password someone changed.
 *
 * Facilities are upserted on `{city, property}`, the key the server's own reference seed uses,
 * so running both writers is harmless.
 */

/** What the tool ensured exists, whether or not it had to write anything. */
interface ISeedSummary {
  users: number;
  clients: number;
  facilities: number;
  bookings: number;
}

interface ISeedOptions {
  /** Print what would be written and write nothing. */
  dryRun: boolean;
  /** Remove the demo documents first, so a changed dataset leaves no stale record behind. */
  reset: boolean;
  /** The reference date the bookings are placed around; defaults to now. */
  today?: Date;
}

interface ISeedDependencies {
  connect: (uri: string) => Promise<mongoose.Connection>;
}

/**
 * The slice of the Mongoose `Model` API the tool uses.
 *
 * Named structurally for the same reason `tools/bootstrap-admin` does: `Model<T>`'s recursive
 * generics are expensive to check and this tool touches six methods. `validate` is the static
 * form, which checks a plain document against the schema without saving it.
 */
interface ISeedModel {
  validate(document: object): Promise<void>;
  replaceOne(
    filter: {_id: ObjectId},
    document: object,
    options: {upsert: boolean}
  ): Promise<unknown>;
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options: {upsert: boolean}
  ): Promise<unknown>;
  exists(filter: Record<string, unknown>): Promise<{_id: ObjectId} | null>;
  create(document: object): Promise<unknown>;
  deleteMany(filter: Record<string, unknown>): Promise<unknown>;
}

/**
 * A connection string with any credentials removed.
 *
 * The URI can carry a password (`mongodb+srv://user:secret@host/db`), and this message is
 * printed to a terminal and pasted into issues, so the credential must not travel with it.
 */
const redactUri = (uri: string): string => uri.replace(/\/\/[^/@]*@/, '//***:***@');

/**
 * Connects, or fails with a message that names the target.
 *
 * The driver's own message is `connect ECONNREFUSED ::1:27017` after a 30-second
 * server-selection window: it does not say which tool was connecting, to what, or that a
 * database was expected at all. The first-run failure this tool sees most often is "mongod is
 * not running", so the wrapper says so and keeps the driver's text for the detail.
 */
const connectOrExplain = async (
  uri: string,
  connect: ISeedDependencies['connect']
): Promise<mongoose.Connection> => {
  try {
    return await connect(uri);
  } catch (error) {
    throw new Error(
      `Cannot reach MongoDB at ${redactUri(uri)} — is a mongod running there? ` +
        `(${(error as Error).message})`
    );
  }
};

const bindModel = (
  connection: mongoose.Connection,
  name: string,
  schema: mongoose.Schema
): ISeedModel => connection.model(name, schema) as unknown as ISeedModel;

/** Validates a document against its schema, then replaces it by id. */
const replaceById = async (model: ISeedModel, document: {_id: ObjectId}): Promise<void> => {
  await model.validate(document);
  await model.replaceOne({_id: document._id}, document, {upsert: true});
};

const seedDemoData = async (
  uri: string,
  options: ISeedOptions,
  dependencies: ISeedDependencies
): Promise<ISeedSummary> => {
  const today = options.today ?? new Date();
  const users = demoUsers();
  const clients = demoClients();
  const facilities = demoFacilities();
  const bookings = demoBookings(today);
  const summary: ISeedSummary = {
    users: users.length,
    clients: clients.length,
    facilities: facilities.length,
    bookings: bookings.length
  };

  if (options.dryRun) {
    return summary;
  }

  const connection = await connectOrExplain(uri, dependencies.connect);
  try {
    const userModel = bindModel(connection, 'User', UserSchema);
    const clientModel = bindModel(connection, 'Client', ClientSchema);
    const buildingModel = bindModel(connection, 'Building', BuildingSchema);
    const bookingModel = bindModel(connection, 'Booking', BookingSchema);

    if (options.reset) {
      await userModel.deleteMany({_id: {$in: users.map((user) => user._id)}});
      await clientModel.deleteMany({_id: {$in: clients.map((client) => client._id)}});
      await bookingModel.deleteMany({_id: {$in: bookings.map((booking) => booking._id)}});
    }

    for (const facility of facilities) {
      await buildingModel.updateOne(
        {city: facility.city, property: facility.property},
        {$set: facility},
        {upsert: true}
      );
    }

    for (const user of users) {
      const existing = await userModel.exists({email: user.email});
      if (existing === null) {
        await userModel.create(user);
      }
    }

    for (const client of clients) {
      await replaceById(clientModel, client);
    }

    for (const booking of bookings) {
      await replaceById(bookingModel, booking);
    }

    return summary;
  } finally {
    await connection.close();
  }
};

export {seedDemoData, redactUri};
export type {ISeedOptions, ISeedSummary, ISeedDependencies, ISeedModel};
