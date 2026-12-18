// Which table goes to which storage engine, and the pieces of the analytics
// loader that need no database (the real thing runs in docker compose).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DbLog } from './cluster/dbLog.ts';
import { ENGINE_LAYOUT, plan } from './engines.ts';
import { AnalyticsLoader, chooseSource, linkSql, RESULT_COLUMNS, serverSql, storeSql, type Sql } from './analytics/loader.ts';

const migration = readFileSync(join(import.meta.dirname, 'migrations', '006_run_results.sql'), 'utf8');

describe('storage engines', () => {
  const tables = { runs: 'InnoDB', run_results: 'InnoDB', run_events: 'InnoDB' };

  it('moves the event log to MyRocks where the server has it, and nothing else', () => {
    const { move, skip } = plan(['InnoDB', 'ROCKSDB', 'SPIDER'], tables);
    expect(move.map((c) => `${c.table} -> ${c.engine}`)).toEqual(['run_events -> ROCKSDB']);
    expect(skip).toEqual([]);
  });

  it('leaves everything in InnoDB on a plain MariaDB or MySQL', () => {
    const { move, skip } = plan(['InnoDB', 'MyISAM'], tables);
    expect(move).toEqual([]);
    expect(skip.map((c) => c.table)).toEqual(['run_events']);
  });

  it('does nothing the second time', () => {
    expect(plan(['InnoDB', 'RocksDB'], { ...tables, run_events: 'ROCKSDB' }).move).toEqual([]);
  });

  it('does not ask for a table that is not there yet', () => {
    expect(plan(['ROCKSDB'], { runs: 'InnoDB' })).toEqual({ move: [], skip: [] });
  });

  it('every table it moves is created by a migration, with the binary-collated keys MyRocks needs', () => {
    for (const c of ENGINE_LAYOUT) expect(migration).toContain(`CREATE TABLE ${c.table} (`);
    const events = /CREATE TABLE run_events \(([\s\S]*?)\) ENGINE/.exec(migration)![1];
    // MyRocks refuses an index on text that is not binary-collated, and has no foreign keys.
    expect(events).toMatch(/run_id\s+VARCHAR\(40\)\s+CHARACTER SET latin1 COLLATE latin1_bin/);
    expect(events).not.toMatch(/FOREIGN KEY/);
  });
});

describe('analytics loader', () => {
  it('copies exactly the columns run_results has, in order', () => {
    const body = /CREATE TABLE run_results \(([\s\S]*?)\n {2}PRIMARY KEY/.exec(migration)![1];
    const columns = body.split('\n').map((l) => /^\s+(\w+)\s/.exec(l)?.[1]).filter(Boolean);
    expect(RESULT_COLUMNS.map((c) => c[0])).toEqual(columns);
  });

  it('makes a Spider window onto the cluster and a ColumnStore table to load into', () => {
    expect(linkSql()).toMatch(/ENGINE = SPIDER COMMENT = 'wrapper "mysql", srv "mes_source", table "run_results"'/);
    expect(storeSql()).toMatch(/ENGINE = ColumnStore$/);
    // ColumnStore has no ENUM, no keys and no NOT NULL defaults to speak of: plain columns only.
    expect(storeSql()).not.toMatch(/ENUM|PRIMARY KEY|NOT NULL/);
    // The password is never written into the statement.
    expect(serverSql({ host: 'db-2', port: 3306, database: 'mes', user: 'gg_link' })).toBe(
      "CREATE OR REPLACE SERVER mes_source FOREIGN DATA WRAPPER mysql OPTIONS (HOST 'db-2', PORT 3306, DATABASE 'mes', USER 'gg_link', PASSWORD ?)",
    );
  });

  it('reads from a backup node, stays on it while it answers, and moves when it does not', () => {
    const nodes = [{ name: 'db-1', readOnly: false }, { name: 'db-2', readOnly: true }, { name: 'db-3', readOnly: true }];
    expect(chooseSource(nodes, null)).toBe('db-2');
    expect(chooseSource(nodes, 'db-3')).toBe('db-3');
    expect(chooseSource([{ name: 'db-1', readOnly: false }, { name: 'db-2', readOnly: null }, { name: 'db-3', readOnly: true }], 'db-2')).toBe('db-3');
    // No backup answers: the primary will do.
    expect(chooseSource([{ name: 'db-1', readOnly: false }, { name: 'db-2', readOnly: null }], 'db-2')).toBe('db-1');
    expect(chooseSource([{ name: 'db-1', readOnly: null }], null)).toBeNull();
  });

  /** An analytics node that remembers what it was sent and holds `inCluster` results behind the link. */
  function fake(inCluster: number) {
    const sent: string[] = [];
    let stored = 0;
    const state = { inCluster, failNext: '' };
    const sql: Sql = {
      async query(text) {
        sent.push(text.replace(/\s+/g, ' ').slice(0, 60));
        if (state.failNext && /FROM run_results_link/.test(text)) {
          const msg = state.failNext;
          state.failNext = '';
          throw new Error(msg);
        }
        if (/^SELECT COALESCE\(MAX\(result_id\)/.test(text)) return [{ last: stored }];
        if (/^SELECT COUNT\(\*\) AS n FROM run_results_link/.test(text)) return [{ n: state.inCluster - stored }];
        if (/^INSERT INTO run_results_cs/.test(text)) stored = state.inCluster;
        if (/^SELECT COUNT\(\*\) AS total/.test(text)) return [{ total: stored }];
        if (/information_schema\.ENGINES/.test(text)) return [{ engine: 'Columnstore' }, { engine: 'SPIDER' }];
        return [];
      },
    };
    return { sql, sent, state, stored: () => stored };
  }

  it('loads only the runs it does not have yet, and logs what it did', async () => {
    const f = fake(6);
    const log = new DbLog({ src: 'db-analytics' });
    let nodes = [{ name: 'db-1', readOnly: false as boolean | null }, { name: 'db-2', readOnly: true as boolean | null }, { name: 'db-3', readOnly: true as boolean | null }];
    const loader = new AnalyticsLoader({ analytics: f.sql, nodes: async () => nodes, link: { port: 3306, database: 'mes', user: 'gg_link', password: 'secret' }, log });

    expect(await loader.load()).toBe(6);
    expect(await loader.load()).toBe(0); // nothing new
    f.state.inCluster = 9;
    expect(await loader.load()).toBe(3);
    expect(loader.loaded).toBe(9);
    expect(log.kinds()).toEqual(['ready', 'source', 'loaded', 'loaded']);
    expect(log.entries[1]).toMatchObject({ node: 'db-2', was: null });
    expect(log.entries[3]).toMatchObject({ rows: 3, afterResultId: 6, total: 9, source: 'db-2' });
    expect(JSON.stringify(log.entries)).not.toContain('secret');

    // The backup it read from goes away: the link is pointed at the next one.
    nodes = [nodes[0], { name: 'db-2', readOnly: null }, nodes[2]];
    f.state.inCluster = 10;
    expect(await loader.load()).toBe(1);
    expect(log.entries.at(-2)).toMatchObject({ kind: 'source', node: 'db-3', was: 'db-2' });
  });

  it('says once that a load failed, and that it recovered', async () => {
    const f = fake(2);
    const log = new DbLog({ src: 'db-analytics' });
    const loader = new AnalyticsLoader({ analytics: f.sql, nodes: async () => [{ name: 'db-2', readOnly: true }], link: { port: 3306, database: 'mes', user: 'gg_link', password: 'x' }, log });
    f.state.failNext = "Unable to connect to foreign data source: db-2";
    expect(await loader.load()).toBe(0);
    expect(await loader.load()).toBe(2);
    expect(log.kinds()).toEqual(['ready', 'source', 'load_failed', 'source', 'loaded', 'recovered']);
  });
});
