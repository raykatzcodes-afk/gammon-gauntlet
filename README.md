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

- The line is a catalogue of **104 stations** in process order (`src/factory/content.ts`), in eleven areas:
  board shop, SMT/PCBA, smart board, tracker, rugged case, mechatronics, assembly, sealing, environmental lab,
  final test, pack & ship. A run's **route** is every station of its product's tier or lower that comes with
  the product or has been bought, and that suits the board's material: 15 stations for a bare walnut classic set
  (stock, kiln, glue-up, CNC, carving, sanding, point painting, finishing, checkers, dice, hardware, felt, assembly,
  test, pack), up to about 100 for a fully equipped autonomous one.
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
- Time goes **week by week** (one lot = one week, about 10 sets to start with). A set is **good**, **reworked**,
  **scrapped** or an **escape**. Defect rates climb every week; when **scrap + escapes** reach **20% of the last 3
  weeks**, the factory goes on **quality hold**. After each week the line stops on a **weekly report**: output,
  money (sales, parts & materials, wages, returns), what went wrong and where, and what is coming.
- **Events** start in about 4 weeks in 10 and last 1-4 weeks: part shortage, company holiday, tariff on a material
  or a part, supplier down (switch material), breakdown, flu; bulk deal, rush order, visiting master, audit passed.
- Every set has a **build spec**, changeable any week: the **board material** (walnut, bamboo, mahogany, polymer,
  aluminium, carbon fibre, malachite & onyx; each makes its blank its own way) and one option for each of **points,
  finish, checkers, dice, hardware and lining** (28 options). Each choice has a part cost, a price, an effect on
  sets a week and on defects, and the **tools** it needs. The parts used at every station add up to the **cost of
  a set**, paid for every set started.
- Every step has a **machine with three tiers** (24 ladders, 72 machines: kilns, presses, mills, printers, dice
  mills, kitting, SMT lines...). A higher Mk makes more sets, fewer defects, needs fewer people and unlocks
  materials and options. The line needs **staff** (wages every week; short-handed lines make fewer sets and more
  defects; extra hands help less and less).
- Every 2 weeks you pick **1 of 3 upgrade cards** (the code and the MES call them kaizens; 23 cards).
- The **shop is open during the run** (weekly profit goes to the bank as it is made): machines, improvement levels
  (13 improvements, 5 levels), test and aid stations, materials, part options and staff; what you buy is on the line
  from the next week. Between runs you can also tool up for the next **product** and build **giga projects** (own
  sawmill, hardware foundry, polymer plant, second shift, clean room, lights-out factory...). A few shop items are
  on sale after each run. Score = sets shipped in one run.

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

## Install

What a machine needs before anything here runs:

| Requirement | Version | Needed for |
|---|---|---|
| **Node.js** | 24 or newer (`.nvmrc` says 24) | Everything. Node runs the TypeScript server and tools directly, so there is no build step for them. Node 22 is not supported. |
| **npm** | the one that ships with Node 24 | Installing the packages below |
| **Git** | any recent | Getting the code; the commit hook |
| A browser with **WebGL** | Chrome, Edge, Firefox or Safari, current | The 3D line and the rendered set. Without WebGL the game still plays: it falls back to the flat station grid and a flat picture of the set. |
| **Docker** with Compose | optional | `docker compose up`: front end, backend, a MariaDB cluster (1 primary + 3 backups with failover and backups), an analytics node and two lines, each in its own container ([docs/DATABASE.md](docs/DATABASE.md)) |
| **MariaDB** 10.6+ or **MySQL** 8.0/8.4 | optional | Keeping MES data between restarts (`DATABASE_URL`). Without it the MES keeps data in memory. Migrations 004 and 005 have so far been run only on MariaDB 11 (see `docs/TODO.md`). |

First-time setup, on Windows, macOS or Linux:

```bash
git clone https://github.com/raykatzcodes-afk/gammon-gauntlet.git
cd gammon-gauntlet
npm install                             # the packages in the tables below
git config core.hooksPath .githooks     # once per clone: refuses commits that would track private files
npx playwright install chromium         # only for `npm run swarm` (the browser soak test)
npm test                                # should pass, with a few "expected fail" (open findings)
```

Then see **Run it** below. Check a setup with `node --version` (v24 or newer) and `npm run typecheck`.

Packages the game and the MES run on (`dependencies` in `package.json`):

| Package | Version | What it is for |
|---|---|---|
| `react` | ^19.2.8 | The game and the dashboard |
| `react-dom` | ^19.2.8 | Renders them in the browser |
| `three` | ^0.187.0 | The 3D line and the rendered set (loaded when a run starts) |
| `mysql2` | ^3.15.0 | The MES store on MariaDB or MySQL (only used when `DATABASE_URL` is set) |

Packages for building, testing and checking (`devDependencies`):

| Package | Version | What it is for |
|---|---|---|
| `typescript` | ~6.0.2 | Type checking (`npm run typecheck`); Node runs the `.ts` files itself |
| `vite` | ^8.3.0 | Dev server and production build |
| `@vitejs/plugin-react` | ^6.1.1 | React support for Vite |
| `vitest` | ^5.0.3 | Tests (`npm test`) |
| `@vitest/coverage-v8` | ^5.1.2 | Coverage in CI |
| `eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals` | ^9.39.5 | Lint (`npm run lint`) |
| `playwright` | ^1.66.0 | The swarm soak test and screenshots; needs a browser download (below) |
| `@types/node, @types/react, @types/react-dom, @types/three` |  | Types only |

Ports used by default: 5173 (the game in dev), 8080 (MES HTTP and the built game), 5000 (HSMS, the lines). Change the
MES ones with `PORT` and `HSMS_PORT`. Everything is on the public npm registry; nothing needs an account or a key.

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

With Docker, the whole factory, each service in its own container: the front end (nginx), the backend (the MES),
the database cluster (`db-1` .. `db-4`: 1 primary + 3 backups, a failover controller, periodic backups), an
analytics node and two lines:

```bash
docker compose up --build             # the first build takes a few minutes
docker compose up --scale line=5      # more lines
npm run stack -- up soak-1            # a stack of its own for a run: own ports, volumes and shared folder
npm run stack -- down soak-1
```

Then open http://localhost:8080 (game) or http://localhost:8080/#mes. The API is also on 8081, the database nodes
on 3311-3314 and the analytics node on 3315 (this PC only). Logs and database backups land in `shared/<stack>/`.
What each container does, how failover works and how to try it: [docs/DATABASE.md](docs/DATABASE.md).

## Tests

```bash
npm test                # factory rules, upgrade shop, SECS-II/HSMS codec, GEM reports, API, MES stores, seed soak
npm run typecheck
npm run lint
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/scratch npm test   # also runs the MariaDB store tests (wipes its tables)
TEST_MIGRATE_DATABASE_URL=mysql://user:pass@localhost:3306/scratch2 npx vitest run server/db   # migrations (drops everything)
TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts   # needs Docker: kills the primary database of a stack of its own
```

`npm test` also runs the failover rules, the controller and the MES's database router against a cluster of nodes
in memory that the tests kill and restart (`server/db/cluster/failover.test.ts`).

CI (`.github/workflows/ci.yml`) runs the type check and every test, including the MariaDB store against a real
MariaDB 11 service container, then builds the Docker image, smoke-tests the Compose stack (lines must reach
the MES over HSMS and their lots must show up in the dashboard) and runs the failover drill (the primary database
is killed while runs keep coming; a backup must take over and no run may be lost). `.gitlab-ci.yml` is a larger GitLab pipeline
that runs on every merge to `main` (MariaDB 10.6-11.8 and MySQL 8.0/8.4, Node 22/24/26, seed soak, Docker smoke tests, security scans); see
[docs/CI.md](docs/CI.md).

Before your first commit in a clone, turn on the private-file check: `git config core.hooksPath .githooks`.
It refuses a commit that would track a `.env` file, a key, or anything `.gitignore` names (paths only, never contents).

## Database

In Docker the MES runs on a cluster: one primary and three backups that copy from it, a controller that promotes a
backup when the primary is lost, periodic backups to the shared folder, and four storage engines (InnoDB for the
books, MyRocks for the event log, ColumnStore and Spider for the reporting copy). Every finished run gets one row
in `run_results`. All of it is in [docs/DATABASE.md](docs/DATABASE.md). `DATABASE_NODES=db-1,db-2,db-3,db-4` tells
the MES the cluster's nodes; without it the MES uses the one server in `DATABASE_URL`:

`DATABASE_URL=mysql://user:pass@host:3306/db` selects MariaDB (10.6 or newer) or MySQL 8.0/8.4; the schema is
migrated at start-up. MySQL 8 logs users in with `caching_sha2_password`, which over a plain connection needs
the server's RSA key, so connect over TLS (the official MySQL image has a certificate):
`mysql://user:pass@host:3306/db?ssl={"rejectUnauthorized":false}` (URL-encode the braces and quotes if your
tool needs it), or give the user `mysql_native_password` on MySQL 8.0.

## Where things are

| Path | What |
|---|---|
| `src/factory/content.ts` | Products, defect classes, the station catalogue, materials, part options, machines, staff, events, giga projects, upgrades, kaizen cards, the base numbers |
| `src/factory/measure.ts` | The readings test stations show (seeded from the serial, never touches the run's RNG) |
| `src/factory/sim.ts` | The factory rules: one set through the line, a lot, the shutdown rule, `FactoryRun` |
| `src/factory/progress.ts` | Buying levels, stations and products; test coverage report; the headless lines' buying strategy |
| `src/ui/` | `FactoryView` (the game), `DashboardView` (SVG charts), `save.ts` (bank, levels, high scores) |
| `src/telemetry/` | Run events (the MES contract) and the browser's background reporter |
| `server/secs/` | `secs2.ts` SECS-II item codec, `hsms.ts` HSMS framing + connection, `gem.ts` GEM messages and reports |
| `server/host.ts` | The HSMS host: establish comms, event reports, alarms, remote commands |
| `server/mes/` | The MES store interface, in-memory and MariaDB implementations, Pareto, RTY and I-chart maths |
| `server/db/migrations/` | Schema and reporting views, applied at start-up |
| `server/db/cluster/` | The database cluster: failover rules (`topology.ts`), the controller, the MES's router, their log |
| `server/db/engines.ts`, `server/db/analytics/` | Which table lives in which storage engine; the loader that fills the ColumnStore copy over a Spider link |
| `docker/db/`, `docker/frontend/` | The database images (cluster node, analytics node), the backup script, the front end's nginx settings |
| `docker-compose.yml`, `tools/stack.ts` | Every service in its own container; a stack for each run (`npm run stack`) |
| `tools/line.ts` | A headless production line (equipment) |

## SECS/GEM details

- **HSMS** (SEMI E37): 4-byte length, 10-byte header (session id, W-bit + stream, function, PType, SType,
  system bytes), SECS-II body. Select, linktest and separate are handled; T3 reply timeout is 10 s.
- **SECS-II** (SEMI E5): L, A, B, BOOLEAN, I1/I2/I4/I8, U1/U2/U4/U8, F4/F8, with 1-3 length bytes. Tests check
  the exact bytes against the standard's format codes.
- **GEM** (SEMI E30) messages used: S1F1/F2, S1F13/F14, S2F41/F42, S5F1/F2, S6F11/F12, S9F3/F5/F7. Report
  layouts are fixed in `gem.ts` (as if already defined with S2F33/S2F35). CEIDs 1001-1004 (run started, lot
  completed, kaizen picked, run ended), RPTIDs 101-104, ALID 1 = quality warning, ALID 2 = quality hold.
  Since SOFTREV 0.4.0 a lot report ends with the lot's route when it changed since the last report (a new board
  material, a station bought mid-run); migration `004_lot_routes.sql` makes station yield count each lot against
  the route it ran.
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
