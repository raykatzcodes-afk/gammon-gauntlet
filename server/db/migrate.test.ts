// Migrations against a real MariaDB/MySQL. Runs only when
// TEST_MIGRATE_DATABASE_URL points at a database it may DROP everything in
// (keep it separate from TEST_DATABASE_URL: the two test files run in parallel).
//
// Checks: a fresh database migrates, a second run is a no-op, a half-applied
// deploy (tables but no views) finishes, the view migration can be re-run by
// hand, the v_* reporting views keep the columns BI tools import, and the
// store works on the result.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import { migrate } from './migrate.ts';
import { MariaDbStore } from '../mes/mariaDbStore.ts';
import { REPORTING_VIEWS } from './reportingViews.ts';

const url = process.env.TEST_MIGRATE_DATABASE_URL;
const DIR = join(import.meta.dirname, 'migrations');

const VIEWS = REPORTING_VIEWS;
const TABLES = ['alarms', 'equipment', 'lot_defects', 'lots', 'run_kaizens', 'runs', 'schema_migrations'];

async function objects(pool: Pool, type: 'BASE TABLE' | 'VIEW'): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = ?',
    [type],
  );
  return rows.map((r) => String(r.name)).sort();
}

async function wipe(pool: Pool) {
  for (const v of await objects(pool, 'VIEW')) await pool.query(`DROP VIEW \`${v}\``);
  const tables = await objects(pool, 'BASE TABLE');
  await pool.query(`SET FOREIGN_KEY_CHECKS = 0; ${tables.map((t) => `DROP TABLE \`${t}\`;`).join(' ')} SET FOREIGN_KEY_CHECKS = 1;`);
}

if (url) {
  describe('migrations', () => {
    let pool: Pool;
    const quiet = () => {};

    beforeAll(async () => {
      pool = mysql.createPool({ uri: url, connectionLimit: 2, multipleStatements: true, timezone: 'Z' });
      await wipe(pool);
    });
    afterAll(async () => pool && (await pool.end()));

    it('build a fresh database', async () => {
      const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
      expect(await migrate(pool, quiet)).toEqual(files);
      expect(await objects(pool, 'BASE TABLE')).toEqual(TABLES);
      expect(await objects(pool, 'VIEW')).toEqual(Object.keys(VIEWS).sort());
      const [rows] = await pool.query<RowDataPacket[]>('SELECT version FROM schema_migrations ORDER BY version');
      expect(rows.map((r) => r.version)).toEqual(files);
    });

    it('do nothing the second time', async () => {
      expect(await migrate(pool, quiet)).toEqual([]);
      expect(await objects(pool, 'BASE TABLE')).toEqual(TABLES);
    });

    it('finish a deploy that stopped after the tables', async () => {
      for (const v of Object.keys(VIEWS)) await pool.query(`DROP VIEW \`${v}\``);
      await pool.query(`DELETE FROM schema_migrations WHERE version = '002_reporting_views.sql'`);
      expect(await migrate(pool, quiet)).toEqual(['002_reporting_views.sql']);
      expect(await objects(pool, 'VIEW')).toEqual(Object.keys(VIEWS).sort());
    });

    it('let the view migration be re-run by hand', async () => {
      await pool.query(await readFile(join(DIR, '002_reporting_views.sql'), 'utf8'));
      expect(await objects(pool, 'VIEW')).toEqual(Object.keys(VIEWS).sort());
    });

    it.each(Object.entries(VIEWS))('keep the %s columns BI tools import', async (view, columns) => {
      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [view],
      );
      expect(rows.map((r) => String(r.name))).toEqual(columns);
      // And they can be queried, empty or not.
      await pool.query(`SELECT * FROM \`${view}\` LIMIT 1`);
    });

    it('survive two MES instances migrating a fresh database at the same time', async () => {
      await wipe(pool);
      const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
      const other = mysql.createPool({ uri: url, connectionLimit: 2, multipleStatements: true, timezone: 'Z' });
      try {
        const [a, b] = await Promise.all([migrate(pool, quiet), migrate(other, quiet)]);
        // Each file applied exactly once, by one of them.
        expect([...a, ...b].sort()).toEqual(files);
      } finally {
        await other.end();
      }
      const [rows] = await pool.query<RowDataPacket[]>('SELECT version FROM schema_migrations ORDER BY version');
      expect(rows.map((r) => r.version)).toEqual(files);
      expect(await objects(pool, 'VIEW')).toEqual(Object.keys(VIEWS).sort());
    });

    it('leave a schema the store can use', async () => {
      const store = await MariaDbStore.connect(url);
      try {
        const at = Date.UTC(2026, 11, 16, 12);
        await store.record({ type: 'RUN_STARTED', runId: 'mig-1', seed: 0xffffffff, source: 'tool', toolId: 'LINE-99', upgradeLevels: 45, at });
        await store.record({
          type: 'LOT_COMPLETED', runId: 'mig-1', lotNo: 1, sets: 13, good: 0, reworked: 0, scrapped: 3, escaped: 10,
          capital: -400, cycleMs: 86_400_000, defects: [{ station: 'PACK', code: 'BOX_DAMAGE', count: 13 }], at,
        });
        await store.record({ type: 'RUN_ENDED', runId: 'mig-1', reason: 'STOPPED', lots: 1, shipped: 0, capital: 0, kaizens: [], at });
        const d = await store.dashboard();
        expect(d.kpis).toMatchObject({ runsStarted: 1, lotsCompleted: 1, setsStarted: 13, escapePct: 76.9 });
        expect(d.highScores[0]).toMatchObject({ runId: 'mig-1', status: 'STOPPED', capital: 0 });
        const [[daily]] = await pool.query<RowDataPacket[]>('SELECT * FROM v_daily_output');
        expect(Number(daily.returns)).toBe(10);
      } finally {
        await store.close();
      }
    });
  });
} else {
  describe.skip('migrations (set TEST_MIGRATE_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
}
