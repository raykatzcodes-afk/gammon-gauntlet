// Migrations against a real MariaDB/MySQL. Runs only when
// TEST_MIGRATE_DATABASE_URL points at a database it may DROP everything in
// (keep it separate from TEST_DATABASE_URL: the two test files run in parallel).
//
// Checks: a fresh database migrates, a second run is a no-op, a half-applied
// deploy (tables but no views) finishes, the view migration can be re-run by
// hand, the v_* reporting views keep the columns BI tools import, and the
// store works on the result.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import { migrate } from './migrate.ts';
import { MariaDbStore } from '../mes/mariaDbStore.ts';
import { REPORTING_VIEWS } from './reportingViews.ts';

const url = process.env.TEST_MIGRATE_DATABASE_URL;
const DIR = join(import.meta.dirname, 'migrations');

const VIEWS = REPORTING_VIEWS;
const TABLES = ['alarms', 'equipment', 'lot_defects', 'lots', 'run_events', 'run_kaizens', 'run_results', 'run_stations', 'runs', 'schema_migration_steps', 'schema_migrations'];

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

    it('carry on from the statement that failed when a file stops halfway (plan item 6)', async () => {
      // Its own tables, in the same throwaway database; the real migrations are already applied.
      const dir = await mkdtemp(join(tmpdir(), 'gg-migrations-'));
      const file = '900_half.sql';
      const good = `CREATE TABLE half_a (id INT PRIMARY KEY);
        ALTER TABLE half_a ADD COLUMN note VARCHAR(20) NOT NULL DEFAULT 'a;b';  -- a semicolon in a string, and one in a comment;
        CREATE TABLE half_b (id INT PRIMARY KEY);
        INSERT INTO half_b (id) VALUES (1), (2)`;
      try {
        // The third statement is broken: the file stops after two.
        await writeFile(join(dir, file), good.replace('CREATE TABLE half_b (id INT PRIMARY KEY)', 'CREATE TABLE half_b (id INT PRIMARY KEY oops)'));
        await expect(migrate(pool, quiet, dir)).rejects.toThrow(/900_half\.sql, statement 3 of 4 failed/);
        const version = async () => (await pool.query<RowDataPacket[]>('SELECT version FROM schema_migrations WHERE version = ?', [file]))[0].length;
        const steps = async () => (await pool.query<RowDataPacket[]>('SELECT step FROM schema_migration_steps WHERE version = ? ORDER BY step', [file]))[0].map((r) => Number(r.step));
        // Not recorded as done; the two statements that ran are noted.
        expect(await version()).toBe(0);
        expect(await steps()).toEqual([0, 1]);
        expect(await objects(pool, 'BASE TABLE')).toContain('half_a');
        expect(await objects(pool, 'BASE TABLE')).not.toContain('half_b');
        // Failing again changes nothing.
        await expect(migrate(pool, quiet, dir)).rejects.toThrow(/statement 3 of 4/);
        expect(await steps()).toEqual([0, 1]);
        // The file is put right: the rerun does only what was left, and does not trip over half_a or its column.
        await writeFile(join(dir, file), good);
        const said: string[] = [];
        expect(await migrate(pool, (l) => said.push(l), dir)).toEqual([file]);
        expect(said[0]).toMatch(/resuming 900_half\.sql: 2 of 4/);
        expect(await version()).toBe(1);
        expect(await steps()).toEqual([]);
        const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM half_b');
        expect(Number(rows[0].n)).toBe(2);
        expect(await migrate(pool, quiet, dir)).toEqual([]);
      } finally {
        await pool.query('DROP TABLE IF EXISTS half_a; DROP TABLE IF EXISTS half_b');
        await pool.query('DELETE FROM schema_migrations WHERE version = ?; DELETE FROM schema_migration_steps WHERE version = ?', [file, file]);
        await rm(dir, { recursive: true, force: true });
      }
    });

    it('a statement that took effect but was never noted is not tried twice', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'gg-migrations-'));
      const file = '901_unnoted.sql';
      try {
        await writeFile(join(dir, file), 'CREATE TABLE unnoted_a (id INT PRIMARY KEY); CREATE TABLE unnoted_b (id INT PRIMARY KEY); CREATE TABLE unnoted_c (id INT PRIMARY KEY)');
        // As if the server died right after the second statement ran: the table is there, only step 0 is noted.
        await pool.query('CREATE TABLE unnoted_a (id INT PRIMARY KEY); CREATE TABLE unnoted_b (id INT PRIMARY KEY)');
        await pool.query('INSERT INTO schema_migration_steps (version, step) VALUES (?, 0)', [file]);
        expect(await migrate(pool, quiet, dir)).toEqual([file]);
        expect(await objects(pool, 'BASE TABLE')).toEqual(expect.arrayContaining(['unnoted_a', 'unnoted_b', 'unnoted_c']));
      } finally {
        await pool.query('DROP TABLE IF EXISTS unnoted_a; DROP TABLE IF EXISTS unnoted_b; DROP TABLE IF EXISTS unnoted_c');
        await pool.query('DELETE FROM schema_migrations WHERE version = ?; DELETE FROM schema_migration_steps WHERE version = ?', [file, file]);
        await rm(dir, { recursive: true, force: true });
      }
    });

    // The newest NNN_reporting_views.sql holds every view as it stands (see 005's header).
    const viewsFile = async () => (await readdir(DIR)).filter((f) => /_reporting_views\.sql$/.test(f)).sort().at(-1)!;

    it('finish a deploy that stopped before the views', async () => {
      const file = await viewsFile();
      for (const v of Object.keys(VIEWS)) await pool.query(`DROP VIEW \`${v}\``);
      await pool.query('DELETE FROM schema_migrations WHERE version = ?', [file]);
      expect(await migrate(pool, quiet)).toEqual([file]);
      expect(await objects(pool, 'VIEW')).toEqual(Object.keys(VIEWS).sort());
    });

    it('let the view migration be re-run by hand', async () => {
      // Even after someone re-runs the first views file (which rolls three views back, F-012), the newest one puts everything right.
      await pool.query(await readFile(join(DIR, '002_reporting_views.sql'), 'utf8'));
      await pool.query(await readFile(join(DIR, await viewsFile()), 'utf8'));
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
