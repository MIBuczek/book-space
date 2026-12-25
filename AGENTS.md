# AGENTS.md

## Layout

Nx 23 workspace, Node 24 (`.nvmrc`/CI/`engines`). Apps: `apps/server` (NestJS 11 + Mongoose 9
on Express 5), `apps/ui` (Angular 22, standalone), plus `apps/server-e2e` and `apps/ui-e2e`.
Shared types live in `libs/models`.

Writing conventions for the rewrite: `specs/001-booking-platform-rewrite/ui-conventions.md`
(Angular 22) and `specs/001-booking-platform-rewrite/backend-conventions.md` (NestJS 11). Read the
relevant one before writing code in that app; it records decisions that would otherwise be
re-derived per task.

The dependency-modernization plan (`specs/002-dependency-modernization/`) is complete. Every
stage has landed, so the table below is the current state, not a target:

| Package    | Version | Landed in |
| ---------- | ------- | --------- |
| Node       | 24      | Stage 0   |
| Nx         | 23.3.1  | Stage 1   |
| TypeScript | 6.0.3   | Stage 3   |
| Angular    | 22.2.4  | Stage 3   |
| NestJS     | 11.2.8  | Stage 4   |
| Mongoose   | 9.11.4  | Stage 4   |
| Express    | 5       | Stage 4   |
| Jest       | 30      | Stage 3   |
| ESLint     | 10      | Stage 5   |
| Cypress    | 16      | Stage 5   |

TypeScript is a single workspace-wide version pinned by Angular, so the server does not get
6.0.3 on its own — it moves when Angular moves. Check `package.json` rather than trusting a
version written down anywhere, including this file.

## Version ceilings

Three ceilings are deliberate. Each was verified against the npm registry, not read from
release notes. Do not raise them without re-checking the constraint named here; a version
that looks stale is usually pinned on purpose.

- **Nx 23, not 24.** Nx 24 ships empty `executors` maps for `@nx/jest`, `@nx/eslint` and
  `@nx/cypress`, and drops `webpack` from `@nx/webpack` (keeping only `ssr-dev-server`).
  Verified by extracting `executors.json` from the published tarballs:

  ```
  nx 23.3.1   jest:[jest] eslint:[lint] cypress:[cypress] webpack:[webpack|dev-server|ssr-dev-server]
  nx 24.0.3   jest:[]     eslint:[]     cypress:[]        webpack:[ssr-dev-server]
  ```

  Every `project.json` here uses `@nx/jest:jest`, `@nx/eslint:lint`, `@nx/cypress:cypress`
  and `@nx/webpack:webpack`, so moving to 24 means migrating the whole workspace to inference
  plugins first. That is a separate project, not a version bump.
- **NestJS 11, not 12.** `@nx/nest` peers `@nestjs/core >=10.0.0 <12.0.0` — still true in
  24.0.3. NestJS 12 is unreachable without dropping `@nx/nest`. Raising Nx does not lift this.
- **TypeScript 6.0.x, not 7.** `@angular/compiler-cli@22` peers `typescript >=6.0 <6.1`, so
  TypeScript 7 is unreachable while Angular is 22. Angular pins TypeScript, not the other way
  round, and the peer ranges do not tile: every adjacent Angular pair overlaps except
  16 → 17, where Angular 16 caps TypeScript below Angular 17's floor. TypeScript therefore
  steps *with* Angular, never before it. `ts-jest` adds a cap of its own: the previous
  29.1.0 peers `typescript >=4.3 <6`, so it had to move alongside TypeScript. The installed
  29.4.15 peers `typescript >=4.3 <7`, which is what lets the server test runner sit on 6.0.3.

`@nestjs/config` is a fourth case of the same trap: its majors jump 4 → 12 with no 11.x line,
so NestJS 11 takes `@nestjs/config@4.0.4`. See the constraint below.

## Commands

```bash
yarn install --frozen-lockfile
yarn nx run-many --target=lint --all
yarn nx run-many --target=test --projects=server,ui,date-time,booking-rules,reporting,version,migration --configuration=ci
yarn nx run-many --target=build --projects=server,ui --configuration=production
```

Add `--skip-nx-cache` when you need to be sure a result is real rather than replayed.

The `test` list must name every project with a `test` target, including the shared libraries —
`--projects=server,ui` silently skips `date-time`, `booking-rules`, `reporting`, `version` and
`migration`, so a change to one of those would pass unnoticed. CI runs the same list.

## Dependency hygiene

- **`yarn audit` reports the whole tree, and the whole tree cannot be clean.** It lists every
  *path*, so one advisory in `semver` appears under dozens of parents; the count was 529 before
  #253 and 389 after, and the remainder is build tooling (Nx, webpack, terser, cypress) that never
  ships. The number that matters is `yarn audit --groups dependencies` — the tree the server image
  installs with `--production`. That number is **0**, and `Dependency audit` in CI fails the build
  if it stops being 0. Do not "fix" the gate by widening it to the full tree: a check nobody can
  satisfy gets skipped or silenced, and then it protects nothing.
- **`axios` is a devDependency, and that is a security decision.** Only `apps/server-e2e` imports
  it; it sat in `dependencies` (and therefore in the runtime image) because nobody checked. Moving
  it removed `form-data` and `follow-redirects` from the production tree along with it. When
  adding a package, check which project imports it: a test-only package in `dependencies` ships an
  attack surface nothing uses.
- **`lodash` was removed entirely.** Nothing imports it; the only copy left arrives transitively
  through `jsonwebtoken`, which is why the `resolutions` entry exists rather than a dependency.
- **The four `resolutions` entries exist because the parent cannot be moved.** `jsonwebtoken`
  pins `jws` and `semver` at ranges whose *resolved* versions were vulnerable, and
  `@nestjs/platform-express` pins `multer`; all three are transitive, so the fix is an override
  rather than a bump. `lodash` is there for the same reason. A resolution is invisible in
  `package.json`'s dependency list — when a version looks stale in `yarn why`, check
  `resolutions` before assuming the lockfile is wrong.
- **Adding a CI job means editing three places, and the third is easy to miss.** The job itself,
  `gate.needs`, and the **hardcoded `RESULTS` string** the gate compares against
  (`success,success,...` — one `success` per job in `needs`, in order). A new job added to `needs`
  without extending that string fails the gate on every PR with a message about a job that did
  nothing wrong. The exact-match comparison is deliberate: `contains(..., 'failure')` would let a
  *skipped* job through.
- **Dependabot's `ignore` list is the version ceilings, not staleness.** `nx`/`@nx/*` 24,
  `@nestjs/*` 12, `typescript` 7 and `@angular/*`/`@angular-devkit/*` 23 are unreachable (see
  "Version ceilings"), so a PR crossing one of them could never merge. If a ceiling is ever
  lifted, lift its `ignore` entry in the same commit — otherwise the first update that *becomes*
  possible never arrives. Two entries are not ceilings but one-off holds: `pdfkit >=0.18` (its
  CommonJS entry requires an ESM-only package, so `require('pdfkit')` throws under jest and the 30
  suites that import `AppModule` cannot boot — plain Node is fine, so it is a test-runner wall,
  not a runtime one) and `prettier 3.x` (a formatter major is half a change without the repo-wide
  reformat commit that goes with it; nothing in CI runs prettier).
- **The Dependabot groups are minor-and-patch only, and that is what keeps a group reviewable.**
  `update-types: [minor, patch]` on every group means a major arrives as its own PR with its own
  reasoning. The first cycle proved why: the `dev-minor-and-patch` group carried `pdfkit` 0.17 →
  0.21 and `prettier` 2 → 3 (Dependabot counts a `0.x` minor as minor, and prettier's major was
  simply in the group), so one unreviewable PR mixed fourteen safe updates with two that needed
  their own decision.
- **`@angular-devkit/*` and `@schematics/angular` belong in the `angular` group.** They are the
  same release train, and a devkit bump that lands *before* the `@angular/*` one it belongs to is
  the failure the first Angular group hit: `@angular-devkit/architect` 22.3 dropped the
  `./node/index` subpath and `@nx/angular` 23.3.1 still imported it, so `nx build ui` died with
  `Package subpath './node/index' is not defined by "exports"`. The fix was ordering — Angular
  22.3.3 builds once `@nx/angular` is 23.3.3 — not a version ceiling, so the two groups must be
  merged in that order when they arrive together.

## Docker

`docker compose up --build` starts MongoDB, the API and the nginx-served UI on
`http://localhost:4200`. Both Dockerfiles are multi-stage production builds:

- **`apps/server/Dockerfile`** — a `node:24` builder runs `nx build server --configuration=production`;
  the runtime is `node:24-slim` with the production `node_modules` (the bundle is webpack-externalised
  against them) and runs as the non-root `node` user. `bcrypt` is a native addon and is compiled in
  the builder stage, where the toolchain is present.
- **`apps/ui/Dockerfile`** — a `node:24` builder runs `nx build ui --configuration=production`; the
  runtime is `nginx:alpine` serving the bundle and proxying `/api/` to `${API_UPSTREAM}`
  (`apps/ui/nginx.conf.template`, substituted by the nginx image's `envsubst` entrypoint at start).

Two traps:

- **The build context must carry full git history.** The Nx build depends on `version:build`, which
  runs `git rev-list --count HEAD`; a shallow clone makes the generator exit non-zero and the image
  build fails. That is deliberate — a shallow clone would stamp a wrong build number, not an error
  (see "The build number is a task input").
- **`--production` in the deps stage installs only `dependencies`.** The server bundle requires
  nothing from `devDependencies` at runtime; adding a runtime import of a dev-only package moves it
  to `dependencies` or the container fails at start with `Cannot find module`.
- **The Dockerfiles run nowhere in CI, so a broken one surfaces first inside a release.**
  `ci.yml` builds through Nx, `ui-e2e` uses the Angular dev server, and `docker compose` is not
  part of the gate — `release.yml`'s `build-and-push` is the only executor. Build and boot both
  images locally before trusting a dispatch:
  `docs/operations.md`, "Verifying the images without Azure". A pass is `GET /api` reporting
  `1.0.0+<count>` (the full-history stamp, so `+0` means a shallow context), `/api/buildings`
  returning twelve facilities *through nginx* — the release's own smoke-test assertion — and `GET
  /` carrying the CSP. That check separates "the image is wrong" from "Azure is wrong", which is
  the first question after a failed release.

## Environment setup

The repo is a **Yarn 1** workspace (`yarn.lock` is lockfile v1). Some sandboxes ship Node
without `yarn`, and `corepack enable` fails there because it cannot write symlinks into
`/usr/local/bin`. Install yarn 1 into a user-local prefix instead:

```bash
npm i -g yarn@1.22.22 --prefix "$HOME/.local"
export PATH="$HOME/.local/bin:$PATH"
```

`npm i -g` without `--prefix` fails the same way for the same reason. Do not "fix" this by
switching the project to npm or pnpm: `yarn.lock` v1 is not readable by them, and CI uses
`yarn install --frozen-lockfile`.

**`trust proxy` is set from `TRUST_PROXY` in `configureApp`, and its default is a range list, not
a hop count (#250).** `RateLimitGuard` keys on `request.ip`; with no `trust proxy` that is the
*socket* peer, which behind the UI's nginx is the proxy, so the whole world shared one bucket of
twelve requests per ten minutes and twelve junk requests could lock the public form. The default
is `loopback,linklocal,uniquelocal` because `proxy-addr` then skips every private hop and stops at
the first public address — the client — in both topologies, whereas a hop count has to be kept in
step with the deployment and silently collapses when a hop is added. `TRUST_PROXY=true` is refused
at boot: it trusts the leftmost `X-Forwarded-For` entry, so any caller picks its own key.
`configureApp` is where it is applied, not `main.ts`, so the test harness runs the same address
resolution — `security/trust-proxy.integration.spec.ts` is the proof, and it fails if the setting
is dropped. The guard reads the submitted address from `email` **or** `personEmail`: the message
form uses the first and the booking form the second, and reading only `email` left the booking
route with no per-address key at all.

**`JWT_SECRET` has no default anywhere, and the boot check rejects the values the docs carry.**
`docker-compose.yml` uses `${JWT_SECRET:?…}`, so compose refuses to start rather than falling back
to a published string, and `apps/server/.env.example` ships the key empty. `validateEnv` also
compares the trimmed, lower-cased value against a list of placeholders from this repository and
refuses those by name (#249). The reason is that a placeholder long enough to satisfy
`MinLength(32)` boots perfectly and is a signing key anybody reading the repo already has, which
is a full auth bypass: `RolesGuard` trusts the token's claims. The fixed development secrets in
`mongo-test-context.ts` and the `ui-e2e` backend are deliberately *not* on the list, so the
harnesses keep booting; do not "simplify" the check into a pattern that matches anything
containing `test`.

## Constraints that are easy to get wrong

- **Always set `NX_NO_CLOUD=true`.** CI does. The `nx-cloud` client was removed in Stage 0;
  do not reintroduce it or an Nx Cloud token into `nx.json`: a read-write token in this
  repository lets anyone poison the shared cache.
- **`npmScope` is gone from `nx.json` and must not come back.** Nx 17 dropped it from the
  schema. The `@models/*` and `@server/*` aliases resolve through `paths` in
  `tsconfig.base.json`, so nothing depends on `npmScope`.
- **Never run `nx migrate` in this repository.** It resolves `@nx/linter` from the current
  package set and tries to install `@nx/linter@23.3.1`, which was removed after Nx 20; the
  fetch 404s and the command aborts with no `migrations.json`. Bump `nx` and every `@nx/*`
  in `package.json` by hand instead.
- **`@nx/eslint` and ESLint are version-locked.** `@nx/eslint@23` refuses to run on ESLint 8
  (`Supported: >= 9.0.0`) because it calls `eslint.loadESLint`. Nx 17.0.6 is the last version
  whose `@nx/eslint` runs on ESLint 8. Any further `nx` bump must move `eslint`,
  `@typescript-eslint` and `@angular-eslint` with it.
- **Caching is configured per target, not via `tasksRunnerOptions`.** Nx 23 ignores
  `tasksRunnerOptions.cacheableOperations` silently — targets just stop being cached, with no
  warning. `cache: true` lives in `targetDefaults` in `nx.json`. If a repeat build is not a
  cache hit, this is the first thing to check.
- **`.nx/cache` and `.nx/workspace-data` are gitignored.** Nx 17 moved its cache out of
  `node_modules/.cache`; `.nx/` grows to tens of megabytes and must never be committed.
- **ESLint runs on flat config.** `eslint.config.mjs` exists at the root and in all four
  projects; the five `.eslintrc.json` files and `.eslintignore` are gone (Stage 5, U021).
  `.eslintignore` only listed `node_modules`, which flat config ignores by default. The
  per-project configs import the root one and spread `nx.configs['flat/*']`.
- **`yarn lint` runs the Nx target, and the root config ignores build output.** The legacy
  root `.eslintrc.json` carried `ignorePatterns: ["**/*"]`, which made the root config match
  nothing so each project was linted through its own config. `convert-to-flat-config` does not
  carry that over, so bare `eslint` walks `dist/` and `.angular/cache/` and exits with
  thousands of errors. The ignores are now explicit in `eslint.config.mjs` and the `lint`
  script is `nx run-many --target=lint --all`, which resolves per-project configs.
- **`@angular-eslint` 22 dropped its legacy `plugin:` configs.** There is no
  `plugin:@angular-eslint/template/process-inline-templates` or `plugin:@nx/angular` to
  `extends` any more, and `@angular-eslint/*` no longer ships `dist/configs`. The
  `convert-to-flat-config` generator still emits a `FlatCompat` block referencing them, which
  fails at load with `Failed to load config "plugin:@angular-eslint/template/..."`. Use
  `nx.configs['flat/angular']` and `nx.configs['flat/angular-template']` instead — Nx bundles
  the inline-template processor and the same rule sets, so no `FlatCompat` is needed.
- **Lint output is 0 errors, 4 warnings.** The warnings are pre-existing findings in
  `apps/server` (three `no-explicit-any`/`no-non-null-assertion` in `app.module.ts` and
  `utility/user-write-error.fun.ts`, one unused `IClientSummary` import in
  `reporting/pdf/report-pdf.spec.ts`, left by #199); they are the acceptance baseline. A change
  in that count means a rule was silently dropped or added. The count was 5 until T007, which
  removed two genuinely unused imports (`Req` in `authorization.controller.ts`, `TUser` in
  `users.controller.ts`), and 3 before #199 added the spec's unused import — that is the
  baseline moving because the code changed, not a rule going missing. Check the rule list, not
  the number, if a change is unexplained.
- **A pre-save hook does not run for `updateOne`.** `bcrypt` hashing lives in the users schema's
  `pre('save')` hook, so `Model.updateOne` writes the value it is given verbatim. The update path
  therefore hashes the password itself before calling the driver; a refactor that moves hashing
  back into the schema alone silently stores plaintext (CHK017). `user.service.spec.ts` asserts
  the hash reaches the driver, which is the only place that defect is visible.
- **`Partial<SomeDto>` in a controller erases validation.** `Partial<T>` is a type, gone at
  runtime, so the global `ValidationPipe` sees `Object` and validates nothing — no `whitelist`,
  no `forbidNonWhitelisted`, no field rules. Any route whose body is a partial needs a concrete
  class (`UpdateUserDto`, `UpdateClientDto`), not a mapped type. The same applies to
  `Pick`/`Omit`. `client.controller.ts` carried this defect on `PUT /clients/{_id}` until T008.
- **Mongoose does not run a custom validator on an absent value.** `validate: {validator}` runs
  only when the path has a value, so a "required when another field says so" rule cannot live
  there alone — a document that omits the path entirely is silently valid. `client.schema.ts`
  splits the NIP rule across `required: [function, message]` (the only validator Mongoose runs
  when the value is missing) and the custom `validate` (the format and the not-for-individual
  case). A spec that only ever supplies a *present, malformed* value passes with the `required`
  half missing, which is why `client.schema.spec.ts` pins the omitted-`nip` company case.
- **A Mongoose custom validator must be a `function`, not an arrow.** Mongoose calls it with
  `this` bound to the document; an arrow captures the module's `this`, so `this.type` is
  `undefined` and every conditional rule reads the wrong field. `function (this: Client, val)`.
- **A conditional field rule cannot live in a partial-update DTO.** A `PATCH`/`PUT` body may
  carry one half of a cross-field rule (`type` without `nip`) or the other, so a DTO constraint
  sees only one side — and `updateOne` does not run the schema validator. The rule has to be
  re-checked on the *merged* record in the service, which is the only point both halves are
  visible. `ClientService.updateClient` merges `{...current.toObject(), ...body}` and refuses a
  company left without a NIP; a DTO-only implementation would let that through.
- **The clients read is paged and searchable, and it reuses the booking list's helpers (T037,
  #123).** `GET /clients` answered a bare array and downloaded the whole collection, which
  FR-043 forbids; it now answers the same `{items, total, page, limit}` envelope `GET /bookings`
  does. `resolvePagination` and `DEFAULT_LIMIT` are imported from `bookings/list/booking-list`
  rather than copied, so the two reads cannot disagree on a default or a cap, and the escape for
  the search term lives in `utility/escape-regexp.ts` for the same reason — one list escaping
  and the other not is the drift that matters. The sort is `{name: 1, _id: 1}`: `name` is the
  column and the index, and `_id` breaks a tie so two clients with the same name do not swap
  between pages (the same total-order reasoning as the booking recency index). A whitespace-only
  or empty `search` is dropped rather than compiled, because a `$regex: ''` matches every record
  and looks like a working search that returns everything.
- **The global `ValidationPipe` does not validate a top-level array body.** Nest's pipe
  declines an `Array` metatype (`toValidate` excludes it), so `@Body() x: SomeDto[]` reaches the
  handler unchecked — no `whitelist`, no field rules, and an extra property is silently kept.
  A route whose body is an array must attach `ParseArrayPipe({items: SomeDto, ...})`, and it
  needs the validation options passed explicitly because it builds its own `ValidationPipe`.
  Those options live in `apps/server/src/app/config/validation-options.ts` so the global pipe
  and the array pipe cannot drift. `PUT /bookings/{_id}/booked-times` is the case in point
  (T021); the `ParseArrayPipe` default status is 400, so `errorHttpStatusCode: 422` has to be
  carried across or the contract's 422 becomes 400 on that route alone.
- **A field with its own route must be stripped from the generic update.** `updateBooking`
  deletes `accepted`, `archive` and `bookedTimes` from the body before writing, because each has
  a dedicated route carrying a rule the generic update does not run (conflict check, resolved-slot
  immutability). `BookingDto` declares all three, so without the strip the rule is enforced on
  one route and absent on the other that writes the same field — and `forbidNonWhitelisted` does
  not help, because the field *is* whitelisted. When a write rule is attached to a dedicated
  route, add the field to that strip list.
- **A passing lint cannot prove a rule is live.** `@nx/enforce-module-boundaries` is what
  caught the 33 errors fixed in PR #59, and it is the rule most likely to vanish silently in a
  config-format change. Verify it by adding an `@server/*` import inside `apps/server` where a
  relative import is correct and confirming lint *fails*; a green run looks identical whether
  the rule works or is absent (U023).
- **`@typescript-eslint/types`, `@typescript-eslint/utils` and `jsdom` are direct devDependencies
  on purpose.** `@angular-eslint@22` peers `@typescript-eslint/utils@^8` and
  `jest-preset-angular@17` peers `jsdom@>=26`, but nothing else pulls either one in, so yarn 1
  reports them as unmet peers even though the packages are hoisted and working. Declaring them
  is what clears the install warnings (U028). Do not remove them as "unused" — `yarn why` shows
  no other requester, which is exactly the point.
- **Two `incorrect peer dependency` warnings remain and are not fixable here.** `@napi-rs/wasm-runtime`
  (inside `@angular/build`'s optional `wasm32-wasi` binding) wants `@emnapi/core@^1.7.1`, while
  `nx@23.3.1` pins `@emnapi/core` to exactly `1.4.5`. That is an upstream disagreement between
  Nx and Angular; forcing it with a `resolutions` entry would override Nx's exact pin. They are
  warnings about an optional wasm path, not a resolution error.
- **`bcrypt` is a native addon.** It is the one dependency that can break on a Node upgrade
  independently of version ranges; confirm it loads and hashes after any runtime change.
  `bcrypt@6` builds and hashes fine on Node 24.
- **`@nestjs/config` has no 11.x line.** Its majors jump 4 → 12, so a NestJS 11 upgrade takes
  `@nestjs/config@4.0.4`, which peers `@nestjs/common ^10 || ^11`. Do not read the shared
  major number as a package version.
- **TypeScript 6 defaults `strict` to `true`.** This is the single biggest trap in the
  Angular 22 step, and it is not Angular's doing: the same source that compiles under
  TypeScript 5.5.4 fails under 6.0.3 with no tsconfig change. Verified by A/B against both
  compilers — under 5.5.4 `{}` compiles, under 6.0.3 `{}` reports TS18046/TS18047/TS7006.
  The repository predated strict mode, so `tsconfig.base.json` set `strict: false` to keep
  the previous semantics. **That pin has been removed (#105); the compiler default now
  applies.** The migration was 91 errors in the server and none in the UI: 85 `TS2564`
  class properties (Mongoose schemas, DTOs, `env.validation.ts` — all populated by
  decorators or the framework, so `!` is the deliberate annotation), 43 `TS18046` catch
  clauses across 23 blocks, 2 `TS7016` for `bcrypt` (fixed by installing `@types/bcrypt`),
  plus `TS7053`, `TS2366`, `TS2345` and `TS18047`. Measured by flag, `strict` is eight
  flags and they do not sum: four report 0 errors on their own, `strictPropertyInitialization`
  reports 1 alone but 85 once `strictNullChecks` is on. Do not plan this per-flag.
- **`target` is `es2022`, in both `tsconfig.base.json` and `apps/server/tsconfig.app.json`.**
  Both had to move: the server's `tsconfig.app.json` sets its own `target` and does not inherit
  the base one, so changing only the base leaves the server emitting ES2015 (U010).
- **`moduleResolution: "node"` (node10) cannot read Angular 22.** Angular 22 packages are
  `exports`-only — `@angular/common` ships no physical `http/` directory, only
  `exports["./http"]`. node10 ignores `exports` maps, so `import { HttpClient } from
  '@angular/common/http'` fails with TS2307 even though the types exist. `tsconfig.base.json`
  uses `moduleResolution: "bundler"`, which also lets `baseUrl` be dropped: `paths` entries
  are already `./`-prefixed, so they resolve relative to the tsconfig. Both `baseUrl` and
  node10 are hard errors under TypeScript 6 (TS5101/TS5107), not warnings.
- **Removing `@angular-devkit/build-angular` removes `webpack`.** The server builds with
  `@nx/webpack:webpack`, which needs `webpack` at the workspace root. `webpack` used to arrive
  transitively via `@angular-devkit/build-angular`; once Angular 22 uses `@angular/build`,
  nothing provides it and the server build dies with `Cannot find module 'webpack'` — a
  failure that looks like an Nx problem and is not. `webpack@^5.112.2` is now a direct
  devDependency.
- **`@angular-eslint` 22 requires flat config, and that is now the state.** v22 drops the
  legacy `dist/configs` entry points, so an `.eslintrc.json` workspace cannot use it
  (`Failed to load config "plugin:@angular-eslint/recommended"`). The 21 → 22 move was held
  until Stage 5 moved ESLint to flat config; both have now landed, so `@angular-eslint/*` and
  `angular-eslint` are on 22.6.0 and there is no version ceiling left here. If this ever has to
  be reverted, it reverts *with* the flat config, not on its own.
- **`@angular-eslint` 22 adds `prefer-on-push-component-change-detection` as an error.** In
  Angular 22 `OnPush` is the default, so the rule fires only on an explicit
  `changeDetection: ChangeDetectionStrategy.Default`, not on a component that omits the
  property. A component with no `changeDetection` is already compliant.
- **`@angular-eslint@21` adds `prefer-inject`.** It flags constructor parameter injection in
  favour of `inject()`. `AppComponent` was migrated rather than disabling the rule.
- **Mongoose 9 removed callback-style middleware.** `pre('save', function (next) {...})` no
  longer compiles — `next` is typed `SaveOptions` and calling it is TS2349. Write hooks as
  plain async functions instead. `@nestjs/mongoose@11` pulls this in with Mongoose 9.
- **`nx test` does not type-check files no spec imports.** The `user.schema.ts` TS2349 above
  passed `nx test` and only failed `nx build`. When a dependency bump changes library types,
  run the build too — a green test run is not a type check.
- **Inside `apps/server`, use relative imports.** `@server/*` resolves to a file in the
  same project, which trips `@nx/enforce-module-boundaries`. Cross-project imports use
  the `@models/*` alias, which is fine.
- **Never commit `apps/server/.env`.** It is gitignored; `apps/server/.env.example` is the
  template. It was committed once (`6730155`) and removed in `5342e44`; the audit — what the two
  values actually were, why one is a documentation placeholder and the other is retired, and the
  history-rewrite decision — is in `docs/operations.md`, "Credentials in git history (#255)". The
  retired value is on `PLACEHOLDER_SECRETS`, so restoring the old file from history fails at boot
  instead of signing tokens with it.
- **`ui:test` is no longer a single spec (T032).** The UI foundation landed the shell, the core
  stores/guards/interceptors and the shared kit with specs for each, so the project now has a
  real suite. The original warning still holds in spirit: a green UI run is evidence the
  *unit* behaviour works, not that the screens do — T034–T040 are the surfaces that need
  their own tests. `apps/ui/jest.config.ts` carries a `coverageThreshold` that was measured at
  introduction and is a ratchet; adding an untested component lowers it and fails the run.
- **Angular is zoneless, so a spec cannot drive a component with a plain mutable field.**
  `provideZonelessChangeDetection()` means only a signal write marks a view dirty. A host
  whose binding is `[open]="open"` with `open` a plain property renders once and then ignores
  every later `fixture.detectChanges()`, so the child's signal input never changes — the test
  fails while the component is correct. Bind to a signal (`[open]="open()"`, `open = signal()`)
  or use `fixture.componentRef.setInput(...)`. `ModalComponent`'s spec hit exactly this: the
  open/close `effect` looked broken and was not. The same trap is why `test-setup.ts` calls
  `setupZonelessTestEnv()`, not `setupZoneTestEnv()`.
- **A host field mutated *after* the first `detectChanges()` never reaches the child's signal
  input, so a kit spec mutates before rendering or uses `setInput`.** The button spec's first
  version rendered in its `create()` helper, then set `iconOnly` and called `detectChanges()`
  again; the class never appeared and the assertion failed while the component was correct. The
  host's view is not dirty (nothing wrote a signal), so `detectChanges()` re-runs the child but
  the binding was never re-evaluated. The older kit specs survive because their `create()`
  deliberately does *not* render — the field is set before the first pass, which does propagate.
  Both shapes are fine; mixing them is the trap. `TestBed.createComponent(ButtonComponent)` plus
  `fixture.componentRef.setInput('variant', …)` sidesteps it entirely, which is why the button
  spec now drives the control directly and subscribes to `pressed` rather than accumulating on a
  host field.
- **A jsdom click does not honour `disabled`, so a "does not emit" assertion cannot be made.**
  The button spec asserts the `disabled` attribute; the platform suppressing the activation is
  the browser's job and jsdom dispatches the event anyway. An assertion that the output did not
  fire fails for the environment's reason, not the component's.
- **jsdom does not implement `HTMLDialogElement.showModal`/`close`.** `ModalComponent` is built
  on the native `<dialog>` for the focus trapping and inertness it gives free, so the gap is in
  the environment, not the component. `test-setup.ts` installs the two methods when they are
  absent. Any future `<dialog>`-based control inherits that stand-in; do not "fix" a
  `showModal is not a function` failure by moving off `<dialog>`.
- **Integration tests use `createMongoTestContext()`** (`apps/server/src/testing/`). CI has no
  MongoDB, so it starts an ephemeral `mongod` via `mongodb-memory-server`. Three traps, all
  already handled there:
  - **MongoDB driver 7.x + Jest = a 27-second hang, not an error.** The driver resolves its
    `os` adapter with a dynamic `import('os')`, which Jest's `vm` sandbox rejects
    ("A dynamic import callback was invoked without --experimental-vm-modules"). The driver
    swallows the rejection, so client metadata ships without its `driver` sub-document and
    `mongod` refuses the handshake. `MongooseModule` then retries 9x every 3s, which looks
    like a hang. Fix: pass `runtimeAdapters: {os}` to `createConnection` (test-only; the
    production app resolves `os` normally).
  - **The connection must be overridden, not just the URI.** `runtimeAdapters` cannot be
    expressed through `MongooseModule.forRoot(uri)`, so the harness overrides the
    `getConnectionToken()` provider with a connection it builds itself.
  - **`AppModule` reads `DB_URI` at import time.** Import it *after* `mongod` is up, never at
    module top level, or the URI is captured as `undefined`.
  `reset()` drops the database between tests, and `mongo-test-context.spec.ts` proves the
  harness boots the real app and that isolation works.
- **The `mongod` version is pinned** in `apps/server/src/testing/mongo-version.ts`. Left
  unpinned, `mongodb-memory-server` resolves the latest supported version at install time, so
  the same commit could be tested against different servers. CI caches the ~220 MB binary,
  keyed on the version.
- **`actions/cache` does not expand `~`.** The first version of that cache step used
  `path: ~/.cache/mongodb-binaries`; it looked for a directory literally named `~`, so it
  never restored and never saved, and the only signal was a warning. The workflow now sets
  `MONGOMS_DOWNLOAD_DIR` to an absolute `${{ github.workspace }}/.cache/mongodb-binaries` and
  caches that. The restore must also come *before* `yarn install`, because the package's
  postinstall hook downloads the binary when it is missing.
- **Jest's `coveragePathIgnorePatterns` are matched against absolute paths.** `^src/main\.ts$`
  matched nothing and `main.ts` sat in the denominator at 0%; use `/src/main\.ts$`. Prefer
  unanchored suffixes (`.module.ts$`) or anchor on `/src/`.
- **A glob `coverageThreshold` group is enforced per file, not per directory.** Adding
  `'**/src/app/authorization/**/*.ts': {statements: 80, ...}` means *every file* under that
  path must reach 80%, not that the directory's aggregate must. Verified by deleting one spec
  and watching the run fail with `Coverage for statements (0%) does not meet
  ".../ownership.ts" threshold`. That is the stronger reading and the one SC-008 wants.
- **Adding a threshold group silently removes those files from `global`.** Jest assigns each
  file to the first matching group and only unmatched files fall through to `global`, so the
  first per-directory group made the global figure *fall* (81.62 → 78.18 statements) even
  though the excluded files were at 100%. Re-derive `global` from the report whenever a group
  is added; the drop is the arithmetic, not a regression.
- **A narrower group key must come before a broader one, or it is dead.** Jest assigns a file
  to the *first* matching key, so `'**/src/app/bookings/conflicts/**/*.ts'` has to be declared
  above `'**/src/app/bookings/**/*.ts'` (T045); reversed, the broader key claims the conflict
  rules and the narrower one matches nothing. The two happen to carry the same 80 floor today,
  so the ordering is invisible until one of them is tightened — which is the point of keeping
  them separate.
- **The `bookings/**` group could not be set until T045.** Jest applies a glob threshold per
  file, and `models/booking-query.dto.ts` sat at 75% branches until its spec drove the real
  `ValidationPipe` over every `BooleanQuery` arm, including the explicit-`undefined` case
  class-transformer skips. The group is now in and every file under `bookings/` measures 100%.
  `booked-time.schema.ts` needed its own spec for the same reason: its `endHours` validator
  guards against a non-`Date` value, and that arm is *unreachable* through parent validation
  because the `type: Date` cast runs first, so the spec calls the validator directly.
- **The `global` branch floor moved with T045 (94 → 95).** Adding the 100%-covered `bookings/`
  group lowered the pool's aggregate branches to 93.56 — just under the old 94 — so the floor
  was not lowered; reachable defensive arms were covered instead (the error filter's
  non-`Error` throw and unusable response, the redactor's unserialisable structure, and the
  request context read outside a request). Some arms stay uncovered on purpose because they
  are not reachable from a test without contriving the failure: `mail-transport.ts`'s
  `String(e)` for a non-`Error` rejection, the correlation middleware's array-header case, and
  the interceptor's non-HTTP context. Measure the pool with `minimatch` against the real
  absolute paths, not by reading the report's `total`.
- **`JwtStrategy.validate` must *return* the user, not call `done` with it.** `@nestjs/passport`
  wraps `validate` as passport's verify callback and calls `done(null, ...result)` itself, so a
  `validate` that also calls `done` invokes it **twice**: once with the user and once with
  `undefined`. Passport reads the second call as a failure and re-enters
  `OptionalJwtAuthGuard.handleRequest` with no user, which marks the request public — the staff
  calendar is then served redacted while `request.user` still looks correct. Returning
  `[user, iat]` is what the wrapper's `Array.isArray` branch is for: it becomes
  `done(null, user, iat)`. Found only by running the e2e journey (#254): every unit and
  integration spec passed, because they authenticate through `/auth/me`, which does not read
  `request.isPublic`. The regression is pinned by the cookie test that reads `GET /bookings` and
  asserts `personName` survives.
- **A `validate` that returns a Promise is fine; one that passes it to `done` is not.** Same
  rule from the other side: `done(null, somePromise)` sets `request.user` to a `Promise`, so
  `RolesGuard` reads `role` off it, finds `undefined`, and refuses every role-restricted route
  for every caller — a silent `403`. `jwt.strategy.spec.ts` asserts the resolved value is not a
  `Promise`.
- **The `User` schema carries `role`.** `libs/models/user.model.ts` declares it and
  `users/schemas/user.schema.ts` enforces it as required with no default (T007, #11). A
  default would have been a silent privilege decision: `ADMIN` makes every unroled user an
  administrator, `EMPLOYEE` grants the least-privileged role to a caller who meant something
  else.
- **The JWT payload carries `role`, and it must come from the database.** `RolesGuard` reads
  the role off `request.user`, which `JwtStrategy` builds from the payload, so a token minted
  without a role lets an administrator in but refuses every role-restricted route to everyone.
  `JwtPayload.role` is required, which is what makes that a compile error rather than a silent
  `403`. The sign-in handler takes it from the stored user and never from the request body — a
  body-supplied role would let any caller mint an administrator token.
- **`JwtPayload._id` is a `string`; a hydrated `user._id` is an `ObjectId`.** It worked
  untyped because JSON serialisation converts the `ObjectId` to its hex string, so the token
  was already a string and only the type was wrong. Annotating the payload surfaces it as
  TS2322; `String(user._id)` is the fix.
- **`@Roles` on the class is what makes a new route restricted by default.** `RolesGuard` uses
  `getAllAndOverride`, so a route-level `@Roles` overrides the class one and a route without
  any inherits it. `UsersController` relies on this (T015): every route is administrator-only,
  and the integration spec fails with `200` where it expects `403` if the decorators are
  removed. `ClientController` (T025) uses the same shape with a wider class default
  (`@Roles('OFFICE','ADMIN')`) and narrower route overrides (`@Roles('ADMIN')` on the writes),
  and `BuildingController` is `@Roles('EMPLOYEE','OFFICE','ADMIN')` with the same
  administrator-only writes — so "read for staff, write for admin" is one class decorator plus
  three route decorators, not five per-route decisions.
- **The role matrix is asserted per role, and an administrator-only row must refuse the
  *office* role as well as the employee (T046, SC-001).** An earlier round of specs proved an
  employee's `403` on the approve, archive, conflicts and facility-write rows and stopped
  there, which leaves the office role untested: it is the one role that sits between employee
  and administrator on several rows and the one most likely to be accidentally admitted by a
  `@Roles('ADMIN')` widened to `@Roles('OFFICE','ADMIN')`. Every administrator-only row now
  carries an office refusal, and the success half of each row is proved too — the users create
  and single read, the client single read, the facility single read for each staff role, the
  booking single read, and the CSV export — rather than inferring them from a neighbouring
  route that shares the decorator. A decorator that is attached is not the same claim as a
  decorator that is attached *and* produces the right status on each route.
- **An unauthenticated write is `401`, not `403`, even on a route whose `@Roles` is narrow.**
  The route-level `@Roles('ADMIN')` does not replace the class-level `AuthGuard('jwt')`, so the
  credential is checked first: an absent token answers `401` before `RolesGuard` ever reads a
  role. The clients and facilities writes and the booking delete now pin that, the same
  authentication-before-authorisation order the users spec pins.
- **A new `@Roles` on a controller breaks every unit spec that boots it with only
  `overrideGuard(AuthGuard('jwt'))`.** The real `RolesGuard` then runs, reads the (absent) role
  off the stub request and answers `403` before the handler is reached, so a spec about route
  matching or handler wiring fails for an unrelated reason. `delete-routes.spec.ts` and
  `client.controller.spec.ts` both had to add `.overrideGuard(RolesGuard)`. When you attach
  `RolesGuard` to a controller, grep the specs that construct it and stub the guard where the
  spec is not itself about authorisation — the integration spec is where the role rule belongs.
- **The last active administrator is protected in `UserService`, and the role comes from the
  database (T015).** `removesLastAdministrator` reads the target's *stored* role — a
  request-supplied role would let the rule be skipped by a body that claims the target is not
  an administrator — and answers `409` when the change would deactivate it or move it off
  `ADMIN` and no other active administrator remains. It fires only on a demotion or a
  deactivation (`changes.role !== 'ADMIN'` / `changes.active === false`), so a rename of the
  sole administrator is allowed. The `countDocuments` excludes the target, so "another one
  remains" is one query rather than a read-then-count. `DELETE` is still a hard delete; the
  contract recommends deactivation (`PUT ... {active: false}`) so booking audit references
  survive, but the hard delete is refused for the last administrator rather than silently
  becoming a deactivation.
- **`RolesGuard` returns `403`; `AuthGuard('jwt')` returns `401`.** A guard that returns
  `false` makes Nest answer `403`, so an authentication stand-in must *throw*
  `UnauthorizedException` to reproduce the real `401`. A double that returns `false` lets a
  "not authenticated → 401" assertion pass while the real stack answers `403` — the
  integration spec comments this explicitly.
- **Sign-in answers one message for every rejection, and the message is not the only
  channel.** Unknown e-mail, wrong password and deactivated account all return `401 Invalid
  e-mail or password`. The distinct messages came from `handleAuthErrors`, a *second*
  mapping layer: the service could have thrown a generic message and the mapper would have
  rewritten it to "That email is not registered" anyway. Fixing only the service is not
  enough — the mapper is out of that path now and its two branches are deleted, because a
  dead branch that names the failing field is an invitation to reuse it. The unknown-address
  path also compares against a dummy bcrypt hash, so it does not return measurably faster
  than the wrong-password path; the timing is the same oracle the message was. The
  per-rejection `reason` still reaches the log (`auth.sign_in.rejected`).
- **`handleUserWriteError` (was `handleAuthErrors`) is the user-write mapper, not an auth
  one.** It is used only by `UserService`. Its "validation errors" branch was **dead**: it
  tested `message.includes('user validation failed')`, but Mongoose capitalises the model
  name, so the real message is `"User validation failed: ..."` and a validation failure
  returned the raw driver message (field path included) to the client. It now matches
  `err.name === 'ValidationError'`. This was found by writing the spec for the file, not by
  reading it — the branch looks correct at a glance.
- **`/auth/me` reads the account the strategy already loaded, not the token.** `role`,
  `city` and `buildings` come from the database, so an administrator's change to an account
  shows up on the next request instead of when the token expires. It is guarded with
  `AuthGuard('jwt')` and reads the user through `@CurrentUser()`.
- **The credential is a cookie, and sign-out revokes (#254).** The browser's session is the
  `book-space.session` cookie (`HttpOnly`, `SameSite=Strict`, `Path=/api`, `Secure` when the request
  arrived over TLS); `SessionStore` holds the user and never a token. `POST /auth/sign-out`
  increments the account's `tokenVersion`, so every token minted before it is refused — and it is
  `POST` because a `GET` that logs a user out is a link an attacker can put in an `<img>`. The
  decision record is `specs/001-booking-platform-rewrite/session-model.md`; the integration spec
  asserts the revocation rather than the old "still valid" behaviour.
- **`tokenVersion` is the only revocation a stateless token has, and it is account-wide.** It is in
  the payload and on the user; `validateUser` compares them (`?? 0` on both sides, so a deploy
  revokes nothing and the first sign-out invalidates the pre-upgrade tokens). `$inc`, not a
  read-then-write. Signing out on a phone therefore also ends the desktop session — deliberate, and
  documented, because a per-device list is a session table this deployment has no use for.
- **A state-changing request that carries the session cookie needs `X-CSRF-Token`.** `CsrfGuard` is
  the one global `APP_GUARD` in `SecurityModule`: the rule covers every write, so a per-route list
  is a list somebody forgets to extend. It exempts a bearer caller and an anonymous one, because a
  browser never attaches `Authorization` on its own and an anonymous request has no session to
  forge. The token is a separate readable cookie, never a copy of the session token.
- **`Secure` follows `request.secure`, never `NODE_ENV`.** webpack bakes `process.env.NODE_ENV` into
  the bundle, so a `NODE_ENV` check would mark the cookie `Secure` in the e2e run that serves it
  over http and the browser would silently drop it — the sign-in would look successful and every
  later request would be anonymous. `request.secure` follows `X-Forwarded-Proto` and `trust proxy`.
- **The session cookie is `Path=/api`, the CSRF cookie is `Path=/`, and the difference is
  load-bearing.** `document.cookie` only returns the cookies whose path matches the *document's*
  path, and the app's documents are at `/` and `/sign-in` — so a CSRF cookie scoped to `/api` is
  invisible to the interceptor that has to echo it, and every write from the UI answers `403`. A
  server-side spec cannot see this; the e2e journey can. A clear needs the path the cookie was set
  with, which is why there are two clear builders.
- **The cookie names live in `libs/models/session.model.ts`.** The server sets them and the UI reads
  one of them; a name only one side spells correctly is a session that never arrives. `readCookie`
  is there for the same reason — one parser, two callers, and a suffix match (`xbook-space.csrf`)
  must not be read as the real cookie.
- **`iss` and `aud` are signed constants, not settings.** `book-space` / `book-space-api`; the
  strategy verifies both, so a token minted by a sibling service sharing `JWT_SECRET` is refused. A
  per-environment value would make a staging token valid in production.
- **`serializeUser` is what keeps the hash out of `/auth/me`, and it accepts `IActingUser`.**
  The `@CurrentUser()` parameter is typed `IActingUser` (id, e-mail, role), which is all an
  authorisation decision needs; the serialiser is called with it and drops `password` by
  allow-list. A spec that wants to prove the hash is dropped has to build an `IUser` — a
  hydrated document — because `IActingUser` does not declare a `password` field at all.
- **`OptionalJwtAuthGuard` authenticates without requiring a credential, and refuses a bad
  one.** `GET /api/bookings` is the public calendar *and* the staff calendar — one resource at
  two levels of detail — so the guard runs the JWT strategy when a token is present and lets
  the request through when there is none. It is overridden on `handleRequest`, not
  `canActivate`: a malformed or expired token must not be downgraded to anonymous, or a
  caller whose session just ended gets a silently redacted calendar instead of a `401`.
  Whether a credential was *presented* is the only thing that separates "absent" from
  "invalid", so it is checked explicitly rather than inferred from the absence of a user — and
  it is checked for **both** credentials, the session cookie (#254) and the bearer header,
  because a browser sends only the cookie. A refused cookie is also **cleared** on the way out:
  a browser keeps presenting one until it expires, so leaving it would make every later request
  `401`, the public calendar included.
- **`overrideGuard(AuthGuard('jwt'))` does not cover a subclass.** `OptionalJwtAuthGuard`
  extends `AuthGuard('jwt')`, so a spec that overrides only the base class leaves the real
  guard in place and the request is answered `401` before reaching the controller. Both must
  be overridden. This is the same shape as the `RolesGuard` note above: the guard most likely
  to be missed is the one attached to the route you just changed.
- **The public booking scope is one boolean, not two decisions.** `BookingController` computes
  `staff` once and uses it for both the query filter and the response shape. Computing the
  filter from the user and the shape from the request is what served a restricted query's
  results *unredacted* when the two inputs disagreed — a hole the unit spec's fail-closed
  cases caught, not review. Both inputs are fail-closed: `request.isPublic` must be exactly
  `false` and the user must carry a recognised role, so an unmarked request and a user with no
  role both read as public.
- **`serializePublicBooking` deletes five named fields and goes through `toJSON`.** The list
  is a `const` tuple asserted one name at a time, because a redaction list that is wrong is a
  data leak and a count assertion would not catch a missing name. `clientId` is one of the
  five: it is a foreign key into the client records, so leaving it in lets an anonymous caller
  enumerate clients (issue #20). It spreads `toJSON()` rather
  than the document: Mongoose data lives on internals, so spreading a document directly yields
  the schema's internals, not the fields. Assert against the raw response *text* in an
  integration test — a field present but `undefined` still travels, and `toHaveProperty`
  does not see it.
- **`validateUser` re-checks `active`, not just the signature.** Sign-in already refused an
  inactive account, but a token lives for a day, so an account disabled after its token was
  issued kept working until the token expired. Found by the integration case that deactivates
  a user and re-uses the token it already holds. `=== false` rather than a falsy test, so a
  legacy document with no `active` field stays active.
- **The booking schema now carries `nick`, `discount`, `extraOptions` and `selectedOptions` (T010).**
  `nick` is required (3–100) because the public calendar shows it in place of the redacted
  personal fields; a booking without it would be unlabelled to an anonymous caller.
  `discount` is an optional string validated against `^[0-9]{1,3}%$` in the schema *and* the
  DTO — the schema is what stops a direct write from storing `10`, the DTO is what answers
  `422` at the boundary. `extraOptions` is *derived*: the service sets it from
  `selectedOptions.length > 0` on create, and the DTO does not declare it, so a caller cannot
  supply a second, contradictory value. It is a stored boolean rather than a virtual because
  the legacy reporting reads it directly and a virtual is absent from a projection or an
  aggregation. The DTO no longer `implements Booking` for the same reason
  `building.dto.ts` does not: the request body and the stored document are deliberately
  different shapes (server-owned audit fields, the derived flag).
- **`BookingDto.bookedTimes` had no `@ValidateNested` (T011).** The field carried only
  `@ArrayMinSize(1)`, so the global pipe checked that the array was non-empty and nothing
  inside it — every per-slot rule (the `endHours`/`startHours` order, `participants`, the
  status enum) was absent on the create path, which is where the issue's crafted payload
  arrives. `PUT /bookings/{_id}/booked-times` was already covered because it attaches
  `ParseArrayPipe({items: BookedTimeDto})`, and that masked the gap: one route enforced the
  slot rules, the other wrote the same field without them. When a rule is attached to a
  route that names a DTO, check whether the *other* route that writes the field nests it.
- **The interval rule is cross-field, so it is a `ValidatorConstraint`, not a single-property
  decorator (T011).** `endHours > startHours` compares two siblings; `@Min` compares against a
  constant. `AfterStartHours` returns `true` for a non-`Date` value so a malformed field gets
  one message (`@IsDate`'s) rather than two for the same problem. The schema repeats the rule
  as a `function`-form `validate` so `this` is the subdocument — an arrow function has no
  `this` and would compare against `undefined`. The DTO is the boundary (`422`); the schema is
  what stops a migration or a script writing an inverted interval directly.
- **The schema file was renamed `booked-time.schemta.ts` → `booked-time.schema.ts` (T011).**
  The misspelling was load-bearing only in import paths; the rename used `git mv` so the
  history follows. `jest.config.ts`'s coverage comment referred to the old name and to the
  file as a blocker for a `bookings/**` threshold group — it now has a spec.
- **A per-file coverage group cannot be set for `bookings/` yet.** Jest applies a glob
  threshold to each matching file, and `models/booking-query.dto.ts` measures 75% branches
  (the `BooleanQuery` transform's guard arms). That is unrelated to the booking domain rules,
  so a `bookings/**` group would fail on a file T045 owns. The two schema files that blocked
  it earlier cleared with T011: `booked-time.schema.ts` gained its spec and
  `booking.schema.ts` reaches 100% because the nested validation executes its validators.
- **The booking indexes are asserted against a real `mongod`, not the schema object.** A
  declared index, a built index and an index the query planner actually picks are three
  different claims; `booking-indexes.integration.spec.ts` proves all three via `listIndexes()`
  and `explain('queryPlanner')`. `reset()` drops the database and the indexes with it, so
  `createIndexes()` runs before each test. The recency index is `{createdAt: -1, _id: -1}`,
  not `{createdAt: -1}` as `data-model.md` wrote it: `createdAt` alone is not a total order,
  so two bookings created in the same millisecond could swap between pages.
- **A raw-driver call inside an integration spec does not type-check against
  `Model<Booking>`.** `create` and `find(...).explain(...)` use shapes the hydrated-document
  overloads reject (`TS2769`, `TS2352`), and `nx test` fails the whole suite to run because of
  it. Declare the three methods the spec touches as a local structural type and cast only the
  index key, rather than widening to `any` or pretending the document type fits.
- **A boolean query flag inverts under `enableImplicitConversion`.** The global pipe runs with
  `transformOptions.enableImplicitConversion`, which coerces a query string with
  `Boolean(value)` — and `Boolean('false')` is `true`. So a bare `@IsBoolean() archive?: boolean`
  turns `?archive=false` into `true`, and the filter silently asks for the opposite of what was
  sent. A `@Transform` that reads the callback's `value` does **not** help: `value` is already
  coerced by the time the transform runs. Read the raw source instead — the callback's `obj[key]`
  is still the string. `@BooleanQuery()` in `booking-query.dto.ts` is that transform; it is
  applied to `accepted`, `archive` and `all`. `booking-query.dto.spec.ts` drives the real
  `ValidationPipe` (a hand-built `plainToInstance` would not reproduce it).
- **`GET /bookings` returns an envelope, and a public caller must name a period.** The list
  answers `{items, total, page, limit}` (the `IPaginated` shape), not a bare array; `total` is a
  separate `countDocuments` on the same filter, so it is the pre-pagination count. An anonymous
  request without both `from` and `to` is `422` (`BookingRangeRequiredError` →
  `UnprocessableEntityException`), because the unbounded read is the exposure issue #26 names.
  Staff default to the current academic year; `all=true` is administrator-only and refused with
  `403` for anyone else. The period matches `bookedTimes.day`: a booking is included when at
  least one scheduled slot falls inside the inclusive range, regardless of `createdAt`. The
  `items` are redacted for a public caller, never the envelope — redacting the envelope would
  drop the paging fields.
  Specs that hit `GET /bookings` anonymously (`error-mapping.spec.ts`,
  `bookings.integration.spec.ts`) must now pass a period.
- **Booking ownership is an exact identity on `createdBy`, and the acting user's `_id` is an
  `ObjectId`.** `canModifyBooking` (T017) compares the booking's `createdBy` against the
  caller's id or e-mail with `ownsRecord`, which fails closed on an empty identity on either
  side. Two traps: (1) the `_id` on a real request is a hydrated document's `ObjectId`, not the
  `string` `IActingUser` declares, so `normalise` reads it as `''` and denies the record's own
  creator unless it is `String()`-converted — a string-only unit test passes and only the
  integration spec catches it; (2) the update route takes `Partial<BookingDto>`, a mapped type
  erased at runtime, so the global pipe whitelists nothing and the *service* has to strip
  `createdBy` or a caller reassigns ownership of a booking to themselves.
- **Conflict detection is pure and lives in `bookings/conflicts/conflicts.ts` (T018).** The
  overlap test is *strict* inside-or-contains, so a touching interval (`end === start`) is not a
  conflict; `day` is compared as an instant, matching the legacy `checkDay`, so a "same local
  calendar day" rewrite would diverge from the SC-002 reference. An accepted booking is excluded
  as a *reported* id but still participates as a comparison target — only the reported booking
  has to be unaccepted. `conflicts.spec.ts` holds an independent transcription of the legacy
  algorithm and asserts agreement over 200 generated sets; do not "simplify" it by importing the
  new code from both sides, which would prove nothing.
- **`GET /bookings/conflicts` must stay declared before `@Get(':_id')`.** Express matches routes
  in declaration order, so the reverse order makes `conflicts` a booking id and answers `500` on
  the `ObjectId` cast instead of the conflicts. `@Roles('ADMIN')` is on the route, not the class:
  the rest of `BookingController` is public or any-authenticated.
- **Approval-time conflict detection is `findConflictsWith(target, others)`, not
  `findConflictingBookingIds` (T020).** They answer different questions. The counter reports every
  unaccepted booking that overlaps another in the facility-month, and skips an accepted booking as
  a *candidate*. Approval is about *one* booking: only the bookings that overlap it matter, and an
  already-accepted booking is exactly the one that cannot be double-booked, so it counts as a
  conflict. `findConflictsWith` compares `target` regardless of its own `accepted` flag (the flag
  still holds its previous value while the decision is made) and never excludes an accepted
  `other`. Do not "unify" the two by adding a flag to `findConflictingBookingIds`; the two
  exclusion rules are opposite, and the unit and HTTP specs pin each.
- **The `409` on a conflicted approval carries the conflicting ids, and the global filter had to
  learn to pass a body through (T020).** `ErrorExceptionFilter` narrows every error to
  `{statusCode, message, error}`, which cannot hold `conflicts`. `StructuredHttpException`
  (`config/structured-http-exception.ts`) carries its body whole and the filter returns it
  verbatim — but only below `500`, so it can never be used to smuggle a driver message out. A
  `409` is a *client* error and is not opaque; a 5xx still is.
- **`POST` defaults to `201` in Nest, and the contract says `200`.** The approve and archive
  routes return the updated booking, not a created resource, so each needs `@HttpCode(HttpStatus.OK)`.
  The integration spec asserts `200`; without the decorator it answers `201` and the assertion
  fails for a reason unrelated to the behaviour.
- **The approve/archive body DTOs are concrete classes, not `Partial<...>`.** `ApprovalDto`
  (`accepted`, optional `force`) and `ArchiveDto` (`archive`) are declared so the global pipe's
  `whitelist`/`forbidNonWhitelisted` see a type; a mapped type is erased to `Object` at runtime
  and would let an unknown property through. The controller supplies `force ?? false` — the pipe
  does not require `force`, and a service that treated a missing value as consent would approve a
  conflicted booking silently.
- **`modifiedBy`/`modifiedAt` are written by the decision routes with the update, not by a schema
  hook (FR-016, T020).** The stamp and the flag are one `findOneAndUpdate`, so a concurrent change
  between a read and a write cannot lose the audit fields. The booking schema now declares both
  (they were absent), so a test that seeds them reads them back rather than finding Mongoose
  dropped the fields.
- **`updateBooking` strips `accepted` and `archive` as well as `createdBy` (T020).** The generic
  `PUT /bookings/{_id}` takes a `Partial<BookingDto>` body, which declares both flags, so an
  owner could set `accepted` there and skip the conflict check the approve route enforces — the
  same field would be guarded on one route and open on the other. The strip can leave the update
  empty (a caller who sent only `accepted`), and MongoDB rejects an empty update document, so the
  service returns a no-op success rather than a `500`. The approval integration spec pins that a
  generic update cannot change `accepted`.
- **The booking size is validated against the facility's allowed sizes on write, and only when
  the facility resolves (T052, FR-031).** `bookings/size/size-rule.ts` is the pure rule;
  `BookingService.assertSizeOffered` looks the facility up by `{place.place, city}` and throws
  `422` when the size is not in its `sizes`. A missing facility is *not* a size error — it is
  left to T059 (#126), which owns referential integrity; treating it here as a size failure
  would reject every fixture that uses a placeholder facility name (`hala`, `Hala`, `Sala A`)
  and report the wrong problem. On update the rule reads the *effective* pair: a body that
  changes only `size`, only `place`, or both is checked against the facility that will actually
  be stored, so the read happens only when the body touches `size` or `place`. The lookup builds
  its filter as a plain `Record<string, unknown>` rather than `FilterQuery<Building>`: `city` is
  a `string` on the booking but an enum union on the building, and Mongoose's overloads reject
  the wider type (`buildBookingQuery` does the same). `booking-size.integration.spec.ts` iterates
  every seeded facility and proves both the accept and the reject path over HTTP.
- **A booking whose own slots overlap is accepted and warned, not refused (T053, FR-012).**
  `bookings/slots/intra-booking-overlap.ts` reuses the booking-versus-booking `slotsConflict`
  predicate, so "overlap" means the same thing on both checks and a touching interval
  (`end === next start`) is not one. The legacy form warned ("Niektóre godziny rezerwacji
  konfliktują ze sobą") and let the request through, so the server does the same and records
  `booking.create.intra_overlap` / `booking.booked_times.intra_overlap`. The rule is attached
  to *both* routes that write `bookedTimes` — create and the replacement — because a rule on
  one route and absent on the other is the recurring defect here. `spec.md` FR-012 and §5
  Edge Cases, and `data-model.md`, carry the decision.
- **A `conflicts/**` coverage group was added with T018 (SC-008).** Like `authorization`, it takes
  its files out of the `global` pool, so the global figure is measured without it — re-derive it
  from the per-file rows, not the report's `total`.
- **Conflict detection keys on the slot day, not the stored `month` (T054, #121).** The legacy
  rule gated the comparison on `currentBooking.month === b.month`, and `month` is derived from the
  booking's **first** slot. A booking whose slots straddle a month boundary (30 Sep + 2 Oct) thus
  carried one scalar and its cross-boundary slot was never compared against bookings in the month
  it crossed into — a *missed* conflict, which is the defect #58 recorded. `bookingsConflict` now
  compares only the slots, which is sound because two slots can only overlap when they share a
  day; the day test subsumes the month gate everywhere the gate was correct. Both conflict queries
  scope by `bookedTimes.day`: the counter (`GET /bookings/conflicts`) takes a `from`/`to` **date
  range** rather than a 0-based `month`, and the approval check uses the target's own day set
  (`$in`). The stored `month` is now a documented denormalised hint nothing reads; it is kept only
  because the migration tool (T041) and the UI form (T035) still carry it. The
  facility-month index is replaced by `{place.city, place.place, bookedTimes.day}`.
- **The SC-002 oracle keeps the legacy month gate, and the generator must stay inside the domain
  it got right.** `conflicts.spec.ts` transcribes the legacy algorithm *including*
  `current.month === other.month`, so its `booking` inputs carry no month and `asLegacy` stamps
  each with the first-slot-derived month at comparison time. The generated sets are all
  single-slot, so a generated booking's legacy month always matches its day and the two agree; a
  *crossing* booking would disagree with the oracle by design, so those cases are named tests that
  assert the legacy transcription misses what the corrected rule finds (month and year boundary)
  rather than generated. Do not "simplify" by removing the month gate from the transcription or
  by generating crossing bookings — either removes the contrast that pins the correction.
- **`POST /bookings` is public, and the RODO rule lives in the service, not the DTO (T023).**
  The route runs `OptionalJwtAuthGuard`, so an anonymous visitor can submit; the controller
  passes `request.isPublic !== false` to the service and the service requires
  `rodoAcknowledgement: true` only for a public caller. The DTO declares the field *optional*
  because `whitelist` would otherwise strip it before the service could read it — a `@IsBoolean`
  that is not declared is not validated, it is removed. Staff entering a booking on a tenant's
  behalf are exempt, matching the legacy staff path. The acknowledgement is stored on the
  booking, so the consent is provable rather than merely required.
- **`accepted` and `archive` are no longer in `BookingDto`, and the create path forces them
  (T023).** They are administrator decisions taken on the approve/archive routes, so leaving
  them in the create body let a public submission set `accepted: true` and skip the conflict
  check. The service writes `accepted: false, archive: false` regardless of the body; the
  contract keeps the two on the `Booking` *response* shape only. The existing create specs that
  still sent the flags now get a `422` from `forbidNonWhitelisted`, which is the intended signal.
- **A PR that is green on its base can be red once a sibling PR merges.** T052 (#152) and T023
  (#148) each passed CI on the pre-merge `main`, but T023 changed `createBooking` to take a third
  `isPublic` argument and removed `accepted`/`archive` from `BookingDto`, and T052's specs were
  written against the old shape. Merging them in sequence left `main` red — a *semantic* conflict
  the text merge cannot see, because the two changes touch different lines. When two open PRs
  touch the same method signature or request body, merge one, rebase the other, and re-run tests;
  do not trust each PR's own green run.
- **`updateBooking` stamps `modifiedBy`/`modifiedAt` after the empty-body check (T023).** The
  stamp must come *after* the "strip left nothing" early return, or a no-op request becomes a
  write that only records who asked for nothing. Stamping is what makes the generic update
  attributable like an approval (FR-016).
- **All instant↔civil-calendar conversion goes through `@booking/date-time` (`libs/date-time`,
  T019/T055, R4).** It moved out of `apps/server/src/app/utility/facility-time.ts` so the API
  *and* the UI import one implementation; a copy in each app is the drift R4 exists to prevent
  and it stays invisible until the two disagree on a DST day. It uses
  `Intl.DateTimeFormat('Europe/Warsaw', {hourCycle: 'h23'})`; the `h23` is load-bearing —
  the default cycle reports local midnight as hour `24`, which shifts every day boundary. Do not
  replace it with a fixed `+1`/`+2` offset or a "same UTC calendar day" test: `startOfFacilityDay`
  returns `23:00Z` the day before spring-forward and `22:00Z` the day before fall-back, and the
  spec pins both. `addFacilityDays` preserves the *wall-clock* hour, so a day is 23 or 25 hours
  long across a transition — that is the point, not a bug.
- **Cyclical expansion is `bookings/cyclical/cyclical.ts` and its count is `floor(days/7) + 1`
  (T019).** The rule is "slots on `startDay` and every 7 days after, keeping each slot day not
  after `endDay`", both endpoints inclusive. The legacy `do/while` over `round(days/7)` emitted one
  extra occurrence for every sub-week range; `cyclical.spec.ts` contrasts the two counts so the
  off-by-one cannot come back. `expandBookingTimes` throws `RangeError` when `endDay` precedes
  `startDay`, and `endHour` may be `24` (local midnight at the end of the day).
- **A per-directory threshold group removes its files from `global`.** Jest's `global` key
  aggregates only the files no *more specific* glob key matches, and the `coverage-summary.json`
  `total` row still counts everything. So with `'**/src/app/authorization/**/*.ts'` at 80, the
  `global` figure is measured without `authorization/` — at 100% it lowers the global number.
  Reading `total` (87/87/71/86) and setting `global` to that makes the run fail with "does not
  meet global threshold" while the printed report looks like it passes. Derive the floor by
  summing the per-file rows that do not match the specific glob.
- **Test scaffolding is excluded from coverage** (`/src/testing/`). It is ~98% covered by its
  own spec, so counting it inflated the global figure from 54.18% to 67.44% without a line of
  production code changing.
- **The reference seed is idempotent by upsert, not by "insert if empty" (T012).**
  `ReferenceDataService` (`buildings/seed/`) matches each facility on the `{city, property}`
  key the schema already declares unique, so a second run leaves twelve documents and a
  *partially* seeded database is completed rather than skipped. An "is the collection empty?"
  guard looks equivalent and is not: it skips the whole seed the moment an administrator has
  created one facility by hand. The constant (`facility-seed.ts`) is authoritative, so the
  seed `$set`s every field and reverts an edit — which is why the `onApplicationBootstrap`
  hook runs only when `SEED_REFERENCE_DATA` is the exact string `true`. Do not route that flag
  through `validateEnv`: `enableImplicitConversion` coerces with `Boolean(value)` and
  `Boolean('false')` is `true`, so a boolean field would turn the seed on whenever the
  variable was present at all (same trap as the query-flag note above).
- **The reference seed's contacts are synthetic, and a spec keeps them that way (#314).**
  `facility-seed.ts` carries `@example.com` inboxes, `600 000 00x` numbers and five generic Polish
  names, because the legacy constant it was transcribed from held five identifiable municipal
  employees, four personal Gmail inboxes and four mobile numbers. A sample seed that ships someone's
  mobile number is not sample data, and a screenshot makes it far more visible than a constant does.
  The shape is kept deliberately — nine digits in the legacy grouping, one inbox per city, the same
  employee count per facility — so the display and the field widths are still exercised;
  `facility-seed.spec.ts` asserts the `@example.com` suffix, the phone range and the exact employee
  roster, so re-transcribing the legacy constant fails instead of quietly returning. **The history
  still contains the legacy values**: removing them from `HEAD` is not the same as removing them from
  git, and the decision between a history rewrite and accepting the exposure is the owner's.
- **`street`/`zipCode` on a facility are optional, and that is deliberate (T012).** Neither
  `spec.md` §4, FR-009 nor the legacy `building-data-const.ts` carries a facility address —
  the only municipal address in the legacy repository is SISK's own office in the footer.
  Both fields were `required` because the building schema was copied from the client schema,
  error strings included ("Please add client street"). Requiring them would have forced the
  seed to invent twelve addresses, so they are optional in the schema, DTO, contract and
  `data-model.md`. `spec.md` §4's per-city tables, CHK004 and the legacy constant all list
  **twelve** facilities; §1's introduction said "13" and was corrected to match.
- **`ui-e2e` is now part of the CI gate (T047).** The generated stub is gone; the project
  runs three P1 journeys (`public-journey`, `staff-auth`, `admin-approval`) against the real
  stack. The harness (`apps/ui-e2e/src/support/backend.ts`) starts an ephemeral
  `mongodb-memory-server` and spawns the *built* `dist/apps/server/main.js` in
  `setupNodeEvents`, and the browser reaches it through the `/api` proxy the dev server
  carries (`apps/ui/proxy.conf.json`). Seeding is exposed as Cypress tasks because a spec runs
  in the browser and cannot open a database connection; each spec resets the seed in
  `beforeEach`. `server-e2e` is still not gated — it is a different project and T047 covers
  only `ui-e2e`.
- **The `ci` configuration serves the production UI bundle through `ui:serve:production`, not
  `ui:serve-static`.** `@nx/web:file-server` cannot do both: its `spa` option makes a single
  404-fallback proxy and the `/api` proxy then swallows the deep links, so `cy.visit('/sign-in')`
  answers `404` from http-server rather than the SPA. It also cannot read the UI's structured
  `outputPath` (`{base, browser}`) — `getBuildTargetOutputPath` passes the object straight to
  `path.join` and dies with `The "path" argument must be of type string`. The Angular dev
  server serves the production build *and* honours `proxyConfig`, so it is the correct target
  for a headless CI run. The e2e job needs `xvfb-run` for Electron.

## CI

`.github/workflows/ci.yml` runs lint, unit tests, build, the P1 journey end-to-end tests and a
client-bundle secret scan on every PR, then a `gate` job that fails unless all of them passed.
The e2e job (`xvfb-run -a yarn nx e2e ui-e2e --configuration=ci`) boots its own `mongod` and
the built server, so it needs the same `MONGOMS_DOWNLOAD_DIR` cache as the unit-test job.

- **The client-bundle secret scan is `tools/scan-bundle.js`, and the pattern list lives there.**
  It was inlined in the `secrets` job and in `quickstart.md`, two copies that had already
  drifted: both omitted the EmailJS `template_` ids and the Gmail rule SC-007's issue names.
  The script is the single copy now and both places call it. `scan-secrets.js` is a different
  check — it scans *source* for a real credential and allows placeholders; `scan-bundle.js`
  scans a *build* and allows nothing, because a public bundle has no legitimate reason to carry
  any of these strings. Do not merge them: the placeholder exception is what makes the source
  scan usable and would make the bundle scan useless.
- **The list read is proved index-served, not just fast.** `performance.integration.spec.ts`
  (T050) seeds a year of bookings and asserts the query plan contains `IXSCAN` and no
  `COLLSCAN`. Walk the whole `inputStage` chain to find it — `LIMIT`→`FETCH`→`IXSCAN` is three
  levels, so reading only the top two stages reports no index and the assertion fails on a
  correct plan. The wall-clock bounds are the specification's own 2 s/3 s targets, an order of
  magnitude above the measured value, so a failure is structural rather than a slow runner.

## Branch ruleset

`main` is protected by the `OpenHandsBookSpace` ruleset (id 26131068): deletion and
non-fast-forward blocked, PR required, and the single `CI` check required. Require `CI`
alone — the `gate` job already aggregates lint, test, build and secrets with `if: always()`,
so listing the four sub-checks individually is redundant and, if a job is ever renamed,
leaves a check that can never be satisfied.

Three things that are easy to get wrong:

- **`git push --dry-run` does not validate rulesets.** It reports success while the real
  push is rejected. Do not use it as a gate in scripts.
- **The ruleset has `bypass_mode: always` for Repository admin**, so CI does not actually
  block a direct push to `main` by an admin. It protects against accidents, not against you.
- **Testing a bypass-enabled rule with a bypass-enabled token is self-defeating.** The push
  succeeds, so the test proves nothing about the rule. Read the ruleset config via
  `GET /repos/{owner}/{repo}/rulesets/{id}` instead of pushing to `main`.

## Issue closure

- **A `Closes #N` line is not evidence the work landed.** PR #131 was titled "Add roles to
  the users schema and restrict the users endpoints to administrators (T007, T015)" and
  carried "Closes #11 and closes #15" — the second was copied in without the task. Issue #15
  (T011) read `closed / completed` for two days while `booked-time.schemta.ts` was still
  misspelled and unvalidated on `main`. When resuming from a closed issue, open the closing
  PR's diff and confirm it touched the files the issue names; do not trust the issue state.
  `git log --oneline -- <path>` is the check that cannot be fooled by a stale issue.
- **Batch the closes-line to the tasks the PR implements, not to the slice it sits in.**
  #131 covered T007/T015 and named #15 as well; #98 (`#78–#81`) and #99 (`#87,#88`) batched
  correctly and their tasks were all genuinely done. A PR that closes four issues is fine;
  a PR that closes an issue it does not implement is the defect.
- **Closing by hand is the other way a task state drifts.** #74, #90 and #91 have no
  referencing PR at all — an administrator closed them after verifying the work by hand.
  All three were genuinely done, but there is no automated evidence: verify against the tree
  (`project.json` executor, `.nvmrc`/`engines`/Dockerfiles, `env.validation.ts`) rather than
  the issue's state.
- **A `Refs #N` line with no close is the third drift, and the honest one.** PR #130
  (`2f8063e`) landed `RolesGuard`, `@Roles` and `@CurrentUser` and wrote "Refs #49, #18, #21.
  Does not close them: see Scope below" — it built the *primitives* and deferred the wiring to
  T007/T015/T016/T025. That was correct at the time, so #18 (T014) stayed open and `tasks.md`
  kept T014 unchecked, while `AGENTS.md` and the matrix notes describe the guard as landed.
  The two are not in conflict: the primitive exists, the task is the primitive *plus* its
  application, and only the former was on `main`. When a task is described as landed in one
  artefact and open in another, read the PR's Scope section — the answer is usually "landed
  in slices", and the check is whether the *later* slices exist in the tree. Here they do
  (T007 `role`, T015 users, T016 public read, T017 ownership, T025 client/facility writes),
  so the task is genuinely complete and only its bookkeeping lagged.
- **A task identifier is an issue title, so two artefacts can collide on one.** `tasks.md`
  defined `T061` as "notify the applicant on approve/reject" while issue #128 held `T061` for
  the Polish copy catalogue, and `contracts/notification-templates.md` called the same
  notify-applicant work `T060` while `tasks.md` gave `T060` to backup and retention — so the
  two documents disagreed with each other as well as with the issue. The notify-applicant task
  is now `T062`, `T060` is backup and retention and `T061` is the copy catalogue, matching the
  issue titles. Before adding a task, grep the whole repo (`tasks.md`, `contracts/`, `README`,
  `quickstart.md`, `research.md`, `data-model.md`) for the identifier, not just `tasks.md`;
  several `T05x` tasks were referenced in prose before they had an entry. The issue title is
  the authority, because that is what a `Closes #N` line resolves to.

## Public self-cancellation (issue #194, spec.md §9 Q2)

- **The applicant has no account, so the token is the identity.** A public create issues 32
  random bytes (`bookings/cancel/cancel-token.ts`), stores only their SHA-256 hash
  (`cancelTokenHash`, `select: false`), and returns the token **once** in the create response.
  It is never returned by a read, and the stored value cannot be replayed as a capability.
- **A wrong token and a missing booking are the same `404`.** `cancelByToken` looks the record
  up by id and compares the token against it rather than searching by hash: the id is in the
  link and the hash is indexed by nothing, so a lookup by hash would scan the collection on
  every attempt. Answering "exists, wrong token" separately would let an anonymous caller
  enumerate booking ids, which is the exposure the whole token exists to prevent.
- **Cancelling is a status transition, never a delete.** Every slot becomes `CANCELED` and
  `modifiedBy` records `applicant`, so the audit trail, the staff view and the conflict counter
  still see the record. A hard delete is the staff rejection route (#196), not this one. A
  booking the office has already acted on is refused with `409` carrying a `reason`
  (`accepted` / `resolved`), because the UI owns the wording and would otherwise have to
  pattern-match an English sentence.
- **The token travels in the body, and the link puts it in the URL fragment.** A token in a
  path or query string lands in an access log and in a `Referer`; a fragment is not sent to a
  server at all. `POST /bookings/{_id}/cancel` reads `{token}` from the body for the same
  reason — a `GET` cancel route would be triggerable by a link preview or a prefetch, which is
  why the UI never cancels on load.
- **The receipt e-mail is sent by the create path, best-effort.** `booking-created` carries
  `{{cancelLink}}` as a **required** variable, so a receipt with no way to cancel fails the
  render rather than shipping. `BookingService.sendCancellationLink` catches the send and logs
  `booking.cancel_link.failed`: the booking and the token are already committed, so turning a
  mail failure into an error would invite a resubmission and leave two identical requests
  behind. Without `PUBLIC_APP_URL` the link cannot be built, so the send is skipped and logged
  (`booking.cancel_link.skipped`) and the create still returns the token — the confirmation
  page keeps working in a deployment that has not set the origin.
- **`BookingsModule` imports `NotificationModule` for exactly this one send.** The applicant
  *decision* notification (T062) is still an explicit operator action and `BookingsModule` does
  not use it; the receipt is different because the token it hands back is useless if the page
  carrying it is closed. `NotificationModule` exports `NotificationService` for that.
- **The UI reads the token from the fragment and waits for a click.** `CancelBookingComponent`
  parses `#token=` out of the route fragment; the request is sent only when the applicant
  presses "Anuluj prośbę". Cancelling on load would make the link a one-click delete for
  anything that follows URLs, and an error page would be the first thing a visitor sees.
- **`cancel-request.cy.ts` is the P1 journey, and it needs `PUBLIC_APP_URL` unset to be
  deterministic.** The e2e stack sets no mail transport, so the create path's receipt send is
  skipped; the spec reads the token from the create response instead of from a mailbox.

## Angular UI conventions that are easy to break

- **A dialog is `ModalComponent` (native `<dialog>`), never a `<section role="dialog">` (T048,
  NFR-006/FR-039).** `showModal()` is what provides focus trapping, `Esc`-to-close, an inert
  background, a `::backdrop` and focus returned to the trigger; a hand-rolled box carries the
  `role` and none of the behaviour, which is a dialog only to a screen reader that cannot tell
  the difference. Six dialogs (the four bookings ones and the two clients ones) were hand-rolled
  until T048. The body is projected, so the caller keeps its own fields and buttons; the
  component owns only the chrome and the accessible name (`aria-modal`, and an `aria-labelledby`
  pointing at a heading rendered *only while open*, so a closed dialog adds no text to the
  page). `Esc` closes the element natively and the component forwards the resulting `close` as
  `(closed)`, which the caller must wire to clear its pending target — otherwise a dismissed
  dialog leaves stale state behind. The element is closed, not removed, because `close()` is
  what restores focus to the trigger. A confirmation that demands an answer is
  `role="alertdialog"`.
- **The icon set is Lucide, ISC, copied rather than installed (#218).** `shared/ui/icons.ts`
  holds the paths (from `lucide-static@0.562.0`, 24×24, 2px round stroke) with the licence notice
  in its header, and `README.md` records it again — ISC asks for the notice to travel with the
  copy, and a package dependency would pull a whole icon library in for twelve glyphs.
  `book-space-icon` renders one `<path>`: each Lucide `<circle>` is written as two arc commands,
  so there is no `innerHTML` binding for Angular's sanitiser to vet. The mode is `label` —
  absent is decorative (`aria-hidden`, no role, no name) and present is meaningful (`role="img"`
  + `aria-label`). Decorative is the default on purpose: an icon beside its own label is
  announced twice. A glyph-only control must pass a label, the same rule `ButtonComponent`'s
  `iconOnly` carries. `focusable="false"` is not decoration — an inline SVG in the tab order is a
  keyboard trap with nothing visible to explain it. Icons are `1em` square so they follow the
  text size; do not give one a fixed pixel size. The app had no emoji controls when #218 was
  written, so the work was the set plus the three places an icon earns its keep (the alert's
  four tones, the pagination chevrons, the sign-out `log-out`); row actions keep their words.
- **One alert and one pill, and the tone is an attribute (#217).** `AlertComponent`
  (`book-space-alert`) is the app's only message surface and `BadgeComponent`
  (`book-space-badge`) its only status pill; both carry the tone as `data-tone`, so a spec
  asserts the tone without parsing a class list and a re-colour is one rule. The alert renders
  an **icon and the text**, because colour alone is the NFR-006 defect — a red border says
  "error" to a sighted reader and nothing to anyone else. The icon is `aria-hidden` (the text is
  what is announced) and the role follows the tone: `alert` for `warning`/`danger` (a failure
  nobody hears is the failure mode worth defaulting away), `status` for `info`/`success` (a
  confirmation waits its turn). A caller may override `role`, but the default is the one that
  fails safe. The badge is text-first for the same reason: `bookingStatusTone` only colours the
  label, and `CANCELED` is `neutral` rather than `danger` — a cancelled slot is a decision, and
  `danger` is reserved for the approval warning and the conflict counter, where the operator has
  something to do. Do not hand-roll a `<p role="alert">` with a colour again: the four surfaces
  that did (sign-in, the booking request's three messages, the bookings notify pair and the
  server-error page) now share the component.
- **The modal's action row is global CSS, because projected content belongs to the caller
  (#217).** `.bs-modal__actions` lives in `styles.scss`. Angular scopes a component's styles to
  the template that declares the element, and projected content is declared in the *caller's*
  template, so a rule inside `ModalComponent` never reaches it. Ten call sites already used the
  class and no rule existed, which is why the buttons stacked in `.bs-modal__body`'s column
  instead of forming a row — a class with no rule looks exactly like a styled one until you
  render it. The modal's own chrome (8px radius, 24px padding, `--bs-color-scrim` backdrop) is
  component-scoped as usual, since that markup is the modal's.
- **A field's error must be tied to the control, not merely rendered beside it (T048).**
  `InputComponent` and `SelectComponent` both set `aria-invalid` and `aria-describedby` on the
  control and put the message in a `role="alert"` node with the matching id. `SelectComponent`
  rendered the message but did not associate it until T048, so a `<select>` error was silent to
  assistive tech while the `<input>` beside it was announced — the same error, two behaviours.
  When adding a field control, copy the association from `InputComponent`, do not just render
  the text.
- **The admin tab bar is an underline bar, and the indicator sits *on* the rule (#216).** The
  bar owns the 1px `--bs-color-border` rule; each tab owns a 2px transparent bottom border that
  becomes `--bs-color-primary` when current. The list carries `margin-bottom: -1px` so the
  indicator overlaps the rule — without it an active tab reads as a 2px stripe floating above a
  1px line. The active tab is also semibold, but weight is decoration: `aria-current="page"` is
  what carries the state, and `admin-shell.component.spec.ts` asserts that `aria-current` and the
  `active` class name the *same single* tab. Two carriers is how a stale tab keeps its underline
  after a navigation. The tab list, its order and its capability gates still come from
  `ADMIN_TABS`; nothing about the styling is per-tab.
- **The sign-in error colour was the last raw CSS hex in the app (#216).** `sign-in.component.ts`
  carried `#a4262c`; it is `--bs-color-danger` now. The only hexes left are in
  `calendar-events.ts`, which is a FullCalendar palette held in TypeScript rather than CSS, so
  the "no raw hex" rule does not reach it — a token cannot be passed to the library's `color`
  option.
- **Navigation marks the current page with `aria-current="page"`, not only a colour class
  (T048).** `RouterLinkActive` sets an `active` class, and the class is a colour/weight change —
  the "state conveyed by colour alone" defect NFR-006 names, invisible to a screen reader.
  `ariaCurrentWhenActive="page"` is what carries it, on both the top navigation and the admin
  tabs. The spec asserts exactly one link is current after navigating and that it is the routed
  one; it needs `await fixture.whenStable()` after `navigateByUrl`, because the active state is
  applied after the navigation promise resolves.
- **A component reads a token, never a hex (003 #209/#210).** `apps/ui/src/styles/_tokens.scss` is
  the palette, the type scale, the 4px spacing ramp, the radius and the elevation; `styles.scss`
  `@use`s it. A new value goes there, and a component asks for the semantic name
  (`--bs-color-primary`, `--bs-space-4`) rather than the literal — the same single-source rule the
  shared types follow, and the reason the shell's restyle (#211) added exactly one token rather
  than a second palette: `--bs-banner-height`, because the banner's `min-height` and the mobile
  drawer's `top` offset have to be the same number and two components holding it separately is
  how they drift apart.
- **The shell is a banner plus a sidebar, and the drawer state lives in `NavComponent` (#211).**
  `NavComponent` is the frame: it renders `<book-space-banner>` (the midnight bar — brand, drawer
  toggle, language switch, session controls) over `<book-space-sidebar>` (the public links and the
  capability-derived admin tabs) and projects the routed page between them. The drawer state is
  held once, in the frame, because the toggle is in the banner and the panel is in the sidebar;
  it is closed on `NavigationEnd` — not `NavigationStart`, so a navigation a guard refuses does
  not close it — because a drawer left open over the page the user just asked for is the usual
  failure of this pattern. Below 960px the sidebar is an off-canvas drawer and `open` slides it
  in; from 960px up the stylesheet makes it static and the toggle is hidden, so `open` has no
  visual effect and the state is still the single source. `AppComponent` keeps owning the
  `router-outlet`, so the navigation stays a shell around the page rather than a route.
- **The e2e page objects name the shell's classes, so a restyle edits them in the same commit.**
  `apps/ui-e2e/src/support/app.po.ts` reaches the shell through `.bs-banner__session`,
  `.bs-banner__user` and `.bs-sidebar__public`/`.bs-sidebar__admin`, and the sidebar's two lists
  carry those two extra classes for exactly that reason: "Kalendarz" is a public link *and* the
  first admin tab, so an unscoped `.bs-sidebar a` lookup would resolve to whichever came first.
  `nx test ui` says nothing about it — `ui-e2e` is a separate project — so grep the page objects
  when a shell class is renamed (the same trap as a catalogue rename).
- **Every admin tab opens with `PageHeaderComponent`, and its `title` is a catalogue key.** The
  header owns the heading layout and projects the tab's action, the way `ModalComponent` owns the
  chrome and projects its body; a tab that renders its own `<h1>` drifts from the others the
  first time the heading changes. It takes a key rather than text so a language switch re-renders
  it with no subscription, and `subtitle` defaults to `''` — the empty string is what the `@if`
  tests, so a tab with no subtitle renders no empty element.
- **The kit button has five variants and an icon-only shape (#212).** `primary`, `secondary`,
  `tertiary`, `accent` and `danger`, each a class over the token layer — `accent` is the brand
  green with midnight text, and its `--bs-color-accent-hover` is the one palette value #212
  added, because the brand green had no darker sibling and `filter` on hover would have been a
  second shading technique beside the primary/danger tokens. `tertiary` is the low-emphasis
  action: the summary tab's "Wyczyść" is one, because a reset beside "Pobierz CSV" should not
  compete with it. `iconOnly` squares the padding and `label` is its accessible name; no surface
  passes `iconOnly` yet — the app ships no icon set, and a text glyph in a square would be worse
  than the labelled button it replaced — so the spec is what keeps the variant honest until a
  screen brings icons. The cookie notice's accept button was the last ad-hoc one (its own
  `#2f6f3e`/`#fff`, its own radius): it is `variant="accent"` now, and the panel around it reads
  tokens instead of hexes.
- **The kit's form field is one set of rules in `styles.scss`, and the label wraps its control
  (#213).** `.bs-field`, `.bs-field__label`, `__hint`, `__error` and `__required` live in the
  global stylesheet, not in five view-scoped copies: the border colour, the focus border and the
  `[aria-invalid='true']` border are one decision each, and five copies is how a control ends up
  looking like a different product on one screen. The control is *inside* its `<label>` rather
  than named by `for`/`id` on purpose — every feature spec resolves a field with
  `label.querySelector('input')` (`control(fixture, label)` in the clients, users, bookings and
  facilities specs), so an explicit association turns those helpers into `null` and fails a dozen
  unrelated tests. The hint and the error sit *outside* the label for the opposite reason: inside
  it they join the field's accessible name, and a reader hears "E-mail Required" as the name.
- **`fieldDescribedBy` is the one place the hint and error ids are joined.** Five controls
  compose `aria-describedby`; a control that built it by hand would drop one of the two the first
  time a field had both. It returns `null` rather than `''` when there is neither, so the
  attribute is absent rather than pointing at nothing.
- **`required` is a visual marker *and* an `aria-required`, and the asterisk is `aria-hidden`.**
  A red `*` alone is a convention a screen reader cannot see; `aria-required` alone is a fact a
  sighted user cannot see. The kit emits both.
- **The checkbox's wrapper is `bs-checkbox-field`, not `bs-field`.** The shared `.bs-field input`
  rule gives a text field's border, full width and padding, which on a 16px checkbox is a box the
  size of the row. The checkbox reuses `.bs-field__hint`/`__error`/`__required` but not the field
  layout, and its own scoped styles carry the row.
- **A kit control's `styles` array can go away entirely, and that is the point of the move.**
  `InputComponent` and `SelectComponent` had byte-identical 12-line style blocks before #213; the
  global rules replaced both. When adding a control, style the shared classes instead of copying
  a block into the new component.
- **The shared table scrolls inside its own wrapper, and the `min-width` floor is what makes
  360px readable (#214).** `book-space-table` renders `.bs-table__scroll > table`: the wrapper
  owns `overflow-x: auto` and the table carries `min-width: 32rem`, so a narrow screen scrolls the
  table rather than squeezing every column to one word per line. Without the floor `overflow-x`
  never fires — a `width: 100%` table always fits, and the "responsive" wrapper is decoration. The
  floor is a layout literal, not a token: it is a width, and the token layer holds colour, type,
  space and radius.
- **The table's colours are the Horizon list colours, and the header is a background rather than
  a heavier border.** `thead th` is `--bs-color-surface-muted` (#F0F0F0) with a semibold weight and
  `white-space: nowrap` (a header is short; wrapping "Akcje" is noise), rows hover on
  `--bs-color-gray-50` (#F5F5F5), and the rule is `--bs-color-border` (#D9D9D9). The hover rule
  excludes the details row and the empty row, which carry their own surface — otherwise hovering
  the table tints the expanded panel and the empty state looks like a row.
- **The empty state is a row with a class, not a bare cell.** `tr.bs-table__empty` is centred,
  muted and padded; a caller that projects `rowActions` still gets a `colspan` that covers it, so
  the message spans the whole table rather than the first column.
- **The admin tabs' table colours were raw hexes and are now tokens.** `#a4262c` →
  `--bs-color-danger`, `#0b6a0b`/`#2f6f3e` → `--bs-color-success`, `#d9d9d9`/`#d0d0d0` →
  `--bs-color-border`, `#454545` → `--bs-color-text-muted` (the last is a hair lighter than the
  literal; it is the muted-text role the colour was standing in for). A new tab gets its colours
  from the same set. The four admin tabs are clean now; `booking-request`, `public-calendar` and
  `sign-in` still carry their own hexes and the rest of the Horizon batch owns them, as does
  `calendar-events.ts`, whose hexes are a FullCalendar palette in TypeScript rather than CSS.
- **Pagination is a labelled `nav`, and its buttons are the kit's `secondary` variant.** The
  `aria-label` comes from the catalogue, the row wraps (`flex-wrap`) so two buttons and a status
  do not overflow a phone, and the status is muted and one step down in type. It is a landmark
  rather than a `div` because a screen reader's landmark list is how a keyboard user jumps back to
  the pager after reading a long table.
- **`.bs-card` in `styles.scss` is the only panel surface (#215).** White, 8px radius, a
  `--bs-color-gray-200` border, `--bs-elevation-1` and a 16/24 padding. It is a global class
  rather than a `CardComponent` because the four consumers — the calendar body and its details
  panel, the booking form, the three contact blocks, the printable report — already own their
  element and their heading; a wrapper component would have added a node to four templates to
  carry one rule. A feature that needs the surface adds `bs-card` to its own element and keeps
  only its layout (`flex`, `max-width`) in its own styles: `.bs-contact__column` carries the flex
  sizing and *no* padding, because two paddings stack and the block drifts away from the others.
- **The card's shadow is dropped in print, and that is not cosmetic.** `.bs-printable` also
  carries `bs-card` for the screen; the `@media print` block zeroes the shadow and the border
  because a box-shadow prints as a grey smear on most printers. The report is a document, not a
  card — the screen and the paper disagree on purpose.
- **The booking form's fieldsets are sections inside the card, so their border is removed.** A
  `fieldset` draws its own 1px border and insets the `legend` into it, which with a card around
  it reads as a box inside a box with a title cutting the inner line (visible before #215). The
  component sets `border: none; padding: 0` and gives the `legend` the 20px semibold step, so the
  section heading comes from the type scale rather than from the browser's fieldset chrome.
- **A `ResourceRef` has `status()`/`isLoading()`, not `isError()`.** `isError` is a private
  field on `BaseWritableResource`, so `bookingsResource.isError()` compiles in a spec but fails
  `nx build` with TS2551 (`Property 'isError' does not exist`). Read the error state as
  `status() === 'error'`. `nx test` does not type-check the template, so a green test run says
  nothing about it — the build is the only place this shows up, the same "a green test run is
  not a type check" shape as the server's `nx test`/`nx build` note.
- **`rxResource`'s `params` must be an object, and the object's identity is the reload key.**
  `stream: ({params}) => api.list(params)` gives the stream the resolved params rather than the
  whole request context. The `clients` tab passes `{search, page, limit}`; a `search` of `''` is
  sent as `undefined` so the request omits the key (the server treats an absent search as "no
  filter", and a `$regex: ''` would match everything).
- **A component that reloads after a write needs the `reload()` to be awaited in the spec, and
  `await Promise.resolve()` is not enough.** `rxResource.reload()` schedules the re-subscribe on
  a microtask chain that a single `Promise.resolve()` does not drain, so `httpMock.expectOne`
  finds no request and the test fails with "found none". `await new Promise((resolve) =>
  setTimeout(resolve))` before the `expectOne` is the reliable flush.
- **A `Row`/record read off a `Record<string, unknown>` must be indexed with brackets under
  `strict`.** `toRow(client)` returns `Record<string, unknown>`, so `row.nipLabel` is TS4111
  ("comes from an index signature, so it must be accessed with `['nipLabel']`"). The template's
  `row.nipLabel` is fine (Angular's template type-checker permits it); only the spec's direct
  access needs `row['nipLabel']`. This compiles under `nx test`'s ts-jest only because the spec
  tsconfig is checked, so a green run does catch it — the failure is at suite-compile time, not
  at an assertion.
- **A test helper that finds a control by label must scope to the panel when labels repeat.**
  `control(fixture, label)` matched any `<label>` whose text *contains* the string, so the
  reschedule dialog's "Od"/"Do" hour selects resolved to the period loader's "Od początku"
  option instead — `setSelect` silently set the wrong `<select>` and the assertion failed for a
  reason unrelated to the reschedule. Pass the dialog root (`reschedulePanel(fixture)`) so the
  lookup is scoped. The same trap applies to `pressButton`, whose label match is exact but whose
  root must be the panel when the button text also appears elsewhere. The `clients` spec hits
  the same shape: "Zapisz"/"Anuluj" appear in the form panel and would resolve to a row action
  without the `formPanel(fixture)` root.
- **A tab's body is a body in `admin.routes.ts`'s `TAB_COMPONENTS`, and `app.routes.spec`
  asserts that map.** The tab list and the routes come from `ADMIN_TABS`, but the *body* is a
  separate decision (`T036–T039` land one tab at a time). A tab absent from the map still gets a
  route and renders `AdminTabPlaceholderComponent`; moving a tab into the map is the whole
  change. The route spec carries a `realBodies` map, so adding a tab here is a two-line change,
  not a rewrite of the assertion.
- **The Facilities tab reads `GET /buildings` as staff, and that read has no compiled-in
  fallback (T038).** `FacilitiesApi.list()` types the *public* shape and `listStaff()` the full
  record; both hit the same URL — the bearer token the interceptor attaches selects the response
  — but naming the two shapes stops a screen reading `email` off a value typed as public, which
  the server had already redacted. The legacy `Building.tsx` fell back to `INITIAL_ALL_BUILDINGS`
  when the API had none; that fallback is the defect issue #42 names, so the tab renders no
  detail rows and no employees for an absent facility rather than stale static data.
  `facilityDetails(null)` returning `[]` is the mechanised form of "no fallback".
- **The employee message is one route, two audiences, and the rewrite splits sender from
  destination.** `POST /notifications/message` delivers to the SISK inbox without a `recipient`
  (public contact form, FR-034) and to that address with one (Facilities tab, FR-041). The legacy
  `Building.tsx` form had a single `email` field pre-filled with the facility address and used it
  as the destination, conflating "who replies" with "who receives"; `IMessageRequest` keeps them
  separate — `email` is the facility's contact address (the sender a reply returns to) and
  `recipient` is the employee's destination. `buildMessageRequest` reads the sender from the
  facility record, never from the form.
- **`CITY_LABELS` lives in `libs/models/building.model.ts`, and the compiled-in city *list* is gone
  (T038, T270–T274).** `CITY_LABELS` was duplicated in the public calendar, the booking form and
  the bookings tab; the Facilities tab was the fourth copy. Four copies of a display label is the
  drift the shared model exists to prevent — a renamed city would render correctly on one screen
  and not another, with nothing to catch it. Import it; do not re-declare it. (It is *not* in the
  i18n catalogue: it labels the screen selectors and answers to the UI, while the reporting
  vocabulary is a separate audience.) It is now a *label map* over a free-text `city`, not an
  enumeration of the cities that exist: spec.md §9 open question 1 was answered "cities and
  facilities are fully administrator-managed from day one", so the `CITIES`/`CITY_OPTIONS`/
  `SUMMARY_CITIES` constants were retired (T270). A city is a plain bounded `string` on the
  building schema and DTO (length bounds, no `enum`), and a screen's city list is the set of
  distinct stored values: `distinctCities` in `libs/models` feeds `cityOptions`
  (`apps/ui/src/app/core/city-options.ts`), which the five selectors (public calendar, booking
  request, bookings tab, facilities tab, users tab) read. A city with no facility is a city that
  does not exist yet, so "add city" is "add a facility that names it" — the Facilities tab's
  create/edit form (T272) is where that happens, and it sends a free-text city so the create
  succeeds with no compiled-in list. `cityLabel` falls through to the stored value for a city the
  label map does not name, on the screen *and* in the report (`REPORT_VALUE_LABELS`, T273), so a
  new city renders as its own key rather than as a blank.
- **All user-facing copy lives in the i18n catalogue, and two guards enforce it (T061/T240,
  NFR-005, FR-012).** A component binds a key (`{{ 'nav.calendar' | translate }}`, or
  `t('key')` from `injectTranslate` for a non-template read); it does not type the wording into a
  template. The data is `apps/ui/src/assets/i18n/pl.json` and `en.json`, loaded at runtime through
  `@ngx-translate/core`; `libs/copy` (`@booking/copy`) was deleted once every consumer was
  migrated (T234), so there is no `COPY` object to read and no `@booking/copy` alias.
  `apps/ui/src/app/no-hardcoded-copy.spec.ts` is retargeted (T240) from a Polish-*character*
  check to a language-agnostic **user-facing-literal** check: it flags a static text node
  (`>Some text<`) and a literal for a read/heard attribute (`aria-label`, `placeholder`, `title`,
  `alt`), while accepting an interpolation, a binding and a structural block (`@if`, `@for`). It
  reads only the `template: \`...\`` regions — a whole-file scan flags TypeScript generics
  (`Array<string>`) as text — and it is *stricter* than the character check it replaced, because
  an English literal is exactly what the old one could not see. `libs/i18n/src/lib/translations.spec.ts`
  is the other guard: it iterates every key of both catalogues and asserts the two agree (FR-006).
- **The API is English and the UI owns the wording (T061, NFR-005).** A `422` body's
  `message` list is used to *locate* the field it names, and the form shows `errors.fieldInvalid`
  against it; a message that names no field becomes `errors.generic`. A `409` is keyed by its
  status (`clients.deleteConflict`, `users.deactivateConflict`), not by its body. The
  server's sentence is never rendered — a Polish sentence must not travel in a response body, and
  the API must not be asked to produce Polish.
- **A feature class the e2e page objects select is part of their contract too (#217).** Moving a
  message from a hand-rolled `<p class="bs-sign-in__error">` to the shared alert deleted the class,
  and `app.po.ts` still selected it — `public-journey` and `staff-auth` failed with "Expected to
  find element: `.bs-request__success`", which no unit test can see because `ui-e2e` is a separate
  project. The page objects now select the shared component (`.bs-alert[data-tone="…"]`), so a
  future restyle follows the tone rather than a class a feature used to own. When you delete a
  class, grep `apps/ui-e2e` in the same commit — the same rule as the catalogue string above, and
  it now covers selectors as well as copy.
- **The `ui-e2e` specs assert the rendered copy, so a catalogue rename is an E2E change.** The
  page objects (`apps/ui-e2e/src/support/app.po.ts`) and the `signIn` command
  (`apps/ui-e2e/src/support/commands.ts`) name the labels and button text the components render
  (`Zaloguj`, `Wyloguj`, `Zaloguj się`, `Hasło`, the Polish tab names). T061 moved the nav,
  sign-in and admin tabs from English literals to `@booking/copy`, so the specs that still said
  `Sign in` / `Password` / `Calendar` failed with "Expected to find content … but never did" —
  a green `nx test` says nothing about it, because `ui-e2e` is a separate project the unit run
  does not touch. Change the catalogue and grep `apps/ui-e2e` for the old string in the same
  commit.
- **CSV column labels and notification subjects are server assets, not catalogue entries.** The
  CSV header is the export contract (FR-028) built by the server that writes the file
  (`reporting/csv/csv-columns.ts`); the e-mail subjects and bodies are versioned templates
  (`notification/templates/`) with the legacy EmailJS ids. Both are Polish and both are produced
  by the server, so they are documented in `ui-conventions.md` rather than moved into the UI
  catalogue. The report vocabulary both artefacts print is shared in `libs/reporting`.
- **A `linkedSignal` is the right tool for a form that must re-fill when its subject changes.**
  The Facilities tab's message form is `linkedSignal({source: selectedFacility, computation:
  emptyEmployeeMessage})`, so switching facility cannot leave the previous facility's address in
  the recipient field — the stale-state bug the legacy form avoided with a hand-written reset.
  A plain `signal` would keep the old value and only the manual `startMessage` reset would fix
  it, which is exactly the kind of hand-maintained invariant this codebase replaces with a
  derived one.
- **The navigation is driven by a `capabilities` object the API resolves, not by the role.**
  `authorization/capabilities.ts` (`capabilitiesFor`) is the single derivation; `libs/models`
  declares the shape; `openapi.yaml` (`UserCapabilities`) is the contract. It is returned on the
  sign-in body and on `GET /auth/me`. The client renders tabs from it, so a server-side rule
  reaches the menu without being duplicated there. Do not re-derive a capability from
  `session.role()` in a component: that is
  what the legacy `credentials-function.ts` helpers did, in five files. A capability flag is
  presentation only; every one is also enforced on the endpoint it names (FR-003).
- **Two capability flags are deliberately narrower than the endpoint they gate.**
  `canSeeFacilitiesTab` is office/administrator even though `GET /buildings` admits an employee
  (the booking form needs the facility list), and `canSendFacilityMessages` is every staff member
  even though the facility *write* routes are administrator-only. Do not "unify" a tab gate with
  its endpoint's role list; the tab is the stricter gate on purpose.
- **The admin area is staff, not administrator-only.** `app.routes.ts` admits `/admin` with
  `authGuard` + `capabilityGuard('staff')`; each tab carries its own `capabilityGuard`. The
  legacy panel gave an employee the Calendar and Bookings tabs, so an administrator-only guard
  would lock them out of their own workspace.
- **`capabilityGuard` is a factory, and its redirect depends on whether a session exists.** A
  caller with no session goes to `/sign-in`; a signed-in caller who lacks the capability goes to
  `/` (the calendar), because offering sign-in to someone who holds a valid session is wrong.
  It is a `CanMatchFn`, so the chunk is not fetched for a caller who cannot use it. `admin.guard.ts`
  was removed — `capabilityGuard('staff')` plus the per-tab guards replaced it.
- **`guestGuard` keeps a signed-in caller off `/sign-in`** (redirects to `/admin`), matching the
  legacy `Login.tsx` redirect. Without it, Back after signing in shows a form that would issue a
  second token.
- **The tab list and the tab routes come from one `ADMIN_TABS` entry.** `features/admin/admin.routes.ts`
  generates a child route per tab from `shell/navigation.ts`, and `AdminShellComponent` renders the
  same list. A tab hidden by a capability and the route behind it therefore cannot disagree; if you
  add a tab, add it to `ADMIN_TABS` and it gets both.
- **`AuthService.restore()` runs from an app initializer and must complete, not error.**
  `app.config.ts` calls it through `provideAppInitializer` before the first route resolves, so a
  token the server no longer accepts is discarded at start-up. It completes even when `/auth/me`
  fails, because a throwing initializer aborts bootstrap and blanks the page. `/auth/me` returns
  no token, so `SessionStore.setUser` replaces the user and keeps the token — a restore that
  cleared the token would sign the caller out by refreshing them.
- **`SessionStore` holds `IAuthenticatedUser`, not `IUser`.** The stored shape plus the
  capabilities. `capabilities()` returns `null` with no user, and `visibleAdminTabs(null)` is `[]`,
  so the navigation fails closed rather than flashing the full menu before the session loads.
- **The sign-in form's bounds mirror the server's `LoginUserDto` (e-mail 3–125, password 6–30),
  not the legacy form's 5–100.** The server is the authority; a client that accepts a value the
  server rejects turns a specific problem into a generic "sign-in failed" after a round trip.
  `SignInComponent` shows the API's single rejection message — it must not invent a distinction
  (unknown address vs wrong password) the server refuses to make.
- **Zoneless means signal state, not `[(ngModel)]`.** `setupZonelessTestEnv()` is in `test-setup.ts`;
  a plain field read by a template would not update the view. `ui/jest.config.ts` excludes
  `/src/testing/` from coverage — it holds shared spec fixtures, not application code, and counting
  them would inflate the denominator. The UI is at 100 % on every file; the `global` threshold is a
  ratchet that is never lowered.
- **The report vocabulary lives in `libs/reporting`, and both artefacts import it.** The CSV
  export (`apps/server/src/app/reporting/csv/`) and the printable report (`SummaryTabComponent`)
  print the same values — statuses, cities, facility keys, payments, sizes, selected extra
  options — so the label map, `toPercentage`, `displayBoolean`, `displaySelectedOptions` and
  `summaryTotalBookingsNumber` are shared. A copy per artefact is the drift the constitution's
  single-source principle forbids, and it surfaces only as a report whose wording disagrees with
  the export it is supposed to match (T028 acceptance criterion 2). This is *not* the same map as
  `CITY_LABELS` in `libs/models/building.model.ts`: that one labels the UI's screen selectors, this
  one is the legacy Polish vocabulary a business artefact prints (it carries statuses, payments and
  facility keys the screens never show). The city labels agree today, but they answer to different
  audiences, so do not collapse one into the other. The library is a workspace
  project with its own `test`/`lint` targets and a 100 % `coverageThreshold`; like `date-time`, a
  change to it is *not* covered by `run-many --projects=server,ui` — add `reporting` (CI does).
  `apps/server/src/app/reporting/csv/display.ts` and `.../summary/summary.ts` now re-export from
  it, so the server's existing import sites are unchanged. The server's `display.ts` keeps the
  date/time formatting (its projection of `@booking/date-time`) and nothing else.
- **The slot status labels agree between the screen and the report, and a spec holds them there
  (T063, CHK014, issue #55).** The UI label map (`bookings.statusLabels` in
  `assets/i18n/pl.json`) and
  the report map (`REPORT_VALUE_LABELS` in `libs/reporting`) stay separate on purpose — the copy is
  translatable, the report vocabulary is the legacy Polish a business artefact prints — so nothing
  but a test stops them drifting. They did drift: the legacy dropdown labelled `QUIT` "Odwołana"
  while the app's own table, summary and CSV (`transformValue`) called it "Rezygnacja". The target
  keeps the **`transformValue`** wording (`INITIAL` "Nie rozpoczęta", `DONE` "Zakończona",
  `CANCELED` "Rezygnacja"), which also keeps the CSV byte-compatible with the legacy export — the
  legacy CSV already printed "Rezygnacja", so matching the *dropdown* would have changed the export
  instead. The guard is the second assertion in `bookings-table.spec.ts`'s "labels each status
  exactly as the CSV and the printable report do", which asserts each UI label equals
  `displayValue(status)`; if you add a status value, add it to both maps and the loop covers it.
  Do not "unify" by importing one map into the other: the i18n catalogue is UI copy and
  `libs/reporting` is the server's report vocabulary, and the whole point is that each answers to a
  different audience.
- **There is no `REJECTED` status: rejecting a request is the staff delete (#196, spec.md §9 Q4).**
  The tenant removes a request it will not fulfil rather than keeping a rejected record, so
  `DELETE /bookings/{_id}` (staff-only, `assertCanModify`) *is* the rejection — a hard delete, not
  a status transition. `BOOKING_STATUSES` (`libs/models/booked-time.model.ts`) stays
  `INITIAL | DONE | CANCELED`, and that enum describes a *slot*, so a `REJECTED` member would be
  the only whole-booking value; `models-shape.spec.ts` asserts it is absent so a re-introduction
  fails the build. The admin delete affordance is labelled "Usuń / Odrzuć" to name both readings.
  A deleted booking leaves no orphan reference — the document is gone, so the conflict counter and
  the public calendar cannot see it (SC-003); `conflicts.integration.spec.ts` pins that a rejected
  booking disappears from the counter and its former conflict is unaffected.
- **The printable report is the page, not a popup, and the PDF is the server's (#199).** The
  *print* path renders the report in a `bs-printable` node and calls `window.print()`;
  `styles.scss` hides every other element under `@media print`. The legacy `PreviewPDF.tsx`
  opened a window at a hardcoded production URL and wrote the HTML into it, which fails offline
  and depends on the deployment. `ReportExport.print()` is the seam so a spec can stub the global
  rather than spy on it. The *download* path is `GET /reporting/summary.pdf`, which the server
  renders; the tab only names the file (`pdfFilename` reuses `csvFilename` and swaps the
  extension). Both are kept on purpose — the office prints at the desk with no round trip and
  files the PDF — and both are built from one summary, so they cannot describe the period
  differently.
- **jsdom needs `URL.createObjectURL`/`revokeObjectURL` stubbed for a download spec.** The CSV
  download builds a `Blob` and hands its object URL to an anchor (a `data:` URI has a length
  limit that would silently truncate a large export). `test-setup.ts` installs both when absent,
  the same shape as the `<dialog>` stub, so the real download path is exercised rather than mocked
  away. The anchor must be in the document before `click()` — a detached anchor is ignored by
  Firefox — so a spec asserting the click also asserts the anchor was attached and then removed.
- **The PDF is a document model plus a renderer, not a string of drawing calls.** `reporting/pdf/
  report-document.ts` builds every word and number from `CSV_COLUMNS` (labels) and
  `@booking/reporting` (values) — the same sources the CSV calls — and `report-pdf.ts` only
  positions them. `report-document.spec.ts` compares the two artefacts field by field, which is
  the mechanised form of "the PDF and the CSV cannot disagree"; adding a row to the report means
  adding it to the model, where it is testable without a PDF. `research.md` R7 carries the
  addendum that chose PDFKit over a headless browser: the runtime image is `node:24-slim`, so
  Chromium is a ~300 MB native dependency the image cannot carry, and the server has no copy of
  the Angular report markup to feed an HTML-to-PDF converter anyway.
- **A Nest handler that returns a `Buffer` answers JSON, not bytes.** A `Buffer` is an object, so
  the response is `200` with `{"type":"Buffer","data":[…]}` — the content type is right and the
  file is unopenable, which is exactly the failure a status-only assertion misses. Binary bodies
  are `StreamableFile` (`new StreamableFile(bytes, {type, disposition})`), which sets both
  headers. `summary.pdf`'s integration spec decodes the first five bytes rather than checking the
  status, because the status was `200` in both cases.
- **PDFKit's built-in fonts have no Polish diacritics, so the font is embedded.** The standard
  fonts are WinAnsi-encoded and carry no `ą`, `ę`, `ł`, `ń`, `ó`, `ś`, `ź` or `ż` — a report
  rendered with them prints `Zako?czona`. `apps/server/src/assets/fonts/Inter-Regular.ttf` is the
  UI's own typeface (SIL OFL, licence text beside it), instanced at weight 400 from the
  `@fontsource-variable/inter` package the UI already depends on and subsetted to Latin, Latin-1
  and Latin Extended-A (62 KB). **A variable font cannot be embedded at all** — fontkit rejects
  the woff2 with `RangeError: Offset is outside the bounds of the DataView` — so the static
  instance is a build artefact that has to be regenerated with fontTools, not downloaded as-is.
  `report-pdf.spec.ts` extracts the text back out of the PDF and asserts the diacritics survive;
  a spec that only checked the file starts with `%PDF-` would pass with every Polish word
  mangled.
- **The font ships through the `assets` glob, and `__dirname` in the bundle is the output dir.**
  `apps/server/project.json` carries `assets: ["apps/server/src/assets"]`, so the TTF lands in
  `dist/apps/server/assets/fonts/` and the Docker runtime copies it with the rest of
  `dist/apps/server`. Webpack leaves `__dirname` alone, so `join(__dirname, 'assets/fonts/…')` is
  the same path in `nx serve` and in the container; `fontPath()` still tries the source-relative
  and `cwd`-relative forms and names every path it tried when none exists, because a missing
  asset would otherwise be a bare `ENOENT` at report time.
- **`pdf-parse` is a dev dependency, and it must be handed a fresh `Uint8Array`.** The bundled
  pdf.js (1.10) ignores a typed array's `byteOffset`, so a `Buffer.concat` result — a view into
  Node's pooled 64 KB buffer — is read from the start of the pool and rejected with `bad XRef
  entry` while the same bytes parsed from a file work. `new Uint8Array(pdf)` copies into an
  exactly-sized array and is the difference between a green spec and a phantom "corrupt PDF".
  Import `pdf-parse/lib/pdf-parse.js` directly: the package entry point switches to a debug mode
  that reads a bundled sample file when `module.parent` is undefined, which is what happens under
  Jest. The package ships no types, so `reporting/pdf/pdf-parse.d.ts` declares the one function.
  **It stays on 1.1.4, and `.github/dependabot.yml` ignores 2.x.** 2.x bundles pdf.js 5, which
  starts its worker with a dynamic `import()` that Jest's vm sandbox rejects — `Setting up fake
  worker failed: "A dynamic import callback was invoked without --experimental-vm-modules"`, the
  same message the Mongo harness's `runtimeAdapters` note names, and this package's `node` and
  `worker` subpaths do not avoid it (in Node pdf.js disables the real worker outright). The port
  is small — `new PDFParse({data}); const {text, total} = await getText(); await destroy()`, and
  `total` replaces `numpages` — and it *passes* with `NODE_OPTIONS=--experimental-vm-modules`
  (measured: 1320/1320). What argues against is the blast radius: that flag changes the runtime
  every server spec executes in, so the harness's workaround would look unnecessary and could be
  deleted by the next reader. It is a test-only parser that never ships, so the wall is cheaper
  than the flag — the same reasoning as the `pdfkit` entry above. Revisit only if something else
  makes the flag necessary.
- **`Buffer` and `Uint8Array<ArrayBuffer>` are nominally incompatible under these
  `@types/node` typings.** `Buffer.slice()` is declared to return `Buffer`, so a `Buffer` fails
  the structural check wherever `StreamableFile` or `Buffer.concat` wants
  `Uint8Array<ArrayBuffer>`. The renderer therefore returns `Uint8Array<ArrayBuffer>`, copied
  once out of its chunk list, instead of casting the type away — and the same type is what the
  specs hand to `pdf-parse`.
- **A tab's body is `TAB_COMPONENTS`, and a tab with no entry renders the placeholder.** The
  loader is the exported `tabLoader`, not an inline `??` inside the route map, so the placeholder
  branch is reachable from a spec. Every current tab has a body, so the fallback is dead in
  practice — but it is the branch a *later* tab (added to `ADMIN_TABS` before its component lands)
  takes, and an unreachable fallback that renders nothing would be dropped in a "dead code" pass.
  `app.routes.spec.ts` calls `tabLoader('not-a-real-tab')` to keep it live.
- **The summary tab corrects `updateToMonthDataInForm`; do not reintroduce the coupling.** The
  legacy form reset the end month to the start month whenever the start month changed, silently
  discarding a chosen end month. Here `onFromMonth` sets only the start month and an inverted
  range is refused with an explicit message (`rangeError`), so the two pickers are independent.
  The spec pins both halves: changing the start month leaves `toMonth` untouched, and a start
  after the end shows the message and keeps "Generuj podsumowanie" disabled.
- **The Users tab separates pure logic from the component (T051).**
  `features/admin/users/users-table.ts` holds validation, `buildCreateRequest`/`buildUpdateRequest`,
  the server-message-to-field map and row shaping; `users-table.component.ts` is the signal wiring.
  The two request builders are split rather than one `buildUserRequest(form, editing)`: the create
  body and the update body are different shapes (create always carries the password pair, update
  omits it when the field is blank so the stored hash survives), and a single boolean parameter
  made the call site read as `buildUserRequest(form, true)` — the flag's meaning was not visible
  where it was passed. The service wraps the five routes and types the two bodies separately with
  `IUserRequest`/`IUserUpdateRequest` from `libs/models`, which is what removes the `as never` cast
  a single merged builder forced on the `create` call.
- **A server error message names its field in prose, so mapping it needs a token list, not a key
  match.** `mapServerErrors` turns the API's `422` `message: string[]` into field errors by looking
  for a field token in each message, longest/most specific first (`recheck`/`confirm`/`not match`
  before `password`, or a confirmation message lands on the password field). The server spells the
  field `E-mail`, so hyphens are stripped before the match or the `email` token misses and the
  message falls through to the general error. A message that names no field (`Role must be one
  of…`) becomes the general error, joined; a `422` whose body carries no array, and a non-`422`
  failure, both fall back to a fixed message.
- **The bootstrap tool is a `tools/` project and CI must name it, like `migration`.** `nx run
  bootstrap-admin:run` is the documented first-administrator path (FR-046); the password comes from
  `BOOTSTRAP_ADMIN_PASSWORD` so it stays out of the shell history, and the tool hashes through the
  users schema's `pre('save')` hook so the stored value is a `bcrypt` hash — the same path the API
  uses, not a second hashing implementation. `run-many --projects=server,ui,...` does not include
  it, so `.github/workflows/ci.yml`'s unit-test and coverage-report steps name it explicitly or its
  coverage never reaches the gate (the same trap `migration`, `date-time`, `booking-rules`,
  `reporting` and `version` document).
- **A cross-module reference check registers the model it counts, rather than importing the other
  module.** `ClientService.deleteClient` needs `Booking` and `BuildingService.deleteBuilding` needs
  `Booking` and `User`, and neither module owns those schemas. Importing the owning module would
  drag its controllers and guards into a second module; instead `MongooseModule.forFeature` in
  `client.module.ts`/`building.module.ts` registers the extra schema and the service injects it by
  token (T059). This is the shape `ReportingModule` already used to read bookings.
- **`BuildingService.deleteBuilding` matches a booking on `{place.place, place.city}`, not on
  `property` alone.** `property` is unique only *per city* (`hala-sportowa` exists in all four), so
  a count on `property` alone would refuse a delete in one city because a booking exists in
  another. The staff-assignment half *is* over-approximate — `User.buildings` carries the property
  key with no city — and that is deliberate: refusing in the safe direction leaves the facility
  deactivatable, whereas an orphaned booking cannot be un-orphaned (T059).
- **A "soft delete" flag is read as `active !== false`, never `active === true`.** `clients` and
  `buildings` gained an `active` field in T059 with `default: true`, but the filter is
  `{active: {$ne: false}}` and the write test is `active === false`, so a document written before
  the field existed (or by a direct driver call that omitted it) reads as active rather than
  silently vanishing from the calendar. A `=== true` test would retire every legacy document the
  moment the field was added.
- **A retire-the-record rule has a UI half or it is a dead end.** The delete routes refuse with
  `409` and point at `PUT ... {active: false}`, so the clients tab gained an "active" checkbox in
  its form and a Status column, and the facilities tab a Status row — otherwise the message names
  an action the operator cannot take. The staff `GET /buildings` read deliberately still returns
  retired facilities for the same reason: withholding them would make a deactivation invisible in
  the admin area.

## Responsive layout and print (#219)

- **Three breakpoints, and a spec that keeps it at three.** 640 (phone), 960 (tablet — the
  sidebar stops being a drawer), 1280 (wide — the page area stops stretching and centres at
  `80rem`). `apps/ui/src/app/responsive.spec.ts` reads every `@media` width in `styles.scss` and
  in every component's `styles` block and asserts the set is exactly `{640, 960, 1280}`, with
  `max-width: 639px`/`959px` normalised to the same breakpoint they sit below. The guard found a
  fourth width that had been eyeballed into the contact page (890px, now 959) — that is the
  defect it exists for. Do not add a breakpoint for one screen; pick the nearest of the three.
- **A media query cannot read a CSS custom property.** `@media (max-width: var(--bs-bp))` never
  matches, and the workspace has no SCSS variable layer, so the three widths are literals. The
  convention is written at the top of `styles.scss`, where the next reader will look.
- **jsdom does not evaluate a media query, so the layout's own guard reads the stylesheet as
  text.** A spec that mounts a component can only assert markup, which is not the claim. The
  honest check is the source: the breakpoint set, and the print block hiding `body *` while
  re-showing `.bs-printable` with `print-color-adjust: exact`. Same shape as
  `no-hardcoded-copy.spec.ts`.
- **Measure overflow, do not eyeball it.** A page that overflows its viewport shows a horizontal
  scrollbar, and a screenshot of an iframe makes an iframe's own edge look like a clipped
  element. `document.documentElement.scrollWidth` read from a same-origin `<iframe>` per width
  is the measurement that distinguishes the two; all pages here measure ≤ their viewport at 360,
  640, 960 and 1280.
- **A phone drops the banner's decoration, not its controls.** Below 960 the signed-in address
  goes, below 640 the brand and the language switch's visible label go (the `<select>` keeps its
  `aria-label`, so nothing changes for assistive technology). The menu toggle, the language
  select and sign-out stay: they are the three things a user acts on. A truncated brand
  ("B…") is worse than no brand — the drawer's "Kalendarz" link and the footer both lead home.
- **Rows that must not push the page wide scroll or wrap, and the choice is per row.** The admin
  tab bar scrolls sideways (a wrapped underline bar reads as two bars) and the tables scroll
  inside `book-space-table`'s wrapper; filter rows and the calendar's view buttons wrap. A
  non-wrapping row is what gives the whole page a horizontal scrollbar because of one control.
- **A backtick inside a CSS comment ends the component's template literal.** `styles: [\`…\`]`
  is a template string, so a comment such as ``/* the `dt` keeps its weight */`` closes it and the
  compiler reports `Failed to resolve styles at position 1 to a string`, naming no file. Use
  plain words in a CSS comment; three of them in #219 cost a build cycle each.
- **One rule, one declaration.** `.bs-modal__actions` was declared twice — once by T048 and once
  by #217 with a different `margin-top` — and the later one won silently, because CSS has no
  duplicate-declaration error. When a restyle touches a global class, grep for it first.
- **The printable report is one page because the chrome is hidden, not because it is short.**
  `@media print` hides every element and re-shows `.bs-printable`; `print-color-adjust: exact`
  keeps the table's header band and the status shading, which the browser drops by default. The
  report node is `.bs-card.bs-printable`, so the card's padding, border and shadow are the
  screen's; the print block strips them.

## Accessibility, contrast and the style guide (#220)

- **The audit is a spec, not a page.** `apps/ui/src/app/contrast.spec.ts` resolves every `var()`
  alias in `_tokens.scss`, computes the WCAG 2.1 ratio for each pair the UI actually paints, and
  asserts 4.5:1 for text and 3:1 for a boundary or a focus indicator. A colour decision is
  therefore testable, and a palette change that breaks AA fails the build rather than a review.
- **The guide's numbers are checked against the palette.** `docs/ui-style-guide.md` carries the
  audit table, and the spec re-reads it: a row whose ratio, label or token pair no longer matches
  the measurement fails. A published audit that drifts is worse than none, and this is the only
  mechanism that keeps a markdown table honest.
- **A colour token nothing reads fails the spec.** The unused-token check is how the sage
  `#81B5A1` was caught: 2.32:1 on white, referenced by no rule, sitting in the palette for the
  next reader to reach for. It is removed. Do not add a palette value "for later" — add it with
  the rule that uses it, or the spec fails.
- **`--bs-color-border` is a separator; `--bs-color-border-strong` is a control boundary.** The
  hairline measures 1.41:1 on white, which is fine for a table rule and a failure for anything a
  user has to find and click (WCAG 1.4.11 wants 3:1; the strong grey is 3.36:1). The facility
  sizes box and the users assignment box were drawn with the hairline until #220.
- **The focus ring is global and inverse on midnight.** `:focus-visible` in `styles.scss` draws
  2px at a 2px offset for every control. On the banner the emerald ring is 2.76:1 against the
  background — below the 3:1 a focus indicator needs — so `.bs-banner :focus-visible` switches to
  `--bs-color-focus-inverse` (7.85:1). That rule has to be global: the banner's controls live
  inside `book-space-button` and `book-space-language-switch`, so its view-scoped styles cannot
  reach them. Inside a scroll container (the admin tab bar, #219) the ring must be drawn with a
  *negative* offset, or the container clips it at the first and last item.
- **`outline: none` is banned, and the spec says so.** A control that removes the ring is the way
  a focus indicator gets lost, and it is invisible in a screenshot.
- **`jest-axe` audits the rendered page, and two things make it real.** The fixture is appended to
  `document.body` — a detached subtree is a subtree whose rules mostly do not apply — and the
  modal is audited in a second run, because while a modal dialog is open axe correctly treats
  everything outside it as hidden, so one run cannot cover both the page and the dialog. Both were
  verified by rendering a deliberately unlabelled input and watching the right run fail; the first
  version of the spec passed with it in place, which is the failure mode to check for whenever an
  axe assertion is added.
- **`color-contrast` is disabled in the axe run, on purpose.** jsdom does not paint, so axe
  reports the rule as *incomplete* rather than passing it; leaving it enabled would claim a check
  that cannot fail. Contrast is the token spec's job. Do not "fix" a green a11y run by adding
  rules to the disabled list — that list has exactly one entry and it has a reason.
- **The brand green does not carry text.** `#62D84E` is 1.71:1 on white. It is a background (the
  accent button, with midnight text at 7.85:1) and a link colour on midnight (7.85:1), never a
  foreground on a light surface.

## Internationalisation and translation (T210–T263)

The copy is **runtime data**, not a compiled-in catalogue: `apps/ui/src/assets/i18n/pl.json`
and `en.json` are served as static assets and loaded by `@ngx-translate/core`. One build serves
every language, so a language can be corrected or added without a rebuild. This replaced
`libs/copy` (`@booking/copy`, the `COPY` object of T061), which no longer exists.

- **The language list is `LANGUAGES` in `libs/i18n/src/lib/languages.ts`** — the codes, the
  endonyms and the `default` flag — and it is the single source the switch, `LanguageStore` and
  the completeness spec all read. `DEFAULT_LANGUAGE` (`'pl'`) is a literal so callers can pass it
  to `TranslateService.use` without a non-null assertion, and a spec asserts it is the entry
  flagged `default`, so the two cannot drift.
- **Adding a language is two edits and no code change (FR-013).** One entry in `LANGUAGES`, one
  `<code>.json` with every key the default language declares. The switch renders
  `LanguageStore.available`, so it picks the language up with no component change.
- **A component reads a key, never a literal.** The template uses the pipe
  (`{{ 'nav.calendar' | translate }}`); a `.ts` that needs a string uses `t('key')` from
  `injectTranslate()`. A pure feature module (`bookings-table.ts`, `calendar-events.ts`) cannot
  inject, so it takes a `TranslateFn` parameter and the component supplies `injectTranslate()` —
  the module stays pure and the string is still the active language's. `TranslateService.instant`
  reads the service's signals, so a `computed()` that calls the `TranslateFn` re-runs when the
  language loads; that is why a derived label updates on a switch without a manual subscription.
- **A column header is a translation key, and only the pipe makes it one.** `TableComponent`
  renders `{{ column.label | translate }}`, so every tab passes a key (`clients.columns.name`) and
  a literal still renders unchanged (the pipe returns an unknown key as-is). It rendered
  `column.label` raw until T048's screenshot pass, so all five registers showed
  `bookings.columns.nick` to the user — and neither guard could see it: `no-hardcoded-copy` flags
  literals, not keys, and a row-text assertion never touches the `<th>`. `table.component.spec.ts`
  now asserts a key renders the catalogue's text, which is the only assertion that fails on a
  header that is not translated.
- **`LanguageStore` owns the choice, not the strings.** `set(code)` writes the signal, persists
  to `localStorage` under `book-space.language`, mirrors the code onto `<html lang>` and awaits
  the file load; the translation strings are read through the pipe, which ngx-translate marks
  dirty on the change event (the zoneless requirement, satisfied without a manual signal). A
  failed load is swallowed, like `AuthService.restore()`: the app stays usable on the fallback
  language rather than aborting bootstrap. An unsupported stored code falls back to the default
  rather than requesting a `<code>.json` that does not exist.
- **Two specs are the guarantee a JSON catalogue cannot give at compile time.** The move from a
  TypeScript object to JSON traded `COPY.calendar.title`-fails-the-build for a runtime check, and
  these are the replacement:
  - `libs/i18n/src/lib/translations.spec.ts` is **key completeness (FR-006, SC-003)**. It reads
    the *shipped* `pl.json` and `en.json`, flattens both to dotted keys, and asserts every
    default key is present in every other language, that no extra key exists (a translation for a
    string no screen renders is dead data), and that every `{{param}}` set survives. It also
    asserts no value is empty. A partial translation fails CI rather than falling back silently.
  - `apps/ui/src/app/no-hardcoded-copy.spec.ts` is the **retargeted literal guard (T240,
    FR-012)** — see the Angular-UI section above for the shape.
- **The `i18n` project is a shared library and CI must name it.** Like `date-time` and
  `booking-rules`, a change to `libs/i18n` is *not* covered by `run-many --projects=server,ui`;
  `ci.yml`'s unit-test and coverage steps name `i18n` explicitly, so a change to the language
  store or the catalogue cannot pass unnoticed.
- **The server-side artefacts that carry Polish stay Polish (decision 2, FR-015).** The CSV
  export, the printable report and the notification e-mail bodies are read outside the browser
  (a spreadsheet, an inbox), so they cannot use the UI's translation layer; translating them
  would need a server-side catalogue and a per-request locale for no user benefit. The UI's
  translation layer is the only i18n surface — there is no server-side translation file and no
  `Accept-Language` negotiation. The one exception is the e-mail **signature**, which becomes the
  configured `TENANT_NAME` (a hardcoded brand is a de-branding defect regardless of language).
  This is documented in `ui-conventions.md` and `README.md` so the next reader does not "fix" it
  by translating the CSV.
- **The documentation keeps the legacy provenance (decision 3).** The product is de-branded
  (FR-007), but `README.md`, `AGENTS.md` and `specs/` still name the legacy origin and the
  previous tenant — the two are different audiences and are treated differently on purpose.
  `tools/scan-brand.js` scans `apps`/`libs`/`tools` and deliberately **not** those three, so the
  provenance is allowed to stay while a brand in shipped source fails CI.
- **The tenant identity is configuration, and the UI hides an absent value.** The product carries
  no tenant's name, address or URL: `GET /api/tenant` serves `ITenant` from the `TENANT_*`
  settings (`libs/models/tenant.model.ts`, `DEFAULT_TENANT_NAME = 'Book Space'`). An absent or
  blank value is `null` and the UI hides the element rather than rendering an empty link, and
  `TENANT_STAFF_EMAIL` is server-only — the public read never publishes the staff inbox. See the
  tenant bullet in the UI conventions section for the store's fail-open initializer.
- **The Summary deny-list is gone with the de-branding (#195), not merely emptied.** The legacy
  default named a real person at the previous tenant, so a per-account Summary exception is both
  a privacy leak in a generic product and a privilege decision that cannot be reasoned about from
  the role alone. `canSeeSummaryTab` is office/administrator and nothing else,
  `capabilitiesFor(role)` takes no second argument, and `reporting/deny-list.ts` no longer exists
  — the full rationale is in the constraints section below. Do not reintroduce it as a setting.

## Demo data for local work (#235)

- **`tools/demo-data` is the local dataset, and it is out-of-band on purpose.** A fresh database
  has the twelve facilities and nothing else, so every screen is empty; this tool writes the
  accounts, clients and bookings a screen needs. It is a `tools/` project with `run`/`test`/`lint`
  and ships in no image, so demo records cannot reach a deployment because an environment
  variable was set — the same reason `bootstrap-admin` and `migration` are not in the server.
  `SEED_REFERENCE_DATA` was the wrong shape for this: it runs on boot, inside the API.
- **`--target` is required and has no `DB_URI` fallback.** A shell with a deployment's connection
  string exported must not be enough to seed demo records into it. That is also why the tool
  reads no environment variable at all.
- **Ids are deterministic, derived from a namespace and a key (`demoId`), including the embedded
  slot ids.** Mongoose gives every subdocument a random `_id`, so without the slot ids a re-run
  would rewrite the same booking with different slot ids and the tool would only be idempotent at
  the document count. With them a re-run is a byte-identical replace, which is what the
  integration spec asserts by comparing a document before and after.
- **Users are created, not upserted.** The password must go through the users schema's
  `pre('save')` hook; an upsert bypasses hooks and would store the plaintext. An account whose
  e-mail already exists is left alone, so a re-run does not undo a password someone changed
  (asserted in `seed.integration.spec.ts`).
- **Every document is validated against the server's real schema before it is written**
  (`Model.validate`, then `replaceOne`). A schema change that invalidates the dataset fails the
  tool instead of leaving a half-written database, and the alternative — writing with the driver —
  is what would let a demo record be one the API cannot read.
- **Slots are built with `@booking/date-time` at facility wall-clock hours**, never `new Date(...)`
  on a string, so a seeded booking is what a real submission would store: the calendar, the
  conflict rules and the reporting all read the same instants. `month` is derived from the first
  slot in the facility calendar, matching the API's create path.
- **`--dry-run` must write nothing, so the connection sets `autoCreate: false, autoIndex: false`.**
  Compiling a model builds its indexes in the background, and building an index on a collection
  that does not exist creates it — the trap `infra/scripts/ensure-collections` documents. The API's
  own connection creates the indexes when it boots.
- **A first run with no `mongod` is the failure the tool meets most, so it names the target and
  fails in five seconds.** The driver's own message (`connect ECONNREFUSED ::1:27017`, after a
  30-second server-selection window) says neither which tool was connecting nor that a database
  was expected. `connectOrExplain` wraps it, `redactUri` strips `user:password@` from what it
  prints (the message lands in terminals and issues), and `main.ts` sets
  `serverSelectionTimeoutMS: 5000`. Both are asserted in `seed.spec.ts`.
- **The dataset deliberately contains one overlapping pair** (`Konflikt A`/`Konflikt B`, same
  facility and day). The conflicts counter is otherwise a permanent zero locally, and a screen
  that always reads zero is a screen nobody notices breaking. `dataset.spec.ts` asserts the pair
  is the *only* overlap, so a new row that accidentally collides fails the suite.

## Operations, backup and retention (T060)

- **`docs/operations.md` is the runbook; `tools/backup` is the tool.** The cadence (daily full
  dump), the disaster-recovery targets (RPO 24 h, RTO 4 h), the restore procedure and the
  legacy cut-over live in the runbook; the `backup`/`restore`/`verify-restore`/`purge`
  subcommands are the tool. A change to one without the other is a runbook that names a command
  that does not exist.
- **The archive is Extended JSON, and the round trip is what proves it.** `EJSON.stringify(…,
  {relaxed: false})` renders an `ObjectId` as `{"$oid": …}` and a `Date` as `{"$date": …}`, so
  the matching `EJSON.parse` reconstructs the BSON value. A plain `JSON.stringify` dump turns
  every id into a hex string and every date into an ISO string, and the restore then writes
  documents the API cannot query by `_id`. `archive.spec.ts` asserts the types survive, because a
  count-only check would pass a restore that coerced every one of them.
- **`verify-restore` reconciles by count *and* by a canonical rendering of every document.** A
  count alone passes a restore that wrote the right number of documents with the wrong types —
  which is the exact failure the Extended-JSON round trip exists to prevent.
- **A restore replaces the target collections, it does not merge.** A leftover document the
  archive does not contain is a record the backup does not cover, so `restore` deletes each
  collection before inserting. The destructive target is one the operator named on the command
  line, and the verification step is what proves the restore worked.
- **The retention anchor is the last slot day, never `modifiedAt`.** `modifiedAt` is stamped by
  every write path (approval, slot replacement, archive — FR-016), so an archived booking
  re-saved once would have its retention clock reset and outlive its window. The last slot day is
  immutable once the booking is done. The predicate lives in `retention.ts` and the tool re-checks
  every candidate against it, so the database filter is an optimisation and can only make the tool
  read more, never delete a record the rule rejects.
- **A retention cutoff is a calendar subtraction, not a millisecond offset.** `now - months * 30
  * 24 * 3600 * 1000` drifts and moves the boundary; `setMonth(getMonth() - months)` is what a
  retention policy means. The window is expressed in **months** (`DEFAULT_RETENTION_MONTHS = 11`,
  `--retention-months`) because eleven months is not a whole number of years — a `setFullYear`
  subtraction cannot represent it (#198). The boundary is strict (`<`), so a booking exactly on
  the cutoff is kept — a record kept a moment past its window is recoverable, one deleted a
  moment early is not. The rollover cases (31 Jan minus a month rolls to 3 Mar; 29 Feb minus
  whole months rolls forward) are pinned by named tests rather than left to be discovered.
- **A purge exports before it deletes.** `--export` writes the removed documents to an archive so
  a purged booking can still be produced if a question is asked; that export is the difference
  between retention and data loss. The `skipped` counter (filter matches the predicate refused)
  is the signal that the filter and the rule have drifted apart.
- **A new tool is an Nx project, and it must be added to CI's `run-many` list *and* the coverage
  summary table.** `tools/backup` declares `run`/`test`/`lint` targets like `tools/migration`, and
  `ci.yml` now names it in both the `--projects=` list and the coverage `projects` array. A tool
  added to one and not the other either never runs in CI or never reports its coverage.
- **The tool's `connect` seam is injected, and a spec supplies `runtimeAdapters: {os}`.** The
  production `connect` (`mongoose.createConnection(uri)`) cannot run under Jest's `vm` sandbox —
  the driver's dynamic `import('os')` is rejected and the handshake hangs rather than erroring
  (the same trap `apps/server/src/testing/` documents). The spec's injected `connect` passes the
  escape hatch; `main.ts` uses the plain one.

## Azure deployment (003)

`specs/003-azure-deployment/` is the specification (spec, plan, research, contracts). The
infrastructure is `infra/bicep/` and the release is `.github/workflows/release.yml`.

- **The database is "Azure DocumentDB" (vCore), not the RU-based "Cosmos DB for MongoDB".** The
  two are separate services: DocumentDB uses dedicated vCore clusters, the RU service uses
  request-unit throughput. The API's data code is unchanged — only `DB_URI` (and the migration's
  `--target`) point at it — because the connection string is a normal `mongodb+srv://` URI the
  existing `env.validation.ts` regex already accepts. Do not reintroduce the RU service's
  constraints (the "unique index only on an empty collection" rule, the `$regex` scan penalty):
  vCore does not have them, and the earlier draft of the plan was shaped by them (research R2).
- **The private topology is the point, not a hardening option.** The API and the database both
  have `publicNetworkAccess: Disabled` and are reached only through private endpoints; the UI is
  the only public surface and its nginx proxy is the only caller of the API. Three subnet types
  are involved and Azure forbids sharing them: VNet integration, private endpoint, and the two
  `*-staging-integration` subnets, which are **reserved** — App Service allows two regional VNet
  integrations per plan and the two apps consume them, so the staging slots share their parent's
  subnet. `network.bicep` creates all six; `app-service.bicep` points both slot integrations at
  the parent (a third subnet is rejected with a generic 500).
- **A private backend cannot be smoke-tested directly.** The release's post-deploy check goes
  through the **frontend** (`GET <host>/api/buildings`), because a public `curl` to the API host
  name fails even on a healthy deploy (SC-005). If a smoke test is ever "fixed" to hit the API
  host name, it will fail forever.
- **Slots require Standard or higher, and a slot needs an outbound path.** The plan SKU is
  a parameter (`appServicePlanSku`, `P0v3` in dev, `P1v3` in prod); a `B1` plan cannot have slots,
  so a dev deployment on `B1` would not exercise the release path. A slot starts its own
  container and the API container connects to the private database on boot, so it needs the
  outbound path — but it **shares its parent's integration subnet** (the two-regional-integration
  limit). The API slot's own private endpoint is `provisionApiSlotEndpoint`, off by default
  (research R7).
- **GitHub → Azure is OIDC, and there is no Azure secret in the repository.** `release.yml` uses
  `azure/login` with `id-token: write` against the federated credential `identity.bicep` creates.
  The client/tenant/subscription ids are repository **variables**, not secrets — they identify the
  federated identity and the exchange is what proves the caller (research R5, FR-005). A stored
  client secret would not fail `tools/scan-bundle.js`, but it contradicts the posture the spec
  chose, so do not add one "for simplicity".
- **`identity.bicep` creates two federated credentials.** The deploy job uses the `production`
  environment (`github-<environment>`), while `build-and-push` has no `environment:` and presents
  `ref:refs/heads/main` (`github-main`). The three Azure coordinates are repository-level
  variables, so the build job can read them too.
- **The CLI runbook is `infra/cli/deploy.sh`, and it is not the Bicep's equal on the ACR pull.**
  It stands up the same topology idempotently, with the `serverVersion: 8.0`/`2026-06-01`/
  `sharding` cluster, the parent-subnet slot integrations, the `WEBSITE_DNS_SERVER`/
  `WEBSITE_VNET_ROUTE_ALL` settings and the Mongo **SRV** record. It defaults to
  `ACR_AUTH=admin` because `az webapp create --acr-identity` has been observed not to persist
  `acrUserManagedIdentityID` on an existing app; the Bicep sets it at create and is the
  identity-only path. `ACR_AUTH=identity` is best-effort.
- **`mongodb+srv://` needs the private DNS SRV record, not only the A record.** The private
  endpoint's zone group creates the A; `main.bicep` (and the CLI script) adds
  `_mongodb._tcp.<cluster>` with port 10260. Without it the driver cannot resolve the cluster and
  the API hangs on the Mongo connection before it listens on 3000.
- **The UI's nginx must proxy the API host, not the UI host.** `proxy_set_header Host $host`
  forwards the browser's host (`app-...-ui...`), and the API's App Service answers 403 for a host
  it does not own; the template uses `$proxy_host`. nginx resolves `API_UPSTREAM` at startup, so
  the UI container also needs `WEBSITE_DNS_SERVER=168.63.129.16`/`WEBSITE_VNET_ROUTE_ALL=1`.
- **`release.yml` is separate from `ci.yml`, and it is dispatched by hand (#290, decision 6).**
  `ci.yml` is the merge gate and its single `CI` check is what branch protection requires (FR-013);
  the release is `workflow_dispatch` only — `gh workflow run release.yml --ref main` — because a
  merge is a code decision and a deploy is a production decision. Merging them would let a release
  path be skipped by a check that is not required, or make the merge gate depend on Azure
  credentials. Three details hold the manual trigger together:
  - **A `preflight` job is what makes "manual" safe rather than merely convenient.** It refuses a
    commit that is not an ancestor of `main` (a dispatch can be started from any branch) and one
    whose own `ci.yml` run on `main` did not conclude `success` — the ruleset's `bypass_mode:
    always` lets an administrator push to `main` without the required check, so "it is on `main`"
    is not evidence that it passed. The CI lookup is `gh api .../actions/workflows/ci.yml/runs?
    head_sha=<sha>`; a squash merge's commit gets its own `push` run, which is why the query
    works, so **do not drop `push: branches: [main]` from `ci.yml`** — without it every release
    fails the preflight with "no ci.yml run exists".
  - **The concurrency group is the constant `release`, not `release-${{ github.ref }}`.** Both
    deploys touch the same two App Services whatever ref was dispatched, and `cancel-in-progress`
    stays `false`: a half-finished deploy is worse than a queued one.
  - **The gate aggregates three jobs** (`success,success,success`), so its `needs` list and the
    expected string move together. The `Release` check is not a branch-protection check; `main`
    requires `CI` only.
- **The release refuses an unprovisioned deployment, and that is what makes a parked deployment
  safe (#260).** The whole topology is one resource group, so it is deleted when it is not in use.
  `preflight` therefore checks the eight `vars` before anything is built and fails with the list of
  the unset ones, and it rejects a non-GUID `AZURE_CLIENT_ID` — a `principalId` or a resource id
  pasted there is a GUID-shaped mistake that AADSTS reports as "not found", i.e. as a deleted
  identity. Two traps:
  - **All eight are repository-level variables.** `preflight` has no `environment:`, so an
    environment-scoped copy reads as unset there and refuses a deployment that is in fact
    provisioned. `deploy` would see it; `preflight` cannot.
  - **`azure/login` masks the client id.** `LoginConfig` calls `core.setSecret` on the service
    principal id, which is why the AADSTS message shows `***`. A later step echoing the full value
    is masked too, so `.github/scripts/explain-login-failure.sh` prints a `prefix…suffix`, which
    survives masking and is enough to compare against `az identity list --query "[].clientId"`.
  Both login steps are `continue-on-error: true` with an `Explain a failed login` step after them;
  that step is what fails the job, so a login failure cannot be swallowed.
- **A `dev` deployment cannot log in the `production` deploy job.** `dev.bicepparam` pins
  `githubEnvironment = 'dev'` and `infra/cli/deploy.sh` defaults `GITHUB_ENV=dev`, while
  `release.yml`'s `deploy` job runs in the `production` environment. `build-and-push` succeeds —
  it presents `ref:refs/heads/main`, which both param files create — and `deploy` fails with
  `AADSTS70021`. Deploy the release path with `prod.bicepparam`, or pass
  `githubEnvironment=production`.
- **An empty App Service plan still bills.** Deleting the apps but keeping the group leaves the plan
  (and a DocumentDB cluster, which bills until the cluster itself is deleted) on the invoice.
  `az group delete` is the teardown; it also removes the managed identities, so re-provisioning
  produces a **new** `AZURE_CLIENT_ID` and the variable has to be re-set.

- **Region defaults to Poland Central, and it is a parameter.** `location` in `main.bicep` (and
  the params files) defaults to `polandcentral`; the data is personal data and the users are in
  Poland, so the region is a data-residency decision the operator can review and change without
  editing a module (FR-017, research R9).
- **`infra/scripts` (`ensure-collections`) binds the server's real schemas; it is not a
  hand-written index list.** The tool creates the collections and every index by importing
  `SchemaFactory.createForClass(...)` through the `@server/*` aliases and calling
  `createIndexes()`, so the deployed indexes cannot drift from the ones the API assumes. Like
  `tools/migration`, it needs the `@nx/enforce-module-boundaries` exception scoped to its own
  `eslint.config.mjs`, and its `connect` is injected so a spec can pass
  `runtimeAdapters: {os}` under Jest's `vm` sandbox.
- **A tool's `run` target needs `-r tsconfig-paths/register`, and a unit test does not prove it.**
  The `@server/*` aliases are a TypeScript feature; `ts-node` leaves the specifier in the emitted
  `require`, so without `tsconfig-paths/register` the tool dies with `Cannot find module
  '@server/…'`. `nx test` runs through `ts-jest`, whose `moduleNameMapper` resolves the aliases —
  so **the unit suite passes while `nx run <tool>:run` is broken**, which is how the bug shipped
  once. `infra/scripts/src/lib/run-target.spec.ts` guards it two ways: it asserts every tool's
  `run` command carries the flag, and it spawns `ts-node` with and without the flag to prove the
  flag is load-bearing (not decoration).
- **A new `infra/` project is an Nx project, and CI must name it.** `ensure-collections` declares
  `run`/`test`/`lint` and is named in `ci.yml`'s `run-many --projects=` list **and** the coverage
  summary table (`coverage/infra/scripts/coverage-summary.json`) — the same trap `migration`,
  `backup`, `bootstrap-admin`, `date-time`, `booking-rules`, `reporting` and `version` document.
  A project added to one list and not the other either never runs in CI or never reports.
- **`yarn nx run <tool>:run -- --target …` silently drops `--target`; use `npx nx` or bare `nx`.**
  Yarn 1 removes the `--` separator before it runs the `nx` binary, and `--target` is then read as
  Nx's *own* option (`nx run-many --target=…`) and consumed, so the tool never sees it and exits
  with `Usage: … --target <mongodb-uri>`. `--source`, `--dry-run` and every other flag are
  forwarded normally — only `--target` collides, and every tool here takes one. The documented
  form is therefore `npx nx run ensure-collections:run -- --target "$DB_URI"` (or bare `nx run
  …`); a `yarn nx run … -- --target …` line looks identical and fails. This was latent in the
  README, both quickstarts and the bootstrap-admin/migration/backup examples — a unit test cannot
  catch it, because `nx test` never runs the `run` target's CLI. When adding a tool, invoke it
  once by hand through the documented command before writing the docs.
- **The `{name, _id}` client index is required, and `{name}` alone is not it.** The clients list
  sorts by `{name: 1, _id: 1}`; an index on `{name: 1}` cannot supply the `_id` tie-break, so
  MongoDB blocks with an in-memory `SORT` over a `COLLSCAN` — verified with
  `explain('queryPlanner')` against a real `mongod`. `data-model.md` § 2 and `AGENTS.md` both
  named the compound index while the schema declared only `{name: 1}`; `client.schema.ts` now
  declares both, and the tool's spec asserts the compound key is created.
- **Mongoose writes on connect: `autoCreate`/`autoIndex` default to `true`, so a "read-only"
  tool must turn both off.** Compiling a model builds its indexes in the background, and building
  an index on a collection that does not exist *creates the collection* — so a connection that
  only binds models still writes. `ensure-collections`' `--dry-run` was therefore not read-only,
  and the background build raced the tool's explicit `createIndexes()`, which made the dry-run
  assertion flake (it failed roughly one run in several, and passed alone). `openConnection`
  (`infra/scripts/src/lib/models.ts`) sets `{autoCreate: false, autoIndex: false}` on the
  connection; both are required — `autoIndex` alone still leaves `autoCreate`, and vice versa. The
  per-model options (`connection.model(name, schema, collection, {autoIndex: false})`) do **not**
  take effect for this in Mongoose 9; the connection-level option does. `cli.spec.ts`'s "binding
  the models creates nothing on its own" pins it, and it fails if the option is dropped. The same
  trap applies to `tools/migration` and `tools/backup` if either ever grows a dry-run.
- **A `.bicepparam` reads secrets from the environment, never from the file.** `dev`/`prod`
  parameter files use `readEnvironmentVariable('DOCUMENTDB_ADMIN_PASSWORD')` and the GitHub
  coordinates, because a committed password is the leak the private topology exists to avoid. The
  app settings (`DB_URI`, `JWT_SECRET`, `MAIL_*`) are set on the App Service **after**
  provisioning, not written into a parameter file and not written by the release (which changes
  only the image and stores no secret), so the connection string (which carries the password)
  never enters a committed file. Set them on the app **and** its `staging` slot:
  `app-service.bicep` gives the slot its own `appsettings` resource with the base settings only,
  so a slot without them swaps an API into production that boots with no `DB_URI`.

## The README and its artwork

- **The banner is composed, not captured.** `docs/hero.png` is `docs/screenshots/hero.html` rendered
  in a headless Chromium — the page places three real screenshots (`02`, `05`, `10`) in CSS device
  frames and draws the copy beside them. Changing one of those three means re-rendering the banner,
  or the banner and the gallery disagree about what the product looks like. The page needs nothing
  installed: it opens in a browser, and the CSS frames are the whole "mockup".
- **The three statistics in it are claims, and they rot.** `2,477 tests`, `99.9%`, `100%` were
  recounted on 2026-12-25 (`nx run-many -t test --configuration=ci --skip-nx-cache
  --output-style=stream | grep 'Tests:'`; `coverage/apps/server/coverage-summary.json`). A banner
  that overstates a number is worse than a banner with no numbers, so recount rather than assume
  when the suites move. `docs/screenshots/README.md` records the same, next to the artwork.
- **`docs/social-preview.png` is the same render at 1200×630.** GitHub's social preview is uploaded
  through the repository settings, not the API, so the file lives here for whoever sets it — and for
  a post that needs 1.91:1 rather than the README's 1.905:1.

## Logging

`LoggingModule` is registered once in `AppModule` and applies to every route, so a new
module is covered without opting in. Records are one JSON object per line.

- Use `StructuredLogger`, not `console.log` or Nest's `Logger` directly.
- The correlation id and the acting user are ambient (`request-context.ts`); do not thread
  them through a method signature.
- The store is created in the **correlation-id middleware**, not in an interceptor. An
  interceptor returns an observable that is subscribed after it returns, so a context
  opened around its body has already been left by the time the handler runs.
- Redaction is applied by the logger, so a call site does not have to remember. It matches
  on the key (`password`, `token`, `email`, …) **and** on the value, because an address can
  arrive under a key such as `recipient` that names nothing.
- A failing request is logged from the error path, and its status comes from the exception
  — the filter that sets the response status has not run yet at that point.

## Observability (#261)

Metrics are exported in process in the Prometheus text format at `GET /api/metrics`, and the
structured log stream is the error record. The decision, the metric list, the alert queries and the
on-call procedure are in `docs/operations.md`; the traps are here.

- **The request counter is a middleware, not an interceptor.** Nest runs guards *before*
  interceptors, so a `401`, `403` or the `429` from the rate limiter never reaches an interceptor —
  and those are exactly the statuses the alerts are built on. `HttpMetricsMiddleware` registers
  before the guards and records from `res.on('finish')`, which sees the status the caller actually
  received. The logging interceptor is fine as an interceptor because it describes the handler, not
  the request.
- **A metric label must be a route pattern, never a URL.** `request.route.path` (`/api/bookings/:id`)
  is bounded; `originalUrl` carries ids and query strings, so `?search=` would create a series per
  record — unbounded cardinality is how a metrics endpoint becomes the outage. The label includes
  the `/api` prefix because that is the path Express matched, and a request that matched nothing is
  `unmatched`. Read `request.route` inside the `finish` handler: at middleware entry Express has not
  routed yet.
- **The scrape cannot count itself.** A record is written when the response finishes, and the body
  has already been rendered by then, so `GET /api/metrics` is absent from its own exposition. A test
  that asserts on the scrape's own request will fail; assert on a request made before it.
- **`/api/metrics` is administrator-only on purpose**, and a scraper needs its own credential when
  one exists — that is a new task, not a reason to make the endpoint public. The body names every
  route and the traffic each gets, which is a map of the system for anyone probing it.
- **The database metric is sampled by the readiness probe.** `db_up` and `db_ping_duration_seconds`
  are written by `HealthService`, so they move only as often as App Service polls `/api/health`.
  Per-query latency needs driver command monitoring on a connection the test harness builds
  separately; that is a documented next step, not a gap to close by widening the probe.
- **The log transport fan-out is where a sink attaches, and redaction runs before it.**
  `StructuredLogger` builds the record once, redacts once, then hands the same object to every
  transport in `LOG_TRANSPORTS`. A second logging implementation for an error tracker would be a
  second place that has to remember to redact. A transport that throws takes the request with it, so
  a network sink must swallow its own failures.
- **The registry is in memory, and `ctx.reset()` clears it.** A suite that asserts an exact counter
  would otherwise inherit every request the previous case made — the same reason `reset()` clears
  the rate-limit windows. A spec that lowers `PUBLIC_RATE_LIMIT` (as the metrics spec does to
  produce a real `429`) must delete the variable in `afterAll`: Jest reuses a worker process across
  files, so a leaked limit of `1` makes an unrelated suite answer `429` partway through.
- **A sort comparator only runs when there are at least two elements.** `MetricsRegistry.render()`
  sorts names and series; a test suite with one gauge, or one series per histogram, leaves those
  comparators uncalled and the file at 77 % *functions* while every line is covered. The "sorts
  gauge and histogram names and series" case exists to call them.
- **The alerts are PromQL in the runbook, not a rules file.** There is no Prometheus to load a
  `alerts.yml` into, and a YAML nobody loads is worse than a query a human can run. When a collector
  exists the queries move verbatim.

## Reporting reads (#257)

`ReportingService` reads accepted bookings for one client, or for all of them, bounded by the
report's month range. Three traps, all measured.

- **The reporting range filter is `{bookedTimes: {$elemMatch: {day: {$gte, $lte}}}}`, and the
  `$elemMatch` is load-bearing twice.** It is the report's own meaning — *a* slot inside the window
  — while the dotted `{'bookedTimes.day': {$gte, $lte}}` is satisfied by one slot before the window
  and another after it. And `bookedTimes` is multikey, so with the dotted range MongoDB keeps the
  upper bound and drops the lower one (`indexBounds` = `[MinKey, to]`): the scan starts at the
  beginning of the collection and filters after the fetch. On 432 bookings over three years, for a
  one-month report: **324 documents examined dotted, 12 with `$elemMatch`**, same 12 rows. A spec
  that only asserts the key (`{clientId, accepted, bookedTimes.day}`) passes with either form.
- **The combined export is one query, not one per client.** `csv()` without a `clientId` fetches
  `{clientId: {$in: ids}, accepted: true, …range}` once and groups in memory, iterating the client
  list so the row order is what the per-client loop produced. The call count is invisible over
  HTTP, so the regression guard is the unit spec's `bookingModel.find` assertion: three clients
  must produce exactly one call.
- **`{clientId: 1, accepted: 1}` is gone, replaced by `{clientId: 1, accepted: 1,
  'bookedTimes.day': 1}`.** The two-key key is the new one's prefix, so it served nothing the new
  one does not; keeping both would be write cost for no read. `ensure-collections` creates the new
  key from the schema, but it does not drop the old one — an existing deployment should
  (`db.bookings.dropIndex({clientId: 1, accepted: 1})`).
- **`$in` for a single client id as well, deliberately.** One filter serves the single-client
  summary, the PDF and the combined export, so the range cannot be applied on one path and
  forgotten on another; a single-value `$in` is the same index bound as an equality.

## Constitution

`.specify/memory/constitution.md` (v1.0.0) is binding. It supersedes other practices, so
read it before starting work that touches authorisation, domain logic or shared types.

The principles that change day-to-day decisions most often:

- **Server-side enforcement** — a rule enforced only in the UI does not exist.
- **Test-first for domain logic** — a task implementing domain logic is not complete
  until its tests pass; a behaviour change changes a test. A `toBeDefined()` assertion is
  not a test.
- **Measured coverage** — 80 % on the domain modules, 100 % on files added or modified,
  and the global threshold is a ratchet that is never lowered.
- **Single source of truth for types** — payload types live in `libs/models`, not in each
  app.

The spec-driven artefacts are `specs/001-booking-platform-rewrite/` (spec, plan, tasks,
contracts, `ui-conventions.md`, `backend-conventions.md`) and
`specs/002-dependency-modernization/` (complete). Work not traceable to a task in a
`tasks.md` is out of scope until it is written down.

## Backend conventions that are easy to break

- **A user-supplied substring search must be regex-escaped before it reaches `$regex`.**
  `buildBookingQuery` turns the tenant-name `search` (FR-021) into
  `{$regex: escapeRegExp(term), $options: 'i'}`. Without the escape, a term containing `.` or
  `*` is read as a pattern (matching more than the caller asked for) and a term such as `(` is
  an invalid expression the driver rejects. The legacy search used a string `includes`; a regex
  is the closest MongoDB equivalent, so it has to be made a literal first. The DTO also bounds
  the length (125), so a pathological term is refused at the boundary rather than compiled.
- **The tenant-name search is a substring regex and deliberately has no index (#258).** MongoDB
  cannot bound an index scan with an unanchored case-insensitive regex, so `personName` carries no
  index and the filter rides the recency index the period already uses. A prefix anchor or a
  `$text` index would be index-served and would break FR-021 — `owal` must still find "Kowalski" —
  and `performance.integration.spec.ts` measures that adding `{personName: 1}` changes the plan
  not at all, so the index would be write cost only. The bound is the period: the public calendar
  must name one, staff default to the academic year, and `all=true` is administrator-only. Do not
  "fix" this by adding an index; the decision and its numbers are in `data-model.md`.

- **Guards must be attached per route when one route in a controller is public.**
  `BuildingController`'s list is public (`OptionalJwtAuthGuard`) while its single read and
  writes are staff-only. A class-level `@UseGuards(AuthGuard('jwt'), RolesGuard)` runs *before*
  the method's `OptionalJwtAuthGuard` — Nest concatenates class and method guards — so it would
  reject the anonymous list request the route exists to serve. The guard belongs on each route.
  The same shape as `BookingController`, which is public on the list and per-route elsewhere.
- **A public read of a route that also serves staff needs the redaction in a serialiser, and
  the field list in `libs/models`.** `GET /buildings` answers the full record to staff and a
  redacted one to an anonymous caller; `serializePublicBuildings` deletes
  `PUBLIC_BUILDING_REDACTIONS` and the spec asserts each name individually, because a redaction
  list that is wrong is a disclosure and a count assertion would not catch a missing name.
  Assert on the raw response text in the integration test: a field present but `undefined` still
  travels, and `toHaveProperty` does not see it.
- **Validation and error mapping are configured once, in
  `apps/server/src/app/config/configure-app.ts`**, and applied by both `main.ts` and the test
  harness. Do not register a `ValidationPipe` or exception filter in `main.ts` directly: the
  harness boots `AppModule` without running `main.ts`, so anything registered only there is
  absent in every integration test and a regression that removed it would still pass. A lint
  rule bans `new ValidationPipe()` in controllers.
- **Validation failures are `422`, not Nest's default `400`.** `contracts/openapi.yaml`
  declares 422 and the UI is written against the contract.
- **A 5xx response never carries the cause.** Services catch a database error and re-throw
  `new HttpException(rawMessage, 500)`, so the filter treats every 5xx as opaque and logs the
  real error instead. Without this a malformed id returns the Mongoose message naming the
  model.
- **Integration tests that boot `AppModule` need a raised Jest timeout.** Starting `mongod`
  exceeds the 5s default on a cold CI runner. When it times out the hook's assignment never
  runs and the suite fails in teardown on `undefined`, which reads like a different bug — this
  passed locally and failed only in CI. `jest.config.ts` sets `testTimeout: 120_000` globally
  so a new spec cannot forget it.
- **A service that reads a document through `.lean()` needs the stub to return a query, not a
  promise.** `NotificationService.loadBooking` and `ReportingService.requireClient` call
  `model.findOne(...).lean()`, so a unit-spec stub of `findOne` that resolves the document
  itself throws `findOne(...).lean is not a function` and the service maps it to a 500 — the
  test then fails with a status mismatch rather than the real cause. Stub
  `findOne: () => ({lean: () => Promise.resolve(doc)})`.
- **A boolean query flag needs `@BooleanQuery()`, not a bare `@IsBoolean()`.** The global pipe
  runs with `transformOptions.enableImplicitConversion`, which coerces a query string with
  `Boolean(value)` — and `Boolean('false')` is `true`. So `?fromTheBeginning=false` inverts.
  A `@Transform` that reads the callback's `value` does **not** help: `value` is already
  coerced by the time the transform runs. Read the raw source instead — the callback's
  `obj[key]` is still the string. `summary-query.dto.ts` and `booking-query.dto.ts` both carry
  a local `BooleanQuery`; each drives the real `ValidationPipe` in its spec, because a
  hand-built `plainToInstance` would not reproduce it.
- **A `@BooleanQuery()` transform needs an explicit-`undefined` case in its spec to reach the
  branch it guards.** The branch is `raw === undefined ? undefined : ...`, and a query object
  that omits the key (`{}`) does not run the transform at all — class-transformer skips an
  absent key. `transform({fromTheBeginning: undefined})` is what executes the `undefined` arm;
  without it the file sits at 75% branches and the reporting coverage group's 80% floor hides
  a genuinely uncovered path.
- **The reporting month range is facility-local, not UTC.** `startOfFacilityMonth` /
  `endOfFacilityMonth` (`@booking/date-time`) go through `instantFromWallClock`, so a
  slot late on the last local day of a month belongs to that month even when its instant is in
  the next UTC month. A `Date.UTC` bound would move a booking between months at the edges.
- **A legacy local-time value is a Europe/Warsaw wall clock, and the migration must say so
  (T055, R4).** The legacy app built slot times by concatenating a local date and time and
  parsing them in the *viewer's* browser zone (`overwriteDate`), while `day` was anchored at
  `T00:01:00.000Z` — neither is an instant. `instantFromLegacyLocal` in `@booking/date-time` is
  the reinterpretation (T041/T042 must use it, never `new Date(value)`): the same string parsed
  as UTC moves every slot one or two hours, by a different amount either side of a transition.
  A value in the spring gap maps forward; a value in the autumn repeated hour resolves to the
  *later* occurrence — the same reading `atFacilityTime` gives, pinned by the spec. Do not
  "simplify" this to `new Date(...)`, which is the exact defect the legacy issues #27/#58 are.
- **The migration tool is the `migration` Nx project under `tools/migration`, and it is not in
  the server image (T041/T042).** It reads a directory of per-collection JSON exports, validates
  every transformed record against the server's **real** `SchemaFactory.createForClass(...)`
  schemas, and writes by idempotent upsert on an `_id` derived from the legacy id
  (`lib/identity.ts`). Two traps are worth naming. First, the database-touching code is injected
  rather than imported at module top level (`run(cli, {hashPassword, connect})`), because a
  top-level `import('mongoose')` trips Jest's `vm` sandbox — the same dynamic-import trap the
  server harness documents. Second, the four schemas are imported through `@server/*` aliases,
  and `@nx/enforce-module-boundaries` forbids an app import from anywhere, so the one exception
  is scoped to `tools/migration/eslint.config.mjs` rather than added to the root config. Its
  `coverageThreshold` is 100 % on every metric, and it is named in CI's `run-many` list and
  coverage-summary table; a new project that is not added to both never reaches the gate.
  `month` is derived from the first slot in the **facility** calendar
  (`facilityWallClock(...).month - 1`), matching the UI form's `buildRequest` — `getUTCMonth()`
  on the local-midnight instant reads the previous UTC day for a slot late in the local evening.
- **A new shared library is a project, and its Jest coverage is separate from the apps'.**
  `libs/date-time` declares `test`/`lint` targets in `project.json`; the workspace-wide
  `run-many --all` picks it up, but `--projects=server,ui` does not, so a change to the library
  must run `nx test date-time` (or `--all`) or its tests are silently skipped. Its
  `coverageThreshold` is 100 % and `collectCoverageFrom: ['src/**/*.ts']` excludes the barrel
  (`/src/index.ts$`) the way the server excludes its re-export-only files. `libs/booking-rules`
  (`@booking/rules`, T035) is a second one, and the `test`/coverage steps in `ci.yml` name it
  explicitly (`--projects=server,ui,date-time,booking-rules`, plus its
  `coverage/libs/booking-rules/coverage-summary.json` row) — a new library has to be added to
  *both* the run-many list and the summary-merge table or its coverage never reaches the gate.
  `libs/version` (`@booking/version`, T040) is the third: `ci.yml` now runs
  `--projects=server,ui,date-time,booking-rules,reporting,version,migration,bootstrap-admin,backup,i18n`
  and prints each summary row. `libs/copy` (`@booking/copy`, T061) was the fourth; it is **deleted**
  (T234) once every consumer moved to the catalogue, so it is no longer in the list. `libs/i18n`
  (`@booking/i18n`, T210) is the fourth and the runtime-translation layer (below) — the
  `pl.json`/`en.json` catalogues, the language store and `provideAppI18n()`.
- **The build number is a task input, not just a task dependency.** `libs/version` stamps
  `git rev-list --count HEAD` into a gitignored `generated/build-number.ts`, and both apps swap
  it in through `fileReplacements`. Depending on `version:build` is *not* enough: Nx keys a
  task's cache on its own inputs, and the app build reads the generated file as ordinary
  source, so on the next commit the version task re-runs but the app build is a cache hit and
  keeps the old number. Both apps therefore declare
  `inputs: ["default", "^default", {"runtime": "git rev-list --count HEAD"}]` — the `runtime`
  entry is what invalidates the app build when the count moves. Keep `^default` in that list;
  specifying `inputs` replaces the default set, and dropping `^default` silently stops a
  dependency's source change from invalidating the build. Verified by committing an empty
  commit between two builds: without the `runtime` input the bundle stayed at the old count,
  with it the bundle moves.
- **The committed `build-number.ts` is the fallback, and it must stay `'0'`.** A test run and a
  fresh checkout read `libs/version/src/lib/build-number.ts` (which is never overwritten), so
  `APP_VERSION` is `1.0.0+0` there and `version.spec.ts` asserts the shape (`/^1\.0\.0\+\d+$/`)
  rather than a number that changes with every merge. The generated file is under
  `/libs/version/generated/` in `.gitignore`; committing it would make the stamp a merge
  conflict on every branch.
- **The root `package.json` version is not the product version.** It is `1.0.0`, matching
  `VERSION_BASE` in `libs/version/src/lib/version.ts`, so the two do not read as contradictory.
  Nothing consumes it — the workspace is `private`, there is no `nx release` config, and no tool
  or Dockerfile reads `$npm_package_version` — so it is a display value only. The version the app
  actually reports (`1.0.0+<count>`) is derived from `VERSION_BASE` and the git commit count, and
  `package.json` is not wired into that. If the base ever moves, move both by hand.
- **`git rev-list --count HEAD` needs full history.** CI already checks out with
  `fetch-depth: 0` (Nx needs the merge base anyway), but a shallow clone would stamp a count
  from the truncated history — a wrong number rather than an error. `--unshallow` before
  trusting the value locally.
- **The cyclical expansion, the slot-overlap predicate and the intra-booking check live in
  `@booking/rules`, not in the server.** `expandBookingTimes`, `slotsConflict`, `slotsOverlap`
  and `findIntraBookingOverlap` were moved out of `apps/server/src/app/bookings/` (T035) so the
  public booking form and the API expand a request identically — the same single-source reason
  the date/time conversion was extracted. `conflicts.ts` imports `slotsConflict`, and
  `booking.service.ts` imports `findIntraBookingOverlap`, from the library; do not re-add a
  local copy, which is what would let the week count or the "touching interval is not a
  conflict" rule drift between the two callers. The library's `jest.config.ts` excludes the
  barrel and holds the 100 % threshold, like `date-time`.
- **The UI coverage gate is 100 % on every file, and `app.routes.ts` loaders count.** Adding a
  lazy route without a spec that invokes its `loadComponent` leaves the loader uncovered and
  fails the `ci` run; the `app.routes.spec.ts` table is where each route earns its coverage.
  The booking-request route (T035) is asserted there alongside the calendar and sign-in routes.
- **The CSV column labels are the contract (FR-028), so the label set and order are asserted
  one name at a time.** The file is `\uFEFF`-prefixed, `\r\n`-terminated and `;`-separated, and
  the header is built from `CSV_COLUMNS.map((c) => c.label).join(';')`. A count assertion would
  not catch a renamed or reordered column, and a downstream spreadsheet would silently read the
  wrong column.
- **The mail transport fails rather than dropping a message.** With `MAIL_ENDPOINT`/`MAIL_FROM`
  unset the module installs `UnconfiguredMailTransport`, which throws on every send; the
  service maps that to `502` (FR-036). A transport that resolved instead would report success
  for a notification the operator believes was sent. The recipient is always resolved
  server-side — never from the request body — so a caller cannot redirect a notification
  (FR-035). `POST /notifications/booking` is `OFFICE`/`ADMIN`; `POST /notifications/message` is
  public for the contact form.
- **`POST /notifications/*` answers `202`, and Nest's `POST` default is `201`.** Both routes
  need `@HttpCode(HttpStatus.ACCEPTED)`. Without it the integration spec's `202` assertion
  fails for a reason unrelated to the behaviour (same trap as the approve/archive routes).
- **The notification templates are versioned assets, and the renderer fails on an unfilled
  placeholder (T058).** `notification/templates/templates.ts` holds the four templates
  (`booking-facility`, `booking-staff`, `contact-message`, `employee-message`) with the legacy
  EmailJS ids; `contracts/notification-templates.md` documents each one's recipient, subject
  and variable set. `render` throws when a required `{{name}}` is absent **or empty**, so a
  template that names a variable its caller does not supply fails the send (a `502`) instead of
  shipping `{{club}}` to an inbox. `{{#name}}…{{/name}}` is an optional block whose newline
  must sit *inside* the tags, or a dropped block leaves a blank line. The two booking variants
  are deliberately not merged: the facility variant carries `buildingEmail` and newline-joined
  slots, the staff variant does not and joins with `" / "` — collapsing them changes what one
  audience receives, which is what the task exists to prevent. Do not rename a placeholder in a
  template without the builder; `templates.spec.ts` asserts every declared variable is
  populated for a complete booking.
- **The applicant decision notification is a third audience, and it is operator-triggered
  (T062, FR-052).** `POST /notifications/booking` takes `audience`; `FACILITY` and `STAFF` are
  the legacy notifications and `APPLICANT` (added by T062) tells the requestor their booking was
  approved or rejected. It is *not* an automatic side effect of `POST /bookings/{_id}/approve`
  — open question 5 was answered "an administrator may notify", so the send is an explicit
  action and `BookingsModule` does not depend on `NotificationModule`. Two things make it safe:
  the recipient is the booking's own stored `personEmail` (never the request body), and the
  template (`booking-approved` / `booking-rejected`) is selected from the booking's **stored**
  `accepted` flag — so the e-mail and the record cannot disagree. The `APPLICANT` audience is
  administrator-only, enforced in the controller (it needs the authenticated role, which the
  body cannot be trusted to name) the way `BookingController.getAllBookings` narrows `all`; the
  UI gate is `canApproveBookings`, so the button and the route agree. The two applicant
  templates carry no `legacyTemplateId` — the legacy app never sent them — and deliberately omit
  the facility variant's `buildingEmail` and the requestor's own `email`/`phone`.

## Outbound e-mail provider (#197)

- **The production provider is ACS Email with the tenant's own verified domain, authenticated by
  the App Service managed identity.** `AcsMailTransport`
  (`notification/mail/acs-mail-transport.ts`) posts ACS's own body — `{senderAddress, content:
  {subject, plainText}, recipients: {to: [{address}]}}` — to
  `/emails:send?api-version=2025-09-01` with `Authorization: Bearer <token>`. It is a separate
  transport from `HttpMailTransport`, not a different body in it: pointing `MAIL_ENDPOINT` at
  ACS would post the wrong shape and be refused.
- **There is no ACS access key anywhere.** The token comes from the site's identity
  (`IDENTITY_ENDPOINT` + `IDENTITY_HEADER`, which App Service injects), cached until five
  minutes before `expires_on`. Do not "simplify" this into an HMAC-signed request with
  `ACS_ACCESS_KEY`: a long-lived shared secret is what the identity exists to avoid, and it
  would have to be rotated by hand. `MAIL_ACS_TOKEN` exists only for a local run that has no
  identity, and is never a deployment setting.
- **`selectMailTransport` is the single choice, and it is a pure function with a spec.**
  `mail-transport.factory.ts` picks ACS, the HTTP relay or the fail-loudly transport from
  `MAIL_PROVIDER` and the endpoints, so the module is wiring only. `MAIL_PROVIDER` may be unset
  and is then inferred from whichever endpoint is configured — that is what lets an existing
  relay deployment keep working.
- **A named provider with half its configuration is refused at boot, not at the first send.**
  `env.validation.ts` requires `MAIL_ACS_ENDPOINT` (an `https://` URL) when `MAIL_PROVIDER=acs`
  and `MAIL_FROM` whenever a provider is named. A *blank* `MAIL_PROVIDER`/`MAIL_ACS_ENDPOINT`
  counts as unset, because `MAIL_PROVIDER=` in a template means "not configured" and would
  otherwise make a relay deployment fail to start. Unset mail entirely is still legal: the
  module installs `UnconfiguredMailTransport` and every send answers `502` (FR-036).
- **`202` from ACS means queued, not delivered.** The transport's success is the provider
  accepting the message; delivery status is Azure Monitor's. A failure keeps its cause in the
  log (`notification.failed`'s `response`) while the caller sees the same generic `502`, so a
  driver or provider message never reaches a client body.
- **The DNS half is in `docs/operations.md`, not in code.** SPF, the two DKIM CNAMEs and DMARC
  are published at the tenant's registrar and verified through the email communication service;
  an unverified domain is refused by ACS, so a deployment that skips that step fails at send
  time with `403`. The runbook also carries the role assignment (the API identity needs
  *Communication and Email Service Owner* on the communication resource) — without it the send
  is a `401`.

## Abuse protection (T057)

- **The abuse controls sit on the two public write routes, and only those.** `POST /bookings`
  and `POST /notifications/message` are the only endpoints an unauthenticated caller can drive,
  so they are the only ones carrying `RateLimitGuard`, `HoneypotGuard` and the outbound quota.
  The guards are attached per route, not at the class: a controller-level guard would run on the
  authenticated reads too. `SecurityModule` is `@Global` so a guard is resolvable from any
  controller's module context without every module importing it.
- **The rate-limit and quota stores are in memory, and that is a decision, not an oversight.**
  `security/rate-limit/rate-limit.store.ts` is a process-local fixed-window counter behind a
  `record(key, limit, windowMs)` seam. Behind more than one replica the effective limit is
  multiplied by the replica count and a restart clears the counters; the single-replica
  municipal deployment makes that acceptable and the seam lets a shared backend drop in without
  touching the guard. Do not "fix" it by reaching for Redis without the deployment change that
  needs it.
- **A limit of `0` disables the check, and an empty setting is *absent*, not zero.** The guard's
  `numberFrom` treats `undefined`/`null`/`''` as "use the default" and a non-numeric value as the
  default too, because `Number('')` is `0` and a typo must not turn the limit off — a limit of
  zero that refused everything would make a misconfigured environment look like a broken
  endpoint. `0` is the operator's deliberate off switch.
- **The response policy is `configureApp`'s, not `main.ts`'s (#252).** `cors: true` in `main.ts`
  answered `Access-Control-Allow-Origin: *`; the allow-list now lives in
  `config/response-policy.ts`, is applied by `configureApp`, and is therefore exercised by the
  integration harness. Unset `CORS_ORIGINS` means "same origin only" and is the correct default for
  both shipped topologies (the UI proxies `/api`); `*` and a bare host are refused at boot, because
  a wildcard is the defect and a scheme-less entry silently never matches. `credentials` is `false`
  — the API authenticates with a bearer token, so credentials would make the allow-list the only
  thing protecting a session. The header middleware is registered **before** `enableCors`: the
  `cors` package answers `OPTIONS` itself and never reaches a middleware registered after it, so
  the preflight — the one response a browser inspects first — would lose the headers.
- **The UI's headers are nginx's, and the policy is an `include` because a location drops it
  (#252, #256).** nginx replaces the inherited header set as soon as a `location` declares one of
  its own, so the `Cache-Control` that #256 needs inside `location /` would silently drop the CSP,
  HSTS and the rest from that route. The five directives live in `apps/ui/security-headers.conf`
  and the template includes it at server level *and* again in each location that adds a header —
  the Dockerfile copies it to `/etc/nginx/snippets/`, which is why it is not a `.template` file
  (envsubst would not help and the path has to exist in the image). `response-policy.spec.ts` now
  asserts the inverse of the rule it used to assert: every location that declares an `add_header`
  must re-include the policy, and the server block must include it. HSTS is a `map` on
  `$http_x_forwarded_proto` so it is absent over plain http — a bare `max-age` pins
  `http://localhost:4200` to https for a year in a developer's browser. The CSP allows inline
  *styles* (Angular injects component styles at runtime) and refuses inline *scripts*, which is why
  the same spec asserts `index.html` carries none: an inline script would break production while
  every other test stayed green. That is also why `apps/ui/project.json`'s production
  configuration sets `optimization.styles.inlineCritical: false`: the `beasties` critical-CSS
  inliner appends its own inline `<script>` to the emitted `index.html`, which `script-src 'self'`
  refuses, leaving the inlined styles with their media queries unapplied. The spec asserts the
  option, so re-enabling it fails a test rather than only a browser console.
- **Delivery is part of the contract, and it is split between the two servers (#256).** nginx
  compresses and caches the document; Express compresses the JSON. `gzip on` alone is not enough —
  nginx's default `gzip_types` is `text/html` only, so the 351 kB bundle went out at full size
  while gzip sat at its default `off`. `gzip_vary` keeps a shared cache from handing the compressed
  variant to a caller that did not ask for it. The cache split is two locations: a regex for the
  content-addressed output (`js|css|woff2|…`) at `max-age=31536000, immutable`, and `location /` at
  `no-cache` because the shell names the current hashed bundle. Two details that look optional and
  are not: the asset location ends in `try_files $uri =404`, because without it a missing chunk
  falls through to the SPA and answers `200` with `index.html`, which the browser then parses as
  JavaScript; and `assets/i18n/*.json` deliberately stays in `location /` — a corrected translation
  keeps its name, so caching it for a year would freeze the copy the catalogue exists to fix.
- **The API compresses too, and the middleware is in `configureApp`, not `main.ts` (#256).**
  `compression()` is registered first so a response written by the error filter is compressed as
  well; registering it in `main.ts` would leave every integration test running a server that does
  not compress, which is the same trap the validation pipe documents. The live proof is in
  `security/response-policy.integration.spec.ts`, which seeds the reference facilities first: an
  empty collection answers `[]`, two bytes, which the middleware leaves alone — a spec that forgot
  to seed would pass with the middleware removed.
- **`GET /api/health` is the readiness probe, and it pings the database (#259).** `health/` answers
  `200 {status:'ok', db:'up'}` when `admin().ping()` completes and `503 {status:'degraded',
  db:'down'}` when it does not, and `infra/bicep/modules/app-service.bicep` polls it as
  `healthCheckPath` on the API's site *and* its staging slot. `readyState` is read first only to
  fail fast — it stays `1` while the driver cannot reach a server, which is exactly the instance
  the probe exists to catch — so the ping is what decides. The frontend deliberately has no
  `healthCheckPath`: it is static nginx, and a probe through its proxy would take the UI out of
  rotation whenever the API is down, which restarting nginx cannot fix. Three traps:

  - **A 5xx body that carries data cannot be thrown.** `ErrorExceptionFilter` replaces every 5xx
    body with `{statusCode, message, error}` — deliberately, so a driver message can never reach a
    client — so a `503` with `{status, db}` has to be written by the route itself, through `@Res()`.
    `StructuredHttpException` is the exception *below* 500 for the same reason.
  - **`@Res({passthrough: true})` cannot set the status.** Nest writes the method's default status
    (200 for `GET`) after the handler returns, overwriting `response.status(503)`. Only `@Res()`
    without passthrough (which makes Nest skip its own reply) keeps it.
  - **MongoDB driver 7's per-operation `timeoutMS` is deprecated and has no effect.** A hung ping
    would wait for the socket timeout, longer than App Service waits before it calls an instance
    unhealthy, so the probe races the ping against a `setTimeout` and clears it in a `finally` —
    a timer that outlived a fast ping would hold the process open after every probe.
- **The document title is a route key, resolved through the catalogue (#256).** `index.html`
  carries `<title>Book Space</title>` and `lang="pl"` as the pre-boot values, and
  `core/title-strategy.ts` overrides the router's `DefaultTitleStrategy`, which would otherwise put
  the raw key in the tab (`calendar.title`). Public routes declare `title: 'calendar.title'`; admin
  tabs declare `data.title`, which is where `ADMIN_TABS` already kept its label key, so the title
  list and the tab list cannot disagree. `TitleStrategy` carries no `Title` member in Angular 22
  (the default strategy injects its own), and `buildTitle` reads the title out of `data` under a
  private symbol while walking `children` — so the spec drives the real router instead of
  hand-building a `RouterStateSnapshot`, which would have to reproduce an internal representation
  and would then pass whatever the strategy did.

  Four traps, and every one of them is invisible to the unit spec — they were found by loading the
  built bundle:

  - **The strategy must not inject anything that reaches `HttpClient`, in a field or a
    constructor.** The router builds it *while* `HttpClient` is under construction (an interceptor
    injects the `Router`, so `HttpClient → interceptor → Router → TitleStrategy`), so a
    `TenantStore` or `TranslateService` field closes the loop with `NG0200`. The loader swallows
    that error and resolves with no translations, so the whole app renders raw keys and the only
    trace is a `console.warn` from the loader. Resolve both through `inject(Injector).get(...)` on
    use instead; `Title` and `DestroyRef` are safe, they reach only the document.
  - **Resolve the key with `stream`, not `instant`.** `instant` answers with the key itself while
    no catalogue is loaded — which is exactly the state during the router's initial navigation,
    since the language initializer has not run yet — and it never re-emits. `stream` emits the
    translation when it arrives and re-emits on a language change, so the tab follows a switch
    without a navigation.
  - **Write the title from the subscription, not from an `effect`.** A zoneless app flushes an
    effect on the next change-detection pass, and a navigation that changes no component state
    schedules none — the tab then keeps the *previous* page's title. The page subscription writes
    immediately; the tenant name arrives later through a signal, so it is applied when it arrives
    and re-renders the title then, rather than gating the page name on it.
  - **`updateTitle` runs on every `NavigationEnd`, not only the first.** The instrumentation that
    proved it (a `<pre>` per call, one line per click) is the only way to see it: the tab title
    looks identical whether the second navigation was ignored or the write was dropped.
- **Sign-in has its own budget, and a successful sign-in clears it (#251).** `RateLimitGuard` is
  attached to `POST /auth/sign-in` with `@RateLimit('sign-in')`; the scope decides which settings
  the guard reads (`SIGN_IN_RATE_LIMIT`, 10 per 15 min) and prefixes the counter keys, so a burst
  of failed sign-ins cannot lock the public booking form and a busy form cannot refuse an
  administrator. The guard runs before the handler and therefore counts *every* attempt,
  successful ones included; `SignInThrottle.reset()` drops both keys after a successful sign-in,
  which is what keeps the limiter from punishing a mistyped password. Only a success resets, so a
  guesser cannot clear its own counter. `RateLimitStore.forget(key)` is the single-key delete and
  has no other caller — do not widen it into a "clear the store" call, which would hand a guesser
  a reset by succeeding on any account it knows. The harness sets `SIGN_IN_RATE_LIMIT=100000`
  before `AppModule` is imported, because the auth specs sign in more often than ten times from
  one address; `security/sign-in-throttle.integration.spec.ts` sets its own small value before
  calling `createMongoTestContext`, which is the only point a later change would take effect.
- **A new password needs 12 characters; signing in still needs 6.** `UserDto` and `UpdateUserDto`
  carry `MinLength(12)` (#251) and the UI's users form mirrors it (`PASSWORD_MIN`). `LoginUserDto`
  deliberately keeps 6: raising it would lock out every account created under the old rule, and a
  sign-in is not the place to choose a password. The users *schema* also keeps `minlength: 6`,
  because it validates whatever is stored — plaintext in the demo seed, a bcrypt hash otherwise —
  so a 12 there would either be a no-op or break the demo credential depending on hook order. The
  DTO is the boundary that answers `422` with a field message.
- **The test harness raises the limits, and must.** `createMongoTestContext` sets
  `PUBLIC_RATE_LIMIT`/`NOTIFICATION_QUOTA` to `100000` *before* importing `AppModule`, because
  `ConfigModule.forRoot` captures the environment at import time and the booking-size spec alone
  posts a booking per seeded size. The one suite that exercises the limits
  (`security/abuse.integration.spec.ts`) sets its own small values *before* calling
  `createMongoTestContext`, which is the only place a later change would have an effect.
  `reset()` also calls `RateLimitStore.clear()`: the windows live in memory, so dropping the
  database does not clear them and a suite would start answering `429` partway through.
- **A filled decoy is `422` from a guard, and the field is `optional` on the DTO.** The honeypot
  is a hidden `website` field; `HoneypotGuard` refuses a non-empty value with `422` (the same
  status as any bad field, so the response tells a bot nothing). The field is declared
  `@IsOptional()` on `MessageDto`/`BookingDto` so `whitelist`/`forbidNonWhitelisted` do not
  reject it as unknown before the guard can read it. It is a guard, not a DTO rule, because the
  *value* rule needs the raw value and a single-field guard keeps the refusal in one place. A
  bot mitigation must not be a CAPTCHA: that would break NFR-006, so the decoy is chosen for its
  accessibility neutrality.
- **The decoy must actually be rendered, or the guard is inert.** The public booking form
  renders `.bs-request__decoy` — off-screen via `clip-path`, *not* `display:none`, so a bot that
  skips hidden fields still fills it — with `aria-hidden="true"` and `tabindex="-1"` so it is
  invisible to assistive technology and the keyboard order, and always submits it empty. A guard
  on a field no form renders protects nothing; the component spec asserts the decoy is present,
  `aria-hidden`, `tabindex="-1"`, and sent empty.
- **The 429 body carries `retryAfterSeconds` through `StructuredHttpException`.** The global
  `ErrorExceptionFilter` narrows every `HttpException` to `{statusCode, message, error}`, which
  would drop the hint — the same reason the conflicted-approval `409` uses that class. It is
  honoured only below `500`, so it cannot smuggle a driver message out.
- **The client address is Express's `request.ip`, never a raw `X-Forwarded-For`.** Reading the
  header unconditionally lets a caller pick their own key and walk around the limit; the
  operator opts in by setting `trust proxy`.
- **The outbound quota counts the *recipient*, and runs before the transport.** It is a different
  control from the request limit: a script behind rotating IPs, or one that stays just under the
  request limit, still spends the recipient's allowance. Checking it inside `NotificationService`
  before `transport.send` means a message that would exceed the cap is a `429` that never reaches
  the provider.
- **`MessageDto.recipient` is allow-listed, and that is the fix for the open relay (#124).** The
  public route (no credential) would otherwise deliver the tenant-branded `employee-message`
  template to any syntactically valid address a caller named. It is honoured only when the caller
  is authenticated staff (`request.isPublic === false`) *and* the address matches a facility's
  stored contact address: a public caller that names one gets `403`, a staff caller whose address
  matches no facility gets `422` (a wrong field, not a missing resource).
- **`BookingDto.place` needed `@ValidateNested` + a concrete `PlaceDto`.** `@IsObject` alone
  validates nothing inside the object, so `place.place`/`place.city` were unbounded and reached
  the database and their index at whatever length the caller sent — the same gap `bookedTimes`
  had before T011. A nested object is validated only when `@ValidateNested` and `@Type` are both
  present.
- **Every free-text field on a public route carries an explicit server-side `maxLength`.** The
  DTO is the boundary (`422`) and the contract documents the same bound; an unbounded value is
  what reaches an index and a report. `comments` is bounded at 525 (FR-047).
- **The previous tenant's brand is gone from shipped source, and a scan keeps it gone (T264,
  #189).** `SISK`/`SISK Siechnice` was replaced by `Book Space` and the previous tenant's
  contact details by placeholders, across identifiers (`SISK_CONTACT_EMAIL` →
  `TENANT_STAFF_EMAIL`, `siskUrl` → `websiteUrl`, `COPY.contact.siskWebsiteUrl` →
  `contact.websiteUrl`, which was later retired with the tenant move), user-facing copy (the
  i18n catalogue, which replaced `libs/copy`), the e-mail signature and defaults
  (`DEFAULT_CREATED_BY`, the bootstrap-admin surname) and the test
  fixtures (`@sisk.pl` → `@example.com`). `tools/scan-brand.js` fails CI on a `SISK` token in
  `apps`/`libs`/`tools`; it does **not** read `README.md`, `AGENTS.md` or `specs/`, because the
  legacy provenance deliberately stays there. The match is case-sensitive on `SISK` (not
  lowercase `sisk`), so the *identifier* rename is the other half of the guard — a
  `siskWebsiteUrl` would slip through the token check and is caught only by the rename.
  `siechnice` is **not** a brand token: it is the city the twelve reference facilities sit in
  (`CITIES`, `facility-seed.ts` and their fixtures), which is real business data.
- **The tenant identity is a public read, and the UI hides an absent value (T251/T252, FR-007,
  SC-005).** `GET /api/tenant` (`TenantController`, unguarded) answers
  `ITenant {name, contactEmail, websiteUrl, privacyUrl}` from `ConfigService`; the type lives in
  `libs/models/tenant.model.ts` with `DEFAULT_TENANT_NAME`. `TenantService.setting` maps an
  absent **or blank** setting to `null` (`value ? value : null`, because `Number('')`-style traps
  and an operator who writes `TENANT_WEBSITE_URL=` means "no site"), and the service never reads
  `TENANT_STAFF_EMAIL` — the staff inbox is operational and stays server-side. The UI's
  `TenantStore` is filled by an app initializer that **swallows** a failure (`error: () =>
  undefined`): the tenant values are decoration, so a failed read must not blank the shell or
  block a route — the elements simply stay hidden. `tenant()?.field ?? null` in each consumer is
  the fail-closed shape the contract asks for, and the `?? DEFAULT_TENANT_NAME` brand fallback is
  what an unconfigured deployment renders. `provideTestTenant(null)` is how a spec proves the
  hidden case; passing a tenant whose *fields* are null does not exercise the `?.` short-circuit
  and leaves the branch uncovered. The `contact.office.email`, `contact.office.website`,
  `contact.office.websiteHref`, `contact.websiteUrl` and `contact.privacyPolicyUrl` catalogue
  keys were retired with the move (contact e-mail/website and the privacy link are tenant
  values now); `contact.office.address`, `contact.office.phone`, `contact.office.phoneHref`,
  `contact.rodoClauseUrl` and the opening hours stay in the catalogue, because they are the
  deployment's sample content and not per-tenant settings.
- **The Summary deny-list is removed entirely (#195), not merely defaulted to empty.** The legacy
  default named a real person at the previous tenant (`mkulakowski@umsiechnice.pl`) — a privacy
  leak in a generic product and a meaningless restriction for any other deployment. T033 first
  made it the `SUMMARY_DENY_LIST` variable; open question 3 then removed the whole mechanism,
  because a per-account exception is a privilege decision that cannot be reasoned about from the
  role alone. `canSeeSummaryTab` is office/administrator and nothing else,
  `capabilitiesFor(role)` takes no second argument, and `apps/server/src/app/reporting/deny-list.ts`
  no longer exists. Do not reintroduce a per-account Summary rule; if one is ever needed it is a
  new task, not a default.
- **A required template placeholder is a deployment setting, not a literal (FR-033).** The
  applicant e-mails' signature is `{{tenantName}}`, supplied from `TENANT_NAME` (falling back to
  `DEFAULT_TENANT_NAME`), rather than the previous literal brand. Because the renderer throws on
  an unsupplied required placeholder, the fallback lives in `bookingVariables` — a template that
  named `{{tenantName}}` while no caller supplied it would fail every send, which is the guard
  working, not a bug. `bookingEmail(booking, templateId, buildingEmail?, tenantName?)` threads
  it; the facility/staff variants ignore it (they declare no `{{tenantName}}`).
- **The licence is proprietary, and the repository is private (decision, #189).**
  `package.json` carries `"license": "UNLICENSED"` and `"author": "Gecko Web Services"`, and
  `LICENSE` states "© 2026 Gecko Web Services. All rights reserved." The footer renders the same
  copyright (`footer.copyright` in the catalogue). Do not relicense to an OSS identifier without the owner's
  decision; `private: true` already keeps the package out of any registry.
