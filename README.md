# Gammon Gauntlet

A manufacturing shop-floor simulation for a small factory that makes **backgammon sets**, with a roguelike
upgrade loop and high scores on top. You do not play much: press **Go** and watch the line run.

## The game

The factory builds one of five products a run, each harder to make and worth more:

| Product | Tier | What it adds | Margin / return cost |
|---|---|---|---|
| 🎲 Classic hardwood set | 0 | Walnut board, inlay, checkers, dice, cube, cups | $25 / $40 |
| 💡 Smart LED set | 1 | PCBA under the board: LEDs light legal moves, Bluetooth app | $60 / $100 |
| 📡 Tracked travel set | 2 | GNSS + LTE-M tracker, battery pack, eSIM, geofence and tamper alerts | $120 / $220 |
| 🛡️ Mil-spec sealed set | 3 | Machined, hard-anodised IP67 case, gasket, potted electronics, secure element | $240 / $480 |
| 🧲 Autonomous magnetic set | 4 | Magnetic checkers on an XY gantry, Hall sensors, dice camera, AI opponent | $450 / $900 |

- The line is a catalogue of **91 stations** in process order (`src/factory/content.ts`), in eleven areas:
  board shop, SMT/PCBA, smart board, tracker, rugged case, mechatronics, assembly, sealing, environmental lab,
  final test, pack & ship. A run's **route** is every station of its product's tier or lower that comes with
  the product or has been bought: 7 stations for a bare classic set, up to 91 for a fully equipped autonomous one.
- **Process** stations can give a set a defect of a **class** (SOLDER, RF, SEAL, MAGNET, AI...). **Test** stations
  catch only the classes they test for, and can false-fail a good set: pressure chamber, gasket compression,
  IP67, helium leak, RF test (frequency error, noise floor, TX power), Bluetooth, distance & relay, GNSS simulator,
  OTA chamber, SPI, AOI, X-ray, ICT, burn-in, salt fog, vibration, shock, HALT, magnet pull force, gantry
  repeatability, AI move test and more. Each shows its **readings** on the floor (`src/factory/measure.ts`).
  **Aid** stations (nitrogen reflow, ESD floor, robot dispenser...) cut other stations' defects.
- A defect no test catches goes to a customer and comes back as a return. Rework is easy when a test sits right
  after the step that made the fault, rarely works on an electronics fault after potting, and a false-failed set
  usually passes its retest. The between-runs **coverage panel** shows how much of each class the line catches
  and which test would fix a gap.
- Sets move in **lots** of 10. A set is **good**, **reworked**, **scrapped** or an **escape**. Defect rates climb
  every lot; when **scrap + escapes** reach **20% of the last 3 lots**, the factory goes on **quality hold**.
- Every 3 lots you pick **1 of 3 kaizen cards** (23 cards; the electronics, rugged and AI ones only for those products).
- Between runs the bank buys **upgrade levels** (12 upgrades, 5 levels, each level twice the last), **stations**
  (priced by tier) and **products** (one tier at a time). Score = sets shipped in one run.

## The plant systems around it

```
 browser (React)  ──HTTP──►  ┌──────────── MES server (Node/TS) ────────────┐
                             │  /api/events  /api/dashboard  /api/tools/... │
 line ×N (headless) ─HSMS──► │  HSMS host: S1F13, S6F11, S5F1, S2F41        │──► MariaDB (or memory)
     ◄──── S2F41 START/STOP ─┤  stores runs, lots, defects, kaizens,        │     v_* views for BI
                             │  equipment, alarms                           │
                             └──────────────────────────────────────────────┘
```

- **MES** (`server/mes/`): records each run, each lot's outcome counts and defect codes, kaizen picks,
  equipment state and alarms. Both the browser and the headless lines report to it.
- **Headless production lines** (`tools/line.ts`) are the factory's equipment. Between runs each one buys
  tests for the defect classes it barely catches, then the next product, then the cheapest upgrade
  (`progress.ts` `nextPurchase`), so lines climb the product ladder on their own. They run the same simulation
  and report over **SECS/GEM**: establish communications (S1F13), event reports (S6F11) for run started,
  lot completed, kaizen picked and run ended, alarms (S5F1) for the quality warning and the quality hold.
  The MES can send them remote commands (S2F41 START / STOP).
- **MES dashboard** tab: line yield, first-pass yield, rolled throughput yield, escape rate, yield by
  station, defect Pareto, an I-MR control chart of lot failure rate, kaizen effect, high scores,
  equipment with alarms, recent runs.

## Run it

Needs Node 24 (it runs the TypeScript server directly).

```bash
npm install
npm run server          # MES: HTTP on 8080, HSMS on 5000, data in memory
npm run dev             # the game at http://localhost:5173 (proxies /api to the server)
npm run line            # a headless production line: 5 runs, reported over HSMS
DEVICE_ID=2 npm run line                                      # a second line
curl -X POST "localhost:8080/api/tools/LINE-02/START?runs=3"  # host command (S2F41) to a line
```

The dashboard is the **MES dashboard** tab, or `/#mes`.

With Docker, the whole factory (MariaDB + MES + two lines):

```bash
docker compose up --build
docker compose up --scale line=5      # more lines
```

Then open http://localhost:8080 (game) or http://localhost:8080/#mes.

## Tests

```bash
npm test                # factory rules, upgrade shop, SECS-II/HSMS codec, GEM reports, MES stores
npm run typecheck
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/scratch npm test   # also runs the MariaDB store tests (wipes its tables)
```

CI (`.github/workflows/ci.yml`) runs the type check and every test, including the MariaDB store against a real
MariaDB 11 service container, then builds the Docker image and smoke-tests the Compose stack: lines must reach
the MES over HSMS and their lots must show up in the dashboard.

## Where things are

| Path | What |
|---|---|
| `src/factory/content.ts` | Products, defect classes, the 91-station catalogue, upgrades, kaizen cards, the base numbers |
| `src/factory/measure.ts` | The readings test stations show (seeded from the serial, never touches the run's RNG) |
| `src/factory/sim.ts` | The factory rules: one set through the line, a lot, the shutdown rule, `FactoryRun` |
| `src/factory/progress.ts` | Buying levels, stations and products; test coverage report; the headless lines' buying strategy |
| `src/ui/` | `FactoryView` (the game), `DashboardView` (SVG charts), `save.ts` (bank, levels, high scores) |
| `src/telemetry/` | Run events (the MES contract) and the browser's background reporter |
| `server/secs/` | `secs2.ts` SECS-II item codec, `hsms.ts` HSMS framing + connection, `gem.ts` GEM messages and reports |
| `server/host.ts` | The HSMS host: establish comms, event reports, alarms, remote commands |
| `server/mes/` | The MES store interface, in-memory and MariaDB implementations, Pareto, RTY and I-chart maths |
| `server/db/migrations/` | Schema and reporting views, applied at start-up |
| `tools/line.ts` | A headless production line (equipment) |

## SECS/GEM details

- **HSMS** (SEMI E37): 4-byte length, 10-byte header (session id, W-bit + stream, function, PType, SType,
  system bytes), SECS-II body. Select, linktest and separate are handled; T3 reply timeout is 10 s.
- **SECS-II** (SEMI E5): L, A, B, BOOLEAN, I1/I2/I4/I8, U1/U2/U4/U8, F4/F8, with 1-3 length bytes. Tests check
  the exact bytes against the standard's format codes.
- **GEM** (SEMI E30) messages used: S1F1/F2, S1F13/F14, S2F41/F42, S5F1/F2, S6F11/F12, S9F3/F5/F7. Report
  layouts are fixed in `gem.ts` (as if already defined with S2F33/S2F35). CEIDs 1001-1004 (run started, lot
  completed, kaizen picked, run ended), RPTIDs 101-104, ALID 1 = quality warning, ALID 2 = quality hold.
  CLOCK uses the 16-character `YYYYMMDDhhmmsscc` form.
- Lines dial in to the host here (the host is passive). In a real fab the host usually connects out to each
  tool; HSMS allows either, and this way the lines scale with `--scale`.

## Reporting / BI

`003_products_routes.sql` adds `runs.product` and `run_stations` (each run's route), so `v_station_yield`
judges each station on the sets that went through it, and adds `v_product_output`.
`002_reporting_views.sql` creates `v_station_yield`, `v_defect_pareto`, `v_line_yield`, `v_lot_failure`,
`v_kaizen_effect`, `v_high_scores` and `v_daily_output`. Point Power BI (MySQL/MariaDB connector) or any BI
tool at the database and import them. The in-app dashboard reads the same numbers through `/api/dashboard`.

## License

MIT. See [LICENSE](LICENSE).
