// Loads finished runs into the analytics node (docker-compose.yml: db-analytics).
//
//   cluster (InnoDB)            analytics node
//   mes.run_results  ◄─Spider── mes_analytics.run_results_link   a window, no data of its own
//                                        │  INSERT ... SELECT (new rows only)
//                                        ▼
//                               mes_analytics.run_results_cs     ColumnStore: the copy reports read
//
// The Spider table points at a replica (reads stay off the primary); when that
// node goes away the loader points it at another one. Everything it does is
// written to db-analytics-*.jsonl.

import type { DbLog } from '../cluster/dbLog.ts';

/** The columns of run_results, with their types in the Spider table (as in the cluster) and in ColumnStore (no ENUM there). */
export const RESULT_COLUMNS: readonly (readonly [name: string, link: string, columnstore: string])[] = [
  ['result_id', 'BIGINT UNSIGNED NOT NULL', 'BIGINT UNSIGNED'],
  ['run_id', 'VARCHAR(40) NOT NULL', 'VARCHAR(40)'],
  ['stack', 'VARCHAR(40) NOT NULL', 'VARCHAR(40)'],
  ['source', `ENUM('web', 'tool') NOT NULL`, 'VARCHAR(8)'],
  ['tool_id', 'VARCHAR(16) NULL', 'VARCHAR(16)'],
  ['product', 'VARCHAR(16) NOT NULL', 'VARCHAR(16)'],
  ['seed', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['upgrade_levels', 'SMALLINT UNSIGNED NOT NULL', 'SMALLINT UNSIGNED'],
  ['outcome', `ENUM('QUALITY_HOLD', 'STOPPED') NOT NULL`, 'VARCHAR(16)'],
  ['lots', 'SMALLINT UNSIGNED NOT NULL', 'SMALLINT UNSIGNED'],
  ['sets_started', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['good', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['reworked', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['scrapped', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['escapes', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['shipped', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['capital', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['defects', 'INT UNSIGNED NOT NULL', 'INT UNSIGNED'],
  ['line_yield_pct', 'DECIMAL(5, 1) NOT NULL', 'DECIMAL(5, 1)'],
  ['duration_ms', 'BIGINT UNSIGNED NOT NULL', 'BIGINT UNSIGNED'],
  ['started_at', 'DATETIME(3) NOT NULL', 'DATETIME(3)'],
  ['ended_at', 'DATETIME(3) NOT NULL', 'DATETIME(3)'],
  ['recorded_at', 'DATETIME(3) NOT NULL', 'DATETIME(3)'],
];

const NAMES = RESULT_COLUMNS.map((c) => c[0]).join(', ');

export const SERVER = 'mes_source';
export const LINK = 'run_results_link';
export const STORE = 'run_results_cs';

/** Rows younger than this are left for the next load: two runs that end at the same moment can be committed out of id order. */
export const SETTLE_SECONDS = 5;
export const BATCH = 5000;

export function serverSql(o: { host: string; port: number; database: string; user: string }): string {
  // The password is a parameter (?), everything else comes from our own settings.
  return `CREATE OR REPLACE SERVER ${SERVER} FOREIGN DATA WRAPPER mysql OPTIONS (HOST '${o.host}', PORT ${o.port}, DATABASE '${o.database}', USER '${o.user}', PASSWORD ?)`;
}

export const linkSql = () =>
  `CREATE OR REPLACE TABLE ${LINK} (\n${RESULT_COLUMNS.map((c) => `  ${c[0]} ${c[1]}`).join(',\n')},\n  PRIMARY KEY (result_id)\n) ENGINE = SPIDER COMMENT = 'wrapper "mysql", srv "${SERVER}", table "run_results"'`;

export const storeSql = () => `CREATE TABLE IF NOT EXISTS ${STORE} (\n${RESULT_COLUMNS.map((c) => `  ${c[0]} ${c[2]}`).join(',\n')}\n) ENGINE = ColumnStore`;

/** Reports over the ColumnStore copy, for BI tools and the soak tests. */
export const VIEWS: Record<string, string> = {
  // One line for each Docker stack (one stack for each test run).
  v_stack_results: `SELECT stack, COUNT(*) AS runs, SUM(lots) AS lots, SUM(sets_started) AS sets_started, SUM(shipped) AS shipped,
      SUM(scrapped) AS scrapped, SUM(escapes) AS escapes, SUM(defects) AS defects, SUM(capital) AS capital,
      ROUND(100 * SUM(shipped) / SUM(sets_started), 1) AS line_yield_pct, ROUND(AVG(lots), 1) AS avg_lots,
      MIN(started_at) AS first_start, MAX(ended_at) AS last_end
    FROM ${STORE} GROUP BY stack`,
  v_product_results: `SELECT product, outcome, COUNT(*) AS runs, SUM(sets_started) AS sets_started, SUM(shipped) AS shipped,
      ROUND(100 * SUM(shipped) / SUM(sets_started), 1) AS line_yield_pct, ROUND(AVG(lots), 1) AS avg_lots, SUM(capital) AS capital
    FROM ${STORE} GROUP BY product, outcome`,
};

/** A connection to the analytics node (mysql2 in main.ts, a fake in the tests). */
export interface Sql {
  query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
}

export interface SourceNode {
  name: string;
  /** null when the node cannot be reached. */
  readOnly: boolean | null;
}

/** Where the link should point: a replica (the first that answers), else the primary; null when no node answers. */
export function chooseSource(nodes: readonly SourceNode[], current: string | null): string | null {
  const up = nodes.filter((n) => n.readOnly !== null);
  const replicas = up.filter((n) => n.readOnly);
  // Stay where we are while it is still a replica that answers: every move reopens the link.
  if (current && replicas.some((n) => n.name === current)) return current;
  return replicas[0]?.name ?? up[0]?.name ?? null;
}

export interface LoaderOptions {
  analytics: Sql;
  /** How each cluster node is, asked fresh on every load. */
  nodes: () => Promise<SourceNode[]>;
  link: { port: number; database: string; user: string; password: string };
  log: DbLog;
}

export class AnalyticsLoader {
  private readonly o: LoaderOptions;
  private source: string | null = null;
  private ready = false;
  private lastError = '';
  /** Rows loaded since the start. */
  loaded = 0;

  constructor(o: LoaderOptions) {
    this.o = o;
  }

  /** Makes the ColumnStore table and the views (once). */
  private async prepare() {
    const { analytics, log } = this.o;
    await analytics.query(storeSql());
    for (const [name, select] of Object.entries(VIEWS)) await analytics.query(`CREATE OR REPLACE VIEW ${name} AS ${select}`);
    const engines = await analytics.query(`SELECT ENGINE AS engine FROM information_schema.ENGINES WHERE SUPPORT IN ('YES', 'DEFAULT') AND ENGINE IN ('Columnstore', 'SPIDER', 'InnoDB')`);
    log.add('ready', { tables: { [STORE]: 'ColumnStore', [LINK]: 'SPIDER' }, views: Object.keys(VIEWS), engines: engines.map((e) => String(e.engine)) });
    this.ready = true;
  }

  private async point(source: string) {
    const { analytics, link, log } = this.o;
    await analytics.query(serverSql({ host: source, port: link.port, database: link.database, user: link.user }), [link.password]);
    await analytics.query(linkSql());
    log.add('source', { node: source, was: this.source, via: `${LINK} (Spider)` });
    this.source = source;
  }

  /** One load: new finished runs from the cluster into ColumnStore. Returns the rows loaded; errors are logged, not thrown. */
  async load(): Promise<number> {
    const { analytics, log } = this.o;
    const t0 = Date.now();
    try {
      if (!this.ready) await this.prepare();
      const source = chooseSource(await this.o.nodes(), this.source);
      if (!source) throw new Error('no cluster node answers');
      if (source !== this.source) await this.point(source);
      const [{ last }] = await analytics.query(`SELECT COALESCE(MAX(result_id), 0) AS last FROM ${STORE}`);
      const [{ n }] = await analytics.query(
        `SELECT COUNT(*) AS n FROM ${LINK} WHERE result_id > ? AND recorded_at < NOW(3) - INTERVAL ${SETTLE_SECONDS} SECOND`,
        [Number(last)],
      );
      const rows = Math.min(Number(n), BATCH);
      if (rows > 0) {
        await analytics.query(
          `INSERT INTO ${STORE} (${NAMES}) SELECT ${NAMES} FROM ${LINK}
           WHERE result_id > ? AND recorded_at < NOW(3) - INTERVAL ${SETTLE_SECONDS} SECOND ORDER BY result_id LIMIT ${BATCH}`,
          [Number(last)],
        );
        const [{ total }] = await analytics.query(`SELECT COUNT(*) AS total FROM ${STORE}`);
        this.loaded += rows;
        log.add('loaded', { rows, afterResultId: Number(last), total: Number(total), source, ms: Date.now() - t0 });
      }
      if (this.lastError) log.add('recovered', { after: this.lastError });
      this.lastError = '';
      return rows;
    } catch (e) {
      const msg = (e as Error).message;
      // The same trouble is written down once, not on every load.
      if (msg !== this.lastError) log.add('load_failed', { error: msg, source: this.source });
      this.lastError = msg;
      // Point the link again next time: the node it used may be the one that went away.
      this.source = null;
      return 0;
    }
  }
}
