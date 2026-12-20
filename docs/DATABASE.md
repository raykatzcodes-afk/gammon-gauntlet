# The MES database: cluster, engines, failover, backups

How the MES keeps its data when it runs in Docker (`docker-compose.yml`), and how to look at it, break it and
bring it back. Without Docker nothing changes: `npm run server` keeps data in memory, and `DATABASE_URL` alone
points it at one plain MariaDB or MySQL.

## The picture

```
 browser ──► frontend (nginx) ──/api──► backend (the MES) ◄──HSMS── line ×N
                                           │ router: writes to the primary, reads from a backup
              ┌────────────────────────────┼────────────────────────────┐
              ▼                            ▼                            ▼
   db-1  PRIMARY ──replication──► db-2, db-3, db-4  BACKUPS      db-failover (controller)
   (takes the writes)             (read-only copies, each        checks every node every 2 s,
                                   with its own backup job)      promotes a backup when the
                                        │                        primary is lost
                                        │ Spider link (read-only)
                                        ▼
                                  db-analytics: ColumnStore copy of the finished runs
                                  (db-analytics-loader fills it every 15 s)
```

Each box is its own container. `db-1` is only the primary at the start: after a failover the primary is
whichever node was promoted, and `db-1` is a backup like the others.

| Container | Image | What it does |
|---|---|---|
| `frontend` | `gammon-gauntlet-web` (nginx) | Serves the built game; passes `/api` to the backend |
| `backend` | `gammon-gauntlet` (Node 24) | The MES: HTTP API on 8080, HSMS on 5000 |
| `db-1` .. `db-4` | `gammon-gauntlet-db` (MariaDB 11.4 + MyRocks + Spider) | The MES database: 1 primary, 3 backups |
| `db-failover` | `gammon-gauntlet` | The failover controller (`server/db/cluster/`) |
| `db-backup-2` .. `-4` | `gammon-gauntlet-db` | Periodic copies of each backup node (`docker/db/backup.sh`) |
| `db-analytics` | `gammon-gauntlet-db-analytics` (MariaDB 11.4 + ColumnStore + Spider) | The reporting copy |
| `db-analytics-loader` | `gammon-gauntlet` | Loads finished runs into it (`server/db/analytics/`) |
| `line` | `gammon-gauntlet` | Headless production lines |
| `shared-init` | `gammon-gauntlet` | Runs once: makes the shared folder's `logs/` and `backups/` |

## Start it

```bash
docker compose up --build        # the default stack; first build takes a few minutes (ColumnStore is big)
docker compose ps                # every container and its ports
```

| What | Where |
|---|---|
| Game / dashboard | http://localhost:8080 and http://localhost:8080/#mes |
| MES API directly | http://localhost:8081/api/health |
| HSMS (lines) | localhost:5000 |
| `db-1` .. `db-4` | localhost:3311 .. 3314 (only from this PC), account `mes` / `mes-dev-password`, database `mes` |
| Analytics node | localhost:3315, database `mes_analytics` |

The passwords in `docker-compose.yml` are for development. Each has a `${GG_DB_..._PASSWORD}` variable to
override it; do that before the stack is reachable from anywhere but your own PC.

### A stack for each run

`npm run stack` starts the same compose file under another project name, with its own ports, its own data
volumes and its own shared folder, so runs sit side by side and cannot touch each other's data:

```bash
npm run stack -- up soak-1                    # prints its ports (18000 and up)
npm run stack -- up soak-2 --lines 5 --no-analytics
npm run stack -- list                         # every stack and where it is
npm run stack -- ps soak-1
npm run stack -- down soak-1                  # containers and volumes gone; shared/soak-1 (logs, backups) kept
npm run stack -- down soak-1 --purge          # ... and the shared folder too
```

Every run result carries the stack's name (`run_results.stack`), so results of different runs can be told apart
even after they are copied somewhere else.

## Volumes: where the data is

Two kinds, both declared in `docker-compose.yml`.

**The shared folder** is a folder on this PC that containers also see (a bind mount). It is the one place where
the host and the containers exchange files:

```
shared/<stack>/                 (./shared/default for plain `docker compose up`; in .gitignore)
  stack.json                    the stack's name and ports (written by `npm run stack`)
  logs/
    game-YYYY-MM-DD.jsonl         the MES's running log (finished runs, trend samples, findings)
    db-failover-YYYY-MM-DD.jsonl  the failover controller
    db-router-YYYY-MM-DD.jsonl    the MES's database router
    db-backup-YYYY-MM-DD.jsonl    the backup jobs
    db-analytics-YYYY-MM-DD.jsonl the analytics loader
  backups/
    db-2/ db-3/ db-4/             <UTC time>.tar.gz and backups.jsonl (checksum, GTID position)
```

| Container | Sees it as |
|---|---|
| `backend`, `db-failover`, `db-analytics-loader` | `<shared>/logs` at `/app/logs` |
| `db-backup-2` .. `-4`, `shared-init` | `<shared>` at `/shared` |

**Named volumes** hold each database node's data files. Docker keeps them; they are not folders you browse, and
a node keeps its data when its container is killed, removed or rebuilt:

```bash
docker volume ls --filter name=gammon-gauntlet     # gammon-gauntlet_db-1 .. db-4, _analytics-sql, _analytics-columns
docker volume inspect gammon-gauntlet_db-1         # where Docker keeps it
docker compose down                                # containers gone, volumes (the data) kept
docker compose down -v                             # volumes gone too: a fresh cluster next time
```

A stack started with `npm run stack -- up soak-1` has `gg-soak-1_db-1` and so on.

## Storage engines: which data lives where

| Engine | Table | Why this engine |
|---|---|---|
| **InnoDB** | `runs`, `lots`, `lot_defects`, `run_kaizens`, `run_stations`, `equipment`, `alarms`, `run_results`, and the run-detail tables (`lot_details`, `lot_stations`, `lot_flow`, `lot_classes`, `lot_events`, `lot_maintenance`, `lot_options`, `lot_modules`, `lot_combos`, `lot_bom`, `plant_items`, `purchases`, `maintenance_actions`, `run_reviews`, `review_parts`) | Rows that are updated, joined and read back, inside transactions, with foreign keys. The default, and the right one for the books |
| **MyRocks** | `run_events` | Every event exactly as it arrived, written once and rarely read. MyRocks (an LSM tree) takes inserts cheaply and compresses well |
| **ColumnStore** | `mes_analytics.run_results_cs` (analytics node) | Finished runs stored column by column: sums and averages over very many runs read only the columns they need |
| **Spider** | `mes_analytics.run_results_link` (analytics node) | Holds no data. It is a window onto `mes.run_results` on a cluster node, so the analytics node can read the cluster with plain SQL |

- **One result for each run.** When a run ends the MES writes one row to `run_results` (outcome, lots, sets
  started, good/reworked/scrapped/escapes, shipped, money, defects, yield, how long it took, the stack that
  recorded it). It is written once and never changed; a line that sends its run end twice still gets one row.
- **The detail of every week.** Migration `007_run_detail.sql` adds twelve tables for what a run reports on top of
  its books (`src/telemetry/detail.ts`): about 30 rows a week on a classic line, more on a longer one. Each has a
  natural key and is written with `INSERT IGNORE`, so a resend, or a write sent again after a failover, changes
  nothing; none has a foreign key, so the detail of a run the MES never saw start is still kept. The dashboard's
  analytics pages read them through `/api/analytics` (on a replica, like the rest of the dashboard).
- The migrations create every table as InnoDB, so the schema loads on any MariaDB or MySQL. At start-up the MES
  moves `run_events` to MyRocks if the server has it (`server/db/engines.ts`; the log says
  `moved run_events from InnoDB to ROCKSDB`). On a plain server it stays in InnoDB and everything still works.
- The loader copies new `run_results` rows into ColumnStore every 15 s:
  `INSERT INTO run_results_cs SELECT ... FROM run_results_link WHERE result_id > <last loaded>`.
  Views for reports: `mes_analytics.v_stack_results` (one line for each stack) and `v_product_results`.
- Why Spider and ColumnStore are not on the cluster nodes: writes through a Spider table would be repeated by
  every replica, and ColumnStore runs six processes of its own. One separate node keeps the cluster simple.

Look for yourself:

```bash
# engines of the MES tables (on any cluster node)
docker compose exec db-1 mariadb -umes -pmes-dev-password mes -e "SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'mes' AND TABLE_TYPE = 'BASE TABLE'"
# the last results
docker compose exec db-1 mariadb -umes -pmes-dev-password mes -e "SELECT result_id, run_id, stack, product, outcome, lots, shipped, line_yield_pct FROM run_results ORDER BY result_id DESC LIMIT 5"
# the ColumnStore copy, by stack
docker compose exec db-analytics mariadb -umes -pmes-dev-password mes_analytics -e "SELECT * FROM v_stack_results"
```

## Replication: how the backups stay copies

- The primary writes every change to its **binary log**. Each backup fetches that log and applies it. Changes
  are numbered with **GTIDs** (`0-1-42` = domain 0, written by server 1, change number 42), so a backup can
  carry on from any other node at the number it has reached.
- **Semi-synchronous**: a commit returns once at least one backup has the change, so a primary that dies has
  not kept the last transactions to itself. If no backup answers within 2 s the primary carries on alone.
- **Every node starts read-only** (`docker/db/conf/cluster.cnf`). Only the failover controller makes a node
  writable. That is why a primary that comes back after a failover cannot take writes beside the new one.
- Settings: row-based binary log (MyRocks needs it), `gtid_strict_mode`, `sync_binlog = 1` and
  `innodb_flush_log_at_trx_commit = 1` (a committed change is on disk), binary logs kept 7 days.

```bash
# who is primary (0 = takes writes), and how far each node is
for n in 1 2 3 4; do docker compose exec db-$n mariadb -umes -pmes-dev-password -N -e "SELECT @@hostname, @@global.read_only, @@gtid_current_pos"; done
# a backup's replication state (as the controller's account)
docker compose exec db-2 mariadb -ugg_admin -padmin-dev-password -e "SHOW SLAVE STATUS\G"
```

## Failover: what happens when the primary dies

The controller (`db-failover`) asks every node every 2 s how it is, and the rules in
`server/db/cluster/topology.ts` decide:

1. **Primary does not answer**: `node_down`, then `primary_unreachable` for each failed check.
2. **Three failed checks in a row** (about 4-6 s): `failover_start`. The backup with the most history (highest
   GTID, counting what it has fetched but not yet applied) is promoted: it stops copying, applies what it has,
   and is made writable (`promoted`).
3. The other backups are pointed at the new primary (`following`), then `failover_done`.
4. **The MES** meanwhile: its router (`server/db/cluster/router.ts`) notices the write failing (`writer_lost`),
   holds the write, looks for the node that accepts writes, finds the new primary (`writer_changed`) and sends
   the write again. The store's writes are safe to send twice. Lines and browsers see a slow answer, not an error.
5. **Recovery**: when the old primary is started again it comes up read-only; the controller makes it a backup
   of the new primary (`following ... "reason":"rejoin"`) and it fetches what it missed.

Measured in the drill (2026-12-18, `docs/soak/2026-12-18-failover-drill/`): new primary ready 6.9 s after the
first failed check; the slowest write waited 8.6 s; no run lost or refused.

Other cases the rules cover (each has a test in `failover.test.ts`): a primary that is back within three
checks keeps its role; a backup going down is not a failover; two primaries lost in a row; a controller that
restarts while the primary is down; two writable nodes (it keeps one and stops the other); an old primary
holding a change the backups never got is reported (`replica_broken`) for a rebuild instead of being joined.

### Try it

```bash
docker compose logs -f db-failover          # in one terminal: watch the controller
docker kill gammon-gauntlet-db-1-1          # in another: kill the primary
# ... the game and the lines carry on; then bring it back:
docker start gammon-gauntlet-db-1-1
```

The whole story is in `shared/default/logs/db-failover-*.jsonl` and `db-router-*.jsonl`, one JSON object a line.

### The tests

- `npm test` runs `server/db/cluster/failover.test.ts`: the real rules, controller and router on a cluster of
  nodes in memory that the tests kill and start (30 tests, no Docker needed).
- The drill on real containers:
  `TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts`
  starts its own stack, sends 4 runs a second, kills the primary, and checks the promotion, that every run is
  recorded with its result row, the two logs, and that the old primary rejoins as a backup. About a minute.
  `FAILOVER_KEEP=1` leaves the stack up to look at; `FAILOVER_BUILD=1` rebuilds the images first.

## Backups: periodic copies

Replication is not a backup: a wrong `DELETE` is copied to every backup node within a second. So each backup
node also takes periodic copies of itself to the shared folder.

- `db-backup-2`, `-3` and `-4` each take a copy every 15 minutes, 5 minutes apart from each other, so there is
  a fresh one every 5 minutes: `shared/<stack>/backups/db-N/<UTC time>.tar.gz`. The newest 4 of each are kept.
  Change with `GG_BACKUP_INTERVAL_S` and `GG_BACKUP_KEEP`.
- A copy is a **physical backup** taken with `mariadb-backup` while the node runs (InnoDB files plus a MyRocks
  checkpoint), then **prepared**, which is the check that it is consistent and will restore. `backups.jsonl`
  beside the files has each copy's size, SHA-256 and the GTID position it was taken at.
- Copies are taken from backup nodes, not the primary, so they cost the primary nothing.

```bash
docker compose run --rm --no-deps db-backup-2 once      # a copy now
docker compose run --rm --no-deps db-backup-2 list      # the copies there are
```

### Restore a node from a copy

For a node whose data is lost or broken (the controller logs `replica_broken`):

```bash
docker compose stop db-2
docker compose run --rm --no-deps db-backup-2 restore latest    # or a file name; --no-deps so Compose does not start db-2 again
docker compose start db-2
```

The node starts with the copy's data; the controller makes it a backup of the current primary and it fetches
everything since the copy from the primary's binary log (kept 7 days). Checked by hand on 2026-12-18: `db-2`
restored in under a second and was copying from the primary 4 s after it started.

A node with no copy at all can also be rebuilt empty: remove its volume (`docker compose rm -sf db-2`, then
`docker volume rm gammon-gauntlet_db-2`, then `docker compose up -d db-2`) and it copies everything from the
primary, as long as the primary still has its whole binary log.

## Accounts

| Account | On | May | Used by |
|---|---|---|---|
| `mes` | cluster, analytics | everything in `mes`; read `mes_analytics`; see replication state | the MES, you |
| `gg_admin` | cluster, analytics | read replication state, switch read-only, repoint replication; own `mes_analytics` | controller, loader |
| `gg_repl` | cluster | fetch the binary log | the backups |
| `gg_backup` | cluster | take backups (needs SUPER for the MyRocks checkpoint) | backup jobs |
| `gg_link` | cluster | read `mes` | the Spider link |
| `root` | all | everything | nobody in normal running |

Made at a node's first start by `docker/db/initdb/`, without going into the binary log, so every node starts
with the same empty history.

## Environment variables

| Variable | For | Meaning |
|---|---|---|
| `DATABASE_URL` | backend | `mysql://user:pass@host:3306/db`: the account, database and options |
| `DATABASE_NODES` | backend | `db-1,db-2,db-3,db-4`: the cluster's nodes. Left out = the one server in the URL |
| `DB_READS` | backend | `replica` (default with a cluster: dashboard reads go to a backup that is at most 5 s behind) or `primary` |
| `STACK_NAME` | backend | Written on every run result |
| `DB_NODES`, `DB_CHECK_MS`, `DB_FAIL_AFTER` | db-failover | The nodes, how often they are checked (2000), failed checks before a failover (3) |
| `GG_*_PORT`, `GG_STACK`, `GG_SHARED` | docker compose | Ports, stack name and shared folder; `npm run stack` sets them |

## Limits to know about

- **One controller.** If `db-failover` is down nothing fails over (Docker restarts it; a restarted controller
  works out the primary from the backups). There is no second controller and no vote, so a network that splits
  the controller from a healthy primary would cause a failover that was not needed. Production clusters use
  several monitors (MariaDB MaxScale, Orchestrator) for this.
- **Reads can be a moment behind.** The dashboard reads from a backup; a run shows up there a fraction of a
  second after it was written. `DB_READS=primary` if that ever matters.
- **A write can be slow during a failover** (about 9 s in the drill) and fails after 60 s with no primary.
- **Backups are on the same PC** as the data. Copy `shared/<stack>/backups` somewhere else for a real one.
- **The analytics copy is a few seconds behind** (15 s loads, and rows younger than 5 s wait for the next one).
- Passwords are development ones, and the database ports are published on 127.0.0.1 only.
