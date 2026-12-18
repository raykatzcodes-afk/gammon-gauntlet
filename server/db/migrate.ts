// Applies server/db/migrations/*.sql in name order, once each, and records
// them in schema_migrations. Runs at server start, so a deploy brings the
// schema up to date before any request is served.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';

const DIR = join(import.meta.dirname, 'migrations');

const LOCK_TIMEOUT_S = 60;

/**
 * Splits a migration file into its statements: at each `;` that is not inside a
 * string, a backticked name or a comment. Comments are dropped.
 */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const two = sql.slice(i, i + 2);
    if (two === '--' || c === '#') {
      while (i < sql.length && sql[i] !== '\n') i++;
    } else if (two === '/*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? sql.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      // A quoted run, with doubled quotes and backslash escapes left inside it.
      let j = i + 1;
      while (j < sql.length && (sql[j] !== c || sql[j + 1] === c)) j += sql[j] === '\\' || sql[j] === c ? 2 : 1;
      cur += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i++;
    } else {
      cur += c;
      i++;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** MariaDB/MySQL errors that mean "this was already done": the table, column, key or primary key is already there, or already gone. */
const ALREADY_DONE = new Set([1050, 1060, 1061, 1068, 1091]);

export async function migrate(pool: Pool, log: (s: string) => void = console.log, dir: string = DIR): Promise<string[]> {
  // Two MES instances starting at once (a rolling deploy, --scale) would both see
  // a fresh database and both run 001. A named lock, held on one connection for
  // the whole run, makes the second wait and then find nothing left to do.
  const conn = await pool.getConnection();
  try {
    const [[lock]] = await conn.query<RowDataPacket[]>(`SELECT GET_LOCK(CONCAT('gg-migrate:', DATABASE()), ?) AS ok`, [LOCK_TIMEOUT_S]);
    if (Number(lock?.ok) !== 1) throw new Error(`could not get the migration lock within ${LOCK_TIMEOUT_S} s`);
    try {
      return await apply(conn, log, dir);
    } finally {
      await conn.query(`SELECT RELEASE_LOCK(CONCAT('gg-migrate:', DATABASE()))`);
    }
  } finally {
    conn.release();
  }
}

async function apply(conn: PoolConnection, log: (s: string) => void, dir: string): Promise<string[]> {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) NOT NULL PRIMARY KEY,
       applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
     )`,
  );
  // How far a file got, statement by statement. DDL commits on its own in MariaDB and MySQL, so a file that
  // stops halfway cannot be rolled back; this lets the next start carry on from the statement that failed.
  // A file's rows are removed once the file is recorded in schema_migrations.
  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migration_steps (
       version VARCHAR(64) NOT NULL,
       step INT NOT NULL,
       applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
       PRIMARY KEY (version, step)
     )`,
  );
  const [rows] = await conn.query<RowDataPacket[]>('SELECT version FROM schema_migrations');
  const done = new Set(rows.map((r) => r.version as string));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const statements = splitStatements(await readFile(join(dir, file), 'utf8'));
    const [steps] = await conn.query<RowDataPacket[]>('SELECT step FROM schema_migration_steps WHERE version = ?', [file]);
    const stepsDone = new Set(steps.map((r) => Number(r.step)));
    const resumed = stepsDone.size > 0;
    if (resumed) log(`resuming ${file}: ${stepsDone.size} of ${statements.length} statements were applied before it stopped`);
    let first = true;
    for (let i = 0; i < statements.length; i++) {
      if (stepsDone.has(i)) continue;
      try {
        await conn.query(statements[i]);
      } catch (e) {
        // The one gap left: a statement that took effect just before the server died, so it was never noted.
        // On a resume, the first statement tried may fail because it is already done; that is not an error.
        const errno = (e as { errno?: number }).errno;
        if (!(resumed && first && errno !== undefined && ALREADY_DONE.has(errno))) {
          throw new Error(`${file}, statement ${i + 1} of ${statements.length} failed: ${(e as Error).message}`, { cause: e });
        }
        log(`${file}: statement ${i + 1} was already applied`);
      }
      first = false;
      await conn.query('INSERT INTO schema_migration_steps (version, step) VALUES (?, ?)', [file, i]);
    }
    await conn.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
    await conn.query('DELETE FROM schema_migration_steps WHERE version = ?', [file]);
    log(`migrated ${file}`);
    applied.push(file);
  }
  return applied;
}
