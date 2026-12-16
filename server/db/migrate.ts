// Applies server/db/migrations/*.sql in name order, once each, and records
// them in schema_migrations. Runs at server start, so a deploy brings the
// schema up to date before any request is served.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';

const DIR = join(import.meta.dirname, 'migrations');

export async function migrate(pool: Pool, log: (s: string) => void = console.log): Promise<string[]> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) NOT NULL PRIMARY KEY,
       applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
     )`,
  );
  const [rows] = await pool.query<RowDataPacket[]>('SELECT version FROM schema_migrations');
  const done = new Set(rows.map((r) => r.version as string));
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(DIR, file), 'utf8');
    // DDL commits implicitly in MariaDB, so each file should be safe to finish by hand if it stops halfway.
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
    log(`migrated ${file}`);
    applied.push(file);
  }
  return applied;
}
