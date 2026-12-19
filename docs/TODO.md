# To do

What is still open, newest first. Findings (bugs with their tests) are in `docs/FINDINGS.md`; this is the work list.

## Database cluster and Docker (built 2026-12-18 on `feature/db-cluster`)

Done: front end / backend / database in their own containers; 1 primary + 3 backups with failover, rejoin and
periodic backups; InnoDB, MyRocks, Spider and ColumnStore each in use; one `run_results` row for each finished run;
a stack for each run (`npm run stack`); the failover unit tests and the Docker drill. See `docs/DATABASE.md`.

- [ ] **Next: move the soak test onto it.** `npm run swarm` should start its own stack (`tools/stack.ts` `up`),
      point the bot windows and lines at that stack's ports, read its figures from `run_results` (by `stack`) and
      the analytics views instead of the CSV exports, keep `shared/<stack>/logs` with the run, and take the stack
      down at the end. A failover in the middle of a soak (kill the primary at half time) is the obvious first use.
- [ ] `npm run trend` reads `logs/game-*.jsonl`; with Docker the log is now `shared/<stack>/logs/`
      (pass the file: `npm run trend -- shared/default/logs/game-2026-12-18.jsonl`). Teach it the stack name,
      and to read the `db-*.jsonl` logs (failovers, backups, F-018) into the report.
- [ ] The GitLab pipeline does not run the Docker failover drill (it needs published ports and a shared folder on
      the same machine as the test; Docker-in-Docker has neither). GitHub Actions runs it. The new GitLab pieces
      (4 unit areas, hadolint and shellcheck on `docker/db`, the longer compose smoke test) are unverified there
      like the rest of that pipeline.
- [x] The first GitHub runs with the new compose stack (pull request #7, 2026-12-18): the `docker` job takes
      2 min 20 s (smoke test 70 s, failover drill 37 s: failover done 4.1 s after the first failed check).
      The first run failed on the drill (`EACCES` making `shared/failover-drill`: finding F-021), fixed in `131e78f`.
- [ ] One failover controller, no quorum (see `docs/DATABASE.md`, Limits). A second controller with a lease in
      the database, or MaxScale, if this ever leaves one PC.
- [ ] Backups stay on the same PC as the data; nothing copies `shared/<stack>/backups` anywhere else. No
      point-in-time restore between copies (the binary logs are there for it, the script is not).
- [ ] The store still has no way to read `run_results` through the API (the dashboard reads the older views).
      An `/api/results?stack=` endpoint is what the soak test will want.
- [ ] The database matrix (below) now also needs migration `006_run_results.sql` run on the other servers.
- [ ] Run detail (2026-12-18, migration `007_run_detail.sql`, `/api/analytics`, nine analytics pages): the detail
      tables are InnoDB only. Still to do: load them into ColumnStore on the analytics node (`lot_details` and
      `lot_stations` are the ones that grow), a time-range and product filter on the analytics pages, and the
      per-set test readings (`src/factory/measure.ts`), which are still not sent. 007 has only run on MariaDB 11.4.

## The demo on GitHub Pages (2026-12-18)

`.github/workflows/pages.yml` publishes the demo build (`src/demo/`) on every push to `main`.

- [ ] **Switch Pages on once**: Settings > Pages > Source: GitHub Actions (or `gh api -X POST repos/<owner>/gammon-gauntlet/pages -f build_type=workflow`). Until then the Pages workflow fails on `main` and the README's link is dead.
- [ ] Set the repository's website to the Pages address, so it shows beside the description.
- [ ] The demo's lines are always the same three (fixed seeds). A visitor's own runs are kept in localStorage (about 1.5 MB), nowhere else.

## Global leaderboard (2026-12-19)

- [ ] **The demo's leaderboard is per browser until there is a public MES.** GitHub Pages serves static files only.
      For one leaderboard for every visitor: host the MES somewhere public (Docker image as is, or `npm run server`
      on any Node 24 host, with MariaDB for data that lasts), start it with `CORS_ORIGIN=https://raykatzcodes-afk.github.io`,
      and set the repository variable `GLOBAL_MES_URL` to its address. The next Pages deploy then reports there.
- [ ] A public MES takes events from anyone: add a rate limit per address and a size cap on names per hour before
      opening it, and a way to remove a name.

## Pipelines (to look at on 2026-12-18)

Failed or never run:

- [ ] **GitLab pipeline has never run.** `.gitlab-ci.yml` defines 96 jobs; no GitLab project is connected yet
      (steps in `docs/CI.md`). Until one manual run, these are unverified: the Docker build and smoke tests on
      GitLab, semgrep, secret detection, the database matrix, and the 30 unit areas as GitLab runs them.
- [x] **Database matrix run on migrations 004 and 005** (2026-12-18). Both migrate cleanly and the full suite
      passes twice in a row on MariaDB 10.11, 11.4, 11.8 and MySQL 8.0, 8.4. It ran into F-019 (two database test
      files wiped the same tables at once; they take turns now, and `db-store` runs both files).
      `006_run_results.sql` has only run on MariaDB 11 and 11.4: still to run on the matrix.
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
- [ ] The bundle budgets were raised on purpose (first load 100 to 125 to 130 kB, 220 kB for on-demand code, CSS 6 to 9 to 12 to 13 kB; raised on 2026-12-19 for the leaderboard, then for the staff on the line with the phone layout at 12.1 kB):
      2026-12-19 (later): 140 kB / 13 kB. To bring it back down: load the shop's tabs (Gigas, Workshops, Staff, Robots, the
      roulette table) on demand like the 3D line and the dashboard; they are a good share of `FactoryView.tsx`.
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

From the factory-floor overhaul (2026-12-18, `feature/factory-floor-overhaul`):

- [ ] **The line builder snaps a station to its place in the process order.** Dragging decides *whether* a
      station is on the line, not *where*. Free placement (a test before or after a step of your choosing) would
      need the sim's route to carry an order, the MES to accept it, and new golden replays.
- [ ] Balance of the 16 new events and 10 new upgrade cards is a first guess. Something now happens in half the
      weeks (it was 4 in 10). F-003's test (a headless line still has things to buy after 50 runs) failed with the
      first numbers and passes with the toned-down ones; a soak should confirm.
- [ ] The soak bots (`tools/swarm.ts`) click `.shop button` and the weekly report's button: the shop is now a
      workbench tab that stays mounted but hidden unless opened. Check the bots still buy mid-run, and teach
      them to drag (or double-click) in the line builder.
- [ ] Headless lines never take a station off the line into storage; only a player does.
- [ ] Drag and drop is mouse only (HTML drag events). On a touch screen the inspector's Install / Take off
      buttons and double-tap do the same; a pointer-event drag would make it feel the same there.
- [ ] The CSS budget went from 9 to 11 kB for the builder's styles (9.8 kB now); first-load JS is 122.9 of 125 kB.
- [ ] Nobody has watched the new screen at full frame rate with sound: it was checked with screenshots and
      scripted clicks and drags in a headless browser (drag on and off the line, Mk upgrade, mid-run changes).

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
