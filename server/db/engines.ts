// Which storage engine each kind of data lives in, and the start-up step that
// puts it there. The migrations create every table as InnoDB, which every
// MariaDB and MySQL has; on a server that has more engines (the cluster image,
// docker/db) the MES moves the tables that gain from one.
//
//   InnoDB       runs, lots, defects, kaizens, equipment, alarms, run_results:
//                rows that are read back, joined and updated, in transactions
//   MyRocks      run_events: every event as it arrived, written once and rarely
//                read. An LSM tree takes inserts cheaply and compresses well
//   ColumnStore  mes_analytics.run_results_cs on the analytics node: finished runs
//                stored column by column, for sums over many runs (server/db/analytics/)
//   Spider       mes_analytics.run_results_link on the analytics node: no data of
//                its own, a window onto run_results in the cluster, which the
//                ColumnStore table is loaded through

import type { Pool, RowDataPacket } from 'mysql2/promise';

export interface EngineChoice {
  table: string;
  /** The engine's name as information_schema.ENGINES gives it. */
  engine: string;
  why: string;
}

/** Tables of the MES database that move off InnoDB when the server has the engine. */
export const ENGINE_LAYOUT: readonly EngineChoice[] = [
  { table: 'run_events', engine: 'ROCKSDB', why: 'append-only event log: cheap inserts, good compression' },
];

export interface EngineReport {
  /** Engines the server can use. */
  available: string[];
  /** Every base table of the MES database and the engine it is in now. */
  tables: Record<string, string>;
  /** Tables this call moved. */
  moved: { table: string; from: string; to: string; ms: number }[];
  /** Wanted moves the server cannot do (it lacks the engine). */
  skipped: { table: string; engine: string }[];
}

/** What to move: wanted engine available and the table not in it yet. Pure, for the tests. */
export function plan(available: readonly string[], tables: Record<string, string>, layout: readonly EngineChoice[] = ENGINE_LAYOUT) {
  const has = new Set(available.map((e) => e.toUpperCase()));
  const move: EngineChoice[] = [];
  const skip: EngineChoice[] = [];
  for (const c of layout) {
    const now = tables[c.table];
    if (now === undefined) continue;
    if (!has.has(c.engine.toUpperCase())) skip.push(c);
    else if (now.toUpperCase() !== c.engine.toUpperCase()) move.push(c);
  }
  return { move, skip };
}

/** Moves the tables of ENGINE_LAYOUT to their engines where the server has them. Safe to call at every start. */
export async function applyEngineLayout(pool: Pool, log: (s: string) => void = console.log): Promise<EngineReport> {
  const [engines] = await pool.query<RowDataPacket[]>(`SELECT ENGINE AS engine FROM information_schema.ENGINES WHERE SUPPORT IN ('YES', 'DEFAULT')`);
  const available = engines.map((e) => String(e.engine));
  const read = async () => {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`,
    );
    return Object.fromEntries(rows.map((r) => [String(r.name), String(r.engine)]));
  };
  const before = await read();
  const { move, skip } = plan(available, before);
  const moved: EngineReport['moved'] = [];
  for (const c of move) {
    const t0 = Date.now();
    // The table name comes from ENGINE_LAYOUT above, never from outside.
    await pool.query(`ALTER TABLE \`${c.table}\` ENGINE = ${c.engine}`);
    moved.push({ table: c.table, from: before[c.table], to: c.engine, ms: Date.now() - t0 });
    log(`moved ${c.table} from ${before[c.table]} to ${c.engine} (${c.why})`);
  }
  for (const c of skip) log(`${c.table} stays in ${before[c.table]}: this server has no ${c.engine}`);
  return { available, tables: moved.length ? await read() : before, moved, skipped: skip.map((c) => ({ table: c.table, engine: c.engine })) };
}
