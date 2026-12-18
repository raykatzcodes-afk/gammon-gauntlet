// License check from package-lock.json (lockfile v3 records each package's
// license). Production packages ship in the image and the bundle, so they must
// be permissive; dev-only tools may also be weak copyleft (MPL-2.0).
//
//   node ci/check-licenses.ts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PERMISSIVE = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'BlueOak-1.0.0', 'CC0-1.0', 'Unlicense', 'Python-2.0', 'CC-BY-4.0'];
const DEV_ALSO = ['MPL-2.0'];

interface Entry {
  version?: string;
  license?: string;
  dev?: boolean;
  devOptional?: boolean;
  link?: boolean;
}
const lock = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package-lock.json'), 'utf8')) as { lockfileVersion: number; packages: Record<string, Entry> };
if (lock.lockfileVersion < 2) throw new Error('need lockfile v2+ (license fields)');

/** True when an SPDX expression is satisfiable with the allowed ids (OR: any side, AND: both). */
function allowed(expr: string, ok: string[]): boolean {
  const e = expr.trim().replace(/^\((.*)\)$/, '$1');
  const or = e.split(/\s+OR\s+/);
  if (or.length > 1) return or.some((p) => allowed(p, ok));
  const and = e.split(/\s+AND\s+/);
  if (and.length > 1) return and.every((p) => allowed(p, ok));
  return ok.includes(e.replace(/\+$/, ''));
}

const problems: string[] = [];
const tally = new Map<string, number>();
for (const [path, p] of Object.entries(lock.packages)) {
  if (path === '' || p.link) continue;
  const name = path.replace(/^.*node_modules\//, '');
  const prod = !p.dev && !p.devOptional;
  const license = p.license ?? '';
  tally.set(`${license || 'NONE'}${prod ? '' : ' (dev)'}`, (tally.get(`${license || 'NONE'}${prod ? '' : ' (dev)'}`) ?? 0) + 1);
  if (!license) problems.push(`${name}@${p.version}: no license in the lockfile`);
  else if (!allowed(license, prod ? PERMISSIVE : [...PERMISSIVE, ...DEV_ALSO])) {
    problems.push(`${name}@${p.version}: ${license} is not allowed for a ${prod ? 'production' : 'dev'} dependency`);
  }
}

for (const [k, n] of [...tally].sort()) console.log(`${String(n).padStart(4)}  ${k}`);
if (problems.length) {
  for (const p of problems) console.error(`ERROR ${p}`);
  process.exit(1);
}
console.log('licenses OK');
