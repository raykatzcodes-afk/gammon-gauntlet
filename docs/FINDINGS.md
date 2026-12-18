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

The detectors have their own tests (`src/telemetry/runLog.test.ts`, `gameLog.test.ts`, `server/runLog.test.ts`,
`tools/swarmCore.test.ts`, `tools/trendCore.test.ts`).

| ID | Area | Finding | Status | Test |
|---|---|---|---|---|
| F-001 | Game telemetry | Browser runs are lost before they reach the MES (124 of 661 recorded) | Open | `src/telemetry/client.test.ts` |
| F-002 | MES | Runs left open by a stopped line or closed window stay RUNNING forever | Open | `server/mes/store.test.ts` |
| F-003 | Game balance | The upgrade shop (45 levels) is maxed within 6-10 runs | Fixed (on `feature/complex-line`, not yet committed) | `src/factory/sim.test.ts` |
| F-004 | Soak harness | Run overran its 120 min limit by 67 min; 84 min with no harness output | Open | `tools/swarmCore.test.ts` |
| F-005 | Soak harness | Seven windows failing together were all relaunched at once and none came back | Open | `tools/swarmCore.test.ts` |
| F-006 | Soak harness | Page actions and screenshots time out under 12-window load | Open | `tools/swarmCore.test.ts` |
| F-007 | Soak harness | Desktop capture stopped after 10 minutes, without a word in the log | Open | `tools/swarmCore.test.ts` |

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
