# Findings

Every failure found while testing Gammon Gauntlet (unit, integration, soak) gets an entry here **and a
regression test that reproduces it**. See the rule in `CLAUDE.md`.

- **Open** findings have an `it.fails(...)` test. It passes while the bug is still there. When the bug is
  fixed, vitest reports that test as "expected to fail": change `it.fails` to `it`, set the finding to
  **Fixed** and note the commit.
- Test names start with the finding id (`F-003: ...`), so `npx vitest run -t F-003` runs just that one.
- Raw data for each soak run is kept in `docs/soak/<run>/` (see the README there).

## Seen live: the running log

While the game is played, the MES writes `logs/game-YYYY-MM-DD.jsonl` (UTC day, one JSON object a line;
`LOG_DIR` moves it, `LOG_DIR=off` turns it off; with Docker it is `./logs` on the host). It holds every finished
run, a trend sample each minute, and a `"kind":"finding"` entry, also printed as `FINDING F-00N: ...`, whenever
one of these failures shows up. Browsers (`src/telemetry/gameLog.ts`, kept in localStorage too:
`gammonLog.download()` in the console) and the soak harness add their own entries through `POST /api/log`.
`npm run trend` turns the log into the soak dashboard's figures: `trend.json`, `lots_per_minute.csv`, `runs.csv`
and `findings.csv`.

| ID | Flagged in the log when | By |
|---|---|---|
| F-001 | a post to `/api/events` is pending 15 s; the full queue drops events (and which run starts); lots arrive for a run the MES never saw start | browser, MES |
| F-002 | a line goes offline mid-run; a web run sends nothing for 10 min | MES, browser |
| F-003 | a line (or the player) starts 20 runs in a row with nothing new bought | MES, browser |
| F-004 | no bot step finishes for 5 min, or the soak runs 5 min past its limit (`stall:` lines) | harness |
| F-005 | two or more windows relaunch at once; a relaunch fails | harness |
| F-006 | a bot action or a window screenshot times out | harness |
| F-007 | a desktop capture writes no file | harness |
| F-018 | a write waited 15 s or more for a database primary (in `db-router-*.jsonl`, the MES's database log) | MES |
| F-040 | a fitted part does nothing for 3 weeks in a row in one run (its station off the line, or a layer of the software stack missing) | MES, browser |

The detectors have their own tests (`src/telemetry/runLog.test.ts`, `gameLog.test.ts`, `server/runLog.test.ts`,
`tools/swarmCore.test.ts`, `tools/trendCore.test.ts`, `server/db/cluster/failover.test.ts`).

| ID | Area | Finding | Status | Test |
|---|---|---|---|---|
| F-001 | Game telemetry | Browser runs are lost before they reach the MES (124 of 661 recorded) | Open | `src/telemetry/client.test.ts` |
| F-002 | MES | Runs left open by a stopped line or closed window stay RUNNING forever | Open | `server/mes/store.test.ts` |
| F-003 | Game balance | The upgrade shop (45 levels) is maxed within 6-10 runs | Fixed (on `feature/complex-line`, not yet committed) | `src/factory/sim.test.ts` |
| F-004 | Soak harness | Run overran its 120 min limit by 67 min; 84 min with no harness output | Open | `tools/swarmCore.test.ts` |
| F-005 | Soak harness | Seven windows failing together were all relaunched at once and none came back | Open | `tools/swarmCore.test.ts` |
| F-006 | Soak harness | Page actions and screenshots time out under 12-window load | Open | `tools/swarmCore.test.ts` |
| F-007 | Soak harness | Desktop capture stopped after 10 minutes, without a word in the log | Open | `tools/swarmCore.test.ts` |
| F-008 | Game balance | A fully equipped plant never shuts down: a run reached the 200-week cap | Fixed (on `feature/complex-line`, not yet committed) | `src/factory/overhaul.test.ts` |
| F-009 | Game UI | A hire made from the weekly report did not show: the report and HUD kept last week's headcount | Fixed (on `feature/complex-line`, not yet committed) | `src/ui/staffText.test.ts` |
| F-010 | MES | A dashboard query used the MariaDB reserved word `escaped` as a column alias: the dashboard failed on a real database | Fixed (on `feature/complex-line`) | `server/mes/routes.test.ts` |
| F-011 | Game UI | The station card's text was cut off for stations in the top row: the card was squeezed into a 38 px column | Fixed (on `feature/ci-plan`) | `tools/styles.test.ts` |
| F-012 | MES | Re-running the views migration by hand rolled three reporting views back to the seven-station game | Fixed (on `feature/ci-plan`) | `server/db/schema.test.ts` |
| F-013 | MES | The MES threw away a big plant's fuller weeks: a week listing more than 50 kinds of defect failed validation | Fixed (on `feature/ci-plan`) | `src/telemetry/events.test.ts` |
| F-014 | MES | A script that no longer exists was answered with the page (HTTP 200, HTML): an open tab could not load a lazily loaded part after a deploy | Fixed (on `feature/ci-plan`) | `server/api.test.ts` |
| F-015 | CI | 35 test groups never ran in the GitLab unit jobs, and one job would have run nothing | Fixed (on `feature/ci-plan`) | `ci/checks.test.ts` |
| F-016 | CI | The F-003 test timed out on GitHub's runner (7.6 s against a 5 s limit); it takes 2.5-3.4 s on this PC | Fixed (on `feature/ci-plan`) | `src/factory/sim.test.ts` (the test's own limit) |
| F-017 | Game UI | The floor terminal and the run review told the shutdown differently: no reasons in the terminal, a wrong time span, times running backwards, rounded losses | Fixed (on `feature/ci-plan`) | `src/factory/review.test.ts` |
| F-018 | Database failover | After the primary database was killed, writes waited 20-36 s instead of about 8 s: looking up the dead node's name again on every retry starved the lookups of the healthy nodes | Fixed (on `feature/db-cluster`) | `server/db/cluster/failover.test.ts`, `failover.docker.test.ts` |
| F-019 | Tests | `store.test.ts` and `routes.test.ts` emptied and filled the same test database at the same time: 3 MariaDB tests failed whenever both ran together on a fast machine | Fixed (on `feature/db-cluster`) | `server/mes/connection.test.ts` |
| F-020 | CI | The restart smoke test expected the log to say `migrated` exactly twice; with 5 migration files it could only fail (the GitLab job had never run) | Fixed (on `feature/db-cluster`) | `ci/checks.test.ts` |
| F-021 | CI / Docker | On Linux the shared folder was made by Docker as root, so the failover drill could not make its own folder in it (EACCES on GitHub, PR #7) | Fixed (on `feature/db-cluster`) | `tools/stackCore.test.ts` |
| F-022 | Game UI | The whole game was drawn at 70% size in an ordinary desktop window, and re-scaled each time a panel opened or closed ("the UI jumps around and hides") | Fixed (on `feature/factory-floor-overhaul`) | `src/ui/stageSize.test.ts` |
| F-023 | CI | A new file ended in a blank line: the `checks` job (git hygiene) failed on pull request #9, and nothing local had said so | Fixed (on `feature/factory-floor-overhaul`) | `ci/checks.test.ts` |
| F-024 | Docker stacks | The stacks on ports 8080 and 18000 served the game of 13:15 for four hours after the workbench was committed at 15:50: `docker compose up` starts the image that is there, however old | Fixed (on `feature/factory-floor-overhaul`) for `npm run stack -- up`; plain `docker compose up` still needs `--build` | `tools/stackCore.test.ts` |
| F-025 | Game UI | The set on the Build spec tab was one flat colour that flashed as the turntable swayed: it was rendered 1 x 1 px and stretched over 330 x 218 | Fixed (on `feature/factory-floor-overhaul`) | `src/ui/stageSize.test.ts` |
| F-026 | Game UI | The open floor terminal lay over the parts bin: cards under it could not be dragged, and the press selected the page's text | Fixed (on `feature/factory-floor-overhaul`) | `src/ui/stageSize.test.ts` |
| F-027 | Game UI | A station placed mid-week showed in the line builder but not on the 3D line until the next week | Fixed (on `feature/factory-floor-overhaul`) | `src/ui/stageSize.test.ts` |
| F-028 | Dashboard | The eight headline figures at the top of the MES dashboard were squashed into 86 px boxes with their text overlapping: they wore the line builder's `tile` class | Fixed (on `feature/factory-floor-overhaul`) | `ci/checks.test.ts` |
| F-029 | Game client | A playtest bot counted 38 posts to `/api/events` as failed (`ERR_ABORTED`) though the MES had answered all of them 200: the game never read the answers, so the requests stayed open until the page went away | Fixed (on `feature/global-leaderboard`) | `src/telemetry/client.test.ts` |
| F-030 | Game client | A run stopped during a week: the run's end counted that week (weeks, sets shipped, profit), but the week's own report was never sent, so the MES's weeks did not add up to its runs | Fixed (on `feature/global-leaderboard`) | `src/ui/stopEvents.test.ts` |
| F-031 | Phones | The whole game was drawn at zoom 0.7 on a phone: the small-window fit (for the Claude app's side panel) took every screen under 980 px for one | Fixed (on `feature/mobile`) | `src/ui/stageSize.test.ts` |
| F-032 | Game UI | The dashboard's tile style (padding, border) was written for every `.stat`, and the game's run figures are `.stat` too: extra padding on a desktop, the figures spread over a whole phone screen | Fixed (on `feature/mobile`) | `ci/checks.test.ts` |
| F-033 | Game UI | The line builder's tiles were squeezed: an older `.slot { height: 52px }` (the station grid) also held the builder's slots, so a tile shrank to 93 of its 118 px on a desktop and to 48 px on a phone, with "Mk I" over the station's name | Fixed (on `feature/mobile`) | `ci/checks.test.ts` |
| F-038 | Sim | With 8 more robots in the shop, the headless lines bought everything there was within 50 runs (F-003's test: "line 1: expected 0 to be greater than 0") | Fixed (on `feature/line-modules`) | `src/factory/sim.test.ts` F-003, `src/factory/modules.test.ts` F-038 |
| F-039 | Content | Two of the 106 line modules had no cost on their card (`solar_roof`, `vibration_slab`), and the spreadsheet "host" no gain: no trade-off, so nothing to choose | Fixed (on `feature/line-modules`) | `src/factory/modules.test.ts` F-039 |
| F-040 | Game design | Line modules sat in a strip of slots of their own and acted on the whole line: no part belonged to a station, so they did not fit the game's line of stations, and the parts bin was short of the 150 parts asked for | Fixed (on `feature/line-modules`) | `src/factory/modules.test.ts` F-040, F-039; `src/telemetry/runLog.test.ts` F-040 |
| F-041 | Game design | Stations had no choices: each step had one fixed station, bought once, only process machines could be upgraded (straight Mk I-III), and a station of a higher tier could never stand on a lower product's line. Clicking a station did not show the parts that could be bought for it | Fixed (on `feature/line-modules`) | `src/factory/rivals.test.ts` F-041 |
| F-042 | Game UI | On the 3D line only a station's label opened its card: pointing at the machine itself did nothing, so players reached for Repair on the fixture and found no way to it | Fixed (on `feature/line-modules`) | `src/ui/stagePick.test.ts` F-042 |
| F-043 | CI | PR #17's `checks` job failed: `src/ui/crewMotion.test.ts: "people on the line as figures" is run by no unit area`. New test files were added to no GitLab unit area, and `npm test` never ran that check, so it only showed on GitHub | Fixed (on `feature/line-modules`) | `ci/checks.test.ts` F-043 |
| F-044 | MES | On MariaDB the parts analytics came back as NaN: `byModuleCat` gave `[NaN, NaN, NaN, NaN]` for `['fab', 'litho', 'software', 'tool']`, and `byModule` differed between the two stores. `cleanRow` turned every column it did not list as text into a number, and the parts columns (`module`, `cat`, `trait`, `combo`) were not listed | Fixed (on `feature/line-modules`) | `server/mes/detailTables.test.ts` F-044 |
| F-045 | Sim | `F-003` timed out on CI (86 s against 60 s; 47 s on this PC): with 145 stations and parts, rivals and paths on them, every week rebuilt the line a dozen times. A service threw the line away (wear is no input of it), and the parts on the route were worked out four times per line | Fixed (on `feature/line-modules`) | `src/factory/overhaul.test.ts` F-045 |
| F-046 | Game UI | On a phone the servicers' day panel (Mon-Fri) showed on a line with no servicers, over the shipped / scrapped / returned counts: `.stage3d.narrow .s3-crew-day { display: flex }` outranked `.s3-crew-day[hidden]` | Fixed (on `fix/site-updates`) | `tools/styles.test.ts` F-046 |
| F-047 | Demo site | After PR #17 was merged and deployed (02:39 UTC), the user's desktop browser still showed the old game: GitHub Pages lets a browser keep the page 10 minutes, and nothing on the page said which build it was or that a newer one was out | Fixed (on `fix/site-updates`) | `src/ui/siteUpdate.test.ts` F-047 |
| F-048 | Game UI | A part marked "Needs an MES" (or a SECS/GEM host, an ERP, a BI tool) said so in plain text: nothing on it led to the part it needed, so a player had to find which category held it and which one was open. Reported by the user with the new-player feedback | Fixed (`e9bd2ed`, PR #20) | `src/ui/tutorial.test.ts` F-048 |
| F-049 | Playtest bot | Since the tutorial (PR #20) a fresh browser opens on its welcome card, over a dark backdrop that takes the clicks: `tools/playtest.ts` could no longer press Go ("locator.click: Timeout 5000ms exceeded", the button found but covered). Found 2026-12-20 while updating the agent guide | Fixed (on `docs/homepage-guide`) | `tools/playtestCore.test.ts` F-049 |
| F-050 | Playtest bot | On a fresh save ($0) the shop's only enabled buttons are machine chips ("🔧 Kiln drying Mk II →") that open the line builder. The bot counted one as its cheapest purchase, lost the shop, then waited 30 s on each of 9 shop tabs it could no longer see: Go came 4.5 min late and a 2-minute bot run finished 0 runs | Fixed (on `docs/homepage-guide`) | `tools/playtestCore.test.ts` F-050 |
| F-051 | Game UI | In a station's card, the right-hand upgrade path stood 28 px past the edge of the card and was cut off ("Station wears 35% faster" clipped) at every window width. Found 2026-12-20 while taking the README screenshots | Fixed (on `docs/homepage-guide`) | `tools/styles.test.ts` F-051 |
| F-052 | Game | Products could only be unlocked or switched between runs: a player in a run could not find the Smart LED set, and between runs its $15,000 button was greyed with no reason given. The sim also kept a run's product for the whole run. Reported by the player 2026-12-20 | Fixed (on `feature/wafer-fab`) | `src/factory/overhaul.test.ts` F-052 |
| F-053 | Game UI | In Live stations & tester, the card of a tile on the bottom row closed as the pointer moved from the tile to the card's Repair / Service buttons: the card hangs below the grid, and the gap between them is outside the grid's box. Reported by the player 2026-12-20 with a screenshot | Fixed (on `feature/wafer-fab`) | `src/ui/terminal.test.ts` F-053 |
| F-054 | Playtest bot | The weeks-survived badge on the report card was given the class `grade` and stood before the grade, so the playtest bot (`.review .grade`, the first one) would have read "6 weeks" as the run's grade. Found 2026-12-20 while restyling the grade, before a bot run used it | Fixed (on `feature/wafer-fab`) | `tools/styles.test.ts` F-054 |
| M-01 | Headless lines | Scaled lines picked duplicate line IDs; the MES merged two lines into one tool | Fixed on `ci/gitlab` (PR #3, not merged) | `tools/device.test.ts` |
| M-02 | MES | A reconnected tool showed OFFLINE when its old HSMS link closed | Fixed on `ci/gitlab` (PR #3) | `server/host.test.ts` |
| M-03 | MES / docs | MySQL 8 refuses a connection without TLS; the README said it works | Pinned on `ci/gitlab` (PR #3) | `server/mes/connection.test.ts` |
| M-04 | MES | Reserved word `escaped` as a column name broke the MariaDB migrations | Fixed in PR #1; scan added on `ci/gitlab` | `server/db/schema.test.ts` |
| M-05 | MES | `v_high_scores` lacked the `status` column the store reads | Fixed in PR #1; check added on `ci/gitlab` | `server/db/schema.test.ts` |
| M-06 | Repo | Private files (ignored files, interview and study docs, `.env`, keys) could leak into git | Check added on `ci/gitlab` (PR #3) | `ci/check-tracked-files.ts` |
| M-07 | Repo | Node 22 works but is not supported; the Node version was named in five places | Check added on `ci/gitlab` (PR #3) | `ci/check-versions.ts` |
| M-08 | MES | Starting a line that is not connected returned 500 (now 404) | Fixed on `ci/gitlab` (PR #3) | `server/api.test.ts` |
| M-09 | MES | Two MES servers starting on a fresh database both ran migration 001 and crashed | Fixed on `ci/gitlab` (PR #3) | `server/db/migrate.test.ts` |
| M-10 | CI | A unit job could pass without running a single test | Check added on `ci/gitlab` (PR #3) | `ci/assert-junit.ts` |
| M-11 | CI | Pipelines could drift back to schedules or merge-request runs | Check added on `ci/gitlab` (PR #3) | `ci/check-triggers.ts` |

---

## Soak run 2026-12-17 (swarm, 12 bots + 12 headless lines, set to 120 min)

`npm run swarm` on branch `12-upHILSim` at `e48840f`. It started 20:17:46Z and finished 23:24:28Z.
Data: [`docs/soak/2026-12-17-swarm-2h/`](soak/2026-12-17-swarm-2h/).

What held up: the MES (Docker, MariaDB) took about 1,713 lots a minute from the 12 HSMS lines for
3 hours without an error (5,793 runs, 319,860 lots, 5.4 M sets). The rate stayed between 1,692 and
1,728 lots a minute the whole time. Line yield was 92.1% and escapes 3.85%.

### F-001: browser runs are lost before they reach the MES
- **Seen:** the bots counted 661 runs started (`summary.json`), but the MES recorded 124 web runs. Web lots
  arrived in bursts: 20:18-20:30, then nothing until 21:01. After that they came only in the minutes right
  after a bot window was reopened (21:00 bot 08 → 21:01; 21:17 bot 08 → 21:18; 21:22-23 bots 07, 06 → 21:23...).
- **Reproduced?** Not end to end yet. One headless bot, with either a fresh profile or a copy of a maxed soak
  profile, reported every lot for 3-5 minutes (probe runs 23:43Z and 23:48Z). So it only happens after a
  long uptime, under 12-window load, or both.
- **Defect pinned:** `src/telemetry/client.ts` `flush()` has no timeout. A single `fetch` that never settles
  leaves `sending = true`, and that tab never posts again until it is reloaded. That matches "data only
  right after a reopen". Also: the queue keeps only the newest 300 events, so a long outage drops
  `RUN_STARTED` while its lots are kept.
- **Tests:** `F-001: one post that never settles does not stop all later reporting` and
  `F-001: an outage that overflows the queue never drops a RUN_STARTED whose lots are kept`.
- **Fix idea:** `AbortSignal.timeout(10_000)` on the post. Never drop a `RUN_STARTED` whose lots are still queued.

### F-002: abandoned runs stay RUNNING forever
- **Seen:** after the soak, 33 runs from it are still RUNNING: 12 tool runs (lines killed mid-run at 23:24)
  and 21 web runs (windows closed or reopened mid-run). The dashboard says `runsActive: 57` with no
  factory running.
- **Defect pinned:** `toolOffline` only marks the equipment OFFLINE. Its open run is left as is. Web runs have no
  end signal at all.
- **Test:** `F-002: closes a run left open when its line goes offline` (memory store; the MariaDB store runs
  the same test in CI).
- **Fix idea:** on S1/HSMS disconnect, end the line's open run as STOPPED. For web runs, treat a run with no
  events for N minutes as abandoned.

### F-003: the upgrade shop runs out almost at once
- **Seen:** every headless line had bought all 45 levels by run 6-10, 1.1-1.6 minutes in. Each of the
  bots had bought 45 levels too, and bot 01 had a bank of $315,087 with nothing to spend it on. After that,
  5,700 of the 5,793 line runs were at max level (55.7 lots each on average), so the long run says
  nothing about progression.
- **Why:** every level a line buys makes its next run longer, and longer runs pay more. LINE-01 earned
  $1-3k on its first four runs, $8-11k on runs 5-7 and $23-35k from run 8 on. All 45 levels cost $55,360
  in total (the sum of its `bought` lines), so one or two long runs pay for the rest of the shop.
- **Fixed** by the products and stations shop on `feature/complex-line` (uncommitted as of 2026-12-17): there is now
  much more to buy. The test became `F-003: a headless line does not run out of things to buy within 50 runs, but does
  climb` (a plain `it`, passing). The 50-run pace is still provisional. Re-check it in the next soak run.

### F-004: the soak overran its limit, with 84 minutes of silence
- **Seen:** set to 120 min (end 22:17:50). The last harness line before the gap is at 22:00:30, and the next
  one is at 23:24:01, when every pending Playwright call failed at the same moment, including
  `launchPersistentContext` calls with a 180 s timeout. The harness process itself was alive: the
  headless lines it pipes kept writing `lines.log`, and the MES kept getting about 1,704 lots a minute
  right through the gap. Windows logged no sleep (no Kernel-Power 42/107). Kernel-Power 566 shows a
  `SessionUnlock` at 22:15:53Z, so the session had been locked.
- **Defect pinned:** `botLoop` waits on every step and reopen with no deadline of its own, so a call that
  never returns holds the soak open past `DURATION_MIN`.
- **Test:** `F-004: a bot step that never settles does not hold the loop past its deadline`.
- **Fix idea:** race every step and reopen against the soak deadline and a per-call watchdog, log a
  heartbeat every minute, and record any gap in `summary.json`.

### F-005: windows that fail together are relaunched all at once
- **Seen:** at 22:00:19, seven bots timed out within a millisecond of each other. All seven called
  `launchPersistentContext` at the same time, and none of those launches returned (see F-004).
- **Test:** `F-005: windows that fail together are reopened one at a time`.
- **Fix idea:** one reopen at a time, behind a shared gate with a short back-off.

### F-006: page actions and screenshots time out under 12-window load
- **Seen:** the first bot error came 43 minutes in (21:00:17, `locator.getAttribute` 30 s). There were 11
  bot errors before 22:00, then 7 at once at 22:00:19. Three screenshot rounds (21:23:48, 21:50:17, 21:54:58) timed out on all 12
  windows at once, which points at the machine being saturated rather than one page.
- **Defect pinned:** each round captures all 12 windows (plus the desktop) at the same moment.
- **Test:** `F-006: a screenshot round captures at most 4 windows at once`.
- **Also check:** whether 8x speed plus software GL (`--enable-unsafe-swiftshader`) in 12 windows is simply
  too much for this PC. Rerun with `BOTS=6` to compare.

### F-007: desktop capture stopped silently
- **Seen:** `desktop/` has 21 shots, the last at 20:27:30, while the bot windows kept being captured until
  22:01. Nothing in `swarm.log`: `desktopShot` ignores PowerShell's exit code. Likely cause: the screen was
  locked (see F-004), so `CopyFromScreen` failed. Not confirmed, because lock auditing is off.
- **Test:** `F-007: a desktop capture that fails is reported, not silently skipped`.
- **Fix idea:** reject on a non-zero exit code or a missing file, and log it once per minute at most.

## Balance simulation 2026-12-17 (headless career, 3 lines x 60 runs, after adding tools, giga projects and part options)

### F-008: a fully equipped plant never shuts down
- **Seen:** line 3's run 50 (autonomous, every station, 24 machines at Mk III, 11 giga projects) ran 200
  weeks, the simulator's cap, and earned $18,859,055; lines 1 and 2 earned $6.1M and $3.6M in 61 and 53
  weeks. Before the change a maxed plant lasted 36-66 weeks.
- **Defect pinned:** once nearly every set has a defect and the tests catch nearly all of them, the failure
  rate settles at what rework scraps (15% with an early catch), below the 20% shutdown limit, and an Andon
  card lifts the limit further. Nothing made a long run get worse.
- **Test:** `F-008: even a fully equipped plant shuts down well before the 200-week cap`.
- **Fix:** from week 30 rework saves 3% fewer sets each week (`BASE.fatigueFrom`, `BASE.fatigue`); Mk tiers,
  the second shift, lights-out, the academy and the clean room were also toned down.

## Player report 2026-12-17 ("i bought staff it didnt incriment the count")

### F-009: a hire made mid-run does not show
- **Seen:** the player hired staff and saw no count go up. In a browser check the payroll itself did rise
  (4 to 8, saved and applied to the run), then the button stopped at the cap of twice what the line needs.
  What did not change: the weekly report's Staff box, which printed the finished week's headcount
  (`lot.staff`), and the HUD, which showed operators in this week over operators needed (so a hire during a
  flu week, or past the need, changed nothing visible) and never the payroll.
- **Defect pinned:** headcount on screen was read from a past week's figures instead of the run's current line.
- **Test:** `F-009: someone hired while the weekly report is up shows at once, not after the next week`.
- **Fix:** `src/ui/staffText.ts` builds the HUD and report text from the run's current line; the report now
  says "On the payroll now"; the Staff tab shows a count badge per class.

## MariaDB check of the new dashboard figures, 2026-12-18

### F-010: the dashboard query used a reserved word as an alias
- **Seen:** against a throwaway MariaDB 11, every dashboard read failed with `You have an error in your SQL
  syntax ... near 'escaped, COALESCE(SUM(capital), 0) AS capital FROM lots'`; 3 tests failed there and none in
  the in-memory suite, which never parses SQL.
- **Defect pinned:** `... AS escaped` in `mariaDbStore.ts`. `ESCAPED` is reserved in MariaDB (the same word as
  M-04, in a query this time, where the migration scan does not look).
- **Test:** `F-010: no column alias is a MariaDB reserved word`; it reads the store's source, so it runs without
  a database.
- **Fix:** the alias is `escapes`. Checked again on MariaDB 11: 11 passed.

## Handoff from the Mac session: CI review, 2026-12-17

Source: the artifact "CI Findings Review" (17 Dec 2026), the Mac session's review of building the GitLab
pipelines for this repo. Its 11 gammon-gauntlet findings are logged here as M-01 to M-11 so both sessions share
one log. They were found on the **older line** (the seven-station game, before the 104-station rework on
`feature/complex-line`). Their tests live on the branch `ci/gitlab` (**PR #3, 18 commits, open and not merged**),
not on `main` or `feature/complex-line`: all eleven test files were checked to exist on `origin/ci/gitlab` on
2026-12-18. The artifact says each test was proved by putting the bug back and watching it fail, except M-08 and
M-09, which are bugs it fixed.

- **M-01 Duplicate line IDs.** Scaled lines picked IDs from 1-99; with 5 lines two collided about 10% of the
  time and the MES merged them into one tool. Test checks 2,000 seeded six-line start-ups.
- **M-02 Stale HSMS link.** The old link's close event overwrote the new link's state, so a reconnected tool
  showed OFFLINE. Tested over real TCP.
- **M-03 MySQL 8 needs TLS.** A fresh MySQL 8 server refuses a connection without TLS.
- **M-04 Reserved word `escaped`.** The test now scans every migration for reserved words (see F-010 for the
  same word in a query).
- **M-05 `v_high_scores` missing `status`.** The test compares the view's columns with what the store reads.
- **M-06 Private files in git.** The check looks at paths only, over the full history.
- **M-07 Node versions.** `engines`, `.nvmrc`, the Dockerfile and both CI systems must name the same version.
- **M-08 500 for a line that is not connected.** Now 404. A line that drops between the check and the command
  still returns 500 (open, the artifact's plan item 9).
- **M-09 Two servers, one fresh database.** Migrations now take a per-database lock; tested on MariaDB
  10.6-13.1 and MySQL 8.0/8.4.
- **M-10 Empty unit jobs.** Each test area must run at least one test.
- **M-11 Pipeline triggers.** Fails if a schedule, a merge-request trigger, per-job rules or a manual gate is added.

**That review's improvement plan, as of 2026-12-18** (branch `feature/ci-plan`, which merges `ci/gitlab` into the game):
- Done: a migration that fails halfway resumes from the failed statement (item 6); a clean 409/504 when a line
  drops or stalls mid-command (9); a second connection from a tool id that is already online is refused with
  COMMACK 1 (10); a pre-commit private-file check for this PC, `.githooks/pre-commit`, turned on with
  `git config core.hooksPath .githooks` (16); the reserved-word scan reads `ALTER TABLE` (19, the gammon part).
- Still open: verifying the MySQL certificate (13); a gitleaks pass over the full history (rest of 16); dropping
  end-of-life databases from the README and the CI matrix (17); re-enabling the React refs lint rule in
  `FactoryView` (18); the restart test with 2 MES replicas (rest of 6).

**To carry over when PR #3 is merged:** this branch added migration `004_lot_routes.sql` and new SQL in
`mariaDbStore.ts`, new station ids and a route in the lot report (SOFTREV 0.4.0); the `ci/gitlab` checks
(reserved-word scan, view-column check, HSMS host tests) have not been run against them.

Not in that artifact: any findings from a 3-hour swarm run on the Mac. The only swarm findings on record are
F-001 to F-007 above, from the Windows soak of 2026-12-17 (set to 120 min, ran about 3 hours 7 minutes).

## Player report 2026-12-18 ("some of the text is cutoff when hovering problematic components")

### F-011: the station card is squeezed into a narrow column
- **Seen:** in a browser check, the card for the Board stock station (top row, so the card opens below it) was
  56 px wide and 981 px tall, with 3 of its children wider than their box; cards that opened above a station
  were 217 px wide and fine.
- **Defect pinned:** the card got the class `below` when it opened under a station. `.below` is also the page's
  two-column layout for the bench row (`grid-template-columns: 1fr 260px`), so the card's content landed in a
  38 px first column. The stage's `overflow: hidden` could also clip a card at its edge.
- **Test:** `F-011: the station card does not borrow the name of a page layout class`.
- **Fix:** the classes are `card-over` and `card-under`; the card now hangs off a wrapper outside the stage, so
  nothing clips it; a flagged station's name is no longer truncated. Checked at four stations: full width, no
  clipped children.

## Merging the Mac's CI branch with the game, 2026-12-18

### F-012: re-running the views migration by hand rolls the views back
- **Seen:** with `ci/gitlab` merged into the week-by-week game and run on a throwaway MariaDB 11, four of its
  database tests failed: after re-running `002_reporting_views.sql` (a documented, supported step) the database
  had 7 views instead of 8 (`v_product_output` missing) and `v_high_scores` had 10 columns instead of 11.
- **Defect pinned:** the game's migrations 003 and 004 redefined `v_station_yield`, `v_high_scores` and added
  `v_product_output` next to table changes, so 002 no longer held the current views; re-running it put the old
  ones back (station yield over every lot of a run again, no product column).
- **Test:** `F-012: the newest reporting-views migration defines every view, so re-running it by hand restores them all`.
- **Fix:** `005_reporting_views.sql` holds all eight views as they stand and is now the file to re-run; a later
  migration may only redefine a view in a new complete `NNN_reporting_views.sql`. Checked on MariaDB 11.

## Seed soak rewritten for the whole game, 2026-12-18

The Mac's seed soak played only the classic set with upgrade levels. Rewritten (`server/soak.test.ts`) so each
profile's seeds play five different plants across every product, board material, part option, machine tier,
staff class, robot and giga project, with new checks on each week's books, route, material, events and the run
review, and on the MES's per-station counts. First run: 3 profiles x 300 seeds.

### F-013: the MES rejects a big plant's fuller weeks
- **Seen:** 10 of the first 65 seeds on the fully equipped autonomous plant failed with `event NN (LOT_COMPLETED)
  fails the MES validator`. Seed 5, week 35: 94 sets, 66 defects of 52 different kinds.
- **Defect pinned:** `parseEvent` allowed at most 50 entries in a lot's defect list, a limit set when a week was
  10 sets. The MES answers such a report as invalid, so the whole week was lost (its sets, its money and its
  defects), and a line would log an S9F7 for it.
- **Test:** `F-013: takes a big week with more than 50 kinds of defect, but never more kinds than sets`; the
  soak's `maxed` profile also covers it.
- **Fix:** a week may list as many kinds of defect as it has sets (a set has at most one defect).
- **Not a bug, soak corrected:** an event's station is not always on the current route (a tariff on kiln energy
  outlasts a switch from walnut to polymer). The first version of the soak flagged that.

### F-014: a missing script is answered with the page
- **Seen:** `ci/e2e-static.ts`, extended to ask for a script that is not in the build
  (`/assets/Stage3D-00000000.js`), got `200 text/html; charset=utf-8`.
- **Defect pinned:** the static server's single-page-app fallback answered every unknown path with
  `index.html`, files included. It did not matter while the page was one script. The 3D line, the rendered set
  and the dashboard now load on demand, so a tab left open across a deploy asks for a chunk that is gone, gets
  HTML, and the browser refuses to run it: the line or the dashboard never appears.
- **Test:** `F-014: answers 404 for a script or stylesheet that is not there, never the page`.
- **Fix:** a path with a file extension, or anything under `/assets/`, that does not exist is a 404; only
  extension-less paths fall back to the app.

### F-015: most of the new tests never ran on GitLab
- **Seen:** `ci/check-unit-areas.ts` (new) against the merged branch: 27 test files, 13 unit areas, 36 errors.
  The area `upgrade-shop` filtered on a test group name (`upgrade shop`) that the game's rewrite had renamed to
  `shop`, so the job would have run nothing; 35 groups in 14 files were in no area at all, including the
  regression tests for F-001 to F-007 (`client`, `gameLog`, `runLog`, `swarmCore`, `trendCore`) and everything
  written for the week-by-week game.
- **Defect pinned:** each GitLab unit job runs one file with a name filter from a hand-kept list. A new test
  file or a renamed group silently drops out. (`npm test` on GitHub does run everything; M-10 would have failed
  the one empty job, but nothing saw the 35 missing groups.)
- **Test:** `F-015: fails for a test group no job runs, and for a job that would run nothing`.
- **Fix:** 16 new areas (29 in all); the check runs in GitLab's lint stage (`unit-areas`) and in the GitHub
  `checks` job. Every area was run locally with its own filter: each runs tests and passes.

## GitHub checks on PR #4, 2026-12-18

### F-016: a heavy simulation test times out on the CI runner
- **Seen:** the `test` job failed on both runs for commit `c8f3067` with one failure:
  `F-003: a headless line does not run out of things to buy within 50 runs, but does climb`,
  `TestTimeoutError: Test timed out in 5000ms`, after 7,590 ms. 206 other tests passed. Locally the same test
  takes 2.5-3.4 s. It plays 150 whole runs, and a run is far heavier than it was (up to 104 stations, a material
  and a build spec chosen each week).
- **Defect pinned:** the tests that play many whole runs relied on vitest's default 5 s limit, which a runner
  two to three times slower than this PC exceeds.
- **Fix:** F-003, F-008, the upgrade-length test and the two run-review tests that play 20-60 runs have an
  explicit 60 s limit. No unit test pins a time limit; the pin is the limit on each of those tests.

### F-008 again: servicers kept the fully equipped plant running for ever (caught before it shipped)
- **Seen:** the first version of the servicer (up to 4, each halving a machine's wear once a day) in the seed
  soak's `maxed` profile: 74 of 600 runs on the fully equipped autonomous plant reached the 200-week cap; the
  longest other plant lasted 44 weeks.
- **Defect pinned:** servicing could take any machine's wear down without limit, so with enough of it wear
  never built up and nothing ended the run (the same hole as F-008).
- **Test:** the soak's `expect(stoppedAtCap).toBe(0)` (it is what caught this), and
  `a station wears week by week; a service takes half the wear off...`, which now also checks the floor.
- **Fix:** service cannot take a machine's wear below half the weeks the run has lasted (`SERVICE.floor`), for
  the servicer and for a paid service alike, and a line has room for at most 2 servicers. 1,800 seeds: none at the cap.

## Player report 2026-12-18 ("a bit of a delta of the information when reviewing the failure mode")

### F-017: the terminal and the run review tell the shutdown differently
- **Seen** (run 20 in the player's paste; the money, set and week totals did agree):
  - the terminal ended with only `Quality hold: 20% ...`; the reasons were on the review screen alone;
  - after week 1 the terminal said `failure rate 20% over the last 3 weeks`, and after week 2 `25% over the
    last 3 weeks`: one and two weeks, not three;
  - a week's sets printed out of time order (`W11 Mon 08:21 L011-01`, then `W11 Thu 12:07 L011-12`, then
    `W11 Mon 13:03 L011-02`): a scrapped set leaves the line early but carried the time of its place in the week;
  - the review showed a loss as `−$16` where the terminal had `−$16.49`, and did not say which test caught a
    fault, which the terminal did;
  - the headline's "most defects came from Carving" was counted separately from the cause list under it.
- **Defect pinned:** the terminal and the review were written from the run by two separate pieces of code.
- **Test:** `the shutdown lines are the review, set for set` and `the run totals by station are every defect of
  the run, and say how each was caught`.
- **Fix:** the review now carries every failed set of the weeks that tripped the hold and the failures by
  station; the terminal prints `shutdownLines(review)` and the run's books from the same object; the headline is
  taken from it; a warning says how many weeks it covers; set lines are stamped with the time they left the
  line, so times only go forward; losses show cents and causes say which test caught them. Checked in a browser:
  the 8 sets in the review's table were the 8 stamped SCRAP or RETURNED in the terminal's last three weeks.

## Database cluster and failover drill, 2026-12-18

The MES database became a cluster (1 primary + 3 backups, `docs/DATABASE.md`). The drill
(`server/db/cluster/failover.docker.test.ts`) sends 4 runs a second through the front end, kills the primary
with `docker kill` and checks that a backup takes over and no run is lost. Logs of the last drill:
[`docs/soak/2026-12-18-failover-drill/`](soak/2026-12-18-failover-drill/).

### F-018: writes waited 20-36 s for a failover that should take 8
- **Seen** (first drill, 18:20 UTC, 135 runs sent, none lost): `db-1` first failed a check at 18:20:52; the controller finished
  promoting `db-2` at 18:21:15 (23.5 s: detection 8 s, promotion 3.9 s, then 5.8 s for each of the two backups, one
  after the other). The MES found `db-2` at 18:21:08 but then lost it again three times with `ETIMEDOUT`, 5 s
  apart, though `db-2` was healthy; 67 writes waited, the slowest 35,993 ms.
- **Defect pinned:** in Docker the name of a killed container takes 4 s to fail to resolve
  (`dns.lookup('db-9')`: ENOTFOUND after 3,979 ms; a live name: 1 ms), and each lookup holds one of Node's
  four lookup threads. The router asked every node again on each retry (every 500 ms), so lookups of the dead
  name filled all four threads and connections to the new primary timed out behind them.
- **Test:** `F-018: a dead node is asked once, not again on every retry ...` (a probe that hangs; before the
  fix 3 were pending at once) and `F-018: a write that waited 15 s or more ... is flagged in the log`.
- **Fix:** the router asks a node once at a time and leaves one that did not answer alone for 2 s; the Node
  services get 16 lookup threads; containers give up on a name after 1 s (`dns_opt` in `docker-compose.yml`:
  2,004 ms instead of 3,979); the controller points the backups at the new primary all at once and counts its
  2 s rounds from their start. Second drill (18:38 UTC): primary lost at 18:38:15, failover done 18:38:22
  (6,884 ms), 31 writes waited, the slowest 8,614 ms, none lost, no finding logged.

### F-019: two test files shared one test database
- **Seen:** `TEST_DATABASE_URL=... npx vitest run server` against a plain `mariadb:11` container: 3 tests failed
  on every run after the first (`expected 34 to be 24` in `routes.test.ts`, `tracks runs, lots, ...` in
  `store.test.ts`), also on `main` without any of the cluster changes; each file alone passed.
- **Defect pinned:** both files empty the tables and fill them, and vitest runs files side by side. GitHub's
  2-core runner happened not to overlap them; a 24-core PC always did.
- **Test:** `F-019: test files that fill the throwaway database take turns`.
- **Fix:** `server/mes/testDatabase.ts` `openTestStore` holds a named lock on the database server from the moment
  it empties the tables until the store is closed; both files use it. Three runs in a row: 136 passed.
- **Seen again on the database matrix** (the to-do sweep, same day, found independently): `npm test` with
  `TEST_DATABASE_URL` against MariaDB 10.11, 11.4, 11.8 and MySQL 8.0, 8.4 failed 1-3 tests a run, different each
  time (`expected 44 to be 24` in `routes that change mid-run`, `runsStarted: 3` instead of 2 in `MariaDbStore`);
  with `--no-file-parallelism` everything passed. Taking turns on the database fixed it there too: the full suite
  then passed twice in a row on each of the five servers (234 tests each), and migrations 004 (`DROP PRIMARY KEY,
  ADD PRIMARY KEY` in one statement) and 005 migrate cleanly on all five. GitLab's `db-store` job had run only
  `store.test.ts`; it runs `routes.test.ts` as well now.

### F-020: the restart smoke test counted migrations against a fixed number
- **Seen:** reading `ci/compose-smoke.sh` while moving it to the new services: after the restart it failed unless
  the MES log said `migrated 00...` exactly twice. There were 5 migration files, so it said so 5 times.
- **Defect pinned:** a number written down when there were 2 files; the GitLab job that runs it had never run.
- **Test:** `F-020: the restart check does not assume how many migrations there are`.
- **Fix:** the script counts the lines before the restart and requires the same count after.
  `LINES=2 sh ci/compose-smoke.sh restart` passes here (48 lots kept, S2F41 accepted after the restart).

### F-021: Docker made the shared folder as root
- **Seen:** PR #7, GitHub run 50373875685, job `docker`, 2026-12-18 19:44 UTC. The smoke test passed (1 min 28 s);
  the failover drill then failed in 285 ms, before starting anything:
  `EACCES: permission denied, mkdir '.../shared/failover-drill'` at `tools/stack.ts` `resolveStack`.
- **Defect pinned:** a bind-mount folder that does not exist is made by the Docker daemon, on Linux as root. The
  smoke step's `docker compose up` made `shared/` and `shared/default` that way, and the runner's user could
  not make a folder beside them. On Windows Docker Desktop's folders belong to the user, so it never showed here.
- **Test:** `F-021: the shared folder and its parts are made by us, never left for Docker to make as root`.
- **Fix:** `shared/` is in the repository (`shared/.gitkeep`); `npm run stack` makes a stack's `logs/` and
  `backups/` before it starts Docker; CI and `ci/compose-smoke.sh` make the default stack's before
  `docker compose up`; `shared-init` opens the folders to every service instead of handing them to another
  user; deleting a stack's folder falls back to a container when the files in it are root's.

## Player report 2026-12-18 ("the UI is awful, it jumps around and hides")

### F-022: the whole game was scaled to 70% and re-scaled as panels came and went
- **Seen:** in a 1440 x 1000 browser window the run screen's workbench measured 440 px where its stylesheet says
  580, and every piece of text was 30% smaller than designed. `src/ui/fit.ts` zooms the app so it fits the window's
  height; the run screen is about 1,900 px tall, so the zoom sat at its floor of 0.7 all the time, and was worked
  out again whenever the page's height changed: the shop opening at the end of a week, the station grid, a
  longer weekly report. On top of that the shop and the station grid were only on the page some of the time.
- **Defect pinned:** a fit meant for small windows (a side panel, a split screen) applied to every window.
- **Test:** `F-022: an ordinary desktop window is never scaled, however tall the page is`.
- **Fix:** `zoomFor` scales only windows at most 980 px wide or 820 px tall (the stylesheet's own small-window
  sizes). The run screen's lower half is now one workbench of a fixed height with six tabs that are always there
  (weekly report, build the line, stations live, shop, build spec, test bench): every pane stays mounted and only
  the player switches them. Measured in the browser: the workbench is 631.75 px tall on every tab, at the same
  place on the page.

### F-023: a blank line at the end of a new file failed the checks job
- **Seen:** pull request #9, GitHub runs 50386128312 and 50386135608, job `checks`, step `Git hygiene`:
  `src/ui/FloorPlan.tsx:515: new blank line at EOF`. `test` passed; lint, typecheck and `npm test` had all
  passed here before the push.
- **Defect pinned:** `git diff --check` runs only in CI. Nothing run before a push looks for it.
- **Test:** `F-023: no file ends in a blank line or has trailing spaces` (reads every tracked and new text file;
  checked that it fails with the blank line put back).
- **Fix:** the line is gone, and `npm test` now says so before CI does.

## Player report 2026-12-18 ("your recent changes weren't reflected in the UI I was promised")

### F-024: the Docker stacks served the game from before the workbench
- **Seen:** 2026-12-18 19:55 EST. `gammon-gauntlet-web:local` was built 18:15:31Z (13:15 EST); the workbench
  commits (`2a6d77d`, `801bb9d`) are from 15:50-15:53 EST. Both stacks (`gammon-gauntlet` on 8080, up since
  13:42, and `gg-play` on 18000, up since 14:34) served `index-olMSN2V8.js`; `dist/` and the dev server on 5173
  had `index-CmN_RS1B.js`, with the workbench. The backend and the two lines ran the old `src/factory` too
  (`content.ts`, `sim.ts` differed, `floor.ts` was missing); `server/` was the same.
- **Defect pinned:** nothing compares an image with the code. `docker compose up` and `npm run stack -- up`
  start whatever image exists, and the game does not say which build it is.
- **Test:** `F-024: an image built before the source last changed is stale, and the stack is rebuilt instead of
  serving the old game` (checked that it fails on its assertion with `staleImages` returning nothing).
- **Fix:** `npm run stack -- up` rebuilds when an app image is missing or older than the last change to what
  goes into it (`APP_SOURCES`; uncommitted work counts as now). The two running stacks were rebuilt and their
  frontend, backend and lines recreated; the databases were left running.
- **Still open:** plain `docker compose up` cannot check (use `--build`, as the README says), and the game
  shows no build stamp, so the running log cannot see this one.

## Player report 2026-12-18 ("next week's set doesn't render, it just gives me a seizure"; "drag and drop doesn't work, elements are blocked out"; "the line should update instantly, not when the week ends")

### F-025: the set on the Build spec tab flashed one colour
- **Seen:** 2026-12-18, the "Next week's set" picture on the Build spec tab of the workbench.
- **Defect pinned:** `Set3D` sized its renderer once, from the canvas on the page. Since F-022 the build spec is a
  workbench tab, so the canvas starts in a hidden tab and measures 0 x 0: the set was rendered 1 x 1 px, stretched
  over 330 x 218, and its one pixel changed colour as the turntable swayed. Nothing measured it again.
- **Test:** `F-025: the set is rendered at the size it is given, not at the size of a canvas in a tab that is not
  showing` (checked that it fails on its assertion against the old `Set3D`).
- **Fix:** the renderer takes its size from the width the picture is given (`setCanvasSize`). Checked in a browser:
  the canvas on the tab is 330 x 218 and shows the set.

### F-026: the floor terminal lay over the parts bin
- **Seen:** 2026-12-18, window 1500 x 1000, a run going, tab "Build the line": the open terminal (sticky at the
  bottom of the window, 150 px) covered the first row of the parts bin. A press on a card there landed on the
  terminal: no drag started, and moving the mouse selected the text of the page (screenshot kept in the session).
  With the bin scrolled clear of the terminal the same drag worked, between runs and mid-run.
- **Defect pinned:** the terminal started open, over the workbench. And nothing in the builder stopped a press that
  drags nothing (a standard station, a card you cannot afford) from selecting text.
- **Test:** `F-026: the floor terminal starts shut, so it does not lie over the parts bin` (checked that it fails
  on its assertion) and, in `ci/checks.test.ts`, `F-026: a press in the line builder that drags nothing selects no
  text`.
- **Fix:** the terminal starts shut (its bar stays, "show log" opens it) and stays as it was left
  (`localStorage` key `gammon-gauntlet-terminal`); `.floor` has `user-select: none`.

### F-027: the 3D line showed a new station only the next week
- **Seen:** 2026-12-18: a Checkweigher dragged onto the line mid-week was in the line builder at once, and on the
  3D line only when the next week started.
- **Defect pinned:** the 3D line was given the route of the week on it, taken when the week started
  (`stageRoute`), and every position on it was an index into that route. Also, the week's last beat was counted
  with the new route's length, not the week's own.
- **Test:** `F-027: a station put on the line mid-week stands on the drawn line at once, and the week on it keeps
  its places` (checked that it fails on its assertion).
- **Fix:** the stage draws `shownRoute(week, now)`: the week's stations plus whatever was put on the line since.
  The week's sets keep their own stations (`slotsAlong`) and hop over a new one; sets go through it from next
  week, as before. A station taken off stays drawn until the week's sets are through it. Between weeks the stage
  shows the coming week's line at once.
- **Not seen live:** these three are drawing faults; the running log has no sign of them.

## Dashboard overhaul, 2026-12-18

### F-028: the dashboard's headline figures were squashed
- **Seen:** 2026-12-18, a full-page screenshot of the MES dashboard taken while the analytics pages were built: the
  eight figures at the top (line yield, first-pass yield, ...) were narrow boxes, each with its label, value and
  note on top of each other. In the pages since the line builder went in (`2a6d77d`, 15:50).
- **Defect pinned:** the dashboard's figure tiles and the line builder's station tiles both had class `tile`. The
  builder's styles (a fixed 118 px height, centred text, 86 px slots) are not scoped to the builder, so they applied
  to the dashboard too.
- **Test:** `F-028: the dashboard does not wear the line builder's class names` (the dashboard pages may not use the
  builder's block classes; it failed on `tile` before the fix).
- **Fix:** the dashboard's tiles are `stat` now, with their own styles.
- **Also caught by tests while the detail tables were built, before anything shipped** (no finding of their own):
  a generated query used `load` as a column alias, a reserved word (MariaDB refused it; the alias is `event_load`);
  the stations a fault was made at and caught by were written as dates, because their columns end in `_at`
  (the time columns are a list now); a plant that owned nothing left no row at all (the product is a row of its own).

## Playtest bot, 2026-12-18 (`tools/playtest.ts`, two tries by another agent)

### F-029: posts to the MES were never finished
- **Seen:** `captures/playtest-2026-12-19T03-27-08` (2 runs at top speed against the dev server): 38 `requestfailed`
  entries, `POST /api/events net::ERR_ABORTED`, all in the same second (03:29:25), the moment the bot left the page.
  A trace of one full run showed 15 posts, every one answered 200 and the largest 3,000 bytes: nothing was lost.
  (The 400s of the earlier try, `captures/playtest-2026-12-19T01-58-24`, 55 of them, were something else: the dev
  server's front end was newer than the Docker backend it forwards `/api` to, which did not know the detail
  events yet. That is F-024's cause seen from the other side: rebuild the stack after pulling.)
- **Defect pinned:** `src/telemetry/client.ts` looked at the status of the MES's answer and never read its body. A
  request whose answer is not read is not finished: the browser keeps it open and reports it as aborted when the
  page is left, so a test that counts failed requests sees one for every post of the session.
- **Test:** `F-029: reads the MES's answer to the end, so the request is finished and not left open` (checked that
  it fails on its assertion without the fix).
- **Fix:** the client reads the answer to its end, for `/api/events` and `/api/log`.

### F-030: a run stopped mid-week lost that week's report
- **Seen:** 2026-12-19, a scripted playtest of the new leaderboard against a local MES: two named players each
  stopped a run during its second week. The leaderboard showed 2 weeks for each run; the counter of weeks played
  said 2 in all, and sets shipped 18 against 19 + 18 on the board.
- **Defect pinned:** a week is built (`FactoryRun.nextLot`) when it starts moving down the 3D line, and its events
  wait in the animation until the last set leaves. `stopRun` sent the run's end, which counts the week, and threw
  the waiting events away. Older than the leaderboard; the counter made it visible.
- **Test:** `F-030: a week on the line when Stop is pressed is reported before the run ends, so the weeks add up`
  (checked that it fails on its assertion: 1 week reported, the end says 2).
- **Fix:** `stopEvents` (`src/ui/stopEvents.ts`) sends the waiting week's reports, stamped at the stop, before the
  run's end. The bank is unchanged: as before, a week stopped part-way does not pay into it.

## The game on a phone, 2026-12-19

### F-031: phones got the small-window zoom
- **Seen:** the live demo on an emulated iPhone 13 (390 x 664): `.app` had `zoom: 0.7`, so text and buttons were
  70% of their size, on the one kind of screen that needs them full size.
- **Defect pinned:** `src/ui/fit.ts` scales the app to fit windows under 980 x 820 (for the Claude app's side panel,
  F-022), down to 70%. A phone is such a window.
- **Test:** `F-031: a touch screen is never scaled down, however tall the page is` (failed on its assertion: 0.7).
- **Fix:** a touch screen (`pointer: coarse`) is never scaled; it scrolls. A small window with a mouse is fitted as before.

### F-032: the dashboard's tile style leaked onto the game's run figures
- **Seen:** same phone: the run's figures (week, material, sets shipped, bank) filled most of a screen, each with a
  large gap around it.
- **Defect pinned:** F-028 renamed the dashboard's tiles to `stat` and gave `.stat` a padding and a border, but the
  game's run figures were already `.stat`. On a desktop it only added padding.
- **Test:** `F-032: the dashboard's figure tiles are styled under .dash, so the game's run figures keep their own
  look` (failed on its assertion before the fix).
- **Fix:** the tile rules are `.dash .stat`.

### F-033: the line builder's tiles were squeezed by another part's slot height
- **Seen:** 2026-12-19, checking the phone layout at 320, 360, 390 and 430 px: on the line, "Mk I" sat over the
  station's name and a socket's price over its label. Measured: the tile 48 px tall (its content needs 70); on a
  1400 px desktop 93 of its 118 px, which is why long names there were cramped.
- **Defect pinned:** `.slot { height: 52px }`, written for the slots of the station grid, also matched the line
  builder's `.slot` (the same class name, as in F-028 and F-032). The tile, a flex child, shrank to fit it; the phone
  layout's `min-height: 48px` on `.tile` let it shrink further.
- **Test:** `F-033: the line builder's slots are not held to the station grid's 52 px, so its tiles keep their
  height` (failed on its assertion before the fix).
- **Fix:** `.belt .slot { height: auto }`, the tile does not shrink (`flex: none`), and the phone rule no longer
  sets a minimum height on tiles.
- **Checked with it, same session:** every screen at 320, 360, 390, 430, 844 x 390 (a phone held sideways), 820 x 1180
  (a tablet), 700 and 701 px: nothing wider than the page. A run turned from upright to sideways and back, and a
  desktop window dragged to 600 px and back: the 3D line lays itself out again in even rows, all 16 labels inside
  the stage, the week's result inside it, no page errors.

## Merging the staff on the line with the holiday branch, 2026-12-19

### F-034: the 3D line's staff icons did not know the new office roles
- **Seen:** 2026-12-19, merging `main` (with #13, the staff on the 3D line) into #15 (HR manager and shareholders):
  `npm run typecheck` failed, `src/ui/staffPlan.ts(33,14): error TS2739` (`STAFF_ICON` is missing `hr`,
  `shareholder`). Git merged both files cleanly; only the types saw it. Tests and the build still passed.
- **Defect pinned:** `STAFF_ICON` lists an icon for every `StaffRole`, and #15 added two roles to `RoleId` that #13's
  list was written without. Without the type check, an HR manager or shareholder handed to the line would have had
  no icon.
- **Test:** `F-034: every role has an icon on the line, and the office roles (HR, shareholders) are not placed on
  the floor` (failed on its assertion before the fix: `hr: expected undefined to be '🙅'`).
- **Fix:** `STAFF_ICON` takes every role's icon from `ROLE`, and `staffPlan` says why HR and shareholders get no
  marker: they are the office and the owners, not floor staff.

### F-035: the line builder's inspector was cut off, so CNC routing's Upgrade to Mk II could not be reached
- **Seen:** 2026-12-19, reported by the player: CNC routing's upgrade buttons could not be reached. Measured at
  1400 x 900: the workbench 522 px tall, the line builder inside it 920 px, CNC routing's inspector 844 px; the
  Upgrade to Mk II button sat below the workbench's edge. Turning the wheel over the inspector scrolled nothing (it was
  never taller than its own box); the workbench (`overflow: hidden`) clipped it. Same at 1280 x 720 and during a run.
- **Defect pinned:** `.dock-pane > .floor { height: 100% }` took 100% of a pane with no height of its own, so the line
  builder grew to its content instead of fitting the workbench, and the inspector's own scrolling never started.
  Short inspectors fitted, which is why only the long ones (CNC routing: three Mks, four tests that catch it) broke.
- **Test:** `F-035: the line builder fills the workbench's fixed height, so a long inspector scrolls inside it instead
  of being cut off` (`ci/checks.test.ts`, failed on its assertion before the fix).
- **Fix:** the pane holding the line builder is as tall as the workbench (`.dock-pane:has(> .floor) { height: 100% }`).
  Checked in a browser with a player's moves only (click the tile, turn the wheel, click): the button is reached and
  CNC goes to Mk II at 1400 x 900 and 1280 x 720, between runs and during a run; on `main` it was reached in none.

### F-036: the staff on the 3D line hardly moved
- **Seen:** 2026-12-19, reported by the player: no staff moving around the line by the sets. Measured during a run on
  `main`: of 10 markers only the manager moved; the six operators stood still all week, and two servicers with nothing
  to service stood where they were all week.
- **Defect pinned:** operators were drawn once per week at the middle of their stretch (`staffPlan`), and a servicer
  with no job waited where they last worked (`servicersOn`), so a quiet week showed nobody working.
- **Tests:** `F-036: operators go to the sets: ...` and `F-036: on a day with nothing to service a servicer goes round checking a
  machine, ...` (`src/ui/staffPlan.test.ts`).
- **Fix:** `operatorsAt` puts each operator at a station of their own stretch that has a set on it, moving on to the
  next every 0.9 s (a hop when they arrive, a green ring while working, faded while waiting for sets). A servicer
  with no job checks a different machine each day, never one another servicer has that day. Markers are a little
  bigger. Checked in a browser: all 10 markers change place within 3.5 s of a run.

## The people on the line as figures, 2026-12-19

### F-037: the staff on the 3D line were icons that jumped, not people working the machines
- **Seen:** 2026-12-19, reported by the player: the engine that says where everyone works (`staffPlan.ts`, F-036)
  was in place, but nothing on the line showed it as people: each person was an emoji in a circle over the
  canvas that jumped from station to station, with no walking and no work at a machine.
- **Defect pinned:** the stage only ever drew DOM markers at `staffPoint` (a fixed corner of a station). There was no
  figure, no walk between stations (a CSS transition slid the icon in a straight line, over machines and rows) and
  nothing that looked like work. A second bug turned up on the way: the new tags over the figures were never moved,
  because their first place was `NaN` and `Math.abs(x - NaN) > 0.5` is never true (all sat at the top left).
- **Tests:** `F-037: everyone the staff plan puts on the floor gets a figure, ...`, `F-037: operators work the machines
  that have a set on them, ...`, `F-037: people sharing a machine stand side by side behind it, ...`, `F-037: a figure
  walks to its machine at a walking pace, never jumping, ...`, `F-037: going to another row, a figure walks round the
  end of the line, never through a machine` and `F-037: a walker sent again ... keeps its way`
  (`src/ui/crewMotion.test.ts`). They were written with the new module rather than first as `it.fails`: the defect was a
  missing piece, not a wrong result in one.
- **Fix:** `crewMotion.ts` (who is on the floor, with a key that stays the same as they move, where they stand behind a
  machine, the way along the aisles and round the row ends, one step of a walk) and `figures3d.ts` (a figure for each
  job: shirt and hard hat in the job's colours, hi-vis on the floor crew, a wrench, iron, clipboard or tablet; poses for
  walking, working a machine with both hands, hammering at a repair with sparks, turning a wrench at a service,
  checking, inspecting, writing, waiting). The emoji markers are gone; an invisible tag on each figure keeps its tooltip,
  and a servicer's tag shows their number as in the day panel. Checked in a browser at 1400 x 900 and on a phone
  (390 x 844): operators go from set to set on their stretch, servicers run to the day's machine and reach it within
  the day, people change rows round the end of the line. Not flagged in the running log: it is a matter of what is
  drawn, which the log cannot see.

## Line modules and the robots, 2026-12-19

### F-038: the headless lines ran out of things to buy once the robots were cheaper to stack
- **Seen:** 2026-12-19, `npm test` after adding the 8 new robots (segway, blimp, hexapod, dog, overhead hoist, gantry
  crane, snake arm, android) with effects on the line: `F-003: a headless line does not run out of things to buy within
  50 runs` failed with "line 1: expected 0 to be greater than 0". The lines' buying strategy (`nextPurchase`) bought every
  robot, then everything else, and had nothing left by run 50.
- **Defect pinned:** the shop the headless lines see had no deep end any more. The fix is not to make them buy less, but
  to give the plant somewhere to keep growing: tool slots (3 up to 25, each dearer) and 106 line modules, which a line
  buys only when `worthFitting` says the module works, keeps the power within supply and leaves its week no worse.
- **Tests:** F-003 (`src/factory/sim.test.ts`) counts modules left as things to buy; `F-038: a headless line fits only
  what pays ...` (`src/factory/modules.test.ts`) checks an ERP with no MES and a power-hungry EUV scanner are refused and
  that some module is worth fitting on a new plant. A scratch simulation showed lines filling 6 slots by run 8 and 25 by
  run 40.

### F-039: line modules without a trade-off
- **Seen:** 2026-12-19, the new catalogue test failed on `solar_roof` and `vibration_slab` (no cost on the card) and
  `excel_host` (no gain).
- **Defect pinned:** the point of the modules is a choice: every one must give something and take something, and both
  must show on its card. The solar roof and the waffle slab only gave. The spreadsheet "host" had a real gain (an MES
  can run on it) that the card did not say, because `moduleEffects` showed only number effects.
- **Tests:** `F-039: has 150+ parts, 10+ in every category, each with a gain and a cost on its card` (raised from "about a
  hundred" by F-040).
- **Fix:** the solar roof costs $12 a week (someone hoses the pigeons off it), the isolated slab slows the line 2%;
  a host's card says "Lets an MES run on it", an MES's "Lets an ERP and BI run on it". Not in the running log: it is
  content, checked by the test before it ships.

### F-047: the published site went on showing the old game after a deploy
- **Seen:** 2026-12-20, by the user, soon after merging PR #17 (deployed 02:39 UTC by run 50571430653): the desktop
  site showed the old version. The server had the new build at the same time (`index-CPLJI8FN.js`, with the machine
  hover and the station shop in its chunks), so the old copy came from the browser.
- **Defect pinned:** GitHub Pages sends `Cache-Control: max-age=600` and the site cannot change that, an installed copy
  can keep its page longer, and the page gave no way to tell which build it ran or that a newer one was out.
- **Fix:** the header shows the build's commit next to "Source on GitHub" (`VITE_BUILD`, from `GITHUB_SHA` or git, in
  `vite.config.ts`). The page asks the server for `index.html` past the browser's cache 5 s after opening, every 5
  minutes and when the tab is shown again (`useSiteUpdate`). When the main script there differs from its own, a banner
  offers a reload; the save is kept, a run in progress is not. Checked on a built copy: no banner, then a new
  index.html was published and the banner came within a second.
- **Tests:** `src/ui/siteUpdate.test.ts` (2, F-047) on `newerBuild`. They were written with the fix: before it there
  was nothing that compared builds.
- **Seen live:** no detector.

### F-046: the servicers' day showed on a phone with no servicers
- **Seen:** 2026-12-20, on the published site at 390 x 844 with a fresh save: "Mon Tue Wed Thu Fri" over the
  "shipped / scrapped / returned" counts at the top of the stage.
- **Defect pinned:** the panel is hidden with the `hidden` attribute, and `.s3-crew-day[hidden] { display: none }`
  (specificity 0,2,0) lost to the phone's `.stage3d.narrow .s3-crew-day { display: flex }` (0,3,0). With no servicers
  the stage has no band for it, so it lay over the counts.
- **Fix:** every `[hidden]` rule in the stylesheet is `display: none !important`.
- **Tests:** `F-046: no other rule can show an element that has the hidden attribute` (`tools/styles.test.ts`): any
  class hidden by a `[hidden]` rule that another rule gives a display must be hidden with `!important`. Checked to fail
  on its assertion without the fix. In a browser at 390 x 844 the panel is gone on a line without servicers.
- **Seen live:** no detector.

### F-045: the sim got slow enough to time out on CI
- **Seen:** 2026-12-20 02:23 UTC, GitHub Actions on PR #17 (run 50569875778), job `test`: `F-003: a headless line does
  not run out of things to buy within 50 runs, but does climb` timed out at 60 s (86,453 ms). Locally it took 47 s.
- **Defect pinned:** a profile of one headless line over 50 runs (17.2 s) had 11.5 s in `lineFor`. Three causes:
  - every service in the servicers' round threw the line away, so it was rebuilt up to 5 times a servicer a week,
    although wear is no input of `lineFor`;
  - `lineFor` worked out the parts on the route (`placedOf`, `combosFor`, `stationMods`) itself, then again in
    `powerOf`, `moduleFx` and `staffNeed`;
  - its defect loop went through every card and line effect for every station, hundreds of effects (every station
    step, rival, path and robot) of which few have a cut.
- **Fix:** a service keeps the line and updates its service record; the parts on a route are worked out once per
  `lineFor` (`partsOn`); the cuts are flattened once; `routeFor` looks stations up in a Set; and `worth` keeps its
  answers for a run until the plant changes. The golden replays are unchanged. One line over 50 runs: 17.2 s → 7.4 s;
  `F-003`: 47 s → 21 s.
- **Tests:** `F-045: a service keeps the line it was built from` (`src/factory/overhaul.test.ts`), checked to fail on
  its assertion without the fix. A timing test would be flaky on shared runners.
- **Seen again:** 2026-12-20 02:55 UTC, PR #18 (run 50572706108): `F-003` at 60,112 ms, while the same commit's other
  run passed. At 21 s on a desktop and 2-3x that on a shared runner, 60 s was too tight; its limit is now 180 s.
- **Seen live:** no detector; the swarm's soak shows a slow week as a slow week, not as this.

### F-044: the parts analytics came back as NaN from MariaDB
- **Seen:** 2026-12-20 02:22 UTC, GitHub Actions on PR #17 (run 50569875778), job `test`, MariaDB service container:
  `MariaDbStore detail > keeps the detail of every week`: `expected [ NaN, NaN, NaN, NaN ] to deeply equal [ 'fab',
  'litho', 'software', 'tool' ]`, and `both stores answer every analytics query the same`: `byModule` differed.
  Migration 010 had only been run in memory until then (Docker was off on this PC).
- **Defect pinned:** `cleanRow` (`server/mes/detailTables.ts`) makes a number of every column not in `TEXT_COLS`, and
  010's text columns (`module`, `cat`, `trait`, `combo`) were never added to it. The in-memory store never goes through
  `cleanRow`, so only MariaDB showed it.
- **Fix:** the four columns are in `TEXT_COLS`.
- **Tests:** `F-044: every text column an analytics query groups by comes back from MariaDB as text, not NaN`
  (`server/mes/detailTables.test.ts`): it reads every VARCHAR, CHAR, ENUM and TEXT column from the migrations and runs
  each one an analytics query groups by through `cleanRow`. It runs without a database, so the next missing column
  shows in `npm test`. Checked to fail on its assertion (`byModule.module: expected NaN to be 'x'`) without the fix.
- **Seen live:** no detector; it shows as empty or NaN labels on the dashboard's parts charts.

### F-043: new test files ran in no GitLab unit area
- **Seen:** 2026-12-19 18:50 UTC, GitHub Actions on PR #17 (runs 50525913736 and 50525910259), job `checks`, step
  `node ci/check-unit-areas.ts`: `ERROR src/ui/crewMotion.test.ts: "people on the line as figures" is run by no unit
  area`, exit 1. On `feature/line-modules` the same check found 10 groups in 4 files (`crewMotion`, `modules`,
  `rivals`, `stagePick`).
- **Defect pinned:** each GitLab unit job runs one test file, so a new file needs a line in `.gitlab-ci.yml`. The check
  that says so ran only in CI's `checks` job, never in `npm test`, so a branch could be green locally and red on GitHub.
- **Fix:** the four files have areas (`crew-motion`, `line-parts`, `station-rivals`, `stage-pick`), and the check runs
  over the checkout in `npm test` as well (`checkRepo` in `ci/check-unit-areas.ts`).
- **Tests:** `F-043: every test group in this checkout runs in a GitLab unit area` (`ci/checks.test.ts`), checked to
  fail on its assertion (10 errors) with the old `.gitlab-ci.yml`.
- **Seen live:** no detector; it is a CI failure, not something the running game shows.

### F-042: the machines on the 3D line did not answer the pointer
- **Seen:** 2026-12-19, playtest feedback from the user: "make sure when i hover the station in the animation the repair
  button is clickable. currently just the labels trigger the desired behavior. users report they want the fixtures to
  behave that way." Only the small name under each station opened its card, with Repair and Service on it.
- **Defect pinned:** the canvas had no pointer handling at all. The labels were the only things that could open a card.
- **Fix:** `stationUnder` (`src/ui/stagePick.ts`) casts a ray from the pointer into the station blocks, and the stage
  opens that station's card where its label would (pointer cursor over a machine; a tap on a machine on a phone). The
  card stays while the pointer crosses to it, as before. People and robots are not hit, so a worker in front of a
  machine does not hide it. Checked in a browser at week 5: pointing at Panel glue-up, Point painting and Carving opened
  each card, the pointer went on to the card, and its Service button worked (bank $40,201 → $40,121). A click on the
  empty floor closes it.
- **Tests:** `src/ui/stagePick.test.ts` (2, F-042), checked to fail on their assertions with the pick stubbed out. They
  were written with the fix, because before it there was no pick to call.
- **Seen live:** no detector; whether a player can reach a button is not something the running log sees.

### F-041: stations had no choices, and their parts were somewhere else
- **Seen:** 2026-12-19, playtest by the user after F-040: "we need the same revamp to the stations now. I don't like how
  there's a limit to the stations. Additionally when I click on a station I should see the parts I can purchase for it.
  Increase the number of stations by 40 and add more options to upgrade." Asked which limit, they picked rival stations
  to choose between and stations that unlock with runs; for upgrades, branching paths.
- **Defect pinned:** a step of the line was one station, bought once and kept. Only the 24 process machines had
  upgrades, a straight ladder (each Mk better than the last, so nothing to weigh). A test or aid of a higher tier could
  never stand on a lower product's line even where it had work to do (a vibration table on a wooden set). The parts a
  station could take were only in the parts drawer, not where the player clicked.
- **Fix:**
  - **Rival stations** (`src/factory/rivals.ts`, 41 of them): another way to do a step (a waterjet for the CNC router, a
    master carver, an AI vision fixture...). A rival stands in the step's place, so its machine Mk, aids and parts
    carry on, and changes only that step. Each gives something and costs something. Rivals unlock with finished runs,
    and once bought they swap in and out for nothing.
  - **Upgrade paths** for every station (tests and aids too): three levels, two paths a level (Speed or Precision,
    Sensitive or Forgiving, Stronger or Leaner...), and switching a path means paying for its level again.
  - **Whole sets:** a week makes whole sets, so speed is +1 set a week. Faster stations add **2 sets at most**
    (`TAKT_CAP`, the line runs at its slowest step's pace).
  - **41 more stations** (145 in all): 18 on the classic line. Process steps you can buy (a patina bench, gift wrap,
    conformal coat, laser seam welding...) change the whole line through `Station.fx` (a dearer set, fewer returns, a
    cut on the steps after them).
  - **Unlocks by runs:** a higher test or aid with work on a lower product opens there after `RUN_OPEN` finished runs.
  - **Station inspector:** clicking a station shows the station standing in the step and its rivals, the upgrade
    paths, and the parts for it with Buy & fit. Each option shows what it does to week 10 of the line in dollars and
    in failing sets.
- **Balance check:** at week 10 of a bare classic line and a smart line, no rival or path is best everywhere. Speed
  pays on the classic line, Precision on the smart line, and a deeper test almost everywhere. The first draft had
  speed as +1-3% sets a week, which the rounding to whole sets ate; that is why speed is whole sets now.
- **Tests:** `src/factory/rivals.test.ts` (10, F-041). They were written with the fix: before it there was no rival or
  path for them to fail on.
- **Seen live:** no detector. A missing choice is not something the running game shows.

### F-040: line modules did not fit the line of stations
- **Seen:** 2026-12-19, playtest by the user: "build the line and line modules tabs need to be combined into one. I like
  the new stuff added but it isn't congruent with the current game system ... I see you still are missing about 50 line
  modules/parts in the parts bin". The modules lived in a tab of their own, in a strip of 25 slots that had nothing to
  do with the stations: an EUV scanner cut "every defect", wherever it stood, and no part made one station better than
  another. The catalogue had 106 modules, not the 150 asked for.
- **Defect pinned:** the parts had no place on the line. They were a second, parallel upgrade list, so choosing
  between them was choosing between plant-wide percentages, and the stations, the thing the game is about, did not
  enter the choice.
- **Fix:** parts are modifiers on stations (`src/factory/modules.ts`, `placedOf` and `lineFor` in `sim.ts`). A station
  has sockets (a test two, a machine one per Mk) and a part changes that station only: its defects, its catch (a
  metrology part can teach a test a class it did not catch), its false fails, how fast it wears, its parts bill. Plant
  parts (the ERP / MES / SECS-GEM stack, power, the building) sit in a plant row at the end of the belt. Each copy rolls
  a trait (refurbished, overclocked, calibrated...) and neighbouring parts make combos (closed loop, cross-check, full
  stack...). One tab: the line builder's bin has a Stations drawer and a Parts drawer, parts are dragged onto lit
  stations, and the inspector shows what a part does where, and what a station brings to the line by week 10. 183 parts
  in 10 categories.
- **Tests:** `F-040: a station part changes the station it sits on and no other`, `... teaches a test a class ...`,
  `... slows wear ...` (`src/factory/modules.test.ts`); F-039 now asks for 150+. They were written with the fix, not
  before it: the old code had no station a part could sit on, so there was nothing for them to fail on.
- **Seen live:** `F-040: flags a part that sits idle on the line for weeks` (`src/telemetry/runLog.test.ts`): a part
  fitted where it does nothing for 3 weeks in a row is the parts and the line drifting apart again.

### F-048: a part's missing layer led nowhere
- **Seen:** 2026-12-20, by the user: "if user clicks the missing upgrade on a part it should take them to where they can
  purchase it". In the line builder, a part such as S1F1 heartbeat says "Needs a SECS/GEM host in the plant row" in
  its inspector, and fitted without one it shows "Idle: needs ...". Neither was clickable, the bin card said nothing,
  and the station shop's parts list did not mention it at all.
- **Defect pinned:** nothing worked out which part supplies a layer (`needs` → `group`), so the page could not link
  to it.
- **Fix:** `supplierFor` (`src/factory/progress.ts`) picks the copy in the plant row (it may lack a layer itself),
  else one on the shelf, else the cheapest open one to buy, else the first to unlock and when. The note in a part's
  inspector and a row in the station shop's parts list end in a "Get <part> · $price →" link (`NeedLink`,
  `src/ui/Parts.tsx`). It opens the Parts drawer at that part's category, with the part in the inspector to buy or
  fit. Bin cards whose layer is missing wear a "needs ..." tag. The "N more parts unlock when you tool up for ..." line
  links to the Products tab between runs. Checked in a browser: S1F1 heartbeat → "Get Spreadsheet "host" · $80 →" →
  the host's inspector, fitted to the plant row, and the link and tag were gone.
- **Tests:** `src/ui/tutorial.test.ts` (3, F-048). They were written with the fix; with `supplierFor` made to return
  nothing, all three fail on their assertions.
- **Seen live:** no detector (a missing link is not visible in the running log).

### F-049: the tutorial covered Go for the playtest bot
- **Seen:** 2026-12-20, while checking `docs/AGENT-GUIDE.md` against the game after PR #20. A Playwright page on a fresh
  browser (no save) against the demo build (port 5288): `.start-row button.primary` resolved to the Go button, and
  `click` timed out after 5000 ms. The tutorial's welcome card is a middle card with a backdrop (`.tour-backdrop`,
  z-index 9000) that takes every click until the card is answered. `tools/playtest.ts` starts on a fresh browser, so
  every bot run would have stopped before its first week.
- **Defect pinned:** the bot's storage seed knew the save and the player name but not the tutorial's key
  (`gammon-gauntlet-tutorial`).
- **Fix:** the seed moved to `tools/playtestCore.ts` (`seedStorage`) and always runs: it marks the tutorial done
  unless `TOUR=1`, and leaves a tour save that is already there alone. Checked with a 2-minute bot run on the demo build.
- **Tests:** `tools/playtestCore.test.ts` (2 for F-049, 1 for the name and bank). They read the result with the game's
  own `loadTour` and `tourOnArrival`, so a renamed key fails them. With the tutorial line of the seed switched off the
  first fails on its assertion (`expected true to be false`).
- **Seen live:** no detector: the bot's own `errors.jsonl` would show it as a run that never starts.

### F-050: the playtest bot pressed a link chip as its purchase
- **Seen:** 2026-12-20 06:39-06:44 UTC, the first bot run after F-049 (`docs/soak/2026-12-20-playtest-tutorial-and-chips/before`):
  `RUNS=1 MAX_MIN=2` ended with 0 runs, 1 purchase, and Go pressed 4.5 minutes after the page opened. On a fresh
  demo save ($0) the enabled buttons of the shop are only the machine chips of Board materials (12) and Parts &
  finishes (19), such as "🔧 Kiln drying Mk II →", which open that machine in the line builder.
- **Defect pinned:** the bot took the cheapest button by the number in its text and, when none had a number, the first
  button. A chip has no price, so it was pressed and counted as a purchase. The shop was then gone, and each of the 9
  shop-tab clicks waited for Playwright's 30 s timeout.
- **Fix:** `pickPurchase` (`tools/playtestCore.ts`) only picks buttons that show a price and do not end in →, and
  returns -1 when there is none; the bot's tab clicks time out after 2 s. Checked: `RUNS=3 MAX_MIN=5` finished 3 runs,
  Go 2 s after opening, 10 purchases, 0 errors (`.../after`).
- **Tests:** `tools/playtestCore.test.ts` (F-050 and one on the picks). With the filter taken out both fail on their
  assertions (`expected +0 to be -1`).
- **Seen live:** no detector: the bot's `runlog.txt` shows it as a run that starts late or not at all.

### F-051: the right-hand upgrade path was cut off
- **Seen:** 2026-12-20, taking the README screenshots of the CNC router's card (smart LED save, 75 steps). In the
  browser at 1280, 1440 and 1920 px wide: `.ss-tree` 297 px wide, its content 325 px, and each right-hand `.ss-path`
  ended 28 px past the tree's right edge, where the card's panel cuts it off.
- **Defect pinned:** `.ss-tree li` laid the paths out with `grid-template-columns: 34px 1fr 1fr`. A `1fr` track cannot
  shrink below its content's min-content width, and the effect chips (`.fx`) never wrap, so the longest chip set
  the column's width.
- **Fix:** the tracks are `minmax(0, 1fr)` (also the phone's single column), and chips inside a path may wrap.
  Checked in the browser: no overflow at any of the three widths, both paths inside the tree.
- **Tests:** `tools/styles.test.ts` F-051 reads the stylesheet: no bare `1fr` in `.ss-tree li`'s columns, and
  `.ss-path .fx` wraps. Before the fix it failed on its assertion (`expected '34px 1fr 1fr' not to match /\b1fr\b/`).
- **Seen live:** no detector (a layout overflow is not in the running log).

### F-052: products could not be unlocked or switched mid-run
- **Seen:** 2026-12-20, the player asked where the Smart LED set was: "I can't unlock it". The 📦 Products tab was only
  in the between-runs workbench, and its $15,000 button was simply greyed while the bank held less, with nothing
  saying how much more was needed. During a run there was no way to reach it at all.
- **Defects pinned:** `MID_RUN` (`src/factory/progress.ts`) left out `product`, and `FactoryRun.refit` kept the
  product the run started with, so even a product switched in the save stayed off the line until the next run.
- **Fix:** products can be bought mid-run; a refit takes the new product (giga projects still stay as the run began),
  so it is on the line from the next week and each lot's `LOT_DETAIL` names the product it made. The workbench has a
  📦 Products tab during the run, the header's "Building" opens it (with a dot when the next product is affordable),
  and an unaffordable product shows the bank, how much more is needed and a progress bar. Checked in the browser:
  unlocked Smart LED mid-run with a $20,000 bank (bank $5,000 after, the header showed 💡 Smart LED set), switched
  back to Classic, no page errors.
- **Tests:** `src/factory/overhaul.test.ts` F-052: `MID_RUN` has `product`, and after a mid-run refit to `smart` the
  next week is built as `smart`, sends its route and its lot detail says `smart`. Before the fix it failed on its
  assertion (`expected 'classic' to be 'smart'`).
- **Seen live:** no detector (a missing button is not in the running log); the MES has the product per lot.

### F-053: a bottom-row station card closed before its buttons could be reached
- **Seen:** 2026-12-20, the player's screenshot of Live stations & tester on the classic line (two rows of tiles):
  hovering a tile of the bottom row opened its card under the tile, and moving the pointer down to Repair made the
  card vanish. Tiles of the top row worked.
- **Defect pinned:** the card closed on `mouseleave` of the grid (`.line-wrap`) and of the card, at once. The card
  hangs 14 px from its tile; for the last row it lies below the grid's own box, so the pointer in that gap is outside
  both and the card closed before the pointer arrived.
- **Fix:** `src/ui/hoverGrace.ts`: leaving starts a 350 ms countdown, and arriving on the card or a tile stops it.
  Checked in the browser on the bottom row: the card stays while the pointer crosses to it, and its Service button
  takes the click.
- **Tests:** `src/ui/terminal.test.ts` F-053 (two): the card is not closed during the grace period and stays open
  when the pointer arrives in time; a pointer that leaves closes it once. Before the fix (a grace of 0 ms) the first
  failed on its assertion (`expected "vi.fn()" to not be called at all, but actually been called 1 times`), and the second on `expected "vi.fn()" to be called 1 times, but got 2 times`.
- **Seen live:** no detector (pointer movement is not in the running log).

### F-054: the weeks badge would have been read as the grade
- **Seen:** 2026-12-20, reading `tools/playtest.ts` before restyling the report card's grade: it takes the grade from
  `page.locator('.review .grade').first()`. The weeks-survived badge added the same day carried `class="grade
  weeks-grade"` and came first in the card, so the bot's summary would have said grade "6 weeks" for every run. No
  bot run happened between the two changes; nothing wrong was recorded.
- **Defect pinned:** two elements with the class `grade` inside `.review`, the first not a grade.
- **Fix:** the badge is `.weeks-badge`; the card's only `.grade` is inside the grade stamp and holds the letter and
  the score, nothing else, and is in the page from the start (unseen during the stamp's suspense).
- **Tests:** `tools/styles.test.ts` F-054 reads the report card's source: one `grade` element in `Review` and the
  stamp (`src/ui/GradeStamp.tsx`), with the run's grade class on it, and the weeks badge is not one. Before the fix it failed on its assertion
  (`expected 2 to be 1`).
- **Seen live:** no detector (the playtest bot's summary is where it would have shown).

## The machines on the 3D line, 2026-12-20

### F-055: a line of machines was ten thousand things to draw
- **Seen:** 2026-12-20, the day every station got a machine of its own (`src/ui/machines/`): the machine gallery
  (`#machines`) with all 166 stations at Mk III, every improvement at level 5 and every giga project drew at
  25 frames a second on an RTX 5080 (a line of 31 stations: 61). In software rendering: 5.
- **Defect pinned:** each machine was 40 to 90 separate meshes (7,175 over the catalogue, before the beds' rollers),
  every one a draw call of its own, twice with shadows. Most of them never move.
- **Fix:** `Kit.bake()` (`src/ui/machines/rig.ts`) runs a machine's motions at a spread of times, and merges every
  part that stayed still into one mesh for each kind of paint (colours in the vertices); a row of LEDs is two
  meshes however many lamps it has; only parts 0.16 across or more throw a shadow; a machine is built once and
  kept while the plant looks the same at it (`LineScene.kitCache`). After: 61 frames a second for the whole
  catalogue, 47 with every extra on it.
- **Test:** `F-055: the parts of a machine that never move are merged, so a long line is not ten thousand things to
  draw` (`src/ui/machines/machines.test.ts`): the same triangles before and after, under 18 meshes a machine on
  average, and every machine still runs. Checked that it fails on its assertion without the LED and bed changes
  (`expected 25.48 to be less than 25`).
- **Seen live:** no detector (the game log does not time frames).
