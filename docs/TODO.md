# To do

What is still open, newest first. Findings (bugs with their tests) are in `docs/FINDINGS.md`; this is the work list.

## Pipelines (to look at on 2026-12-18)

Failed or never run:

- [ ] **GitLab pipeline has never run.** `.gitlab-ci.yml` defines 96 jobs; no GitLab project is connected yet
      (steps in `docs/CI.md`). Until one manual run, these are unverified: the Docker build and smoke tests on
      GitLab, semgrep, secret detection, the database matrix, and the 30 unit areas as GitLab runs them.
- [ ] **Database matrix not run on the new migrations.** `004_lot_routes.sql` and `005_reporting_views.sql`
      have only run on MariaDB 11. Still to run: MariaDB 10.6, 10.11, 11.4, 11.8 and MySQL 8.0, 8.4.
      Watch 004: `ALTER TABLE ... DROP PRIMARY KEY, ADD PRIMARY KEY` in one statement.
- [ ] **Open findings whose tests are expected fails** (they keep `npm test` green but are not fixed):
      F-001 browser runs lost before they reach the MES (2 tests), F-002 abandoned runs stay RUNNING,
      F-004 soak overruns its limit, F-005 windows relaunched all at once, F-006 actions time out under load,
      F-007 desktop capture stops silently.
- [ ] **GitHub runs on `main`:** see the list at the end of this file (filled in after each push to `main`).

To improve:

- [ ] Decide where the GitLab pipeline runs: about 105 runner minutes a merge against 400 free a month
      (the CI review's item 5). A Docker runner on the Windows PC would make it free.
- [ ] Require the GitHub checks before a merge to `main` (item 3), once pushes go through pull requests.
- [ ] `seed-soak` got heavier with the whole-game profiles: time one shard of 5,000 seeds on a runner and
      resize the shards if it is over a few minutes (300 seeds x 3 profiles take about 8 s here; `maxed` is the slow one).
- [ ] 17 new unit areas were added in one go (30 now). Check the job count and minutes in the first GitLab run.
- [ ] The bundle budgets were raised on purpose (first load 100 to 125 kB, 220 kB for on-demand code, CSS 6 to 9 kB):
      confirm them or trim.
- [ ] Close PR #3 (`ci/gitlab`): `main` now contains it.

## From the CI review's plan, still open

- [ ] 13: verify the MySQL certificate (a CA path instead of `rejectUnauthorized: false`).
- [ ] 16 (rest): a gitleaks pass over the full history.
- [ ] 17: drop end-of-life databases (MariaDB 10.6, MySQL 8.0) from the README and the matrix.
- [ ] 18: re-enable the React refs lint rule; `FactoryView` reads a ref during render.
- [ ] 6 (rest): the restart test with 2 MES replicas.

## Game

- [ ] Balance is untuned for: servicers and paid service, the run bonus, restock prices, the staff reset, the 28
      part options against each other. A fully equipped autonomous plant makes about 94 sets a week.
- [ ] Nobody has watched the 3D line, the sets taking shape or the rendered set at full frame rate, or heard the
      sounds: only still frames were checked.
- [ ] Headless lines buy only between runs, and do not service or repair stations.
- [ ] The MES does not record the board material, the build spec or the week's events.
- [ ] Two issues from the 4-minute test log are not logged as findings yet: the browser log loses its last
      minute, and the 24-hour projection is too high after a line drops out.

## GitHub runs on `main`

(Updated after each push.)
