# CI: the GitLab pipeline

`.gitlab-ci.yml` runs **96 jobs** (91 must pass; 5 are report-only or early warnings and are marked
`allow_failure`). Each job group exists because it can fail for a reason the others would not catch. The
GitHub Actions workflow (`.github/workflows/ci.yml`) runs on every push and pull request, before a merge (see
below).

**When it runs:** only when something lands on the default branch (`main`): a merge, or a direct push. The
"Run pipeline" button (Build > Pipelines) starts one by hand. Nothing else does: no merge request pipelines,
no branch or tag pipelines, no schedules. Every run is the whole pipeline, soak and Docker included, and a
later merge does not cancel an earlier merge's pipeline. `pipeline-triggers` fails if that ever changes.
Because it runs after the merge, a red pipeline means `main` is broken and needs a fix-forward or a revert;
GitHub Actions on the PR is what checks a change before it merges.

**Before a merge (GitHub Actions):** the `checks` job runs the fast GitLab checks on every pull request, in
about a minute: lockfile consistency, `tracked-files` (private files, whole history), git hygiene,
`pipeline-triggers`, `node-versions`, `runtime-deps`, `migrations-lint` (against the PR's base), ESLint,
shellcheck, `npm-audit-prod`, `licenses`, and the production build with `bundle-budget`. The `test` job runs
typecheck and every unit test plus the MariaDB integration tests, and `docker` runs the compose smoke test.
Make `checks`, `test` and `docker` required in GitHub branch protection so a red PR can't merge.

Jobs use `needs:` so the pipeline is a DAG: nearly everything starts at once, and only the Docker jobs wait
(for `hadolint`, then for the image). npm downloads are cached per `package-lock.json` (filled by `npm-cache`,
pulled by everything else).

## What each job catches

### lint (11 jobs)

| Job | Fails when |
|---|---|
| `npm-cache` | `npm ci` would change `package.json` / `package-lock.json`, the installed tree is invalid (`npm ls`), or the lockfile is not v3. Also fills the npm cache. |
| `eslint` | typescript-eslint and react-hooks rules (bugs, not style; `eslint.config.js`). No Prettier: it would reformat most files, so formatting is not checked. |
| `git-hygiene` | Conflict markers or trailing whitespace in any tracked file, CRLF line endings (the repo is edited on Windows; `.gitattributes` says LF), tracked files over 512 KiB. |
| `tracked-files` | Git tracks a private or secret file, now or anywhere in the history: anything `.gitignore` ignores (the private interview-prep docs), interview or study-guide docs anywhere, `.env` files, keys. Paths only; contents are never read or printed. |
| `pipeline-triggers` | The pipeline gains any trigger besides merges to the default branch and the manual button (MR, schedule, API, job-level `rules`, auto-cancel). |
| `node-versions` | The Node major in `engines`, the Dockerfile stages, `@types/node`, `.nvmrc`, GitHub Actions and this file disagree, or a required GitLab job runs a Node below `engines` (Node 22 may only be tested as allowed-to-fail). |
| `runtime-deps` | Code the production image runs imports a devDependency (the image installs with `--omit=dev`), an undeclared package, or a file the Dockerfile's runtime stage does not copy; or a dependency nothing imports. Catches "works in dev, crashes in the image" without building it. |
| `migrations-lint` | Migration files are misnamed, misnumbered (two branches both adding `003_`), not newline-terminated, destructive without an `-- allow-destructive:` note, or an **already-merged migration was edited or deleted** (it would never reach existing databases: `migrate.ts` applies each file once by name). |
| `hadolint` | Dockerfile lint (`.hadolint.yaml`). |
| `shellcheck` | Shell bugs in `ci/*.sh`. |
| `compose-config` | `docker-compose.yml` does not parse or loses a service. |

### typecheck (4 jobs)

`typecheck: [app | node | server | test]`, one per tsconfig, so the failing project is obvious. `test`
(`tsconfig.test.json`, new) covers the server tests and `ci/` scripts, which no tsconfig checked before.

### unit (19 jobs), Node 24, UTC, each with its own JUnit report

| Job | Area |
|---|---|
| `unit-areas` (lint stage) | A test group that no unit job runs, or a unit job whose filter matches nothing (`ci/check-unit-areas.ts`) |
| `unit: [factory-sim]` | Factory rules: replay, accounting, shutdown rule, kaizens, upgrade effect |
| `unit: [catalogue, upgrade-shop, weekly-play, build-spec, run-review, roulette]` | The week-by-week game: stations and routes, the shop, materials, machines, staff, events, deals, the cost of a set, giga projects, buying mid-run, robots, carry-over, station service, the run review and its advice, roulette |
| `unit: [telemetry-client, game-log, run-watch, mes-routes, mes-run-log, swarm-harness, trend-report]` | The running log and the soak findings F-001 to F-007, routes that change mid-run, the dashboard's insights and history |
| `unit: [game-ui-text, stage-forms, lazy-chunks, stylesheet, ci-checks]` | Staff wording (F-009), the ten shapes a set takes along the line, a part that cannot be fetched (F-014), the card class clash (F-011), and the unit-areas check itself (F-015) |
| `unit: [upgrade-shop]` | Upgrade prices and buying |
| `unit: [golden-replay]` | Fixed seeds still play exactly as before (snapshot); a rules/balance change shows up here |
| `unit: [secs2-codec]` | SECS-II item bytes against SEMI E5 |
| `unit: [hsms-framing]` | HSMS headers, partial frames, select/linktest over TCP |
| `unit: [gem-reports]` | CLOCK, S6F11 round trip of every event, alarms, host commands |
| `unit: [telemetry-validation]` | `parseEvent`: what the MES accepts and rejects |
| `unit: [mes-memory-store]` | Memory store KPIs, Pareto, I-chart |
| `unit: [http-api]` | `/api/events` validation and limits, dashboard, 503 without a host, 404 for a line that is not connected, static serving, path traversal |
| `unit: [line-ids]` | Scaled lines picking the same device id (collision odds for 6 lines, seeded start-ups, valid MES tool ids) |
| `unit: [hsms-host]` | A stale HSMS link taking a reconnected tool offline |
| `unit: [db-connection]` | `DATABASE_URL` options (TLS for MySQL 8, multi-statements, UTC) not reaching mysql2; no database needed |
| `unit: [migration-sql]` | Reserved words as unquoted identifiers in migrations; `v_*` views not matching the reporting contract or missing a column the store reads; no database needed |
| `unit-node26` | The whole suite on Node 26 (next LTS line) |
| `unit-node22` | The whole suite on Node 22 (**allowed to fail**: works today, but `engines` promises only >=24). Node 20 cannot strip types and is not tested. |
| `unit-timezone: [America/Los_Angeles / Asia/Kolkata / Pacific/Kiritimati]` | Local-time bugs (negative, half-hour and +14 h offsets) |
| `coverage` | Coverage of `src/factory`, `src/telemetry`, `server` below 65 % lines/functions/statements or 60 % branches (today about 73 %). Cobertura report attached to the pipeline. |

Each area job also fails if its test-name filter matches no test (`ci/assert-junit.ts`), so renaming a
`describe` cannot silently turn a job into a no-op.

### soak (12 jobs)

`seed-soak: [seed range, profile]`: 5,000 whole runs per job, each played twice
(`server/soak.test.ts`). Every seed must replay identically, account for every set, end with totals that match
its lots, pass the MES validator, survive the S6F11 encode/decode, and the MES totals must match. Since the
week-by-week game it also checks, every week: the books (profit = sales less parts, wages and returns), that the
MES was told the route the material calls for, that every defect and catch happened at a station on it, that the
material was one the plant could use, the events in force, and that the run review agrees with the run; and at the
end, the MES's count of sets and defects at every station and that no run reached the week cap. Ranges: from
0, from 1,000,000, across the int32 sign boundary (2^31) and up to the top of the uint32 range. Profiles are
stages of a plant's life, and each seed plays one of five plants of that stage, so a shard covers every product,
board material, part option, machine tier, staff class, robot and giga project: `fresh` (a new player's plant),
`mid` (smart and tracker lines, Mk II machines, a crew) and `maxed` (everything owned, mil-spec and autonomous).

### integration (17 jobs)

| Job | Fails when |
|---|---|
| `db-store: [mariadb:10.6 / 10.11 / 11.4 / 11.8, mysql:8.0 / 8.4]` | The MES store (idempotent writes, dashboard SQL) misbehaves on that server |
| `db-migrations: [same six]` | A fresh database does not migrate, a re-run is not a no-op, a half-applied deploy cannot finish, the view migration cannot be re-run, two MES instances migrating at once collide, a `v_*` view loses or renames a column BI tools import (`server/db/migrate.test.ts`) |
| `db-strict-sql` | SQL that only works because MariaDB is lenient: `ONLY_FULL_GROUP_BY`, `STRICT_ALL_TABLES`, `ANSI_QUOTES` |
| `db-lts-canary` | `mariadb:lts` (floating): early warning, **allowed to fail** |
| `hsms-e2e: [1 / 4 lines]` | The MES and N real `tools/line.ts` processes over HSMS (no Docker): every line online with its own id, runs finished, lots in the dashboard, hold alarms, an S2F41 START reaching a line, a dropped line going OFFLINE, no S9Fx or rejected reports in the logs |
| `hsms-e2e-mariadb` | The same with the MES on MariaDB (concurrent writers through the pool) |

The MariaDB 10.6 and MySQL 8.0 jobs test what the README promises, but both series reached end of life in
2026; drop them when the README stops claiming them.

### build (3 jobs)

`build` (`tsc -b && vite build`, keeps `dist/`), `bundle-budget` (gzip JS over 125 kB on first load or 220 kB loaded later, or CSS over 11 kB, a file
`index.html` references missing, source maps shipped), `static-e2e` (the MES serves the real `dist/` like the
image does: types, immutable caching of hashed assets, SPA fallback, API alongside).

### package + smoke (7 jobs, Docker-in-Docker)

| Job | Fails when |
|---|---|
| `docker-build` | The image does not build. Saves it as an artifact for the jobs below. |
| `docker-healthcheck` | The image alone does not become `healthy` through its own HEALTHCHECK or does not serve the game and the API |
| `docker-image-policy` | Not running as `node`, not `NODE_ENV=production`, no HEALTHCHECK, dev dependencies or tests/UI sources in the image, or over 400 MB |
| `compose-smoke: [1 / 3 / 6 lines]` | The GitHub smoke test with N lines: MariaDB + MES + N lines must all come online **with distinct tool ids** and their lots must reach `/api/dashboard` |
| `compose-restart` | After restarting the MES: data gone, migrations re-applied, lines not reconnecting by themselves, or S2F41 not reaching a reconnected line |

### security (5 jobs)

| Job | Fails when |
|---|---|
| `npm-audit-prod` | Any known vulnerability in production dependencies |
| `npm-audit-dev` | Moderate+ vulnerability in dev tooling (**report only**) |
| `licenses` | A production dependency is not permissively licensed (MIT, ISC, Apache-2.0, BSD...), or a dev one is not permissive/MPL-2.0, or a package has no license |
| `semgrep-sast` | GitLab SAST template (Free tier: report artifact; the security dashboards need Ultimate). Report only. |
| `secret_detection` | GitLab Secret Detection template. Report only on Free. |

GitLab's Dependency Scanning template is Ultimate-only, so it is not included; `npm-audit-prod` covers
dependencies.

## The database cluster in CI (added 2026-12-18)

`docker-compose.yml` is now the front end, the backend, a four-node MariaDB cluster with failover, the backup
jobs and an analytics node (`docs/DATABASE.md`). What changed here:

- **GitHub Actions**, `docker` job: the smoke test is the same commands against the new stack (the front end on
  8080 passes `/api` on), then the stack is taken down and the **failover drill** runs
  (`server/db/cluster/failover.docker.test.ts`): it kills the primary database while runs keep coming.
- **GitLab**: 4 more unit areas (`db-failover`, `db-router`, `db-engines`, `docker-stacks`); `hadolint` and
  `shellcheck` also read `docker/db`; `compose-config` expects the new service names; `ci/compose-smoke.sh` also
  checks the front end, the cluster's primary and three backups, `run_events` in MyRocks and runs arriving in
  ColumnStore; the backend image no longer holds the built game (`docker-healthcheck`, `docker-image-policy`).
  The drill itself is not run on GitLab: it needs the stack's published ports and shared folder on the machine
  the test runs on, which Docker-in-Docker does not give.
- The store tests that use `TEST_DATABASE_URL` now take turns on it (`server/mes/testDatabase.ts`, F-019).

## Findings and their regression tests

Everything that failed or was flagged while building the pipeline has a test that fails if it comes back
(each was proved by planting the bug and watching the test fail):

| Finding | Test | Job |
|---|---|---|
| Scaled lines drew device ids from 1-99: with 5 lines two collided ~10 % of the time and merged in the MES (fixed) | `tools/device.test.ts` | `unit: [line-ids]` |
| A stale HSMS link marked a reconnected tool OFFLINE (fixed) | `server/host.test.ts` | `unit: [hsms-host]` |
| MySQL 8 refuses a plain `mysql://` login on a fresh server (`caching_sha2_password`); TLS in the URL is the fix (documented) | `server/mes/connection.test.ts` | `unit: [db-connection]`, plus `db-*: [mysql:8.0 / 8.4]` connecting over TLS |
| Column `escaped` is a reserved word and broke MariaDB (fixed in PR #1) | `server/db/schema.test.ts` (reserved words) | `unit: [migration-sql]` |
| `v_high_scores` lacked `status`, which the store reads (fixed in PR #1) | `server/db/schema.test.ts` (view columns) | `unit: [migration-sql]`, `db-migrations` |
| Private files (interview prep, study guide) must stay out of git; `.env` and keys too | `ci/check-tracked-files.ts` | `tracked-files` |
| Node 22 works but is not promised by `engines` | `ci/check-versions.ts` | `node-versions` |
| Commands to a line that is not connected answered 500 instead of 404 (fixed) | `server/api.test.ts` | `unit: [http-api]` |
| Two MES instances on a fresh database both ran migration 001; the second crashed (fixed with a migration lock) | `server/db/migrate.test.ts` | `db-migrations` (all six servers) |
| A test-name filter that stops matching would turn a unit job into a silent no-op | `ci/assert-junit.ts` | every `unit` job |

## Run it locally

Everything except Docker and the GitLab scanner templates runs with Node 24 and a local MariaDB/MySQL:

```bash
npm ci
npm run lint && npm run typecheck && npm test
node ci/check-versions.ts && node ci/check-runtime-deps.ts && node ci/check-migrations.ts && node ci/check-licenses.ts
SOAK_SEED_FROM=2147480000 SOAK_SEEDS=5000 SOAK_PROFILE=maxed npx vitest run server/soak.test.ts
TEST_DATABASE_URL=mysql://mes:pw@127.0.0.1:3306/mes npx vitest run server/mes
TEST_MIGRATE_DATABASE_URL=mysql://mes:pw@127.0.0.1:3306/mes_scratch npx vitest run server/db   # drops everything in it
LINES=3 node ci/e2e-lines.ts                       # add DATABASE_URL=... for MariaDB
npm run build && node ci/check-bundle.ts && node ci/e2e-static.ts
LINES=3 sh ci/compose-smoke.sh                     # needs Docker; "restart" as an argument for the restart test
```

Or run the jobs themselves with [gitlab-ci-local](https://github.com/firecow/gitlab-ci-local)
(`npm i -g gitlab-ci-local`):

```bash
gitlab-ci-local --list                                  # validates the YAML and lists the 96 jobs
gitlab-ci-local --force-shell-executor --concurrency 1 --state-dir ../glcl-state eslint 'unit: [secs2-codec]'
```

Use `--concurrency 1` with the shell executor (jobs share the folder), keep `--state-dir` outside the repo
(otherwise Vitest finds the copies it makes), and on macOS put a modern bash first in `PATH`. Jobs with
`services:` (the database jobs) need Docker in gitlab-ci-local; without it, point them at a local server with
`--variable DB_HOST=127.0.0.1 --variable DB_PORT=3306` on a copy of the file without `services:`
(`gitlab-ci-local --preview`).

## Connect GitLab

The code stays on GitHub; GitLab only runs the pipeline.

**Option A: GitLab as a second remote (works on the Free tier).**

1. On gitlab.com: New project, "Create blank project", e.g. `gammon-gauntlet`, no README.
2. Settings > CI/CD > Runners: make sure instance runners are enabled. GitLab.com asks new accounts to verify
   (phone or card) before they can use them.
3. Locally:

   ```bash
   git remote add gitlab git@gitlab.com:<you>/gammon-gauntlet.git
   git push gitlab main               # runs the pipeline on the current main
   ```

4. After each merge on GitHub, send `main` to GitLab; that push is what runs the pipeline:

   ```bash
   git checkout main && git pull && git push gitlab main
   ```

   Pushing any other branch to GitLab, or opening a merge request there, runs nothing. To re-run without a new
   merge (for example after a runner hiccup), use Build > Pipelines > Run pipeline on `main`.

**Option B: "Run CI/CD for external repository"** connects the GitHub repo and mirrors it, so a merge on GitHub
reaches GitLab's `main` without step 4 and runs the pipeline, with status reported back to GitHub. On gitlab.com
this needs **Premium** (pull mirroring); on the Free tier use option A.

## Runner minutes

GitLab.com Free includes **400 compute minutes a month** on instance runners (small Linux runners count 1:1).
The pipeline runs once per merge to `main`, always in full. Rough cost of one run:

| Group | Jobs | Minutes |
|---|---|---|
| lint + typecheck + security | 20 | ~16 |
| unit | 19 | ~19 |
| soak | 12 | ~15 |
| integration (database images, e2e) | 17 | ~25 |
| build | 3 | ~4 |
| Docker (build, smoke, restart) | 7 | ~25 |
| **Total** | **78** | **~105 per merge** |

Wall-clock time is about 8-10 minutes because jobs run in parallel, but minutes add up per job: the free quota
covers about **three merges a month** (3 x ~105 = ~315 minutes; a fourth would go over). Big matrices are what
cost the most: the database matrix (14 jobs, ~20 minutes), the seed soak (12 jobs, ~15) and the Docker jobs
(7 jobs, ~25). If you merge more often than that:

- Merge in batches: one merge with several changes costs one pipeline.
- Register your own runner (`gitlab-runner` with the Docker executor, privileged for the dind jobs) on a
  machine you have; its minutes are free and nothing else in the pipeline changes.
- Or buy extra compute minutes on gitlab.com.
- Shrinking a matrix (fewer database versions or soak shards) also saves minutes, at the cost of what it would
  have caught; edit the `parallel: matrix` lists rather than adding `rules`, which `pipeline-triggers` rejects.

## Pinned versions

Node images are pinned to exact releases (`node:24.24.0`, `22.24.0`, `26.15.0`), as are `docker:27.5.1`,
`hadolint/hadolint:v2.12.0-debian` and `koalaman/shellcheck-alpine:v0.10.0`. Database images are pinned to
their release series (`mariadb:11.8`, `mysql:8.4`) so they pick up patch releases, which is what a database
matrix should test; `mariadb:lts` floats on purpose. Bump the Node pins together with `engines` and the
Dockerfile, or `node-versions` fails.
