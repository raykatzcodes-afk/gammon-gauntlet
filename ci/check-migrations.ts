// Static checks on server/db/migrations, no database needed:
//   - files are NNN_lower_snake.sql, numbered 001, 002, ... with no gap or duplicate
//     (two branches that both add 003 collide here, not at deploy time)
//   - each ends with a newline and has no non-ASCII bytes outside comments
//   - destructive statements (DROP TABLE/COLUMN, TRUNCATE) need an
//     "-- allow-destructive: <reason>" comment
//   - migrations already on the base branch are never edited or deleted:
//     migrate.ts applies each file once by name, so an edit never reaches an
//     existing database. Set MIGRATIONS_BASE (a git ref) to check this; GitLab
//     merge requests set it from CI_MERGE_REQUEST_DIFF_BASE_SHA.
//
//   node ci/check-migrations.ts

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DIR = 'server/db/migrations';
const errors: string[] = [];

const files = readdirSync(join(ROOT, DIR)).filter((f) => !f.startsWith('.')).sort();
files.forEach((f, i) => {
  const want = String(i + 1).padStart(3, '0');
  if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(f)) errors.push(`${f}: name must be NNN_lower_snake.sql`);
  else if (!f.startsWith(`${want}_`)) errors.push(`${f}: expected number ${want} (gap or duplicate)`);
  const sql = readFileSync(join(ROOT, DIR, f), 'utf8');
  if (!sql.endsWith('\n')) errors.push(`${f}: does not end with a newline`);
  const code = sql.replace(/--.*$/gm, '');
  if ([...code].some((c) => c.charCodeAt(0) > 0x7f)) errors.push(`${f}: non-ASCII characters outside comments`);
  if (/\b(DROP\s+(TABLE|COLUMN|DATABASE|SCHEMA)|TRUNCATE)\b/i.test(code) && !/--\s*allow-destructive:/i.test(sql)) {
    errors.push(`${f}: destructive statement without an "-- allow-destructive: <reason>" comment`);
  }
});

const base = process.env.MIGRATIONS_BASE;
if (base) {
  const changed = execFileSync('git', ['diff', '--name-status', `${base}...HEAD`, '--', DIR], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  for (const line of changed) {
    const [status, ...paths] = line.split('\t');
    if (status !== 'A') errors.push(`${paths.join(' -> ')}: ${status} since ${base}; applied migrations are immutable, add a new file instead`);
  }
  console.log(`compared with ${base}: ${changed.length} change(s) under ${DIR}`);
} else {
  console.log('MIGRATIONS_BASE not set: skipping the immutability check');
}

console.log(`${files.length} migration(s): ${files.join(', ')}`);
if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('migrations OK');
