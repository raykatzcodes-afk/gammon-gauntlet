# Agent guide: testing and working on Gammon Gauntlet

For a coding agent (Cline, or any other) picking this project up cold. It is the context that two earlier
one-shot attempts were missing. Read it before you run, test or change anything. Written 2026-12-19, brought up
to date 2026-12-20 (the tutorial, rival stations, upgrade paths, parts and bosses).

## 1. What this is, in 30 seconds

A factory game (React + three.js) whose runs report to an MES (Node + MariaDB) the way fab equipment reports to
a factory host. Three ways the same game runs:

| Build | How | `/api` goes to | Use it for |
|---|---|---|---|
| **Dev** | `npm run dev` → http://localhost:5173 | Vite proxies `/api` to **http://localhost:8080** | Changing UI code |
| **Demo** | `npm run demo` (dev) or the live site https://raykatzcodes-afk.github.io/gammon-gauntlet/ | An MES **inside the page** (`src/demo/`), no server | What recruiters see |
| **Docker stack** | `docker compose up --build` → http://localhost:8080 | nginx → backend container → MariaDB cluster | Anything about data, the database or SECS/GEM |

`npm run server` starts the MES alone on port 8080 (data in memory, no Docker). The headless production lines
(`tools/line.ts`) report to it over HSMS on port 5000.

## 2. The traps that broke earlier attempts

1. **The dev server talks to whatever is on port 8080.** `vite.config.ts` forwards `/api` to `localhost:8080`.
   If the Docker stack is running there and was built from older code, the new front end posts events the old
   backend does not know, and gets **400 Bad Request** on `/api/events` (55 of them in one earlier attempt). Before
   testing with the dev server, either stop the stack (`docker compose stop`) and run `npm run server`, or rebuild
   the stack (`docker compose build frontend backend && docker compose up -d --no-deps frontend backend line`).
   Check with `docker image inspect gammon-gauntlet:local --format '{{.Created}}'` against `git log -1`.
2. **A request counted as "failed" is not always a failure.** Until fix F-029 the game never read the MES's
   answers, so every post showed as `net::ERR_ABORTED` when the test left the page, though the MES had answered
   200. If you count `requestfailed` events, ignore ones at the moment you navigate away, and look at
   `response.status()` instead.
3. **`AudioContext encountered an error` in headless Chromium is harmless** (no audio device). Mute it or ignore
   that console error; it is not a game bug.
4. **Runs take a long time at full skill.** A well-equipped plant can last 40+ weeks. A test that waits for "the
   run to end" must have a long timeout or press **Stop run**. One earlier attempt timed out waiting on run 7.
5. **The floor terminal sits at the bottom of the window.** It now starts shut, but if open (localStorage
   `gammon-gauntlet-terminal` = `open`) it covers the lower part of the workbench, and clicks or drags there land on
   the terminal. Scroll the target into view first: `document.scrollingElement.scrollTop += 300`.
6. **Drag and drop needs slow mouse moves.** HTML5 drag and drop in Playwright fails with a fast
   `mouse.move(..., { steps })`. What works: `mouse.down()`, then about 10 moves with a 100-150 ms wait between
   them, then `mouse.up()`. Simpler: **double-click** a parts-bin card to install it (same effect, no drag).
7. **An upgrade card can block the run.** Every 2 weeks a card must be picked before the next week starts, unless
   **Auto-continue weeks** is ticked (it then takes the left card). Tick it in bots.
8. **The tutorial covers a fresh browser.** A browser with no save (no finished run) opens on the tutorial's
   welcome card, over a backdrop that takes every click: Go cannot be pressed until the card is answered (F-049).
   `tools/playtest.ts` marks it done for you (`TOUR=1` keeps it). In your own scripts, write
   `localStorage['gammon-gauntlet-tutorial'] = '{"at":0,"over":true}'` before the page loads, or click
   **Skip tutorial** (`.tour-card` button) first. Later cards have no backdrop, but they can still sit over a button.
   Also in the shop: an enabled button ending in → (a 🔧 machine chip) is a link to the line builder, not a
   purchase. Press one and the shop is gone (F-050); `pickPurchase` in `tools/playtestCore.ts` skips them.
9. **Windows.** Shells are PowerShell and Git Bash. Node 24 runs `.ts` files directly (`node tools/line.ts`), so
   there is no build step for scripts. In Git Bash, `/tmp` is not `C:\tmp`; use paths inside the repo or the
   scratch folder you are given.

## 3. Commands

```bash
npm install                 # once
npm test                    # vitest: ~430 tests, about 20 s. Must stay green.
npm run typecheck           # tsc -b
npm run lint                # eslint, zero warnings allowed in CI
npm run build && node ci/check-bundle.ts     # production build + size budgets (gzip: JS 176 kB on first load, 260 kB later; CSS 15 kB on first load, 3 kB later)
node ci/check-unit-areas.ts                  # every test group must be listed in .gitlab-ci.yml (see 6)
TEST_DATABASE_URL=mysql://root:pw@127.0.0.1:3399/scratch npm test   # also the MariaDB tests (wipes that database)
```

A throwaway MariaDB for those: `docker run -d --rm --name gg-testdb -e MARIADB_ROOT_PASSWORD=pw -e
MARIADB_DATABASE=scratch -p 127.0.0.1:3399:3306 mariadb:11.4`, wait about 20 s, `docker stop gg-testdb` after.

## 4. Driving the game in a browser (Playwright is installed)

`tools/playtest.ts` is a ready bot: `URL=http://localhost:5173 RUNS=3 MAX_MIN=8 node tools/playtest.ts`. It
writes `captures/playtest-<time>/` (screenshots, `errors.jsonl`, `summary.json` with each run's grade, `runlog.txt`).
`STRATEGY=review` buys the end-of-run advice list instead of the cheapest shop item; `PLAYER=<name>` plays under a
leaderboard name; `SEED_BANK=<n>` starts with money (not with `PLAYER`); `TOUR=1` takes the tutorial (trap 8). It ignores `ERR_ABORTED` only while it
navigates away at the end (trap 2). Read section 2 before trusting its error count.

Stable selectors (checked 2026-12-20):

| What | Selector |
|---|---|
| Start a run (Go / Start next run) | `.start-row button.primary` |
| Leaderboard name field | `.player-name input` |
| Speed buttons (1×, 2×, 4×, 8×) | `.speeds button` (last = fastest) |
| Auto-continue weeks | `.controls .toggle input` |
| Stop run | `button` with text `Stop run` |
| Start next week (auto-continue off) | `button.s3-next` |
| Upgrade cards after a week | `.week-upgrade .kaizen-card` |
| Workbench tabs | `[role=tab]`, by text, in this order: `Build the line` (lit yellow), `Live stations & tester` (what a run opens on), `Shop`, `Product & build spec` (the products, then the build spec under them), `Weekly report` (its tab gets the class `blink` while an upgrade card waits; no tab is ever switched for the player); between runs also `Run review`, `Leaderboard & coverage`. The run's header `.stat-btn` ("Building ▾") opens Products; Build spec's `.bom-head` opens the bill of materials. `.s3-weeks .weeks-n` is the weeks survived, at the top of the 3D stage, `.surv .surv-n` on the end screen (it counts up for about a second: wait before reading it). The report card's `.review .grade` is in the page at once with the rating and score (`A 71/100`; above S the stamp's own `S+`, `S++`, `GOD`), though the stamp is only seen after 2 to 4 seconds of suspense (`.stamp-slot.down`). The terminal's `.t-input` takes typed text and only ever answers with a joke (it is not a command line). A `.shortcut` button (`data-go="station:CMM"`, `product:smart`...) is a locked buy button that navigates instead of buying: what it points at carries `data-at` with the same value (rules in `src/factory/shortcut.ts`) |
| Tutorial | `.tour-card` (buttons `Skip tutorial`, `Skip this step`, `Next`, `Finish`), `.tour-btn` in the header restarts it; the cards find their targets by `[data-tour="..."]` (`go`, `stop`, `tab-line`, `dock-shop`, `drawer-parts`, `mes-tab`...) |
| Line builder: slots on the line | `.belt [data-slot="<STATION_ID>"]` (`.tile.installed`, `.tile.socket`) |
| Parts bin drawers and filters | `[data-tour="drawer-parts"]` opens Parts; `.bin-filter button` (All, Steps, Tests, Aids, Can place; categories in Parts) |
| Parts bin cards | stations `.bin-card` (text of the station name, e.g. `Checkweigher`), parts `.partcard` |
| A station's card (after clicking its slot) | `.floor-inspect`: rivals `.ss-rivals li`, upgrade levels `.ss-tree li` with two `.ss-path` each, parts `.ss-parts li` (`button.mini` = Buy & fit) |
| A part's missing layer | `.need-link` ("Get ... →") in the part's card |
| MES dashboard | top tab `MES dashboard`, or open `/#mes` |
| Dashboard pages | `.dash-tabs button` (Overview, Money, Quality, ...) |
| Global counter (header) | `.global-count` |

Set up state without clicking through the shop: before the page loads, write the save.

```js
await page.addInitScript(() => localStorage.setItem('gammon-gauntlet-save', JSON.stringify({ bank: 50000, autoWeek: true })));
```

localStorage keys: `gammon-gauntlet-save` (bank, plant, high scores), `-player` (leaderboard name), `-tutorial`
(`{at, over}`: the tour's step and whether it is done), `-theme`, `-sound`, `-terminal`, `-demo-mes` (the demo's own
record), `gg.gamelog` (the browser's running log).

Ask the MES directly instead of reading the screen when you can: `GET /api/health`, `/api/dashboard`,
`/api/analytics`, `/api/leaderboard`. `POST /api/events` takes a JSON array of up to 50 events (see
`src/telemetry/events.ts` and `detail.ts` for every field). With `npm run server` these are on port 8080.

### On a phone

Screens up to 700 px wide, and phones held sideways, get the phone layout (`PHONE_QUERY` in `src/ui/stageSize.ts`;
the same query opens the phone block at the end of `src/styles.css`): one column, the 3D line in even rows of about
65 px a station, the stage as tall as the line, the terminal hidden. Watch for class names shared between parts of
the game (`tile`, `slot`, `stat`): three findings (F-028, F-032, F-033) came from one part's rule styling another. On a touch
screen nothing is draggable: tap a parts-bin card, then **Install** in the inspector (`.floor-inspect button`). Test
it with Playwright's `devices['iPhone 13']` and `locator.tap()`.

## 5. Where things are

| Path | What |
|---|---|
| `src/factory/` | The game's rules, no UI: `sim.ts` (a run, a week, the shutdown), `content.ts` (every station, material, card, robot, boss...), `progress.ts` (the shop), `rivals.ts` (rival stations, upgrade paths), `modules.ts` (the 189 parts, traits, combos, power) |
| `src/ui/FactoryView.tsx` | The game screen (large file). `FloorPlan.tsx` the line builder, `StationShop.tsx` a station's rivals, upgrades and parts, `Parts.tsx` the parts drawer and a part's card, `Stage3D.tsx` the 3D line with its staff and robots |
| `src/ui/tutorial.ts`, `Tutorial.tsx` | The tutorial: its 20 steps (what each points at and waits for) and the cards over the page |
| `src/ui/DashboardView.tsx`, `Analytics.tsx`, `analyticsData.ts` | The MES dashboard and its ten analytics pages |
| `src/ui/leaderboard.tsx` | Global counter, name field, leaderboard table |
| `src/telemetry/` | What a run reports to the MES (`events.ts`, `detail.ts`) and the browser's reporter (`client.ts`) |
| `src/demo/` | The demo build: the MES in the page, three simulated lines |
| `server/` | The MES: `api.ts` (HTTP), `host.ts` + `secs/` (SECS/GEM over HSMS), `mes/` (stores), `db/migrations/` |
| `tools/` | `line.ts` (a headless line), `playtest.ts`, `swarm.ts` (soak test), `stack.ts` (a Docker stack per run) |
| `docs/` | `FINDINGS.md` (every bug found, with its test), `TODO.md`, `DATABASE.md`, `CI.md` |

## 6. Rules of this repository (CLAUDE.md has the full text)

- **Every failure gets a finding and a unit test.** Found a bug? Add it to `docs/FINDINGS.md` with the next id
  (the last one is **F-051**), and a test named `it('F-052: ...')` that reproduces it. While unfixed it is
  `it.fails(...)`. Before committing, check the test fails **on its assertion**, not on a crash or typo.
- **A new test file or `describe` block** must be listed in the unit matrix of `.gitlab-ci.yml` (an area with
  `FILTER='.'` owns its whole file). `node ci/check-unit-areas.ts` says what is missing.
- **Migrations are never edited once on `main`.** Add `server/db/migrations/012_....sql`. Avoid reserved words as
  column names or aliases (`load`, `escaped`, ...): `server/db/schema.test.ts` checks.
- **No file may end in a blank line or have trailing spaces** (CI's git hygiene step; `ci/checks.test.ts` F-023).
- **Gameplay changes must keep the golden replays** (`src/factory/replay.test.ts`) or regenerate them on purpose.
- Work on a branch from `main`, open a PR into `main`, never force-push. Commit messages are one plain sentence
  about the behaviour change (see `git log`).
- New game data goes to the MES too: an event in `src/telemetry/`, a table and query in the server, a figure on
  the dashboard.

## 7. Open findings (tests marked `it.fails`, expected to fail for now)

F-001 browser runs lost before they reach the MES (2 tests), F-002 runs left RUNNING when a line goes offline,
F-004 to F-007 in the soak harness. Do not "fix" these tests by deleting them.

## 8. A good first session

1. `git pull`, `npm install`, `npm test` (green), `npm run typecheck`, `npm run lint`.
2. `docker compose stop` if the stack is running, then `npm run server` in one terminal and `npm run dev` in another.
3. `URL=http://localhost:5173 RUNS=2 MAX_MIN=5 node tools/playtest.ts`, then read `captures/.../summary.json`
   and `errors.jsonl` with section 2 in mind.
4. Open http://localhost:5173/#mes and the Leaderboard tab to see what the runs recorded.
