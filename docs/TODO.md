# To do

What is still open, newest first. Findings (bugs with their tests) are in `docs/FINDINGS.md`; this is the work list.

## Pipelines (to look at on 2026-12-18)

Failed or never run:

- [ ] **GitLab pipeline has never run.** `.gitlab-ci.yml` defines 96 jobs; no GitLab project is connected yet
      (steps in `docs/CI.md`). Until one manual run, these are unverified: the Docker build and smoke tests on
      GitLab, semgrep, secret detection, the database matrix, and the 30 unit areas as GitLab runs them.
- [x] **Database matrix run on the new migrations** (2026-12-18). 004 and 005 migrate cleanly and the full suite
      passes twice in a row on MariaDB 10.11, 11.4, 11.8 and MySQL 8.0, 8.4. It found F-018: two database test
      files wiped the same tables at once (fixed with a test-database lock; `db-store` now runs both files).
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
- [ ] 17 new unit areas were added in one go (30 now). Check the job count and minutes in the first GitLab run
      (docs/CI.md now estimates 94 jobs, ~114 minutes a merge).
- [ ] The bundle budgets were raised on purpose (first load 100 to 125 kB, 220 kB for on-demand code, CSS 6 to 9 kB):
      confirm them or trim.
- [x] PR #3 (`ci/gitlab`) is closed and PR #4 merged: `main` contains both (2026-12-18).

## From the CI review's plan, still open

- [x] 13: `DATABASE_CA` turns on verified TLS (2026-12-18). Checked on MySQL 8.4 with a test CA: the right CA
      connects, another CA is refused, and `rejectUnauthorized:false` in the URL can't turn verification off.
- [x] 16 (rest): gitleaks over the full history (41 commits, 2026-12-18): no leaks. The pre-commit hook now runs
      gitleaks on staged changes when it is installed (PR #5).
- [x] 17: MariaDB 10.6 and MySQL 8.0 dropped from the README and the matrix (2026-12-18); 4 fewer jobs.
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

- 2026-12-18, `bb4600b` (the week-by-week game with the Mac's CI work): **CI passed**: `checks`, `test` and
  `docker` all green. Nothing failed on `main`.

Failures on the way there (pull request #4), both fixed, kept here so the pattern is known:

- [x] `test` failed on `c8f3067`: the F-003 test timed out after 7.6 s against a 5 s limit on GitHub's runner
      (finding F-016). The heavy simulation tests now have a 60 s limit.
      To improve: these tests play 150 whole runs; consider fewer runs or a faster path so they do not need it.
- [x] `checks` failed on `f54558a`: a new test group (`the terminal and the review say the same thing`) was in no
      GitLab unit area. This is `ci/check-unit-areas.ts` working as intended, and it has now caught two new test
      files in a row. To improve: let one area take a whole file by default, so adding a `describe` to a file
      that already has an area cannot fail the check.
      Done (2026-12-18): the 23 areas that own a whole file use `FILTER='.'`, so a `describe` added to one of
      those files runs without a change to `.gitlab-ci.yml`. Only `sim.test.ts`, `secs.test.ts` and
      `store.test.ts` still name their groups.
