# CI: the GitLab pipeline

`.gitlab-ci.yml` runs **72 jobs** on every merge request and on the default branch (67 must pass; 5 are
report-only or early warnings and are marked `allow_failure`). Each job group exists because it can fail for a
reason the others would not catch. The GitHub Actions workflow (`.github/workflows/ci.yml`) is unchanged and
still runs on GitHub.

Jobs use `needs:` so the pipeline is a DAG: nearly everything starts at once, and only the Docker jobs wait
(for `hadolint`, then for the image). npm downloads are cached per `package-lock.json` (filled by `npm-cache`,
pulled by everything else), all jobs are `interruptible`, and a new push cancels the old pipeline.

## What each job catches

### lint (9 jobs)

| Job | Fails when |
|---|---|
| `npm-cache` | `npm ci` would change `package.json` / `package-lock.json`, the installed tree is invalid (`npm ls`), or the lockfile is not v3. Also fills the npm cache. |
| `eslint` | typescript-eslint and react-hooks rules (bugs, not style; `eslint.config.js`). No Prettier: it would reformat most files, so formatting is not checked. |
| `git-hygiene` | Conflict markers or trailing whitespace in any tracked file, CRLF line endings (the repo is edited on Windows; `.gitattributes` says LF), tracked files over 512 KiB, `.env`/key files. |
| `node-versions` | The Node major in `engines`, the Dockerfile stages, `@types/node`, GitHub Actions and this file disagree. |
| `runtime-deps` | Code the production image runs imports a devDependency (the image installs with `--omit=dev`), an undeclared package, or a file the Dockerfile's runtime stage does not copy; or a dependency nothing imports. Catches "works in dev, crashes in the image" without building it. |
| `migrations-lint` | Migration files are misnamed, misnumbered (two branches both adding `003_`), not newline-terminated, destructive without an `-- allow-destructive:` note, or an **already-merged migration was edited or deleted** (it would never reach existing databases: `migrate.ts` applies each file once by name). |
| `hadolint` | Dockerfile lint (`.hadolint.yaml`). |
| `shellcheck` | Shell bugs in `ci/*.sh`. |
| `compose-config` | `docker-compose.yml` does not parse or loses a service. |

### typecheck (4 jobs)

`typecheck: [app | node | server | test]`, one per tsconfig, so the failing project is obvious. `test`
(`tsconfig.test.json`, new) covers the server tests and `ci/` scripts, which no tsconfig checked before.

### unit (15 jobs), Node 24, UTC, each with its own JUnit report

| Job | Area |
|---|---|
| `unit: [factory-sim]` | Factory rules: replay, accounting, shutdown rule, kaizens, upgrade effect |
| `unit: [upgrade-shop]` | Upgrade prices and buying |
| `unit: [golden-replay]` | Fixed seeds still play exactly as before (snapshot); a rules/balance change shows up here |
| `unit: [secs2-codec]` | SECS-II item bytes against SEMI E5 |
| `unit: [hsms-framing]` | HSMS headers, partial frames, select/linktest over TCP |
| `unit: [gem-reports]` | CLOCK, S6F11 round trip of every event, alarms, host commands |
| `unit: [telemetry-validation]` | `parseEvent`: what the MES accepts and rejects |
| `unit: [mes-memory-store]` | Memory store KPIs, Pareto, I-chart |
| `unit: [http-api]` | `/api/events` validation and limits, dashboard, 503 without a host, static serving, path traversal |
| `unit-node26` | The whole suite on Node 26 (next LTS line) |
| `unit-node22` | The whole suite on Node 22 (**allowed to fail**: works today, but `engines` promises only >=24). Node 20 cannot strip types and is not tested. |
| `unit-timezone: [America/Los_Angeles / Asia/Kolkata / Pacific/Kiritimati]` | Local-time bugs (negative, half-hour and +14 h offsets) |
| `coverage` | Coverage of `src/factory`, `src/telemetry`, `server` below 65 % lines/functions/statements or 60 % branches (today about 73 %). Cobertura report feeds the MR diff view. |

Each area job also fails if its test-name filter matches fewer than 2 tests (`ci/assert-junit.ts`), so renaming a
`describe` cannot silently turn a job into a no-op.

### soak (12 jobs)

`seed-soak: [seed range, profile]`: 5,000 whole runs per job, each played twice
(`server/soak.test.ts`). Every seed must replay identically, account for every set, end with totals that match
its lots, pass the MES validator, survive the S6F11 encode/decode, and the MES totals must match. Ranges: from
0, from 1,000,000, across the int32 sign boundary (2^31) and up to the top of the uint32 range; profiles: a new,
a mid-upgraded and a maxed factory. About 10-25 s each.

### integration (17 jobs)

| Job | Fails when |
|---|---|
| `db-store: [mariadb:10.6 / 10.11 / 11.4 / 11.8, mysql:8.0 / 8.4]` | The MES store (idempotent writes, dashboard SQL) misbehaves on that server |
| `db-migrations: [same six]` | A fresh database does not migrate, a re-run is not a no-op, a half-applied deploy cannot finish, the view migration cannot be re-run, a `v_*` view loses or renames a column BI tools import (`server/db/migrate.test.ts`) |
| `db-strict-sql` | SQL that only works because MariaDB is lenient: `ONLY_FULL_GROUP_BY`, `STRICT_ALL_TABLES`, `ANSI_QUOTES` |
| `db-lts-canary` | `mariadb:lts` (floating): early warning, **allowed to fail** |
| `hsms-e2e: [1 / 4 lines]` | The MES and N real `tools/line.ts` processes over HSMS (no Docker): every line online with its own id, runs finished, lots in the dashboard, hold alarms, an S2F41 START reaching a line, a dropped line going OFFLINE, no S9Fx or rejected reports in the logs |
| `hsms-e2e-mariadb` | The same with the MES on MariaDB (concurrent writers through the pool) |

The MariaDB 10.6 and MySQL 8.0 jobs test what the README promises, but both series reached end of life in
2026; drop them when the README stops claiming them.

### build (3 jobs)

`build` (`tsc -b && vite build`, keeps `dist/`), `bundle-budget` (gzip JS over 100 kB or CSS over 6 kB, a file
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
| `semgrep-sast` | GitLab SAST template (Free tier: report artifact; the MR security widget needs Ultimate). Report only. |
| `secret_detection` | GitLab Secret Detection template. Report only on Free. |

GitLab's Dependency Scanning template is Ultimate-only, so it is not included; `npm-audit-prod` covers
dependencies.

## Bug found while building this

`compose-smoke: [6]` would have been flaky, and it was the code, not the test: each scaled line picked a random
HSMS session id from 1-99, and that id becomes the tool id, so with five lines two collided about 10 % of the
time and the MES merged them into one tool. Lines now draw from 1-65534, and the host no longer lets a stale
link mark a reconnected tool offline (separate commit).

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
gitlab-ci-local --list                                  # validates the YAML and lists the 72 jobs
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
   git push gitlab main
   git push gitlab ci/gitlab          # or any branch, then open a merge request on GitLab to get an MR pipeline
   ```

   After that, `git push gitlab <branch>` whenever you want a pipeline. Pushing a branch with no open MR runs
   nothing (workflow rules); open the MR, or use Build > Pipelines > Run pipeline.
4. Optional: Build > Pipeline schedules > New schedule (e.g. nightly on `main`).

**Option B: "Run CI/CD for external repository"** connects the GitHub repo and mirrors it, and reports
pipeline status back to GitHub commits and PRs. On gitlab.com this needs **Premium** (pull mirroring); on the
Free tier use option A.

## Runner minutes

GitLab.com Free includes **400 compute minutes a month** on instance runners (small Linux runners count 1:1).
Rough cost of one full pipeline:

| Group | Jobs | Minutes |
|---|---|---|
| lint + typecheck + security | 18 | ~15 |
| unit | 15 | ~15 |
| soak | 12 | ~15 |
| integration (database images, e2e) | 17 | ~25 |
| build | 3 | ~4 |
| Docker (build, smoke, restart) | 7 | ~25 |
| **Total** | **72** | **~100** |

Wall-clock time is much lower (about 8-10 minutes) because jobs run in parallel, but minutes add up per job, so
the free quota covers about **four full pipelines a month**. Big matrices are what burn them. If that is too
many:

- Run the soak, the full database matrix, the Compose matrix and `compose-restart` only on the default branch
  and on a nightly schedule. Add to those jobs:

  ```yaml
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH || $CI_PIPELINE_SOURCE == "schedule"
  ```

  and keep one representative per group on MRs (e.g. `db-store: [mariadb:11.8]`, `compose-smoke: [3]`, one
  soak shard). That brings an MR pipeline to roughly 35 jobs / 40 minutes.
- Or run database and Docker jobs only when their files change (`rules: changes: [server/**, Dockerfile,
  docker-compose.yml, package-lock.json]`).
- Or register your own runner (`gitlab-runner` with the Docker executor, privileged for the dind jobs) on a
  machine you have; its minutes are free.

## Pinned versions

Node images are pinned to exact releases (`node:24.24.0`, `22.24.0`, `26.15.0`), as are `docker:27.5.1`,
`hadolint/hadolint:v2.12.0-debian` and `koalaman/shellcheck-alpine:v0.10.0`. Database images are pinned to
their release series (`mariadb:11.8`, `mysql:8.4`) so they pick up patch releases, which is what a database
matrix should test; `mariadb:lts` floats on purpose. Bump the Node pins together with `engines` and the
Dockerfile, or `node-versions` fails.
