// The production image runs `npm ci --omit=dev` and copies only some folders
// (see the runtime stage of the Dockerfile). This walks the import graph from
// the image's entry points and fails when the code needs something the image
// will not have:
//   - a relative import outside the folders the Dockerfile copies
//   - a package that is only a devDependency (or not declared at all)
// It also fails on dependencies that nothing imports.
//
//   node ci/check-runtime-deps.ts

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const prod = new Set(Object.keys(pkg.dependencies ?? {}));
const dev = new Set(Object.keys(pkg.devDependencies ?? {}));
const errors: string[] = [];

// Folders the runtime stage copies: `COPY server ./server` and the like (not --from, not package files).
const dockerfile = readFileSync(join(ROOT, 'Dockerfile'), 'utf8');
const runtime = dockerfile.slice(dockerfile.search(/^FROM .* AS runtime$/m));
if (runtime.length === dockerfile.length && !/AS runtime/.test(dockerfile)) throw new Error('Dockerfile has no runtime stage');
const copied = [...runtime.matchAll(/^COPY (?!--)(\S+) \.\/(\S+)$/gm)]
  .map((m) => m[1])
  .filter((p) => !p.startsWith('package'))
  .map((p) => resolve(ROOT, p));
if (copied.length === 0) throw new Error('found no COPY lines in the runtime stage');

// Entry points: the image CMD, plus the line role docker-compose runs.
const cmd = /^CMD \[(.*)\]$/m.exec(runtime)?.[1].match(/"([^"]+\.ts)"/g)?.map((s) => s.slice(1, -1)) ?? [];
const compose = readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8');
const composeCmds = [...compose.matchAll(/command: \[(.*)\]/g)].flatMap((m) => m[1].match(/"([^"]+\.ts)"/g)?.map((s) => s.slice(1, -1)) ?? []);
const entries = [...new Set([...cmd, ...composeCmds])];
if (entries.length === 0) throw new Error('found no entry points');

const IMPORT = /^\s*(import|export)\s+(type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm;
const builtins = new Set(builtinModules);
const packageName = (spec: string) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
const inside = (file: string) => copied.some((d) => file === d || file.startsWith(d + sep));

const seen = new Set<string>();
const used = new Set<string>();
function walk(file: string, from: string) {
  if (seen.has(file)) return;
  seen.add(file);
  const rel = relative(ROOT, file);
  if (!existsSync(file)) return void errors.push(`${from} imports ${rel}, which does not exist`);
  if (!inside(file)) return void errors.push(`${from} imports ${rel}, which the Dockerfile runtime stage does not copy`);
  for (const m of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    if (m[2]) continue; // `import type` is erased before Node runs the file
    const spec = m[3] ?? m[4];
    if (spec.startsWith('.')) walk(resolve(dirname(file), spec), rel);
    else if (spec.startsWith('node:') || builtins.has(spec)) continue;
    else {
      const name = packageName(spec);
      used.add(name);
      if (dev.has(name)) errors.push(`${rel} imports ${name}, a devDependency: the image installs with --omit=dev`);
      else if (!prod.has(name)) errors.push(`${rel} imports ${name}, which package.json does not declare`);
    }
  }
}
for (const e of entries) walk(resolve(ROOT, e), 'Dockerfile/compose');

// Every production dependency must be used by something (the server or the front end bundle).
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}
const everywhere = new Set<string>();
for (const f of ['src', 'server', 'tools'].flatMap((d) => files(join(ROOT, d)))) {
  for (const m of readFileSync(f, 'utf8').matchAll(IMPORT)) {
    const spec = m[3] ?? m[4];
    if (!spec.startsWith('.') && !spec.startsWith('node:')) everywhere.add(packageName(spec));
  }
}
for (const d of prod) if (!everywhere.has(d)) errors.push(`dependency ${d} is never imported: drop it or move it to devDependencies`);

console.log(`runtime graph: ${seen.size} files from ${entries.join(', ')}; packages: ${[...used].sort().join(', ') || 'none'}`);
console.log(`image copies: ${copied.map((d) => relative(ROOT, d)).join(', ')}`);
if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('runtime dependencies OK');
