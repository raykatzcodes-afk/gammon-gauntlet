# Gammon Gauntlet

A roguelike backgammon game, wired up like a small factory.

**The game:** climb nine floors of AI opponents with 10 HP. Every opponent has its own style (rookie, runner,
blitzer, primer), and floors 3, 6 and 9 are bosses that bend the rules: five-move doubles, a head-start prime,
and a house that rolls twice and keeps the better roll. A win pays chips and a pick of three relics (Loaded Die,
Double Vision, Running Start, Ambush, Second Wind...). A loss costs 2 HP per point and you replay the floor. The
chip shop opens after floors 2, 5 and 8.

**The factory:** every run is tracked by a small MES (manufacturing execution system) as if it were a lot going
through a fab:

| Game | Fab / MES |
|---|---|
| a run | a **lot** |
| a floor | a **process step** |
| winning a floor | the step **passes** |
| losing a floor | the step **fails**, the lot goes to **rework** (replay) |
| 0 HP | the lot is **scrapped** |
| headless bot players | **equipment** reporting over **SECS/GEM** (HSMS, SEMI E37 / E5 / E30) |
| "Fab dashboard" tab | yield by step, loss Pareto, SPC control chart, equipment state and alarms |

```
 browser (React)  ──HTTP──►  ┌──────────── MES server (Node/TS) ────────────┐
                             │  /api/events  /api/dashboard  /api/tools/... │
 tool ×N (autoplayer) ─HSMS─►│  HSMS host: S1F13, S6F11, S5F1, S2F41        │──► MariaDB (or memory)
     ◄──── S2F41 START/STOP ─┤  stores lots, steps, relics, equipment, alarms│     v_* views for BI
                             └──────────────────────────────────────────────┘
```

## Run it

Needs Node 24 (it runs the TypeScript server directly).

```bash
npm install
npm run server          # MES: HTTP on 8080, HSMS on 5000, data in memory
npm run dev             # the game at http://localhost:5173 (proxies /api to the server)
npm run tool            # a headless tool that plays 5 runs and reports over HSMS
DEVICE_ID=2 npm run tool   # a second tool
curl -X POST "localhost:8080/api/tools/TOOL-02/START?runs=3"   # host command (S2F41) to a tool
```

The dashboard is the **Fab dashboard** tab, or `/#fab`.

With Docker, the whole fab (MariaDB + MES + two tools):

```bash
docker compose up --build
docker compose up --scale tool=5      # more equipment
```

Then open http://localhost:8080/#fab.

## Tests

```bash
npm test                # engine rules, AI, run logic, SECS-II/HSMS codec, GEM reports, MES stores
npm run typecheck
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/scratch npm test   # also runs the MariaDB store tests (wipes its tables)
```

CI (`.github/workflows/ci.yml`) runs the type check and every test, including the MariaDB store against a real
MariaDB 11 service container, then builds the Docker image and smoke-tests the Compose stack: tools must reach
the MES over HSMS and show up in the dashboard.

## Where things are

| Path | What |
|---|---|
| `src/engine/` | Backgammon rules (from SheshBet, unchanged) + `ai.ts`, a heuristic opponent with personalities |
| `src/rogue/` | The roguelike: `content.ts` (relics, floors), `match.ts`, `run.ts`, `sim.ts` (headless full runs), seeded RNG |
| `src/ui/` | `RunView` (the game), `DashboardView` (SVG charts), the board from SheshBet |
| `src/telemetry/` | Run events (the contract) and the browser's background reporter |
| `server/secs/` | `secs2.ts` SECS-II item codec, `hsms.ts` HSMS framing + connection, `gem.ts` GEM messages and reports |
| `server/host.ts` | The HSMS host: establish comms, event reports, alarms, remote commands |
| `server/mes/` | The MES store interface, in-memory and MariaDB implementations, Pareto and I-chart maths |
| `server/db/migrations/` | Schema and reporting views, applied at start-up |
| `tools/autoplayer.ts` | A headless tool (equipment) |

## SECS/GEM details

- **HSMS** (SEMI E37): 4-byte length, 10-byte header (session id, W-bit + stream, function, PType, SType,
  system bytes), SECS-II body. Select, linktest and separate are handled; T3 reply timeout is 10 s.
- **SECS-II** (SEMI E5): L, A, B, BOOLEAN, I1/I2/I4/I8, U1/U2/U4/U8, F4/F8, with 1-3 length bytes. Tests check
  the exact bytes against the standard's format codes.
- **GEM** (SEMI E30) messages used: S1F1/F2, S1F13/F14, S2F41/F42, S5F1/F2, S6F11/F12, S9F3/F5/F7. Report
  layouts are fixed in `gem.ts` (as if already defined with S2F33/S2F35). CEIDs 1001-1004, RPTIDs 101-104,
  ALID 1 = HP critical. CLOCK uses the 16-character `YYYYMMDDhhmmsscc` form.
- Tools dial in to the host here (the host is passive). In a real fab the host usually connects out to each
  tool; HSMS allows either, and this way the tools scale with `--scale`.

## Reporting / BI

`002_reporting_views.sql` creates `v_step_yield`, `v_loss_pareto`, `v_first_pass_yield`, `v_relic_clear_rate`
and `v_daily_output`. Point Power BI (MySQL/MariaDB connector) or any BI tool at the database and import them.
The in-app dashboard reads the same numbers through `/api/dashboard`.
