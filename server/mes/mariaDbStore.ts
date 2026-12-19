// MES on MariaDB (or MySQL 8). Every write is idempotent so lines can resend
// after a timeout: INSERT IGNORE on natural keys, upserts for equipment, and a
// lot's defects and run totals are only added when the lot itself is new.
//
// The store reaches its database through a router (server/db/cluster/router.ts):
// one node with a plain DATABASE_URL, or a primary and its replicas with
// DATABASE_NODES. Writes go to the primary and are sent again to the new one
// after a failover (idempotent writes make that safe); the dashboard reads from
// a replica that is keeping up.

import { readFileSync } from 'node:fs';
import mysql, { type Pool, type PoolOptions, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { withRoute, type RunEvent } from '../../src/telemetry/events.ts';
import { isDetailEvent } from '../../src/telemetry/detail.ts';
import { migrate } from '../db/migrate.ts';
import { cleanRow, insertSql, insertValues, ROWSET_NAMES, ROWSETS, rowsOf, sqlOf, TABLE_NAMES, type Analytics, type Rowsets } from './detailTables.ts';
import { applyEngineLayout, type EngineReport } from '../db/engines.ts';
import { ClusterRouter, type Probe } from '../db/cluster/router.ts';
import type { DbLog } from '../db/cluster/dbLog.ts';
import {
  controlChart,
  HIGH_SCORES,
  pareto,
  RECENT_RUNS,
  rty,
  SPC_WINDOW,
  stationYields,
  type Dashboard,
  type RunRow,
  type Store, type Leaderboard, LEADERBOARD_SIZE, LEVEL_BAND, RUN_BAND, THROUGHPUT_MINUTES, bucketFor, RUN_HISTORY, STATION_TREND } from './store.ts';

const time = (ms: number) => new Date(ms);
const num = (v: unknown) => Number(v ?? 0);

function runRow(r: RowDataPacket): RunRow {
  return {
    runId: String(r.run_id),
    source: r.source === 'tool' ? 'tool' : 'web',
    toolId: r.tool_id ? String(r.tool_id) : null,
    status: r.status,
    product: String(r.product ?? 'classic'),
    upgradeLevels: num(r.upgrade_levels),
    lots: num(r.lots),
    shipped: num(r.shipped),
    capital: num(r.capital),
    startedAt: new Date(r.started_at).getTime(),
  };
}

/**
 * Pool settings for DATABASE_URL. Options in the URL's query string (e.g.
 * `?ssl={"rejectUnauthorized":false}`, which MySQL 8's caching_sha2_password
 * needs on a fresh server) must reach mysql2 untouched.
 *
 * DATABASE_CA, the path to the CA certificate (PEM) that signed the server's
 * certificate, turns on verified TLS: the connection is encrypted and the server
 * must prove it is the host in the URL. It overrides any `ssl` in the URL, so a
 * leftover `rejectUnauthorized:false` can't quietly switch verification off.
 */
export function poolOptions(url: string, env: { DATABASE_CA?: string } = process.env): PoolOptions {
  const options: PoolOptions = {
    uri: url,
    connectionLimit: 8,
    connectTimeout: 5000, // a node that is gone must fail fast, so the router can look for the new primary
    multipleStatements: true, // for migration files
    timezone: 'Z',
    dateStrings: false,
  };
  if (env.DATABASE_CA) {
    let ca: string;
    try {
      ca = readFileSync(env.DATABASE_CA, 'utf8');
    } catch (e) {
      throw new Error(`DATABASE_CA: can't read the CA certificate at ${env.DATABASE_CA} (${(e as Error).message})`);
    }
    if (!ca.includes('-----BEGIN CERTIFICATE-----')) throw new Error(`DATABASE_CA: ${env.DATABASE_CA} is not a PEM certificate`);
    options.ssl = { ca, rejectUnauthorized: true };
  }
  return options;
}

/**
 * DATABASE_URL for each node of a cluster: the same account, database and options, another host.
 * A node is `host` or `host:port` (the port of the URL when left out).
 */
export function nodeUrls(url: string, nodes: readonly string[]): { name: string; url: string }[] {
  // Not new URL(): the options after ? must reach mysql2 exactly as they were written.
  const m = /^([a-z0-9]+:\/\/(?:[^@/]*@)?)([^/?#]*)(.*)$/i.exec(url);
  if (!m) throw new Error('DATABASE_URL is not a URL');
  const port = /:(\d+)$/.exec(m[2])?.[1];
  return nodes.map((n) => ({ name: n.replace(/:\d+$/, ''), url: `${m[1]}${/:\d+$/.test(n) || !port ? n : `${n}:${port}`}${m[3]}` }));
}

/** How a node is, as the router asks it. A server that will not show its replication state is taken as a plain single node. */
export async function probeNode(pool: Pool): Promise<Probe> {
  const [[v]] = await pool.query<RowDataPacket[]>('SELECT @@global.read_only AS ro');
  let replicating = false;
  let lagSeconds: number | null = null;
  try {
    const [rows] = await pool.query<RowDataPacket[]>('SHOW SLAVE STATUS');
    const s = rows[0];
    if (s?.Master_Host) {
      replicating = s.Slave_IO_Running === 'Yes' && s.Slave_SQL_Running === 'Yes';
      lagSeconds = s.Seconds_Behind_Master === null || s.Seconds_Behind_Master === undefined ? null : Number(s.Seconds_Behind_Master);
    }
  } catch {
    // No right to look, or a server without the statement (MySQL 8.4): not a replica we can judge.
  }
  return { readOnly: Number(v.ro) === 1, replicating, lagSeconds };
}

export interface ConnectOptions {
  /** The nodes of a cluster (host or host:port), primary first by preference. Leave out for the one server in the URL. */
  nodes?: readonly string[];
  /** Where the router writes down which node it uses and every switch. */
  log?: DbLog;
  /** The Docker stack (one for each test run) this MES belongs to: written on every run result. */
  stack?: string;
  /** Move tables to the engines of server/db/engines.ts where the server has them. Default true. */
  engines?: boolean;
  /** Where the dashboard reads: a replica that keeps up (default with a cluster) or the primary. */
  reads?: 'replica' | 'primary';
  /** How long a write waits for a primary during a failover. */
  waitMs?: number;
}

const RUN_COLUMNS = 'run_id, source, tool_id, status, product, upgrade_levels, lots, shipped, capital, started_at';

export class MariaDbStore implements Store {
  /** The way to the database node(s). */
  readonly db: ClusterRouter<Pool>;
  private readonly stack: string;
  /** Which engine each table is in, as found (and set) at start-up. */
  engines: EngineReport | null = null;

  private constructor(db: ClusterRouter<Pool>, stack: string) {
    this.db = db;
    this.stack = stack.slice(0, 40);
  }

  /** The pool of the node that takes writes right now (the tests empty the tables through it). */
  get pool(): Pool {
    return this.db.writerPool();
  }

  static async connect(url: string, o: ConnectOptions = {}): Promise<MariaDbStore> {
    const targets = o.nodes?.length ? nodeUrls(url, o.nodes) : [{ name: 'database', url }];
    const db = new ClusterRouter<Pool>({
      nodes: targets.map((t) => ({ name: t.name, pool: mysql.createPool(poolOptions(t.url)) })),
      probe: probeNode,
      end: (pool) => pool.end(),
      log: o.log,
      reads: o.reads,
      ...(o.waitMs === undefined ? {} : { waitMs: o.waitMs }),
    });
    const store = new MariaDbStore(db, o.stack ?? '');
    try {
      // Waits for a node that takes writes (a cluster may still be choosing its primary); main.ts tries again if none turns up.
      const primary = await db.write(async (pool) => pool);
      await migrate(primary);
      if (o.engines !== false) {
        store.engines = await applyEngineLayout(primary);
        o.log?.add('engines', { ...store.engines });
      }
    } catch (e) {
      await db.close();
      throw e;
    }
    return store;
  }

  private async ensureRun(pool: Pool, runId: string, at: number) {
    await pool.execute(`INSERT IGNORE INTO runs (run_id, source, started_at) VALUES (?, 'web', ?)`, [runId, time(at)]);
  }

  async record(e: RunEvent): Promise<void> {
    await this.db.write(async (pool) => {
      await this.apply(pool, e);
      if (e.type === 'RUN_ENDED') await this.saveResult(pool, e.runId);
    });
    // The event log is a record of what arrived, not part of the books: losing a line of it must not lose the event.
    await this.db.write((pool) => this.logEvent(pool, e)).catch(() => {});
  }

  /** The finished run in one row of run_results; nothing happens if it is already there or the run is still going. */
  private async saveResult(pool: Pool, runId: string) {
    await pool.execute(
      `INSERT IGNORE INTO run_results
         (run_id, stack, source, tool_id, product, seed, upgrade_levels, outcome, lots, sets_started, good, reworked, scrapped, escapes,
          shipped, capital, defects, line_yield_pct, duration_ms, started_at, ended_at)
       SELECT r.run_id, ?, r.source, r.tool_id, r.product, r.seed, r.upgrade_levels, r.status, r.lots,
              COALESCE(l.sets, 0), COALESCE(l.good, 0), COALESCE(l.reworked, 0), COALESCE(l.scrapped, 0), COALESCE(l.escapes, 0),
              r.shipped, r.capital, COALESCE(d.defects, 0),
              CASE WHEN COALESCE(l.sets, 0) = 0 THEN 0 ELSE ROUND(100 * (l.good + l.reworked) / l.sets, 1) END,
              GREATEST(0, TIMESTAMPDIFF(MICROSECOND, r.started_at, r.ended_at)) DIV 1000,
              r.started_at, r.ended_at
       FROM runs r
       LEFT JOIN (SELECT run_id, SUM(sets) AS sets, SUM(good) AS good, SUM(reworked) AS reworked, SUM(scrapped) AS scrapped, SUM(escapes) AS escapes
                  FROM lots WHERE run_id = ? GROUP BY run_id) l ON l.run_id = r.run_id
       LEFT JOIN (SELECT run_id, SUM(count) AS defects FROM lot_defects WHERE run_id = ? GROUP BY run_id) d ON d.run_id = r.run_id
       WHERE r.run_id = ? AND r.status <> 'RUNNING' AND r.ended_at IS NOT NULL`,
      [this.stack, runId, runId, runId],
    );
  }

  /** The event as it arrived, appended to run_events (MyRocks where the server has it). */
  private async logEvent(pool: Pool, e: RunEvent) {
    await pool.execute(`INSERT INTO run_events (run_id, event_type, lot_no, event_at, payload) VALUES (?, ?, ?, ?, ?)`, [
      e.runId, e.type, 'lotNo' in e ? e.lotNo : null, time(e.at), JSON.stringify(e),
    ]);
  }

  private async apply(pool: Pool, e: RunEvent): Promise<void> {
    // The detail of a run (every type in DETAIL_TYPES). Each row has a natural key: a resend, or a write sent again
    // after a failover, changes nothing.
    if (isDetailEvent(e)) {
      for (const { table, row } of rowsOf(e)) await pool.execute(insertSql(table), insertValues(table, row));
      return;
    }
    switch (e.type) {
      case 'RUN_STARTED': {
        const { product, route } = withRoute(e);
        await pool.execute(
          `INSERT IGNORE INTO runs (run_id, source, tool_id, seed, upgrade_levels, product, player, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [e.runId, e.source, e.toolId ?? null, e.seed, e.upgradeLevels, product, e.player ?? '', time(e.at)],
        );
        if (route.length) {
          await pool.query(
            `INSERT IGNORE INTO run_stations (run_id, seq, station) VALUES ${route.map(() => '(?, ?, ?)').join(', ')}`,
            route.flatMap((station, i) => [e.runId, i + 1, station]),
          );
        }
        return;
      }
      case 'LOT_COMPLETED': {
        await this.ensureRun(pool, e.runId, e.at);
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          // The lot went down the run's latest route, or a new one if it sent one.
          const [last] = await conn.execute<RowDataPacket[]>(`SELECT COALESCE(MAX(route_no), 0) AS no FROM run_stations WHERE run_id = ?`, [e.runId]);
          const lastNo = Number(last[0]?.no ?? 0);
          const routeNo = e.route ? lastNo + 1 : Math.max(1, lastNo);
          const [res] = await conn.execute<ResultSetHeader>(
            `INSERT IGNORE INTO lots (run_id, lot_no, route_no, sets, good, reworked, scrapped, escapes, capital, cycle_ms, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [e.runId, e.lotNo, routeNo, e.sets, e.good, e.reworked, e.scrapped, e.escaped, e.capital, e.cycleMs, time(e.at)],
          );
          if (res.affectedRows === 1) {
            if (e.route?.length) {
              await conn.query(
                `INSERT IGNORE INTO run_stations (run_id, route_no, seq, station) VALUES ${e.route.map(() => '(?, ?, ?, ?)').join(', ')}`,
                e.route.flatMap((station, i) => [e.runId, routeNo, i + 1, station]),
              );
            }
            for (const d of e.defects) {
              await conn.execute(`INSERT INTO lot_defects (run_id, lot_no, station, code, count) VALUES (?, ?, ?, ?, ?)`, [
                e.runId, e.lotNo, d.station, d.code, d.count,
              ]);
            }
            await conn.execute(
              `UPDATE runs SET lots = GREATEST(lots, ?), shipped = shipped + ?, capital = GREATEST(0, CAST(capital AS SIGNED) + ?)
               WHERE run_id = ? AND status = 'RUNNING'`,
              [e.lotNo, e.good + e.reworked, e.capital, e.runId],
            );
          }
          await conn.commit();
        } catch (err) {
          // (On a connection that just died the rollback fails too: keep the first error, the router reads it.)
          await conn.rollback().catch(() => {});
          throw err;
        } finally {
          conn.release();
        }
        return;
      }
      case 'KAIZEN_PICKED':
        await this.ensureRun(pool, e.runId, e.at);
        await pool.execute(`INSERT IGNORE INTO run_kaizens (run_id, kaizen, lot_no, picked_at) VALUES (?, ?, ?, ?)`, [
          e.runId, e.kaizen, e.lotNo, time(e.at),
        ]);
        return;
      case 'RUN_ENDED':
        await this.ensureRun(pool, e.runId, e.at);
        await pool.execute(
          `UPDATE runs SET status = ?, lots = ?, shipped = ?, capital = ?, ended_at = ? WHERE run_id = ? AND status = 'RUNNING'`,
          [e.reason, e.lots, e.shipped, e.capital, time(e.at), e.runId],
        );
        return;
    }
  }

  async toolOnline(toolId: string, mdln: string, softrev: string, at: number) {
    await this.db.write((pool) => pool.execute(
      `INSERT INTO equipment (tool_id, mdln, softrev, comm_state, last_seen) VALUES (?, ?, ?, 'ONLINE', ?)
       ON DUPLICATE KEY UPDATE mdln = VALUES(mdln), softrev = VALUES(softrev), comm_state = 'ONLINE', last_seen = VALUES(last_seen)`,
      [toolId, mdln, softrev, time(at)],
    ));
  }

  async toolOffline(toolId: string, at: number) {
    await this.db.write((pool) => pool.execute(`UPDATE equipment SET comm_state = 'OFFLINE', last_seen = ? WHERE tool_id = ?`, [time(at), toolId]));
  }

  async alarm(toolId: string, alid: number, text: string, set: boolean, at: number) {
    if (set) {
      await this.db.write((pool) => pool.execute(
        `INSERT INTO alarms (tool_id, alid, altx, set_at)
         SELECT ?, ?, ?, ? FROM DUAL
         WHERE NOT EXISTS (SELECT 1 FROM alarms WHERE tool_id = ? AND alid = ? AND cleared_at IS NULL)`,
        [toolId, alid, text.slice(0, 80), time(at), toolId, alid],
      ));
    } else {
      await this.db.write((pool) => pool.execute(`UPDATE alarms SET cleared_at = ? WHERE tool_id = ? AND alid = ? AND cleared_at IS NULL`, [
        time(at), toolId, alid,
      ]));
    }
  }

  /** A read: on a replica that keeps up, else on the primary. */
  private async rows(sql: string, params: unknown[] = []): Promise<RowDataPacket[]> {
    return this.db.read(async (pool) => {
      const [rows] = await pool.query<RowDataPacket[]>(sql, params);
      return rows;
    });
  }

  async dashboard(): Promise<Dashboard> {
    const [r] = await this.rows(
      `SELECT COUNT(*) AS started, SUM(status = 'RUNNING') AS active,
              AVG(CASE WHEN status <> 'RUNNING' THEN lots END) AS avg_lots
       FROM runs`,
    );
    const [y] = await this.rows(`SELECT * FROM v_line_yield`);
    const stations = await this.rows(`SELECT station, sets, defects FROM v_station_yield`);
    const products = await this.rows(`SELECT * FROM v_product_output ORDER BY capital DESC, product`);
    const codes = await this.rows(`SELECT code, SUM(defects) AS defects FROM v_defect_pareto GROUP BY code`);
    const spc = await this.rows(
      `SELECT run_id, lot_no, failure_pct FROM
         (SELECT run_id, lot_no, failure_pct, completed_at FROM v_lot_failure ORDER BY completed_at DESC, lot_no DESC LIMIT ?) t
       ORDER BY completed_at, lot_no`,
      [SPC_WINDOW],
    );
    const kaizens = await this.rows(`SELECT * FROM v_kaizen_effect ORDER BY avg_lots DESC, runs DESC`);
    const tools = await this.rows(
      `SELECT e.tool_id, e.mdln, e.softrev, e.comm_state, e.last_seen,
              (SELECT COUNT(*) FROM runs r WHERE r.tool_id = e.tool_id) AS runs,
              (SELECT GROUP_CONCAT(a.altx SEPARATOR '\n') FROM alarms a WHERE a.tool_id = e.tool_id AND a.cleared_at IS NULL) AS alarms
       FROM equipment e ORDER BY e.tool_id`,
    );
    const recent = await this.rows(`SELECT ${RUN_COLUMNS} FROM runs ORDER BY started_at DESC LIMIT ?`, [RECENT_RUNS]);
    const best = await this.rows(`SELECT ${RUN_COLUMNS} FROM v_high_scores ORDER BY shipped DESC, started_at LIMIT ?`, [HIGH_SCORES]);

    // Insights: all aggregated in the database (a long soak has millions of lots).
    const [out] = await this.rows(
      `SELECT COALESCE(SUM(good), 0) AS good, COALESCE(SUM(reworked), 0) AS reworked, COALESCE(SUM(scrapped), 0) AS scrapped,
              COALESCE(SUM(escapes), 0) AS escapes, COALESCE(SUM(capital), 0) AS capital FROM lots`,
    );
    // The last half hour of production, counted back from the newest lot.
    const perMinute = await this.rows(
      `SELECT FLOOR(UNIX_TIMESTAMP(completed_at) / 60) AS m, SUM(sets) AS sets, SUM(good + reworked) AS shipped
       FROM lots
       WHERE completed_at > (SELECT MAX(completed_at) FROM lots) - INTERVAL ? MINUTE
       GROUP BY m ORDER BY m`,
      [THROUGHPUT_MINUTES],
    );
    const lengths = await this.rows(
      `SELECT FLOOR(GREATEST(lots - 1, 0) / ?) * ? + 1 AS band, COUNT(*) AS runs FROM runs WHERE status <> 'RUNNING' GROUP BY band ORDER BY band`,
      [RUN_BAND, RUN_BAND],
    );
    const reasons = await this.rows(`SELECT status, COUNT(*) AS runs FROM runs WHERE status <> 'RUNNING' GROUP BY status ORDER BY status`);
    const invest = await this.rows(
      `SELECT FLOOR(upgrade_levels / ?) * ? AS band, COUNT(*) AS runs, AVG(shipped) AS shipped, AVG(lots) AS lots
       FROM runs WHERE status <> 'RUNNING' GROUP BY band ORDER BY band`,
      [LEVEL_BAND, LEVEL_BAND],
    );
    const lines = await this.rows(
      `SELECT tool_id, COUNT(*) AS runs, SUM(shipped) AS shipped, SUM(capital) AS capital
       FROM runs WHERE tool_id IS NOT NULL GROUP BY tool_id ORDER BY shipped DESC, tool_id`,
    );

    // History: the whole record in buckets, and run by run.
    const [span] = await this.rows(`SELECT MIN(completed_at) AS first_at, MAX(completed_at) AS last_at FROM lots`);
    const firstAt = span?.first_at ? new Date(span.first_at).getTime() : 0;
    const lastAt = span?.last_at ? new Date(span.last_at).getTime() : 0;
    const bucketMs = bucketFor(lastAt - firstAt);
    // Bucketed in the database; the bucket's start is worked out here from its first lot, so the server's time zone does not matter.
    const BUCKET = `FLOOR(UNIX_TIMESTAMP(completed_at) * 1000 / ?)`;
    const buckets = await this.rows(
      `SELECT ${BUCKET} AS b, MIN(completed_at) AS first_at, COUNT(*) AS lots, SUM(sets) AS sets, SUM(good + reworked) AS shipped,
              SUM(scrapped) AS scrapped, SUM(escapes) AS escapes, SUM(capital) AS capital
       FROM lots GROUP BY b ORDER BY b`,
      [bucketMs],
    );
    const bucketIndex = new Map(buckets.map((b, i) => [String(b.b), i]));
    const topStations = await this.rows(`SELECT station, SUM(count) AS total FROM lot_defects GROUP BY station ORDER BY total DESC, station LIMIT ?`, [STATION_TREND]);
    const trendRows = topStations.length
      ? await this.rows(
          `SELECT d.station, FLOOR(UNIX_TIMESTAMP(l.completed_at) * 1000 / ?) AS b, SUM(d.count) AS defects
           FROM lot_defects d JOIN lots l ON l.run_id = d.run_id AND l.lot_no = d.lot_no
           WHERE d.station IN (${topStations.map(() => '?').join(', ')})
           GROUP BY d.station, b`,
          [bucketMs, ...topStations.map((t) => String(t.station))],
        )
      : [];
    const pastRuns = await this.rows(
      `SELECT r.run_id, r.source, r.product, r.started_at, r.lots, r.shipped, r.capital, r.upgrade_levels,
              (SELECT COALESCE(SUM(l.sets), 0) FROM lots l WHERE l.run_id = r.run_id) AS sets_started
       FROM runs r WHERE r.status <> 'RUNNING' ORDER BY r.started_at DESC LIMIT ?`,
      [RUN_HISTORY],
    );
    const record = async (order: string) => (await this.rows(`SELECT ${RUN_COLUMNS} FROM runs WHERE status <> 'RUNNING' ORDER BY ${order}, started_at LIMIT 1`)).map(runRow)[0] ?? null;
    const [bestWeek] = await this.rows(`SELECT run_id, lot_no, capital FROM lots ORDER BY capital DESC, completed_at LIMIT 1`);
    const productRuns = await this.rows(`SELECT product, COUNT(*) AS runs, AVG(lots) AS avg_lots, AVG(shipped) AS avg_shipped, SUM(capital) AS capital FROM runs GROUP BY product`);
    const productSets = await this.rows(
      `SELECT r.product, SUM(l.sets) AS sets, SUM(l.good + l.reworked) AS shipped FROM lots l JOIN runs r ON r.run_id = l.run_id GROUP BY r.product`,
    );

    const sets = num(y?.sets_started);
    const stationYield = stationYields(
      new Map(stations.map((s) => [String(s.station), num(s.sets)])),
      new Map(stations.map((s) => [String(s.station), num(s.defects)])),
    );

    return {
      kpis: {
        runsStarted: num(r.started),
        runsActive: num(r.active),
        lotsCompleted: num(y?.lots),
        setsStarted: sets,
        setsShipped: num(y?.sets_shipped),
        firstPassYieldPct: num(y?.first_pass_yield_pct),
        lineYieldPct: num(y?.line_yield_pct),
        rtyPct: rty(stationYield),
        escapePct: num(y?.escape_pct),
        avgLotsPerRun: Math.round(num(r.avg_lots) * 10) / 10,
      },
      stationYield,
      products: products.map((p) => ({ product: String(p.product), runs: num(p.runs), setsShipped: num(p.sets_shipped), capital: num(p.capital) })),
      defectPareto: pareto(new Map(codes.map((c) => [String(c.code), num(c.defects)]))),
      spc: controlChart(spc.map((l) => ({ value: num(l.failure_pct), label: `${String(l.run_id).slice(0, 8)} lot ${num(l.lot_no)}` }))),
      kaizens: kaizens.map((k) => ({ kaizen: String(k.kaizen), runs: num(k.runs), avgLots: num(k.avg_lots) })),
      equipment: tools.map((t) => ({
        toolId: String(t.tool_id),
        mdln: String(t.mdln),
        softrev: String(t.softrev),
        state: t.comm_state === 'ONLINE' ? 'ONLINE' : 'OFFLINE',
        lastSeen: new Date(t.last_seen).getTime(),
        runs: num(t.runs),
        activeAlarms: t.alarms ? String(t.alarms).split('\n') : [],
      })),
      recentRuns: recent.map(runRow),
      highScores: best.map(runRow),
      history: {
        bucketMs,
        timeline: buckets.map((b) => ({
          at: Math.floor(new Date(b.first_at).getTime() / bucketMs) * bucketMs,
          lots: num(b.lots), sets: num(b.sets), shipped: num(b.shipped), scrapped: num(b.scrapped), escaped: num(b.escapes), capital: num(b.capital),
        })),
        runs: pastRuns.reverse().map((r) => ({
          runId: String(r.run_id), source: r.source === 'tool' ? ('tool' as const) : ('web' as const), product: String(r.product ?? 'classic'),
          startedAt: new Date(r.started_at).getTime(), lots: num(r.lots), started: num(r.sets_started), shipped: num(r.shipped), capital: num(r.capital),
          upgradeLevels: num(r.upgrade_levels),
        })),
        records: {
          mostShipped: await record('shipped DESC'),
          longest: await record('lots DESC'),
          mostProfit: await record('capital DESC'),
          bestWeek: bestWeek ? { runId: String(bestWeek.run_id), lotNo: num(bestWeek.lot_no), capital: num(bestWeek.capital) } : null,
        },
        defectTrend: topStations.map((t) => {
          const perBucket = buckets.map(() => 0);
          for (const row of trendRows) if (row.station === t.station && bucketIndex.has(String(row.b))) perBucket[bucketIndex.get(String(row.b))!] = num(row.defects);
          return { station: String(t.station), total: num(t.total), perBucket };
        }),
        // (Row variables here are not called `p`: the schema test reads `p.` as a column of v_product_output.)
        products: productRuns
          .map((row) => {
            const made = productSets.find((x) => x.product === row.product);
            const started = num(made?.sets);
            return {
              product: String(row.product), runs: num(row.runs), avgLots: Math.round(num(row.avg_lots) * 10) / 10, avgShipped: Math.round(num(row.avg_shipped)),
              yieldPct: started ? Math.round((1000 * num(made?.shipped)) / started) / 10 : 0, capital: num(row.capital),
            };
          })
          .sort((a, b) => b.capital - a.capital || a.product.localeCompare(b.product)),
      },
      insights: {
        outcomes: { good: num(out?.good), reworked: num(out?.reworked), scrapped: num(out?.scrapped), escaped: num(out?.escapes) },
        capital: num(out?.capital),
        throughput: perMinute.map((row) => ({ minute: num(row.m) * 60_000, sets: num(row.sets), shipped: num(row.shipped) })),
        runLengths: lengths.map((l) => ({ from: num(l.band), to: num(l.band) + RUN_BAND - 1, runs: num(l.runs) })),
        endReasons: reasons.map((x) => ({ reason: x.status === 'STOPPED' ? ('STOPPED' as const) : ('QUALITY_HOLD' as const), runs: num(x.runs) })),
        investment: invest.map((b) => ({
          from: num(b.band), to: num(b.band) + LEVEL_BAND - 1, runs: num(b.runs), avgShipped: Math.round(num(b.shipped)), avgLots: Math.round(num(b.lots) * 10) / 10,
        })),
        lines: lines.map((l) => ({ toolId: String(l.tool_id), runs: num(l.runs), shipped: num(l.shipped), capital: num(l.capital) })),
      },
    };
  }

  async leaderboard(): Promise<Leaderboard> {
    const weeks = await this.rows(
      `SELECT r.source AS source, COUNT(*) AS weeks, SUM(l.good + l.reworked) AS shipped
       FROM lots l JOIN runs r ON r.run_id = l.run_id GROUP BY r.source`,
    );
    const [who] = await this.rows(`SELECT SUM(source = 'web') AS runs, COUNT(DISTINCT NULLIF(player, '')) AS players FROM runs`);
    const best = await this.rows(
      `SELECT run_id, player, source, tool_id, product, shipped, lots, capital, started_at, ended_at
       FROM runs WHERE status <> 'RUNNING' ORDER BY shipped DESC, started_at, run_id LIMIT ?`,
      [LEADERBOARD_SIZE],
    );
    const web = weeks.find((w) => w.source === 'web');
    const tool = weeks.find((w) => w.source === 'tool');
    return {
      scope: 'server',
      weeksPlayed: num(web?.weeks),
      weeksByLines: num(tool?.weeks),
      runsPlayed: num(who?.runs),
      players: num(who?.players),
      setsShipped: num(web?.shipped),
      top: best.map((r, i) => ({
        rank: i + 1, runId: String(r.run_id), player: String(r.player ?? ''), source: r.source === 'tool' ? ('tool' as const) : ('web' as const),
        toolId: r.tool_id ? String(r.tool_id) : null, product: String(r.product), shipped: num(r.shipped), lots: num(r.lots), capital: num(r.capital),
        endedAt: new Date(r.ended_at ?? r.started_at).getTime(),
      })),
    };
  }

  async analytics(): Promise<Analytics> {
    const sets = await Promise.all(ROWSET_NAMES.map(async (name) => [name, (await this.rows(sqlOf(ROWSETS[name]))).map((r) => cleanRow(r))] as const));
    const log = await this.rows(`SELECT event_type AS type, COUNT(*) AS n FROM run_events GROUP BY event_type ORDER BY event_type`);
    // (Table names come from TABLE_NAMES, never from outside.)
    const counts = await Promise.all(TABLE_NAMES.map(async (table) => ({ table, rows: num((await this.rows(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n) })));
    return {
      generatedAt: Date.now(),
      rows: Object.fromEntries(sets) as Rowsets,
      eventLog: log.map((r) => ({ type: String(r.type), n: num(r.n) })),
      tables: counts,
    };
  }

  async close() {
    await this.db.close();
  }
}
