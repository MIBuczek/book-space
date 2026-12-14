import 'reflect-metadata';
import mongoose from 'mongoose';
import {parseArgs, run} from './lib/cli';

/**
 * The demo seed's entry point (issue #235).
 *
 * Run:
 *
 *   nx run demo-data:run -- --target <mongodb-uri> [--dry-run] [--reset]
 *
 * Everything of substance lives in `lib/seed.ts` and `lib/cli.ts`, so it can be driven by a
 * test against an ephemeral `mongod`; this file reads the process arguments, calls `run` and
 * turns the result into an exit code — the same split the other tools use.
 *
 * `autoCreate` and `autoIndex` are off so that binding the models does not write: compiling a
 * model otherwise builds its indexes in the background, and building an index on a collection
 * that does not exist creates it. That would make `--dry-run` a write and would race the
 * documents this tool inserts. The API's own connection creates the indexes.
 */
run(parseArgs(process.argv.slice(2)), {
  connect: (uri) =>
    mongoose
      .createConnection(uri, {
        autoCreate: false,
        autoIndex: false,
        // The driver waits 30s before giving up on a server it cannot reach, which reads as a
        // hang when the real problem is a wrong port or a `mongod` that is not running.
        serverSelectionTimeoutMS: 5000
      })
      .asPromise()
})
  .then((code) => process.exit(code))
  .catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
