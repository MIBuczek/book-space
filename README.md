# Book Space

<img src="docs/hero.png" alt="Book Space: the administrator's bookings list, an employee's restricted view and the public calendar on a phone" width="100%">

Booking software for municipal sports facilities. Residents see a live calendar of accepted
bookings and send a request in under a minute; staff approve it with automatic conflict detection, so
no court is ever promised twice; the office keeps the client and facility registers and produces the
monthly report a municipality files.

Underneath it is one Nx monorepo: an Angular 22 UI, a NestJS 11 API and MongoDB. Every rule lives in
the API — who may approve, which slots clash, which sizes a facility rents, what a report totals —
and the UI renders what the API answers. Nothing but a capability flag separates the visitor's
calendar, the employee's two-tab workspace and the administrator's six.

## What it does

**Anyone, without an account**

- Browses a week, day, list or month calendar of accepted bookings, filtered by city and facility,
  and opens a booking's public details
- Submits a booking request — facility, size, day, one or more slots, RODO consent — and receives
  a link that cancels it again
- Never sees the booking party's name, e-mail or phone: the API redacts them for anonymous callers

**Staff — employee, office, administrator**

- Works the bookings list: city, facility, academic year, search, a conflict counter, slot details
- Approves, unapproves, archives, resolves a slot, deletes ("rejects") a request — and cannot
  approve one that overlaps an accepted booking without an explicit administrator override
- Notifies the applicant of the decision, and messages a facility's employee

**Office and administrator**

- The client register — paged, searchable, deactivated rather than destroyed
- The facility register — contact details, rentable sizes, lighting, toilets, employees
- The summary — a per-client, per-month report rendered for print, plus the CSV export

**Administrator only**

- The user register, with the last active administrator protected from deactivation
- Everything above, plus the approve, archive and "every record" reads

## What it looks like

The banner is one build seen three ways: the administrator's bookings list with the approve,
notify, archive, edit and reject actions on every row; the same list as an *employee*, who gets two
tabs instead of six and no approve action; and the public calendar on a phone, where only accepted
bookings appear and the booking party's name, e-mail and phone are redacted by the API.

The rest of the surface — the public calendar, the same calendar on a phone, and the request form
a resident fills in:

| Calendar | Phone | Request form |
| --- | --- | --- |
| <img src="docs/screenshots/01-public-calendar.png" alt="The public calendar: a week of accepted bookings, anonymous"> | <img src="docs/screenshots/02-public-calendar-mobile.png" alt="Public calendar on a phone, list view"> | <img src="docs/screenshots/03-booking-request.png" alt="Booking request form, filled in"> |

The staff area — a bookings list with the approval, notification, archive, edit and reject actions
per row, and the client register:

| Bookings | Clients |
| --- | --- |
| <img src="docs/screenshots/05-admin-bookings.png" alt="Bookings list as an administrator"> | <img src="docs/screenshots/06-admin-clients.png" alt="Client register"> |

The facility register, and the user register with the role, city and status of every account:

| Facilities | Users |
| --- | --- |
| <img src="docs/screenshots/07-admin-facilities.png" alt="Facility register: one facility's details, its staff and the employee message form"> | <img src="docs/screenshots/08-admin-users.png" alt="User register"> |

The same calendar signed in, with the booking details modal and the staff-only fields, and the same
bookings list as an *employee* — two tabs instead of six, and no approve action:

| Signed in: details | Employee's restricted view |
| --- | --- |
| <img src="docs/screenshots/09-staff-calendar-modal.png" alt="Booking details modal with client contact details"> | <img src="docs/screenshots/10-employee-tabs.png" alt="The bookings tab as an employee: two tabs, edit and reject only"> |

The interface is Polish by default and English is a runtime language option — one build serves
both, so the screenshots are Polish throughout. The screenshots come from a live instance with seeded data; see
[`docs/screenshots/README.md`](docs/screenshots/README.md) for what each one shows and how they are
produced.

## Architecture

| Layer    | Stack                                                               |
| -------- | ------------------------------------------------------------------- |
| UI       | Angular 22, standalone components, zoneless change detection        |
| API      | NestJS 11 on Express 5, Mongoose 9, JWT authentication              |
| Database | MongoDB (Atlas or self-hosted), database name `book_space`          |
| Build    | Nx 23 monorepo, TypeScript 6, Jest 30, Cypress 16, ESLint 10 (flat) |

The API owns every business rule: authorisation, booking conflicts, facility sizes, report
totals. The UI renders what the API answers. Shared payload types live in `libs/models` so
the two applications cannot disagree about a request or response shape.

```
Browser ──▶ UI (Angular)  ──/api──▶ API (NestJS) ──▶ MongoDB
```

In development the Angular dev server proxies `/api` to `http://localhost:3000`. In
production nginx serves the built assets and proxies `/api` to the API container (see
[Deployment](#deployment)).

## What is worth a closer look

- **Every rule is enforced by the API.** Conflicts, allowed facility sizes, the approval rules and
  the report totals are computed server-side and proved by integration tests against a real
  MongoDB — the UI decides nothing, and a rule that exists only in a component does not exist.
- **One capability object drives the navigation.** The API resolves what each role may do and
  returns it on sign-in and on `/auth/me`; the client renders its tabs from that, so a server-side
  rule reaches the menu without being re-derived in a component. The screenshot of an employee
  above is that mechanism, not a separate build.
- **Booking conflicts are pure functions, pinned against the legacy algorithm.** The overlap rule
  and the cyclical-slot expansion live in shared libraries used by both the API and the booking
  form, and a spec compares them with an independent transcription of the legacy code over
  generated cases — including the month-boundary case the legacy rule got wrong.
- **Authorisation is tested per role, not per decorator.** An unauthenticated write is `401`, the
  wrong role is `403`, and every administrator-only route is asserted against the office role as
  well as the employee, because "the decorator is attached" is a weaker claim than "the route
  answers the right status for each role".
- **Two tests guard the translations.** A JSON catalogue is runtime data, so nothing fails at
  compile time when a key is missing: one spec asserts both languages carry exactly the same keys
  and placeholders, another fails the build on a user-facing literal in a template.
- **Accessibility is behaviour, not labels.** Dialogs are the native `<dialog>` element, so focus
  trapping, `Esc` and the inert background come from the browser; navigation marks the current page
  with `aria-current`; a field's error is tied to its control with `aria-describedby`.
- **Abuse protection on the two public writes.** A fixed-window rate limit, a honeypot field and an
  outbound quota per recipient — no CAPTCHA, and every value is a setting with a documented
  default. Sessions are an `httpOnly` cookie with a CSRF echo, so a script cannot read the token.
- **Coverage is a ratchet.** 100 % per file on the UI, 80 % on the domain modules, and a per-file
  glob threshold that fails if one file slips — the thresholds are re-derived whenever a group is
  added, because Jest silently stops counting the files a group claims.

The decision record for all of this is [`AGENTS.md`](AGENTS.md) — written for the next engineer
(or agent) who has to change the code, one line per trap that cost a debugging session. The
specification the work was built from is [`specs/`](specs/): a constitution, a task list, the
OpenAPI contract and the authorisation matrix.

## Prerequisites

- **Node.js 24** — pinned by `.nvmrc` and enforced by `engines` (`>=24.0.0 <25.0.0`).
  Run `nvm use` to pick up the right runtime.
- **Yarn 1.x** — the workspace uses Yarn 1 workspaces and a `yarn.lock`. The project pins
  `yarn@1.22.22` in `package.json` (`packageManager`).
- **MongoDB** — a local `mongod`, a container, or an Atlas cluster. The database is named
  `book_space`.
- **Docker and Docker Compose** — optional, for the containerised workflow.

If `yarn` is not installed, `corepack enable` may fail in a sandbox that cannot write
symlinks into `/usr/local/bin`. Install it into a user-local prefix instead:

```bash
npm i -g yarn@1.22.22 --prefix "$HOME/.local"
export PATH="$HOME/.local/bin:$PATH"
```

## Configuration

The API reads its configuration from the environment. Locally, copy the template and fill in
real values — **never commit `apps/server/.env`** (it is gitignored; what was committed once and
what happened to it is recorded in `docs/operations.md`, "Credentials in git history (#255)"):

```bash
cp apps/server/.env.example apps/server/.env
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" >> apps/server/.env
```

The template ships no `JWT_SECRET` on purpose. A placeholder long enough to pass validation is a
signing key anyone who reads this repository could use to mint an administrator token, so the API
refuses to start on an empty value or on any value the documentation carries. The `printf` appends
a real one; the file is read in order and the last `JWT_SECRET` wins.

**One secret per environment, never copied.** `JWT_SECRET` is the only thing that makes a session
token unforgeable, so a value shared between a local run and a deployment makes that deployment's
tokens forgeable by anyone holding the local one — including anyone who has ever cloned this
repository. Generate a fresh one for every environment (`openssl rand -hex 32`, or
`openssl rand -base64 48`) and never copy one from a `.env`, a compose file or another deployment.
`infra/cli/deploy.sh` follows the same rule: it generates a secret when none is set and preserves
the existing one on a re-run, so re-provisioning does not sign every user out.

| Key                            | Required | Purpose                                                                                                                                                                  |
| ------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DB_URI`                       | yes      | MongoDB connection string. Must start with `mongodb://` or `mongodb+srv://`. Use `mongodb://localhost:27017/book_space` for a local database.                            |
| `JWT_SECRET`                   | yes      | Signing key for the session token. **At least 32 characters.** Generate one with `openssl rand -base64 48`.                                                              |
| `PORT`                         | no       | Port the API listens on. Defaults to `3000`. The API always serves under the `/api` prefix.                                                                              |
| `SEED_REFERENCE_DATA`          | no       | Set to the exact string `true` to upsert the twelve reference facilities on start-up. Off by default: the seed is authoritative and overwrites an administrator's edits. |
| `MAIL_PROVIDER`                | no       | `acs` for Azure Communication Services Email (the production provider, issue #197) or `http` for a generic relay. Unset infers the provider from whichever endpoint is set. |
| `MAIL_ACS_ENDPOINT`            | no       | The ACS communication resource, `https://<resource>.<region>.communication.azure.com`. Required once `MAIL_PROVIDER=acs`. Authenticates with the App Service managed identity, so no provider secret is stored. |
| `MAIL_ACS_TOKEN`               | no       | A bearer token for ACS, for a local run against the real resource with no managed identity. Never set in a deployment.                                                   |
| `MAIL_ENDPOINT`                | no       | HTTP relay endpoint the outbound-mail provider is POSTed to (`{from, to, subject, text}`). With neither endpoint set, sending is disabled: a notification then fails visibly (`502`) rather than silently. |
| `MAIL_API_KEY`                 | no       | Bearer token sent to `MAIL_ENDPOINT`.                                                                                                                                    |
| `MAIL_FROM`                    | no       | Sender address on outbound mail. With ACS this must be on the tenant's verified sending domain.                                                                          |
| `TENANT_STAFF_EMAIL`           | no       | The tenant inbox that staff notifications and contact-form messages are delivered to (FR-033, FR-034). Unset makes those sends fail visibly (`502`).                     |
| `TENANT_NAME`                  | no       | The tenant name that brands outbound e-mail and the footer. Unset falls back to `Book Space`.                                                                            |
| `TENANT_CONTACT_EMAIL`         | no       | The tenant's public contact address, served on `GET /api/tenant` and rendered by the footer and contact page. Unset hides the element.                                   |
| `TENANT_WEBSITE_URL`           | no       | The tenant's public website URL (same read, same hiding rule).                                                                                                           |
| `TENANT_PRIVACY_URL`           | no       | The tenant's privacy-policy URL (same read, same hiding rule).                                                                                                           |
| `PUBLIC_APP_URL`               | no       | The public origin of the UI, used to build the self-cancellation link mailed to an applicant (issue #194). Unset skips that e-mail; the token is still returned in the create response and the confirmation page still works. |
| `PUBLIC_RATE_LIMIT`            | no       | Requests allowed per window from one client address and per submitted e-mail on the public write routes (FR-048). Defaults to `12`; `0` disables the check.              |
| `PUBLIC_RATE_LIMIT_WINDOW_MS`  | no       | The rate-limit window in milliseconds. Defaults to `600000` (10 minutes).                                                                                                |
| `NOTIFICATION_QUOTA`           | no       | Outbound messages allowed per recipient address per window (FR-050). Defaults to `20`; `0` disables the check.                                                           |
| `NOTIFICATION_QUOTA_WINDOW_MS` | no       | The outbound-quota window in milliseconds. Defaults to `3600000` (1 hour).                                                                                               |
| `TRUST_PROXY`                  | no       | Which peers may report the client address, and therefore what the rate limit counts against. Unset trusts `loopback,linklocal,uniquelocal` — correct for both shipped topologies. A hop count (`1`) or `false` also work; `true` is refused at boot because it lets a caller choose its own key (issue #250). |
| `CORS_ORIGINS`                 | no       | Comma-separated origins allowed to call the API from a browser, scheme included (issue #252). Unset by default and correct for both shipped topologies, because the UI proxies `/api` and every request is same-origin. `*` is refused at boot. |
| `SIGN_IN_RATE_LIMIT`           | no       | Sign-in attempts allowed per window, per client address and per submitted e-mail (issue #251). Defaults to `10`; `0` disables the check. A successful sign-in clears the caller's counters. |
| `SIGN_IN_RATE_LIMIT_WINDOW_MS` | no       | The sign-in window in milliseconds. Defaults to `900000` (15 minutes).                                                                                                    |

The server validates the environment at boot and refuses to start with a message naming what
is wrong, rather than failing later inside `JwtModule` or `MongooseModule`. `DB_URI` and
`JWT_SECRET` are the only variables that stop the server from booting; the rest degrade a
specific feature rather than the whole application.

`TRUST_PROXY` is the one setting whose default is a *decision* rather than a convenience. The
public rate limit counts per client address, and the client address is only the caller's when
Express is told which peers are proxies: the API sits behind this stack's nginx (and, on App
Service, behind that platform's front end too). Left unset it trusts the private ranges, so
Express skips those hops and keys on the first public address — the client. Without it the guard
counts the nginx address, which means one bucket for every visitor: twelve booking requests per
ten minutes for the whole site, and twelve junk requests to lock the public form for everyone.

Cross-origin callers are opt-in (`CORS_ORIGINS`) and credentialed CORS is off. The API used to
answer `Access-Control-Allow-Origin: *`, which let any site read its responses from a visitor's
browser; the shipped topologies proxy `/api` through the UI, so no cross-origin caller is needed
and the default is "same origin only". Both the API and the UI send a response policy: the API
sets `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and
`Cross-Origin-Resource-Policy: same-origin`; nginx adds a CSP (`script-src 'self'`, so `index.html`
must not gain an inline script), `Referrer-Policy`, `X-Frame-Options` and HSTS — the last only when
the request arrived over TLS, so a developer's `http://localhost:4200` is not pinned to https.

The production dependency tree is audited on every pull request
(`yarn audit --groups dependencies --level high`, the `Dependency audit` job). It is clean as of
#253: `yarn audit` on the whole tree reports several hundred findings, almost all of them in build
tooling that never ships, so the gate reads only what the server image installs with
`--production`. `yarn audit:prod` runs the same check locally; Dependabot opens grouped weekly PRs
for the rest.

Sign-in has its own budget (`SIGN_IN_RATE_LIMIT`), separate from the public write one, because
the two are different problems: a form filled in by hand and a password being guessed. Ten
attempts in fifteen minutes is more than a person mistyping a password needs and far less than a
password spray needs to be useful. A `429` carries `retryAfterSeconds`; a **successful** sign-in
clears the caller's counters, so the limit punishes guessing rather than a typo. New passwords
must be at least 12 characters (`UserDto`); the sign-in form still accepts 6, so an account
created under the old rule can sign in and change its password instead of being locked out.

`SEED_REFERENCE_DATA` must be exactly `true`. Any other value (including `false`) leaves the
seed off — a boolean field would be coerced with `Boolean(value)` where `Boolean('false')` is
`true`, so the flag is compared as a string.

### Tenant settings and branding

The product ships unbranded: no tenant's name, address or URL is compiled into the bundle. A
deployment supplies its own identity through the `TENANT_*` variables, which `GET /api/tenant`
serves to the UI (the footer and the contact page read it). The name falls back to `Book Space`;
the contact e-mail and the two URLs have no default, and the UI **hides** the element rather than
rendering an empty link, so a partial configuration looks deliberate rather than broken. The
staff inbox (`TENANT_STAFF_EMAIL`) is deliberately *not* published — it is an operational address
and stays server-side.

### Languages

The UI ships **Polish (default) and English**, and the choice persists in `localStorage` — there
is no language path segment, so links stay stable and the SPA is one bundle. The strings live in
`apps/ui/src/assets/i18n/pl.json` and `en.json`, loaded at runtime, so **adding a language is two
edits and no code change**:

1. Add an entry to `LANGUAGES` in `libs/i18n/src/lib/languages.ts` — `{code, label, default}`,
   where `code` is the IETF tag used as the file name and the `lang` attribute and `label` is the
   language's own name (the endonym).
2. Add `apps/ui/src/assets/i18n/<code>.json` with every key the default language declares. The
   completeness spec (`libs/i18n/src/lib/translations.spec.ts`) fails CI until the file is
   complete, so a partial translation cannot ship.

The language switch renders the list, so it picks up the new language with no change to the
component. The server-side artefacts that carry Polish — the CSV export, the printable report and
the notification e-mails — stay Polish on purpose (they are read outside the browser, in a
spreadsheet or an inbox); only the e-mail signature becomes the configured tenant name.

## Run locally

Node 24 first — the workspace refuses to install under anything else, and `yarn` will tell you
so with `The engine "node" is incompatible with this module`:

```bash
nvm use
yarn install --frozen-lockfile
```

Next, a MongoDB reachable on this machine. Any of these works, and Docker is not required.
With Docker:

```bash
docker run -d --name book-space-mongo -p 27017:27017 mongo:7
```

On macOS without Docker:

```bash
brew install mongodb/brew/mongodb-community@7.0
brew link mongodb/brew/mongodb-community@7.0
```

The `link` step is what creates `$(brew --prefix)/opt/mongodb-community@7.0`, the version-less
path to the keg. Without it the binary exists only under
`Cellar/mongodb-community@7.0/<version>/`, so a command built from `$(brew --prefix …)` names a
file that is not there. It is a one-time step and safe to repeat.

Then run it. As a background service:

```bash
brew services start mongodb-community@7.0
```

Or in the foreground, which involves no launchd and is the dependable option when the service
refuses to start:

```bash
"$(brew --prefix mongodb-community@7.0)/bin/mongod" --dbpath "$(brew --prefix)/var/mongodb"
```

Both listen on `localhost:27017` and keep data in `$(brew --prefix)/var/mongodb`. The foreground
form logs to the terminal and stops with Ctrl-C, which also makes "is it running" obvious.

If the foreground command answers `no such file or directory`, `brew --prefix` is not a check:
the man page says it prints the location where the formula *is or would be* installed, so it
returns a path whether or not one exists. Run the `link` step, or address the keg directly — its
version is part of the path, so read it first:

```bash
ls "$(brew --prefix)/Cellar/mongodb-community@7.0"
"$(brew --prefix)/Cellar/mongodb-community@7.0/7.0.50/bin/mongod" --dbpath "$(brew --prefix)/var/mongodb"
```

The fully qualified name in the install line is not decoration: since Homebrew 6 a third-party
tap has to be trusted before Homebrew will load its formula, and installing by `user/tap/formula`
trusts that one formula rather than the whole tap. Trusting the tap instead works too, and is
what you want if you will use its other formulae:

```bash
brew tap mongodb/brew
brew trust mongodb/brew
brew install mongodb-community@7.0
```

Two messages from that sequence are not failures. `Warning: … is already installed, it's just
not linked` means the keg is on disk and `brew link` (above) is the missing step. And
`brew services start` failing with `Bootstrap failed: 5: Input/output error` is
launchd refusing the job, not MongoDB: restart the service
(`brew services stop mongodb-community@7.0` then `brew services start mongodb-community@7.0`),
or skip launchd with the foreground command above. Neither is a reason for `sudo`; a root-owned
data directory in the Homebrew prefix causes worse problems than the one it appears to fix.

`docker compose up mongo` is *not* the way: the compose file deliberately does not publish
27017, because the API container is its only caller there. A local `mongod` has to be reachable
on `localhost:27017`.

Nothing has to be installed at all: an Atlas cluster (or any MongoDB reachable over the network)
works, in which case put its `mongodb+srv://` URI in `DB_URI` and pass the same URI to
`demo-data` — the two have to agree, or the API reads a different database than the seed wrote.

Then the API's configuration and some data:

```bash
cp apps/server/.env.example apps/server/.env
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" >> apps/server/.env
npx nx run demo-data:run -- --target "mongodb://localhost:27017/book_space"
yarn start:all
```

`yarn start:all` puts the UI on http://localhost:4200 and the API on
http://localhost:3000/api. Use `yarn start:ui` or `yarn start:server` for one of them.

The `.env` template provides a localhost `DB_URI` and every optional setting, but no secret.
Without one the API refuses to start with `Invalid environment configuration: JWT_SECRET should
not be empty …` — the check runs before the server listens, so that message is the whole symptom
and there is no half-started server behind it. `apps/server/.env` is gitignored and
`apps/server/.env.example` is the template; `JWT_SECRET` must be at least 32 characters
(`openssl rand -hex 32`) and must not be a value from this repository, because the boot check
rejects those by name: a published key signs a token exactly as well as a secret one.

The UI dev server proxies `/api` to `http://localhost:3000` (see `apps/ui/proxy.conf.json`), so
the browser talks to a single origin.

### The UI logs `http proxy error: /api/… ECONNREFUSED`

That line comes from the UI's dev server, not from the UI. It forwards `/api` to
`http://localhost:3000` (`apps/ui/proxy.conf.json`) and nothing accepted the connection, so that
call answers `502`. The page still renders — the tenant details are decoration, so an absent
answer hides those elements rather than blanking the shell — which is why the stack trace is
the only visible symptom and it points at the part that is working.

Three causes, in the order they happen:

- only the UI is running (`yarn start:ui`), so there is no API to forward to;
- the API failed to boot — its reason is in *its* terminal, which is either the `.env` check
  above or MongoDB not running;
- the API is on another port, which the hardcoded proxy target does not follow; change the
  target in `apps/ui/proxy.conf.json` to match (`PORT=3001 yarn start:server` needs
  `http://localhost:3001` there).

`yarn start:all` starts both, so this line with that command means the API crashed — read its
output. To tell an API that is down from a UI that is broken:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/buildings
```

`000` means nothing is listening on 3000. `200` means the API is fine and the proxy
configuration is what to look at.

### Seed the reference data

Facilities and cities are data, not constants (research.md R6). The twelve facilities from
`spec.md` section 4 are seeded by `ReferenceDataService`, which upserts each on its
`{city, property}` key. The seed is authoritative, so it only runs when asked:

```bash
SEED_REFERENCE_DATA=true yarn start:server
```

Running it twice is safe: it matches on the key, so a second run leaves twelve documents
rather than adding twelve more, and it completes a partially seeded database rather than
skipping it.

### Seed a demo dataset

The reference seed gives you the facilities and nothing else, so a fresh local database opens
on an empty calendar, an empty bookings table and an empty clients list. The `demo-data` tool
writes a dataset to work against — accounts for every role, clients, and bookings across the
current academic year:

```bash
npx nx run demo-data:run -- --target "mongodb://localhost:27017/book_space"
```

Add `--dry-run` to print what it would write without writing, or `--reset` to replace what a
previous run wrote. Neither takes a value:

```bash
npx nx run demo-data:run -- --target "mongodb://localhost:27017/book_space" --dry-run
npx nx run demo-data:run -- --target "mongodb://localhost:27017/book_space" --reset
```

If nothing is listening on the target it says so rather than printing the driver's message:
`Cannot reach MongoDB at … — is a mongod running there?` (credentials in the URI are redacted,
and the check gives up after five seconds rather than the driver's thirty).

What you get, and what each screen then shows:

| Collection | Contents | Screen |
| --- | --- | --- |
| users | 4 accounts — administrator, office, employee (assigned to a facility) and a deactivated one | Users tab, the sign-in refusal, the capability-driven navigation |
| clients | 6 — four companies with NIPs, one individual, one deactivated | Clients tab (search, status column, the `409` on delete) |
| buildings | the twelve reference facilities | Facilities tab, the booking form's facility list |
| bookings | 22 — 6 archived past bookings, 4 in the current week, 8 awaiting a decision, 4 accepted in the future | Calendar, Bookings table, approve/archive, conflicts counter, Summary, CSV export |

Sign in with `demo.admin@example.com` / `demo1234` for the full navigation, `demo.office@example.com`
for the office role, or `demo.employee@example.com` for the employee one. The deactivated
account is `demo.inactive@example.com` and is refused at sign-in.

The tool is idempotent: the documents carry deterministic ids, so a second run replaces the
same records instead of adding a second set, and `--reset` removes exactly the documents it
wrote. It never resets a password you changed, because the accounts are created only when the
e-mail is absent — the password has to go through the users schema's `pre('save')` hook, and an
upsert would bypass it.

`--target` is required and has no `DB_URI` fallback: the tool writes documents, so it has to be
told which database. It is a `tools/` project and ships in no image, so demo records cannot
reach a deployment because an environment variable was set.

### Create the first administrator

A fresh database has no account, and there is no public registration, so nothing can sign in
until one administrator exists. Create it with the `bootstrap-admin` tool, which writes the
account directly to MongoDB and hashes the password through the users schema's `pre('save')`
hook — the same path the API uses, so the stored value is a `bcrypt` hash:

```bash
BOOTSTRAP_ADMIN_PASSWORD='<at least 6 characters>' \
  npx nx run bootstrap-admin:run -- \
    --target "$DB_URI" \
    --email admin@example.com \
    --first-name Ada --last-name Admin
```

`--target` is the MongoDB URI (the same value as `DB_URI`), `--email` is required, and the
password comes from `BOOTSTRAP_ADMIN_PASSWORD` so it stays out of the shell history and the
process listing; `--password` is accepted for a one-off local run but is not the documented
path. `--first-name` and `--last-name` default to `Administrator` / `Administrator`. The tool exits `0`
when an administrator now exists — including when one already did, which it reports as a
refusal so a re-run in a deployment script does not fail the pipeline — and `1` on any other
outcome. Sign in at `/sign-in` with the address and password you supplied.

After that, create further staff accounts from the administrator's Users tab (FR-045); the
bootstrap is only for the first one, because an empty database has no administrator to create
one (FR-046, §8).

## Run with Docker

`docker compose up --build` builds both images and starts MongoDB, the API and the UI:

```bash
docker compose up --build      # UI on http://localhost:4200, API on http://localhost:3000
```

| Service  | Image          | Port          | Notes                                                                |
| -------- | -------------- | ------------- | -------------------------------------------------------------------- |
| `ui`     | `nginx:alpine` | `4200` → `80` | Serves the built Angular assets and proxies `/api` to `server:3000`. |
| `server` | `node:24-slim` | `3000`        | Runs the compiled API bundle with production dependencies only.      |
| `mongo`  | `mongo:7`      | internal only | Data is kept in the `mongo-data` volume; the port is not published.  |

Override the defaults through the environment, for example:

```bash
JWT_SECRET="$(openssl rand -base64 48)" SEED_REFERENCE_DATA=true docker compose up --build
```

Both Dockerfiles are multi-stage: a `node:24` builder installs the workspace and runs the
production Nx build, and the runtime stage copies only the build output (the API also copies
its production `node_modules`). The API image runs as the non-root `node` user.

A note for CI and sandboxes: the Nx build stamps `git rev-list --count HEAD` into the version
file, so the Docker build context must carry full git history. A shallow clone fails the build
loudly rather than stamping a wrong build number.

## Checks

```bash
yarn lint                                      # ESLint across every project (flat config)
yarn nx run-many --target=test --projects=server,ui,date-time,booking-rules,reporting,version,migration,bootstrap-admin,backup,demo-data,ensure-collections,i18n --configuration=ci
yarn build:all                                 # production build of every affected project
yarn nx e2e server-e2e                         # API end-to-end tests
yarn nx e2e ui-e2e                             # UI end-to-end tests (Cypress)
```

Run the unit tests for a shared library on its own when you change it — `--projects=server,ui`
does not include `date-time`, `booking-rules`, `reporting`, `version` or the `tools/*` projects, so a change there
would otherwise pass unnoticed:

```bash
yarn nx test date-time
```

The same commands run in CI (`.github/workflows/ci.yml`), which gates lint, unit tests with
coverage, the production build, the end-to-end journeys and a secret scan of the built client
bundle. The single required status check is `CI`, which aggregates the rest.

## Deployment

Two images, one database, and a reverse proxy:

- **UI** — `apps/ui/Dockerfile` builds the Angular bundle and serves it from nginx. The nginx
  template (`apps/ui/nginx.conf.template`) falls every unmatched path through to `index.html`
  (the SPA routes on the client) and proxies `/api/` to the API. The upstream comes from the
  `API_UPSTREAM` environment variable, substituted at container start, so the image is not
  tied to a compose service name.
- **API** — `apps/server/Dockerfile` runs the compiled NestJS bundle. It is stateless: all
  state is in MongoDB and the session token is a JWT, so the container can be restarted or
  scaled without a shared session store.
- **Reverse proxy** — nginx in the UI image is the proxy for `/api`. In a deployment with an
  external proxy (ingress, load balancer), point it at the same two containers: static assets
  from `ui`, `/api` to `server`.

The database is named `book_space` and holds the `users`, `clients`, `buildings` and
`bookings` collections. `bookedTimes` is embedded in each booking document. Indexes are
declared on the schemas and built on first use; `nx test server` asserts the query planner
picks them.

Environment variables for a deployment are the same keys as [Configuration](#configuration).
At minimum set `DB_URI` and `JWT_SECRET`; set `MAIL_*` and `TENANT_STAFF_EMAIL` to enable
notifications, and the `TENANT_*` values to brand the deployment.

### Azure (the production target)

The supported production target is Azure, described by Bicep in `infra/bicep/` and driven by
`.github/workflows/release.yml`. The specification and its decisions are in
[`specs/003-azure-deployment`](specs/003-azure-deployment) (spec, plan, research, contracts).

The topology is **private by default**:

- **Two App Services.** The UI is public and the API is not — the API has
  `publicNetworkAccess: Disabled` and is reachable only through its private endpoint. The UI's
  nginx is the only thing that talks to it (`API_UPSTREAM` = the API's private host name), so a
  request to the API's public host name does not reach the app.
- **Azure DocumentDB (MongoDB-compatible vCore).** The database has no public endpoint either;
  it is reached through its own private endpoint, which the API uses from its VNet-integration
  subnet. This is why the API is not simply a public App Service with a connection string.
- **Private DNS zones.** `privatelink.azurewebsites.net` and
  `privatelink.mongocluster.cosmos.azure.com` are linked to the VNet, so the private host names
  resolve to the private addresses from inside the network and the TLS certificate still
  matches.
- **Region.** Poland Central is the default (`location` in `main.bicep`, FR-017); it is a
  parameter, so moving regions is a one-line edit in the parameter file, not a module change.

The topology, left to right:

```mermaid
flowchart LR
  user([User]) -->|HTTPS| ui["App Service UI<br/>public"]
  ui -->|"/api → API_UPSTREAM<br/>VNet integration"| apiPe["Private endpoint<br/>snet-pe-backend"]
  apiPe --> api["App Service API<br/>publicNetworkAccess: Disabled"]
  api -->|"VNet integration"| dbPe["Private endpoint<br/>snet-pe-database"]
  dbPe --> db[("Azure DocumentDB<br/>private")]

  subgraph vnet["VNet 10.20.0.0/16"]
    fe["snet-fe-integration"]
    be["snet-be-integration"]
    pe1["snet-pe-backend"]
    pe2["snet-pe-database"]
    fes["snet-fe-staging-integration<br/>(reserved)"]
    bes["snet-be-staging-integration<br/>(reserved)"]
  end

  ui -.-> fe
  api -.-> be
  apiPe -.-> pe1
  dbPe -.-> pe2

  dns["Private DNS zones<br/>privatelink.azurewebsites.net<br/>privatelink.mongocluster.cosmos.azure.com"] -.-> apiPe
  dns -.-> dbPe

  acr[("Azure Container Registry")] -.->|"image pull<br/>managed identity"| ui
  acr -.->|"image pull<br/>managed identity"| api

  gh["GitHub Actions<br/>OIDC, no client secret"] -->|"build & push"| acr
  gh -->|"deploy to slot, warm, swap"| ui
  gh -->|"deploy to slot, warm, swap"| api
```

The UI is the only public surface. Its nginx proxy calls the API's private endpoint over the
`fe` integration subnet; the API calls the database's private endpoint over the `be` subnet.
Both private host names resolve through the VNet-linked private DNS zones, and both containers
carry `WEBSITE_DNS_SERVER=168.63.129.16` and `WEBSITE_VNET_ROUTE_ALL=1` so that resolution works.
The two `*-staging-integration` subnets are **reserved**: App Service allows two regional VNet
integrations per plan, and the two apps already use them, so the staging slots share their
parent's subnet.

Apply the infrastructure with the Bicep CLI or `az`:

```bash
export DOCUMENTDB_ADMIN_LOGIN=bookspaceadmin
export DOCUMENTDB_ADMIN_PASSWORD='…'      # read from the environment, never committed
export GITHUB_OWNER=<owner> GITHUB_REPO=<repo>

az deployment group create \
  --resource-group <rg> \
  --template-file infra/bicep/main.bicep \
  --parameters infra/bicep/params/prod.bicepparam
```

`infra/bicep/params/dev.bicepparam` is the smaller, cheaper non-production variant (a
single-node database on the smallest tier, no custom domain). Both parameter files read the
database password and the GitHub coordinates from the environment, because a committed
password is the leak the whole private topology exists to avoid.

#### CLI equivalent

`infra/cli/deploy.sh` stands up the same topology from the Azure CLI, for an operator who cannot
run a deployment (or wants each step visible). It is idempotent: every resource is created only
when absent, and a re-run reconciles the settings.

```bash
export RG=rg-bookspace-dev
export GITHUB_OWNER=<owner> GITHUB_REPO=<repo>
export DOCUMENTDB_ADMIN_LOGIN=bookspaceadmin
export DOCUMENTDB_ADMIN_PASSWORD='…'

bash infra/cli/deploy.sh
```

Optional environment variables: `LOCATION`, `NAME_PREFIX`, `ENV_NAME`, `GITHUB_ENV`, `IMAGE_TAG`,
`CUSTOM_DOMAIN`, `PLAN_SKU`, `DB_TIER`, `DB_HA`, `ACR_AUTH`, `SEED_REFERENCE_DATA`, `JWT_SECRET`,
`PROVISION_API_SLOT_ENDPOINT`.

Three things the CLI has to do explicitly that the Bicep expresses in the resource model:

- **The database is `serverVersion: 8.0` on the `2026-06-01` API**, with `sharding.shardCount: 1`;
  the tier is overridable (`DB_TIER`, default `M10`). An older API version, or a 7.0 cluster, is
  not offered in Poland Central.
- **The staging slots share their parent's VNet integration subnet.** App Service allows two
  regional integrations per plan, and the two apps consume them; a third subnet is rejected. The
  two `*-staging-integration` subnets are reserved.
- **The private DNS zone needs the SRV record** for `mongodb+srv://`, not only the A record the
  private endpoint's zone group creates. The script adds both, plus `WEBSITE_DNS_SERVER` and
  `WEBSITE_VNET_ROUTE_ALL` so the containers resolve the private names.

The Bicep is the source of truth and pulls images with the managed identity. The CLI defaults to
`ACR_AUTH=admin` because `az webapp create` has been observed not to persist
`acrUserManagedIdentityID`; `ACR_AUTH=identity` tries the same path from the CLI. Use the Bicep
for the identity-only posture.

### Releases

`.github/workflows/release.yml` deploys **when you tell it to**, never on a merge. It is
**separate** from `ci.yml`, which stays the merge gate (FR-013): a red build cannot be merged, and
a merge cannot deploy.

```bash
gh workflow run release.yml --ref main
```

Dispatch it from `main`, after the CI run for that commit is green. A `preflight` job refuses the
release otherwise — a commit that is not on `main`, one with no CI run, one whose CI is still
running, and one whose CI failed — so the manual trigger cannot become a way around the gate.

It also refuses a dispatch when the deployment is **not provisioned**: the whole topology is one
resource group, so it is deleted when it is not in use, and the eight variables the release reads
are then unset. Provisioning it, parking it and bringing it back — with the federated credential
each job needs — is in
[`docs/operations.md`](docs/operations.md#provision-park-and-tear-down).

1. Both images are built and pushed to Azure Container Registry, tagged with the commit SHA
   and `:main`. The SHA tag is the immutable deploy target; `:main` is a convenience.
2. Both apps are deployed to their **staging slot**, warmed, and smoke-tested.
3. Only then is each slot **swapped** into production.

Authentication is **OIDC**: `azure/login` exchanges the workflow's GitHub OIDC token for a
short-lived Azure token against a federated credential (`infra/bicep/modules/identity.bicep`).
There is no Azure client secret in the repository — the workflow needs `id-token: write` and
nothing else.

`build-and-push` has no `environment:`, so its OIDC subject is `ref:refs/heads/main`; `deploy`
runs in the `production` environment. `identity.bicep` therefore creates **two** federated
credentials, `github-<environment>` and `github-main`. The three Azure coordinates
(`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`) are repository-level variables,
not environment-level, so the build job can read them too.

The smoke test goes **through the frontend**, never the API directly: the API is private, so a
public `curl` to it would fail even on a healthy deploy. `GET <host>/api/buildings` exercises
the whole chain — frontend, nginx proxy, VNet, API private endpoint, API, database private
endpoint.

### Rollback

A release is reversible in two ways (SC-006):

- **Swap back.** The previous revision is still in the staging slot after a swap, so
  `az webapp deployment slot swap --slot staging --target-slot production` (run again) puts it
  back. This is the fast path and needs no rebuild.
- **Re-deploy a previous image.** Point the slot at a previous SHA tag with
  `az webapp config container set --docker-custom-image-name <registry>/book-space-server:<sha>`
  and swap it in. The ACR keeps the SHA tags, so any shipped commit is recoverable.

Both are documented in [`docs/operations.md`](docs/operations.md) with the disaster-recovery
targets.

### Custom domain

The UI's custom domain and managed certificate are parameters (`customDomain` in
`infra/bicep/main.bicep`, FR-016). Set `customDomain` to the operator's host name, point a
CNAME at the UI app's default host name, and Azure issues and renews the managed certificate.
An empty `customDomain` skips the binding, which is what a non-production environment without
DNS control wants.

## Branch and release convention

- **Branches.** Work happens on a topic branch off `main`, named `feat/tNNN-short-slug` (the
  task id from `specs/001-booking-platform-rewrite/tasks.md`) or `docs/short-slug` for
  documentation-only changes.
- **Merging.** `main` is protected: a pull request is required and the `CI` check must pass.
  Merges are squashed, so one task is one commit on `main` and `git log --oneline` reads as a
  task list.
- **Version.** The application version is `1.0.0` plus the commit count as semver build
  metadata, e.g. `1.0.0+63`. `tools/generate-version.js` stamps the count at build time;
  `libs/version` exposes it. There are no release tags — the build number _is_ the version, so
  a deployed bundle identifies the commit it came from.

## Background

Book Space was built for the municipal sports facilities in Siechnice, Poland. It replaced a React +
Redux + Firebase single-page app in which every business rule ran in the browser, against a database
that let any signed-in user write anything — which is why rules that used to be client-side are now
the API's job here, and why each of them is proved by an integration test against a real MongoDB.

The product ships unbranded: a deployment supplies its own name, contact details and links through
the `TENANT_*` settings, and the screenshots above come from a local instance carrying sample data.

## Layout

| Path                                 | What it is                                                    |
| ------------------------------------ | ------------------------------------------------------------- |
| `apps/ui`                            | Angular 22 UI, standalone components                          |
| `apps/server`                        | NestJS 11 API                                                 |
| `apps/ui-e2e`, `apps/server-e2e`     | Cypress end-to-end projects                                   |
| `libs/models`                        | Types shared between UI and API                               |
| `libs/date-time`                     | Facility-time conversion (`@booking/date-time`)               |
| `libs/booking-rules`                 | Slot overlap and cyclical expansion (`@booking/rules`)        |
| `libs/reporting`                     | Report and CSV vocabulary (`@booking/reporting`)              |
| `libs/i18n`                          | Runtime translation: store, provider, catalogues (`@booking/i18n`) |
| `libs/version`                       | The build number and application version (`@booking/version`) |
| `tools/migration`                    | The one-off Firebase → MongoDB migration tool                 |
| `tools/bootstrap-admin`              | Creates the first administrator in a fresh database (FR-046)  |
| `tools/backup`                       | Backup, restore and archived-booking retention (T060)         |
| `infra/bicep`                        | Azure infrastructure as code (VNet, App Services, DocumentDB)  |
| `infra/scripts`                      | The `ensure-collections` deployment tool (003 T116)           |
| `docs/operations.md`                 | Backup cadence, retention, RPO/RTO and the legacy cut-over    |
| `docs/ui-style-guide.md`             | Tokens, type scale, components, contrast audit and do/don't    |
| `specs/001-booking-platform-rewrite` | Specification, plan and task backlog for the rewrite          |
| `specs/002-dependency-modernization` | Specification and plan for the toolchain upgrade              |
| `specs/003-azure-deployment`         | Specification, plan and contracts for the Azure deployment    |

## Third-party assets

The UI's icons are **Lucide** (<https://lucide.dev>), **ISC licence**, © Lucide contributors. The
paths live in `apps/ui/src/app/shared/ui/icons.ts` with the notice in their header, so the copy is
self-describing; nothing is fetched at runtime and no icon package is a dependency. ServiceNow's
icon set is proprietary, so it is a design reference only, never a source.

## Documentation

- [`specs/001-booking-platform-rewrite/spec.md`](specs/001-booking-platform-rewrite/spec.md) —
  the functional specification and the capability matrix.
- [`specs/001-booking-platform-rewrite/quickstart.md`](specs/001-booking-platform-rewrite/quickstart.md) —
  a shorter setup and verification path.
- [`specs/001-booking-platform-rewrite/contracts/openapi.yaml`](specs/001-booking-platform-rewrite/contracts/openapi.yaml) —
  the API contract.
- [`specs/001-booking-platform-rewrite/data-model.md`](specs/001-booking-platform-rewrite/data-model.md) —
  the MongoDB collections and indexes.
- [`docs/operations.md`](docs/operations.md) — the operations runbook: backup cadence, restore
  procedure, archived-booking retention, RPO/RTO and the cut-over that retires the legacy system.
- [`docs/ui-style-guide.md`](docs/ui-style-guide.md) — the published style guide: the colour and
  type tokens, the component rules, the measured contrast audit and the do/don't list.
- [`specs/002-dependency-modernization`](specs/002-dependency-modernization) —
  the toolchain-upgrade specification and plan.
- [`specs/004-internationalisation`](specs/004-internationalisation) — the i18n and de-branding
  specification: the translation catalogue, the language switch and the tenant settings.
- [`specs/003-azure-deployment`](specs/003-azure-deployment) — the Azure deployment
  specification, plan, research and contracts (private topology, release workflow, DocumentDB).
- [`AGENTS.md`](AGENTS.md) — the repository's load-bearing constraints and the traps that cost
  time during the dependency upgrade. Read it before making non-trivial changes.

## Toolchain versions

Node 24 · Nx 23.3.1 · Angular 22 · TypeScript 6.0.3 · NestJS 11.2.8 · Mongoose 9 · Express 5 ·
Jest 30 · ESLint 10 (flat config) · Cypress 16.

Several of these are **deliberate ceilings**, not lagging updates — Nx 23, NestJS 11 and
TypeScript 6.0.x are pinned because the next major of each breaks this workspace. The reasons
are recorded in [`AGENTS.md`](AGENTS.md) under "Version ceilings". Read that before bumping
anything.
