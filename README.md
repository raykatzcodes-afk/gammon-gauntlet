# Gammon Gauntlet

A manufacturing shop-floor simulation for a small factory that makes **backgammon sets**, with a roguelike
upgrade loop and high scores on top. You do not play much: press **Go** and watch the line run.

## The game

Each set goes down a seven-station line:

| Station | What happens | Defects it can cause |
|---|---|---|
| 🪵 Sourcing | Hardwood blanks, checkers, dice and hinges arrive | Warped stock, cracked blank |
| ⚙️ CNC routing | Mill the board panels, playing field and hinge pockets | Out of tolerance, tool chatter |
| 🪚 Carving | Carve the 24 points and set the inlay | Inlay gap, tear-out |
| 🎨 Finishing | Sand, stain and lacquer | Lacquer run, dust in finish |
| 🔩 Assembly | Hinges and latch; 30 checkers, 4 dice, the cube, 2 cups | Missing piece, hinge misaligned |
| 🔬 Test fixture | Checks flatness, hinge, piece count and finish | Catches defects; sometimes false-fails a good set |
| 📦 Pack & label | Box, label, scan | Label mismatch, box damage |

- Sets move in **lots** of 10. A set is **good** (first pass), **reworked** (caught and saved), **scrapped**
  (caught, not saved) or an **escape** (the line missed the defect, a customer sends it back).
- Defect rates climb every lot as demand and wear build up. When **scrap + escapes** reach **20% of the last 3
  lots**, the factory goes on **quality hold** and the run is over.
- Every 3 lots you pick **1 of 3 kaizen cards** (supplier audit, fresh end mills, checker count scale, andon
  cord, overtime shift...). They last until the shutdown: this is the roguelike part.
- The run's profit goes to the bank. Between runs you buy **permanent upgrades**, 5 levels each: hardwood
  supplier, carbide tooling, carving automation, spray booth, poka-yoke jigs, **test fixture firmware**,
  quality system, **packaging and labelling automation**, lean line balancing.
- Score = sets shipped in one run. High scores are kept in the browser and in the MES.

A new factory lasts about 9 lots; a fully upgraded one about 55, and then it still shuts down.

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
- **Headless production lines** (`tools/line.ts`) are the factory's equipment. They run the same simulation
  and report over **SECS/GEM**: establish communications (S1F13), event reports (S6F11) for run started,
  lot completed, kaizen picked and run ended, alarms (S5F1) for the quality warning and the quality hold.
  The MES can send them remote commands (S2F41 START / STOP). Between runs each line buys upgrades with
  its own capital, so a line that runs for a while gets better.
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
npm test                # factory rules, upgrade shop, SECS-II/HSMS codec, GEM reports, API, MES stores, seed soak
npm run typecheck
npm run lint
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/scratch npm test   # also runs the MariaDB store tests (wipes its tables)
TEST_MIGRATE_DATABASE_URL=mysql://user:pass@localhost:3306/scratch2 npx vitest run server/db   # migrations (drops everything)
```

CI (`.github/workflows/ci.yml`) runs the type check and every test, including the MariaDB store against a real
MariaDB 11 service container, then builds the Docker image and smoke-tests the Compose stack: lines must reach
the MES over HSMS and their lots must show up in the dashboard. `.gitlab-ci.yml` is a larger GitLab pipeline
that runs on every merge to `main` (MariaDB 10.6-11.8 and MySQL 8.0/8.4, Node 22/24/26, seed soak, Docker smoke tests, security scans); see
[docs/CI.md](docs/CI.md).

## Database

`DATABASE_URL=mysql://user:pass@host:3306/db` selects MariaDB (10.6 or newer) or MySQL 8.0/8.4; the schema is
migrated at start-up. MySQL 8 logs users in with `caching_sha2_password`, which over a plain connection needs
the server's RSA key, so connect over TLS (the official MySQL image has a certificate):
`mysql://user:pass@host:3306/db?ssl={"rejectUnauthorized":false}` (URL-encode the braces and quotes if your
tool needs it), or give the user `mysql_native_password` on MySQL 8.0.

## Where things are

| Path | What |
|---|---|
| `src/factory/content.ts` | Stations, defect codes, upgrades, kaizen cards, the base numbers |
| `src/factory/sim.ts` | The factory rules: one set through the line, a lot, the shutdown rule, `FactoryRun` |
| `src/factory/progress.ts` | Buying upgrade levels between runs |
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

`002_reporting_views.sql` creates `v_station_yield`, `v_defect_pareto`, `v_line_yield`, `v_lot_failure`,
`v_kaizen_effect`, `v_high_scores` and `v_daily_output`. Point Power BI (MySQL/MariaDB connector) or any BI
tool at the database and import them. The in-app dashboard reads the same numbers through `/api/dashboard`.

## License

MIT. See [LICENSE](LICENSE).
