// Every test must run somewhere. The GitLab unit jobs each run one test file
// with a name filter (the AREA matrix in .gitlab-ci.yml), so a new test file,
// or a test group that was renamed, silently stops running there: the suite
// stays green because nothing ran. This fails when
//   - a *.test.ts file's group (top-level describe) is in no unit AREA,
//   - an AREA names a file that does not exist, or a filter that matches no group.
//
//
// An area that owns a whole file uses FILTER='.', so a describe added to that
// file later runs without touching .gitlab-ci.yml. Name groups in FILTER only
// where one file is split across several areas (sim.test.ts, secs.test.ts).
//
//   node ci/check-unit-areas.ts

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
// (A Windows checkout may have CRLF line ends; the patterns below expect LF.)
const lf = (text: string) => text.replace(/\r\n/g, '\n');
const ci = lf(readFileSync(join(ROOT, '.gitlab-ci.yml'), 'utf8'));

/** Test files that other jobs run whole (the seed soak, the database jobs), not the unit matrix. */
const ELSEWHERE: Record<string, string> = {
  'server/soak.test.ts': 'seed-soak',
  'server/db/migrate.test.ts': 'db-migrations',
  // Needs a Docker daemon, published ports and a shared folder on the same machine: the GitHub Actions docker job runs it.
  'server/db/cluster/failover.docker.test.ts': 'failover-drill (GitHub Actions)',
};
/** Groups that need a database and run in the database jobs. */
const NEEDS_DB = /MariaDbStore|\(set TEST_/;

export interface Area {
  area: string;
  tests: string;
  filter: RegExp;
}

/** The unit matrix: `area) TESTS=file; FILTER='regex' ;;` lines of the case block. */
export function areasOf(yml: string): Area[] {
  return [...yml.matchAll(/^\s*([a-z0-9-]+)\)\s+TESTS=(\S+);\s+FILTER='([^']+)'\s*;;/gm)].map((m) => ({ area: m[1], tests: m[2], filter: new RegExp(m[3]) }));
}

/** The names in the AREA: [...] list of the unit job. */
export function matrixOf(yml: string): string[] {
  const m = /^unit:\n[\s\S]*?- AREA: \[([^\]]+)\]/m.exec(yml);
  return m ? m[1].split(',').map((s) => s.trim()) : [];
}

/** Top-level describe names of a test file (describe, describe.each, describe.skip; names in quotes or backticks). */
export function groupsOf(src: string): string[] {
  return [...src.matchAll(/^(?:describe|suite)(?:\.\w+)?(?:\([^)]*\))?\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm)].map((m) => m[2]);
}

function testFiles(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f === 'dist' || f.startsWith('.')) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) testFiles(p, out);
    else if (f.endsWith('.test.ts') || f.endsWith('.test.tsx')) out.push(relative(ROOT, p).replaceAll('\\', '/'));
  }
  return out;
}

export function check(yml: string, files: Record<string, string>): string[] {
  const errors: string[] = [];
  const areas = areasOf(yml);
  const matrix = matrixOf(yml);
  if (areas.length === 0) errors.push('found no unit areas in .gitlab-ci.yml');
  for (const a of areas) if (!matrix.includes(a.area)) errors.push(`area ${a.area} has a case but is not in the AREA matrix: it never runs`);
  for (const name of matrix) if (!areas.some((a) => a.area === name)) errors.push(`AREA ${name} is in the matrix but has no case`);
  for (const a of areas) {
    const src = files[a.tests];
    if (src === undefined) errors.push(`area ${a.area} runs ${a.tests}, which does not exist`);
    else if (!groupsOf(src).some((g) => a.filter.test(g))) errors.push(`area ${a.area}: filter /${a.filter.source}/ matches no test group in ${a.tests}: the job would run nothing`);
  }
  for (const [file, src] of Object.entries(files)) {
    if (ELSEWHERE[file]) continue;
    const groups = groupsOf(src);
    if (groups.length === 0) errors.push(`${file}: no top-level describe found (the check cannot see what it holds)`);
    for (const g of groups) {
      if (NEEDS_DB.test(g)) continue;
      if (!areas.some((a) => a.tests === file && a.filter.test(g))) errors.push(`${file}: "${g}" is run by no unit area`);
    }
  }
  return errors;
}

/** Every test file of this checkout, by its path, with its text. */
export function repoTestFiles(): Record<string, string> {
  return Object.fromEntries(['src', 'server', 'tools', 'ci'].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => testFiles(join(ROOT, d))).map((f) => [f, lf(readFileSync(join(ROOT, f), 'utf8'))]));
}

/** The errors for this checkout: what CI's checks job prints (F-043 runs it in `npm test` too). */
export function checkRepo(): string[] {
  return check(ci, repoTestFiles());
}

if (import.meta.main ?? process.argv[1]?.endsWith('check-unit-areas.ts')) {
  const files = repoTestFiles();
  const errors = check(ci, files);
  console.log(`${Object.keys(files).length} test files, ${areasOf(ci).length} unit areas`);
  if (errors.length) {
    for (const e of errors) console.error(`ERROR ${e}`);
    process.exit(1);
  }
  console.log('every test group runs in a unit area');
}
