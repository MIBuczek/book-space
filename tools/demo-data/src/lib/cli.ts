import {seedDemoData} from './seed';
import type {ISeedDependencies, ISeedOptions, ISeedSummary} from './seed';

/**
 * The demo seed's argument parsing and run (issue #235).
 *
 * Run:
 *
 *   nx run demo-data:run -- --target <mongodb-uri> [--dry-run] [--reset]
 *
 * `--target` is required and has no default: the tool writes documents, so it must be told
 * which database. There is deliberately no "use `DB_URI` from the environment" fallback — a
 * shell that happens to have a deployment's connection string exported would then seed demo
 * records into it.
 *
 * Everything of substance lives in `seed.ts` so a test can drive it against an ephemeral
 * `mongod`; this module parses the arguments and turns the result into an exit code, the same
 * split `tools/bootstrap-admin` and `tools/migration` use.
 */

interface ICli {
  target: string;
  options: ISeedOptions;
}

const USAGE = 'Usage: demo-data --target <mongodb-uri> [--dry-run] [--reset]';

const VALUE_FLAGS = new Set(['target']);
const BOOLEAN_FLAGS = new Set(['dry-run', 'reset']);

/**
 * A hand-rolled parser rather than a dependency, matching the other tools.
 *
 * An unknown flag is an error rather than a silent no-op: `--dry-runn` would otherwise write
 * the dataset the caller was trying to preview.
 */
const parseArgs = (argv: string[]): ICli => {
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      continue;
    }
    const [name, inline] = arg.slice(2).split('=');

    if (BOOLEAN_FLAGS.has(name)) {
      if (inline !== undefined) {
        throw new Error(`--${name} takes no value. ${USAGE}`);
      }
      flags.set(name, true);
      continue;
    }

    if (!VALUE_FLAGS.has(name)) {
      throw new Error(`Unknown flag --${name}. ${USAGE}`);
    }

    if (inline !== undefined) {
      flags.set(name, inline);
      continue;
    }

    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`--${name} needs a value. ${USAGE}`);
    }
    flags.set(name, next);
    index += 1;
  }

  const target = flags.get('target');
  if (typeof target !== 'string') {
    throw new Error(USAGE);
  }

  return {
    target,
    options: {
      dryRun: flags.get('dry-run') === true,
      reset: flags.get('reset') === true
    }
  };
};

const describe = (summary: ISeedSummary, dryRun: boolean): string => {
  const counts =
    `${summary.users} users, ${summary.clients} clients, ${summary.facilities} facilities and ` +
    `${summary.bookings} bookings`;
  return `${dryRun ? 'Would seed' : 'Seeded'} ${counts}`;
};

/** Runs the seed and returns the process exit code: `0` on success, `1` on any failure. */
const run = async (cli: ICli, dependencies: ISeedDependencies): Promise<number> => {
  try {
    const summary = await seedDemoData(cli.target, cli.options, dependencies);
    console.log(describe(summary, cli.options.dryRun));
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
};

export {parseArgs, run, describe, USAGE};
export type {ICli};
