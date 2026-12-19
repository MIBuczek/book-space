# Operations runbook

This document covers the operational duties the rewrite takes over from Firebase (T060, issue
#127): backup and restore, retention, disaster recovery, observability and alerting, and the
cut-over that retires the legacy system. It is the answer to `spec.md` §9 open question 7 ("what is the retention policy for
archived bookings?") and to the gap the issue names — Firebase previously absorbed these duties
and nothing in the rewrite replaced them.

The tooling is `tools/backup` (Nx project `backup`). Every command below is run through it.

The deployment section (below) covers the duties specific to the Azure target
(`specs/003-azure-deployment`): the managed database's platform backup and point-in-time
restore, the release and rollback runbook, and how to reach the private API and database for
debugging.

## Backup

### Cadence and retention

| Item                     | Value                                                        |
| ------------------------ | ------------------------------------------------------------ |
| Full backup cadence      | Daily, at 02:00 Europe/Warsaw                                 |
| Backup retention         | 35 daily archives, then one per month for 12 months           |
| Archive format           | Extended JSON, one file per collection plus `manifest.json`   |
| Off-site copy            | The archive directory is replicated off the database host     |
| Encryption at rest       | The replication target encrypts at rest; archives are not otherwise encrypted by this tool |

The cadence is a daily full dump. The data set is small (a municipal booking calendar), so an
incremental scheme would add operational complexity — and a restore path — for no benefit a full
dump does not already give.

A backup is only as good as its last tested restore. **Run the restore rehearsal below at least
once a month and after any schema change**, and record the run in the deployment log.

### Taking a backup

```bash
nx run backup:run -- backup \
  --source "$DB_URI" \
  --out /var/backups/book-space/$(date +%Y-%m-%d)
```

The command writes `users.json`, `clients.json`, `buildings.json`, `bookings.json` and
`manifest.json` into the output directory. The manifest records the document count per
collection, which is the figure the restore reconciles against.

`bookedTimes` is embedded in each booking document, so it is not a separate file — the booking
file contains its slots.

### Restore procedure

A restore is destructive: it **replaces** each collection in the target database rather than
merging into it. A leftover document the archive does not contain would be a record the backup
does not cover, so the restore deletes first and inserts the archive's documents.

1. **Restore into a scratch database first.** Never restore directly over production without a
   rehearsal against a copy:

   ```bash
   nx run backup:run -- restore --target "$SCRATCH_DB_URI" --from /var/backups/book-space/2026-11-08
   ```

2. **Verify the scratch restore** against the source the archive was taken from:

   ```bash
   nx run backup:run -- verify-restore --source "$DB_URI" --target "$SCRATCH_DB_URI"
   ```

   Verification compares the two databases by document count **and** by a canonical
   Extended-JSON rendering of every document, so a restore that coerced an `ObjectId` into a hex
   string or a `Date` into an ISO string fails here rather than at cut-over. A non-zero exit code
   is a failed verification.

3. **Only then restore over production**, and only after stopping the API so no writes race the
   replacement:

   ```bash
   nx run backup:run -- restore --target "$DB_URI" --from /var/backups/book-space/2026-11-08
   ```

   Restart the API afterwards. The indexes are declared on the schemas and rebuilt on first use,
   so no index step is needed.

### Restore rehearsal record

The rehearsal below was performed on 2026-11-08 against an ephemeral `mongod` (the same server
`nx test` uses), which is the scratch environment available outside production. It exercises the
real commands end to end — no mocks.

```
$ nx run backup:run -- backup --source mongodb://127.0.0.1:42315/book_space_prod --out /tmp/rehearsal-archive
Backup written to /tmp/rehearsal-archive.
  2026-11-10T22:06:08.000Z  book_space_prod
  users      1
  clients    1
  buildings  2
  bookings   1

$ nx run backup:run -- restore --target mongodb://127.0.0.1:42315/book_space_scratch --from /tmp/rehearsal-archive
Restore complete into book_space_scratch.
  2026-11-10T22:06:08.000Z  book_space_prod
  users      1
  clients    1
  buildings  2
  bookings   1

$ nx run backup:run -- verify-restore --source mongodb://127.0.0.1:42315/book_space_prod --target mongodb://127.0.0.1:42315/book_space_scratch
Restore verification passed for 4 collections.
```

The round trip is also pinned by `tools/backup/src/lib/archive.spec.ts`, which asserts that an
`ObjectId` and a `Date` survive the dump and restore as their original types.

## Retention

### Policy

**Archived bookings are retained for eleven months after the last day they occupy a slot, then
purged.** Active bookings are never purged, whatever their age. This is the answer to open
question 7 (revised, #198).

The anchor is the booking's **last slot day**, not `modifiedAt`. `modifiedAt` is stamped by every
write (approval, a slot change, archive — FR-016), so a booking archived years ago and re-saved
once would have its retention clock reset by an unrelated edit. The last slot day is immutable
once the booking is done and is the point the record stopped being operationally live.

Eleven months is a full annual reporting cycle plus a month of overlap: long enough to answer a
dispute or an audit across the whole period a report can cover, and no longer than the tenant
keeps any other record. The window is a default (`DEFAULT_RETENTION_MONTHS`), overridable per run
with `--retention-months`.

The monthly backup archives (12 months) therefore outlive the booking records they hold by about
a month. That is deliberate: the archive is the recovery copy, and keeping one more month of
backups than the data-retention window means a record purged today is still recoverable from last
month's archive for the overlap period.

### Running the purge

Run a dry run first; it reports what would be deleted and touches nothing:

```bash
nx run backup:run -- purge --target "$DB_URI" --dry-run
```

Then run it for real, exporting the removed documents so a purged booking can still be produced
if a question is asked about it:

```bash
nx run backup:run -- purge \
  --target "$DB_URI" \
  --export /var/backups/book-space/purged/$(date +%Y-%m-%d)
```

Run the purge on the same schedule as the backup — the daily job backs up and then purges, so a
purge is always preceded by a fresh archive.

The `skipped` counter is the one to watch. It counts candidates the database filter matched that
the pure predicate then refused; a non-zero value means the filter is wider than the rule, which
is a signal to look at it, not a data error.

## Disaster recovery

| Item                              | Target                                                     |
| --------------------------------- | ---------------------------------------------------------- |
| **RPO** (recovery point objective) | 24 hours — the daily backup cadence                        |
| **RTO** (recovery time objective)  | 4 hours — provision MongoDB, restore the latest archive, verify, restart the API |

The API is stateless (all state is in MongoDB, the session token is a JWT), so a recovery is
"restore the database and restart the containers". The four-hour RTO assumes the latest archive
is available and the host can be reprovisioned from the image; a restore itself takes minutes.

The purge is the one irreversible operation. If a purge has to be undone, restore the archive
written by `--export` (it is a normal archive of the removed bookings) or, failing that, the
daily backup taken before the purge.

## Cut-over: retiring the legacy system

After the migrated data is live, the legacy Firebase project and the Netlify deployment must be
taken out of service. Leaving them running means the migrated data has a **writable second copy**
and the API keys committed in the legacy repository (the leak T001 found) stay exploitable.

Do these in order:

1. **Final legacy export.** Run the migration tool's export against the legacy Firebase project
   one last time, after the new system has been live long enough that no further writes are
   expected on the old one (at least one full booking cycle).

   ```bash
   nx run migration:run -- --source <legacy-export-dir> --target "$DB_URI"
   ```

2. **Reconcile.** The migration's report is the gate: every record must be written and every
   reference must resolve (`SC-003`). A non-zero exit code means the cut-over stops here. Re-run
   the verification against the live database with `nx run backup:run -- verify-restore` if the
   counts are in question.

3. **Freeze the legacy app.** Take the Netlify deployment offline (or replace it with a static
   "this service has moved" page) so the old SPA can no longer read or write the Firebase data.

4. **Revoke the legacy credentials.** In the Firebase console, delete or disable every API key
   the legacy app used, and revoke the service account keys. The keys are in the legacy
   repository's git history and must be treated as public — rotating them is not enough if the
   project still exists.

5. **Disable the Firebase project.** Once the keys are revoked and the app is frozen, take the
   Firebase project out of service (disable billing, then delete the project after the retention
   period that any provider requires). This removes the writable second copy of the data.

6. **Record the cut-over.** Note the date, the final reconciliation counts and the archive
   location in the deployment log.

Until step 5 is complete, the legacy system is a live copy of the migrated data and the leaked
keys remain a risk — the cut-over is not finished at step 2.

## Observability and alerting

Issue #261: the logs were good and everything above them was missing — no metrics, no alerting, no
answer to "is it slow" that did not mean reading a log file. This section is the decision, the
numbers the API now exports, the alerts and what to do when one fires.

### The decision: metrics from the process, not a vendor agent

The issue offered Azure Application Insights or OpenTelemetry to an existing collector. Neither is
what shipped, and the reason is the state of the deployment rather than a preference:

- **Application Insights needs the resource to exist.** The Azure resources were torn down to stop
  spending (see the deployment section), so a metrics pipeline that only works once the cloud is
  back is a pipeline nobody can test today — and this repository does not ship what it cannot
  exercise.
- **A collector is a second service to run**, for a deployment with one replica and no collector.

So the API exports its own metrics in the **Prometheus text format**, in process, and the
structured log stream stays the record of *what* happened. The trade-offs are explicit:

| Choice | What it buys | What it costs |
| --- | --- | --- |
| In-process counters, rendered on demand | No dependency, no agent, no bill; works on a workstation and on the App Service | Counters reset on restart; the numbers are only as durable as a scraper makes them |
| Prometheus text format | Any scraper can read it, including Azure Monitor managed Prometheus | Not a vendor SDK, so no hosted traces or error grouping |
| The log record as the error channel | One implementation, redaction applied once | Errors are aggregated by status code and searched by correlation id, not grouped by stack |

Choosing this does not preclude Application Insights: it reads the same endpoint and the same JSON
log stream. The decision is about **not requiring** it, so the service is observable whether or not
the cloud is up.

The numbers are behind `GET /api/metrics`, administrator-only — the body names every route and the
traffic each gets, which is a map of the system for anyone probing it.

```bash
TOKEN=$(curl -s -X POST "https://<host>/api/auth/sign-in" \
  -H 'content-type: application/json' \
  -d '{"email":"admin@example.com","password":"<password>"}' | jq -r .token)
curl -s "https://<host>/api/metrics" -H "Authorization: Bearer $TOKEN"
```

A scraper needs a credential of its own when one is introduced. That is a new task, and the
endpoint does not have to change for it: the payload holds no personal data, only route patterns,
status codes and counts.

### What the API exports

| Metric | Type | Labels | Answers |
| --- | --- | --- | --- |
| `http_requests_total` | counter | `method`, `route`, `status` | Request rate, the `5xx` share, the `429` count, the sign-in failure rate |
| `http_request_duration_seconds` | histogram | `method`, `route` | p50/p95/p99 latency per route |
| `auth_sign_in_total` | counter | `outcome` (`succeeded`, `rejected`, `error`) | Whether sign-in is failing, and whether the failure is the database |
| `mail_send_total` | counter | `outcome` (`sent`, `failed`) | Provider rejections |
| `mail_send_duration_seconds` | histogram | — | Provider slowness, including a send that burns the 10 s timeout |
| `db_up` | gauge | — | Whether MongoDB is reachable right now |
| `db_ping_duration_seconds` | histogram | — | The round trip behind that answer |

Two details that matter when reading the exposition:

- **`route` is the matched route pattern, not the URL.** It includes the `/api` prefix
  (`/api/bookings/:id`) because that is the path Express matched, and a request that matched no
  route is labelled `unmatched`. Ids and query strings are never labels: a series per record is how
  a metrics endpoint becomes the outage, and `?search=` is exactly the caller-supplied string that
  would do it.
- **`db_up` is sampled by the readiness probe.** App Service polls `/api/health`, and every poll
  records the gauge and the ping's latency. Per-query database latency is not exported — that needs
  driver command monitoring or APM, and the question the alert asks is "is the database reachable
  and how slow", which a round trip answers.

The request counter is a **middleware**, not an interceptor, on purpose: Nest runs guards before
interceptors, so a `401`, `403` or `429` a guard produces would never be counted — and those are
exactly the statuses the alerts are built on.

### Alerts

These are written as queries rather than as a rules file because there is no Prometheus to load one
into, and a YAML nobody loads is worse than a query a human can run. When a collector exists, they
become `alerts.yml` verbatim.

| Alert | Query | For | Means |
| --- | --- | --- | --- |
| **5xx rate** | `sum(rate(http_requests_total{status=~"5.."}[5m])) / clamp_min(sum(rate(http_requests_total[5m])), 0.000001) > 0.01` **and** `sum(rate(http_requests_total{status=~"5.."}[5m])) > 0.017` | 5m | More than 1 % of requests are failing, and at least ~5 have failed. The second clause stops one `500` in a quiet hour paging anyone. |
| **429 spike on public writes** | `sum(rate(http_requests_total{method="POST",status="429"}[5m])) > 0.02` | 5m | ~6 refusals in five minutes. A script — or a whole office behind one NAT sharing the per-IP bucket (#250). |
| **Sign-in failure spike** | `sum(rate(auth_sign_in_total{outcome="rejected"}[5m])) > 0.03` **and** `sum(rate(auth_sign_in_total{outcome="rejected"}[15m])) / clamp_min(sum(rate(auth_sign_in_total[15m])), 0.000001) > 0.5` | 10m | ~10 rejections and more than half of all attempts failing. The ratio is what separates an attack from a busy morning with two typos. |
| **Health endpoint failing** | `min_over_time(db_up[5m]) == 0` | 5m | The database has been unreachable for five minutes. The platform's own health check answers first — a `503` takes the instance out of rotation — so this alert is for the case where nobody is looking at the platform. |
| **Mail provider failing** | `increase(mail_send_total{outcome="failed"}[15m]) > 0` | 15m | A notification the operator believes was sent was not. Each failure is also a `502` the caller saw. |

Two SLOs, defined now and measurable once a scraper stores the series (the counters reset on every
deploy, so a 30-day figure needs a scraper that persists):

- **Availability** — at least **99.5 %** of requests answered without a `5xx`, rolling 30 days:
  `1 - sum(rate(http_requests_total{status=~"5.."}[30d])) / sum(rate(http_requests_total[30d]))`.
- **Latency** — p95 of the booking list under **1 s**, half the specification's own 2 s target:
  `histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{route="/api/bookings"}[5m])) by (le))`.

### On-call

At this scale the first signal is usually a user, and that is fine — the alerts cover what a user
cannot report: a spike, a silent degradation, a provider failing at 3 a.m.

**Finding the request.** Every response carries `x-request-id`, and every log line produced while
handling it carries the same value as `correlationId`. A user reporting a failure can quote the
header; then:

```bash
az webapp log tail -n book-space-api -g "$RG" | grep '<the-id>'
```

**5xx rate.** Read the `route` label on the failing series first — it separates "one endpoint is
broken" from "everything is broken". Then find one correlation id from the log (`request.failed`
carries `status`, `path` and the error) and follow it. A `500` on a route that talks to MongoDB is
usually the database; check `db_up` and `db_ping_duration_seconds` before anything else. Nothing in
a `5xx` body names the cause on purpose, so the log is the only place it exists.

**429 spike.** Two readings, and the `route` label tells them apart. On `/api/bookings` and
`/api/notifications/message` from many client addresses it is a script — the limiter is doing its
job, and the question is whether the outbound quota is also being spent (watch
`mail_send_total`). From one address it is more likely a shared connection: an office behind one
NAT shares the per-IP bucket, which is #250's defect, and the fix is a decision about the key, not
a bigger limit.

**Sign-in failure spike.** If `outcome="rejected"` dominates, it is credential stuffing or a user
who forgot their password; the log's `auth.sign_in.rejected` carries a `reason`
(`unknown_email`, `bad_password`, `inactive_user`) and no address, deliberately. If
`outcome="error"` moves instead, the database or `bcrypt` is failing — that is an outage, not an
attack, and it is the same investigation as the 5xx alert.

**Health endpoint failing.** `db_up == 0` means the ping did not answer within two seconds. Check,
in order: the database's own status in the portal, the private endpoint's DNS resolution from the
app (`az webapp ssh` then `getent hosts <db-host>`), and the firewall or VNet integration. A paused
or scaled-to-zero database is the common cause; a rotated password is the second.

**Mail provider failing.** `notification.failed` carries the provider's own `response`. `401` is a
missing role assignment or a site with no managed identity; `403` is an unverified sending domain or
a `MAIL_FROM` outside it; a timeout is the provider. The booking is never touched by a failed
notification, so nothing is lost while it is fixed — but the applicant was not told, so it needs a
resend once the provider answers.

### Attaching a sink for errors or traces

`LoggingModule` provides a transport list (`LOG_TRANSPORTS`), and `StructuredLogger` hands the
**already redacted** record to every transport. An error tracker or a collector is a transport, not
a second logging implementation:

```ts
{provide: LOG_TRANSPORTS, useValue: [new ConsoleLogTransport(), new SentryTransport()]}
```

Redaction happens before the fan-out, so a sink cannot receive a field the console record does not
have. A transport that throws would take the request with it — wrap a network sink so a logging
failure is swallowed, the way `AuthService.restore()` swallows a failed `/auth/me`.

### What this does not cover

| Missing | Why it is not here | Next step |
| --- | --- | --- |
| Distributed tracing | One replica and no collector; a trace needs a collector to receive it | Point an OTel SDK at the same process and keep these metrics as the fallback |
| Per-query database latency | Needs driver command monitoring, which the test harness builds separately | `monitorCommands` on the connection, then a `mongo_command_duration_seconds` histogram |
| Error grouping with stacks | The log record is the error channel; grouping is a vendor feature | A transport (above) — the record already carries the correlation id and the message |
| Log retention | A platform setting, not an application one | Set the Log Analytics retention on the workspace; the app writes to stdout and forgets |

## Revoking a user's access (#254)

There are two levers, and they answer different questions.

**Deactivating the account** (`PUT /api/users/{_id}` with `{"active": false}`) is the one an operator
should reach for. `validateUser` re-checks `active` on every request, so a deactivated account is
refused on its next call — no waiting for a token to expire. The last active administrator cannot be
deactivated (`409`); promote another first.

**Signing the account out** (`POST /api/auth/sign-out`, which the UI does from the "Wyloguj" button)
moves the account's `tokenVersion` forward, so every token minted before it stops verifying. It is
the right lever for a suspected stolen device or a shared machine, and it is account-wide: every
session the user holds ends, not only the one that signed out. The user signs in again with the same
password.

Neither lever needs a database session: nothing stores tokens, so there is no table to clean up.

Two things worth knowing when diagnosing a "signed out for no reason" report:

- **A token minted before a sign-out is refused, not expired.** The response is `401` with the same
  generic message as any other rejection, and the log carries
  `auth.token.rejected` with `reason: 'revoked'` — distinct from `inactive_user`, which means the
  account was deactivated.
- **The cookie is `Secure` only when the request arrived over TLS.** Behind nginx that is decided by
  `X-Forwarded-Proto`; a proxy that drops the header produces a cookie the browser keeps sending over
  plain http, and `TRUST_PROXY` decides whether the API believes the header. If sign-in "works" and
  every later request is anonymous, check those two settings before the code.

## Credentials in git history (#255)

`apps/server/.env` was committed once — added in `6730155` ("Create services endpoints (#1)"),
removed in `5342e44` ("Add CI pipeline gating lint, tests and build (#60)"). Deleting it from `HEAD`
does not remediate it: every clone carries it. This is the audit, so the next reader does not have
to repeat the work or guess.

`git log --all -- apps/server/.env` returns exactly those two commits, and no other `.env` file has
ever been tracked. The file carried two keys and nothing else — no mail credential was ever in it:

| Key | What it was | Verdict | Status |
| --- | --- | --- | --- |
| `DB_URI` | `mongodb+srv://user:password@cluster.mongodb.net/book_space` | the MongoDB Atlas **documentation example**, character for character — not a credential | nothing to rotate |
| `JWT_SECRET` | a 33-character all-caps placeholder phrase, fingerprint `sha256:5cd4396c` | a typed phrase, not a generated key | retired 2026-12-19 |

Why each verdict holds:

- **`DB_URI` is the example, not a connection.** The user is `user`, the password is `password`, and
  the host is the generic `cluster.mongodb.net` that Atlas puts in its own documentation — a real
  cluster is `cluster0.<id>.mongodb.net`. `tools/scan-secrets.js` allowlists exactly this host and
  password for the same reason: it has to let the shape through in `.env.example` and in the specs.
  There is no server behind it to revoke.
- **`JWT_SECRET` is a phrase.** A generated secret is `openssl rand -hex 32` (64 hex characters, as
  `.env.example` requires) or base64 of 24+ random bytes; either contains digits and lower-case
  letters. This value is 28 upper-case letters and five underscores, in six words — typed, not
  generated. It is nonetheless **not** one of the placeholders the boot check already knew, so
  nothing proved it was never used, and a signing key that was ever used mints an administrator
  token for anyone holding it.

It is recorded as **retired**, not as rotated, because `JWT_SECRET` is not a registered credential:
it is a string the API and the token issuer share, so rotating it means choosing a different string
everywhere it is read, and there is nothing at a provider to revoke. Three facts make the retirement
complete rather than hopeful:

- no known environment used it. The Azure deployment is torn down, and a new deployment is given a
  fresh secret — `infra/cli/deploy.sh` generates one when `JWT_SECRET` is unset and preserves an
  existing one on a re-run, so a secret is per environment and never copied;
- the local file is gitignored (`.gitignore` lines 44–46) and absent from a fresh clone, and
  `.env.example` ships the key empty, so the API refuses to start until a real one is generated;
- `PLACEHOLDER_SECRETS` in `apps/server/src/app/config/env.validation.ts` now carries the retired
  value, so restoring the old file from history makes the API **fail to start** instead of booting
  with a published signing key. That is the mechanised half of this record.

If you know of an environment that used that value, rotate it there and add the date to the table.
That is the one fact the repository cannot establish on its own.

### If the repository is ever made public

The decision now is **not to rewrite history**, and the trigger to revisit it is the visibility
change rather than a date:

- the repository is private, so the exposure is limited to accounts that already have access, and
  the only value that was ever more than a placeholder is a signing key no known environment uses;
- a rewrite is not free. `git filter-repo` changes **every** commit hash, so every open pull request
  has to be rebased onto a new base, every clone has to be re-cloned, and
  `git rev-list --count HEAD` — which stamps the build number (`libs/version`) — moves, so the
  deployed version numbers restart from a different point.

**Before** the repository is made public, rewrite. Removing the file from every commit while leaving
the rest of the history intact:

```bash
git filter-repo --path apps/server/.env --invert-paths
```

Then force-push every branch, rebase or re-open the open pull requests, and re-clone. Not "later":
once the repository is public the history is copied within minutes, and a rewrite then removes
nothing from the copies.

### What stops a recurrence

Four checks, in the order a mistake would meet them: `.gitignore` keeps `.env` out of `git add`
(`.env`, `.env.*`, `!.env.example`); `.env.example` ships `JWT_SECRET` empty and the API refuses to
start on an empty value; `PLACEHOLDER_SECRETS` refuses the values this repository publishes **and**
the one this record retires; `tools/scan-secrets.js` fails CI on a credential-shaped string in a
tracked file, and `tools/scan-bundle.js` on one in the built bundle.

## Azure deployment

The production target is Azure (`specs/003-azure-deployment`). Two App Services — a public UI
and a private API — and an Azure DocumentDB (MongoDB-compatible vCore) cluster with no public
endpoint. The infrastructure is Bicep (`infra/bicep/`) and the release is
`.github/workflows/release.yml`.

### Database backup and point-in-time restore

The cluster is managed, so the platform takes its own backups; `tools/backup` is the
*portable* archive (it also serves a self-hosted MongoDB and is the artefact the retention
purge writes), and it stays in use for the pre-purge export and the restore rehearsal.

- **Point-in-time restore (PITR).** Azure DocumentDB retains continuous backups and restores to
  any point inside the retention window (7 days on the development tiers, 35 days on the
  production tiers). Restore is a **new cluster** at the chosen timestamp, not an in-place
  rollback, so the procedure is: restore to a new cluster, repoint `DB_URI`, verify with
  `nx run backup:run -- verify-restore`, then retire the old cluster once the new one is
  confirmed.
- **Tier and window.** The production parameter file (`infra/bicep/params/prod.bicepparam`)
  sets `databaseSkuTier = 'M30'` because M10/M20 are development tiers without the production
  PITR window. A deployment that relies on platform PITR must stay on M30+.
- **The portable archive is still the RPO of record for the pre-purge state.** A purge deletes
  documents the platform PITR window may not cover, so `tools/backup purge --export` runs
  before every purge (see [Retention](#retention)). PITR and the portable archive are
  complementary: PITR restores a cluster, the archive restores a selection.

### Release and rollback runbook

A release is dispatched by hand, from `main`:

```bash
gh workflow run release.yml --ref main
```

The workflow then builds both images → pushes to ACR tagged `:<sha>` and `:main` → deploys to the
staging slot → warms and smoke-tests through the frontend → swaps into production. A merge deploys
nothing; `ci.yml` is the merge gate. The full description is in the
[README](../README.md#releases).

Dispatch it **after** the post-merge CI run is green: a preflight job refuses a commit that is not
on `main`, has no CI run, is still being tested, or failed. That refusal costs nothing — no image
is built and Azure is not called — so a premature dispatch is a red run rather than a bad release.

**Rollback** (SC-006), fastest first:

1. **Swap back.** The previous revision is still in the staging slot after a swap. Re-run the
   swap to put it back:
   `az webapp deployment slot swap -g <rg> -n <app> --slot staging --target-slot production`.
2. **Re-deploy a previous SHA.** If the slot has since been overwritten, point it at a previous
   image and swap:
   `az webapp config container set -g <rg> -n <app> --slot staging --docker-custom-image-name <registry>/book-space-server:<sha>`.
3. **Restore the database.** Only if a release also corrupted data — restore via PITR (above)
   or the portable archive (`tools/backup restore`).

The smoke test failing before the swap means no rollback is needed: production was never
touched.

#### Verifying the images without Azure

`build-and-push` is the **only** place either Dockerfile is executed: `ci.yml` builds through Nx,
`ui-e2e` serves the bundle with the Angular dev server, and `docker compose` is not part of CI. So
an image regression — a missing production dependency, a `COPY` of a path that moved — is found for
the first time inside a release, where it reads like an Azure failure. Both images can be built and
booted locally instead, which is the fork in the road worth having before a dispatch.

The build context must carry full history: `version:build` stamps `git rev-list --count HEAD`, so a
shallow clone stamps a wrong build number rather than failing (AGENTS.md).

```bash
docker build --file apps/server/Dockerfile --tag book-space-server:local .
docker build --file apps/ui/Dockerfile --tag book-space-ui:local .

# The API needs a database and a signing key. Any local mongod on 27017 will do; the seed is what
# the smoke test below counts.
docker run --detach --name api-local --network host \
  -e DB_URI=mongodb://127.0.0.1:27017/book_space \
  -e JWT_SECRET="$(openssl rand -base64 48)" \
  -e PORT=3000 -e SEED_REFERENCE_DATA=true \
  book-space-server:local

docker run --detach --name ui-local --network host \
  -e API_UPSTREAM=http://127.0.0.1:3000 \
  book-space-ui:local
```

A pass is four answers, each of which rules out a different class of failure:

```bash
curl -s localhost:3000/api                       # {"message":"Hello API","version":"1.0.0+<count>"}
curl -s localhost:3000/api/buildings | jq length  # 12 — the reference seed, and the bundle boots
curl -sI localhost/ | grep -i content-security    # the nginx template was substituted
curl -s localhost/api/buildings | jq length       # 12 — through nginx: the release's own assertion
```

The first line is the full-history check as well: `<count>` is the commit count of the context, so
`1.0.0+0` means the generated file was never replaced and the build ran from a shallow clone. The
last line is the same request `Smoke-test production through the frontend proxy` makes, so a `200`
here proves the chain the release depends on — frontend, nginx proxy, API — without Azure.

Recorded on `3888976` (2026-12-19), the commit this procedure was written against: both images
built from a full clone, the API reported `1.0.0+142` and seeded twelve facilities, `GET /` served
`index.html` with the CSP and a `no-cache` shell, a deep link answered `200` (SPA fallback),
`assets/i18n/pl.json` came back gzipped and revalidatable, `Strict-Transport-Security` appeared only
when `X-Forwarded-Proto: https` was sent, and `GET /api/buildings` through nginx returned twelve.

The deploy job's three `az` invocations were checked against Azure CLI 2.94.1 in the same pass —
`webapp config set --linux-fx-version`, `webapp deployment slot swap --target-slot`, and
`acr login --name` each parse their arguments and stop at `az login`, which is what a renamed or
removed flag would *not* do. Run any of them with dummy ids to re-check after a CLI upgrade.

### Provision, park and tear down

The deployment is **one resource group**, so it can be torn down completely when it is not needed
and stood back up when it is. That is a supported state, not a broken one: the release is
dispatched by hand, so a parked deployment produces no red runs and no spend.

#### What the release needs

Eight **repository-level** variables. They are identifiers, not credentials (FR-005), so they live
in `vars` and are visible in the workflow log. Set them with `gh variable set`:

| Variable | Where it comes from |
| --- | --- |
| `AZURE_CLIENT_ID` | the `githubIdentity` output `githubIdentityClientId` — the identity's **clientId**, never its `principalId` or resource id |
| `AZURE_TENANT_ID` | the `tenantId` output |
| `AZURE_SUBSCRIPTION_ID` | `az account show --query id -o tsv` |
| `RESOURCE_GROUP` | the group you deployed into |
| `ACR_NAME` | the `acrName` output |
| `ACR_LOGIN_SERVER` | the `acrLoginServer` output |
| `API_APP_NAME` | the `apiAppName` output |
| `UI_APP_NAME` | the `uiAppName` output |

`CUSTOM_DOMAIN` is optional; without it the smoke test uses the UI app's default host name.

They must be **repository** variables, not environment variables. The preflight job runs without
an `environment:`, so an environment-scoped copy reads as unset there and refuses a deployment that
is in fact provisioned.

#### Provision

```bash
export DOCUMENTDB_ADMIN_LOGIN=bookspaceadmin
export DOCUMENTDB_ADMIN_PASSWORD='…'
export GITHUB_OWNER=<owner> GITHUB_REPO=<repo>

az deployment group create \
  --resource-group <rg> \
  --template-file infra/bicep/main.bicep \
  --parameters infra/bicep/params/prod.bicepparam

az deployment group show -g <rg> -n <deployment> --query properties.outputs -o json
```

Then set the eight variables from those outputs and dispatch the release.

**Use `prod.bicepparam`.** It pins `githubEnvironment = 'production'`, which is the subject the
release's `deploy` job presents. `dev.bicepparam` pins `environment:dev` (and
`infra/cli/deploy.sh` defaults `GITHUB_ENV=dev`), so a dev deployment lets `build-and-push` log in —
it presents `ref:refs/heads/main`, which both files create — and then fails the `deploy` job with
`AADSTS70021`. Pass `githubEnvironment=production` if you must deploy with the dev parameters.

Verify both credentials before dispatching:

```bash
az identity federated-credential list --identity-name <identity> -g <rg> -o table
# repo:<owner>/<repo>:ref:refs/heads/main      (build-and-push has no environment:)
# repo:<owner>/<repo>:environment:production   (deploy)
```

#### Set the app settings

The deployment carries no `DB_URI` and no `JWT_SECRET`, and the release workflow changes only the
image — it writes no settings, so neither the connection string (which holds the database
password) nor the signing key has to be stored as a GitHub secret. Set them once per deployment,
from the environment, before the first dispatch:

```bash
export RG=<rg> API_APP=<apiAppName output>
export DB_URI="$(az deployment group show -g "$RG" -n <deployment> \
  --query properties.outputs.databaseConnectionString.value -o tsv)"
export JWT_SECRET="$(openssl rand -base64 48)"   # this environment's own secret

for scope in '' '--slot staging'; do
  az webapp config appsettings set -g "$RG" -n "$API_APP" $scope \
    --settings "DB_URI=$DB_URI" "JWT_SECRET=$JWT_SECRET"
done
```

Both the app **and** its `staging` slot: `app-service.bicep` writes the slot's own `appsettings`
resource with the base settings only, so a slot left unset is an API that boots with no `DB_URI` —
and the swap then promotes it into production, with the smoke test as the only warning. Everything
else (`WEBSITES_PORT`, the registry URL, the DNS settings, `API_UPSTREAM`) comes from Bicep.

`infra/cli/deploy.sh` does all of this for you — the settings, both slots, the VNet integration and
the private DNS — and generates `JWT_SECRET` when none is set. Use it if you would rather not run
the `az` commands by hand.

#### Park it

```bash
az group delete --name <rg> --yes
```

That removes everything billable: both App Services and the plan, the DocumentDB cluster, the
registry, the private endpoints and DNS zones, and the managed identities (so the federated
credentials go with them). The GitHub variables can stay — they cost nothing, and a dispatch while
parked is refused by the preflight with "the deployment is not provisioned" before anything is
built or any Azure call is made.

**Deleting only the apps does not stop the bill.** An empty App Service plan costs the same as a
full one, and a DocumentDB cluster bills until the cluster itself is deleted. Delete the group.

#### Bring it back

Provision again (above). The identity is **new**, so `AZURE_CLIENT_ID` changes: re-read the
outputs and re-set the variables. A stale client id is the `AADSTS700016` in issue #260.

#### AADSTS codes the release can report

| Code | Meaning | Fix |
| --- | --- | --- |
| `AADSTS700016` | the client id is not an identity in that tenant — parked, deleted, or from another tenant | provision, then re-set `AZURE_CLIENT_ID` from the new outputs |
| `AADSTS70021` | the identity exists but has no federated credential for the subject the job presents | deploy with `prod.bicepparam`, or add the `environment:production` credential |

A failed login is followed by a step that prints the ids that were presented and the subject the
job needs, so neither code requires the portal. The client id is shown in short form there because
`azure/login` registers it as a secret and masks the full value in the log.

### Health check

`GET /api/health` is the readiness probe (#259). It answers `200 {"status":"ok","db":"up"}`
when a ping to MongoDB succeeds, and `503 {"status":"degraded","db":"down"}` when it does not —
a closed connection, a failed ping, or no answer within two seconds. It needs no credential,
because a probe has none.

Read it through the frontend, the same way as any other API call:

```bash
curl -s https://<custom-domain>/api/health
```

`{"status":"ok","db":"up"}` means the API is up **and** its database is reachable. A `503`
means the process is up but it cannot serve a request — the instance is not restarted by this,
which is the point: a restart cannot fix a database.

- **What App Service does with it.** `infra/bicep/modules/app-service.bicep` sets
  `healthCheckPath: '/api/health'` on the API's site and on its staging slot, so an instance
  that fails the path is taken out of rotation and a swap onto an unhealthy slot is refused.
  The frontend deliberately has no health path: it is static nginx, and a probe through it
  would mark the UI unhealthy whenever the API is, which restarting nginx cannot fix.
- **`GET /api` is not a health check.** It is the build banner: it returns the version and
  touches nothing, so it answers `200` with the database down. Use it to find out which image
  is deployed, and `/api/health` to find out whether it can serve.
- **On a `503`, check in this order:** the cluster is running; the API's VNet integration and
  the private DNS zone still resolve the database host name; the database's
  `publicNetworkAccess` is still `Disabled` **and** its private endpoint exists; the app's
  managed identity still has its data role. The reason is in the log, not the response: the
  probe answers with the two fields only, and logs `health.probe.failed` with the driver's
  message (or `ping did not complete within 2000 ms` when it timed out). The request itself
  appears as `request.completed` with status `503`, once per poll.

### Reaching the private API and database

Both the API and the database have `publicNetworkAccess: Disabled`, so neither is reachable
from a workstation. This is deliberate (SC-005) and it is also the first thing that confuses a
debugging session — a `curl` or `mongosh` from a laptop will time out even on a healthy
deployment. To reach them:

- **Through the frontend.** The supported path for any API call is the UI's nginx proxy:
  `https://<custom-domain>/api/…`. This is the same path the smoke test uses, and it is the
  only one an operator needs for a normal check.
- **From inside the VNet.** For direct access (a migration job, a manual `mongosh`), run from a
  resource joined to the VNet. The recommended shape is a **Container Apps Job** with VNet
  integration on the backend integration subnet (research R11); a jump box VM on the VNet works
  too. From there, the private DNS zones resolve the API and database host names to their
  private addresses, so the normal connection strings work unchanged.
- **Never open the firewall to debug.** Temporarily setting `publicNetworkAccess: Enabled` to
  "just check" is how the private posture erodes; use a VNet-joined job instead.

### Migration into the private cluster

The one-off Firebase → MongoDB migration (`tools/migration`, T043/#47) runs the same way:
from a VNet-joined job, with `--target "$DB_URI"` pointing at the private cluster. There is no
workstation run. Run `ensure-collections` first (see below) so the collections and indexes
exist before the migration writes, then run the migration and reconcile per SC-003.

### Ensuring the collections and indexes

`infra/scripts` (Nx project `ensure-collections`) idempotently creates the four collections and
every index `data-model.md` § 2 names, by binding the server's **real** schemas — so the
deployed indexes cannot drift from the ones the API assumes. Run it against a fresh cluster
before the seed or the migration:

```bash
nx run ensure-collections:run -- --target "$DB_URI"
nx run ensure-collections:run -- --target "$DB_URI" --dry-run   # inspect without writing
```

Running it twice changes nothing (it catches the `NamespaceExists` error and re-creates indexes
idempotently), so it is safe as part of a re-runnable deployment.

### Outbound e-mail: ACS Email and the tenant's sending domain

The API sends every notification through **Azure Communication Services Email**, as the tenant's
own domain (issue #197, `spec.md` §9 open question 6). It is the same tenant and the same
identity as the rest of the deployment, so sending needs no second cloud, no second bill and no
provider credential: the App Service's managed identity obtains the token, and the transport
(`notification/mail/acs-mail-transport.ts`) holds no secret.

The provider is selected by `MAIL_PROVIDER=acs` with `MAIL_ACS_ENDPOINT` and `MAIL_FROM`. An
unset mail configuration is not silent: the module installs a transport that fails every send,
so a notification answers `502` and logs `notification.failed` (FR-036). Nothing is ever
dropped quietly.

#### One-time setup

1. **An email communication service** with the sending domain attached. The domain is
   customer-managed, so the tenant keeps ownership of it:
   ```bash
   az communication email create -n bookspace-email -g "$RG" --location polandcentral \
     --data-location polandcentral
   az communication email domain create -n mail.example.com --email-service-name bookspace-email \
     -g "$RG" --location global --domain-management CustomerManaged
   ```
2. **The DNS records the service issues**, at the tenant's registrar. Read them with
   `az communication email domain show -n mail.example.com --email-service-name bookspace-email -g "$RG"`,
   then publish:
   - a **TXT** record for domain ownership (`Domain` verification),
   - an **SPF** TXT record that authorises ACS to send for the domain,
   - the two **DKIM** CNAME records,
   - a **DMARC** TXT record (`_dmarc`) — a `p=none` policy to start, tightened once reports look
     clean. SPF and DKIM are what receivers check; DMARC is what tells them what to do when both
     fail, so a domain without it is the one that lands in spam.
3. **Verify**, then connect the domain to the communication resource:
   ```bash
   az communication email domain initiate-verification -n mail.example.com \
     --email-service-name bookspace-email -g "$RG" --verification-type SPF
   az communication email domain initiate-verification -n mail.example.com \
     --email-service-name bookspace-email -g "$RG" --verification-type DKIM
   az communication email domain initiate-verification -n mail.example.com \
     --email-service-name bookspace-email -g "$RG" --verification-type Domain
   ```
   ACS refuses to send from an unverified domain, so this step is the gate rather than a
   formality.
4. **Grant the API's managed identity the right to send.** The app already has a system-assigned
   identity for the ACR pull; the same one sends mail. Assign it *Communication and Email Service
   Owner* on the communication resource:
   ```bash
   az role assignment create --assignee "$API_PRINCIPAL_ID" \
     --role "Communication and Email Service Owner" \
     --scope "$(az communication show -n "$ACS_NAME" -g "$RG" --query id -o tsv)"
   ```
5. **Set the app settings** (an operator step, not a rebuild — the release changes only the image;
   see "Set the app settings" above):
   `MAIL_PROVIDER=acs`, `MAIL_ACS_ENDPOINT=https://<resource>.<region>.communication.azure.com`,
   `MAIL_FROM=rezerwacje@mail.example.com`. `MAIL_FROM` must be on the verified domain — a
   sender on any other domain is refused by ACS, not by us.

No mail credential is stored in the repository, in a parameter file or in the app settings. That
is the point of using the identity: there is nothing to rotate and nothing to leak, and
`tools/scan-bundle.js` therefore finds no provider token in the client bundle (SC-007).

#### Verifying a deployment

Send through the real path rather than a synthetic request — sign in as an administrator and use
*Powiadom wnioskodawcę* on a booking, or post to `POST /api/notifications/booking`. Then:

- **`202` and `notification.sent` in the log** — accepted by ACS. ACS answers `202 Accepted` with
  an operation id, so this means *queued*, not *delivered*; delivery status lives in Azure
  Monitor's email logs.
- **`502` with `notification.failed`** — the send failed and the real cause is in the log's
  `response` field. `ACS Email answered 401` is a missing role assignment or a site with no
  identity; `403` is an unverified domain or a `MAIL_FROM` outside it; `ACS Email needs a managed
  identity` is a site whose identity was never enabled.

A manual check outside the app, for a token you can inspect: take one with
`az account get-access-token --resource https://communication.azure.com --query accessToken -o tsv`
and post the body `acs-mail-transport.ts` builds to
`$MAIL_ACS_ENDPOINT/emails:send?api-version=2025-09-01` with it as a bearer token. A `202` there
and a `401` from the app means the app's identity, not the domain, is what needs attention.

#### Local development

There is no managed identity on a workstation, so a local run either uses `MAIL_PROVIDER=http`
against a relay (or a throwaway SMTP-to-HTTP bridge) or sets `MAIL_ACS_TOKEN` to a short-lived
token from `az account get-access-token`. Neither belongs in a deployment.
