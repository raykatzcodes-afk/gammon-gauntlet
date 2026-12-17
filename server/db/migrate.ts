// Applies server/db/migrations/*.sql in name order, once each, and records
// them in schema_migrations. Runs at server start, so a deploy brings the
// schema up to date before any request is served.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';

const DIR = join(import.meta.dirname, 'migrations');

const LOCK_TIMEOUT_S = 60;

export async function migrate(pool: Pool, log: (s: string) => void = console.log): Promise<string[]> {
  // Two MES instances starting at once (a rolling deploy, --scale) would both see
  // a fresh database and both run 001. A named lock, held on one connection for
  // the whole run, makes the second wait and then find nothing left to do.
  const conn = await pool.getConnection();
  try {
    const [[lock]] = await conn.query<RowDataPacket[]>(`SELECT GET_LOCK(CONCAT('gg-migrate:', DATABASE()), ?) AS ok`, [LOCK_TIMEOUT_S]);
    if (Number(lock?.ok) !== 1) throw new Error(`could not get the migration lock within ${LOCK_TIMEOUT_S} s`);
    try {
      return await apply(conn, log);
    } finally {
      await conn.query(`SELECT RELEASE_LOCK(CONCAT('gg-migrate:', DATABASE()))`);
    }
  } finally {
    conn.release();
  }
}

async function apply(conn: PoolConnection, log: (s: string) => void): Promise<string[]> {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) NOT NULL PRIMARY KEY,
       applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
     )`,
  );
  const [rows] = await conn.query<RowDataPacket[]>('SELECT version FROM schema_migrations');
  const done = new Set(rows.map((r) => r.version as string));
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(DIR, file), 'utf8');
    // DDL commits implicitly in MariaDB, so each file should be safe to finish by hand if it stops halfway.
    await conn.query(sql);
    await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
    log(`migrated ${file}`);
    applied.push(file);
  }
  return applied;
}
