// A Docker stack for each run (see tools/stackCore.ts and docker-compose.yml).
//
//   npm run stack -- up soak-1                  start a stack named soak-1 on its own ports
//   npm run stack -- up soak-1 --lines 5 --no-analytics --build
//   npm run stack -- ps soak-1                  its containers
//   npm run stack -- list                       every stack started from here, with its ports
//   npm run stack -- logs soak-1 [service]      container logs
//   npm run stack -- down soak-1                stop it and delete its volumes (the shared folder stays)
//   npm run stack -- down soak-1 --purge        ... and delete its shared folder too
//
// Without a name the stack is "default": the ports written in docker-compose.yml.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { APP_IMAGES, APP_SOURCES, sharedFolders, staleImages, allPorts, chooseSlot, composeArgs, DEFAULT_STACK, describeStack, portsFor, stackEnv, stackFor, stackName, upArgs, type Stack, type UpOptions } from './stackCore.ts';

const ROOT = join(import.meta.dirname, '..');
const SHARED = join(ROOT, 'shared');
const fileOf = (name: string) => join(SHARED, name, 'stack.json');

/** Stacks started from here that still have their shared folder. */
export function knownStacks(): Stack[] {
  if (!existsSync(SHARED)) return [];
  return readdirSync(SHARED)
    .filter((d) => existsSync(fileOf(d)))
    .map((d) => JSON.parse(readFileSync(fileOf(d), 'utf8')) as Stack);
}

/** True when nothing listens on the port (on any address). */
function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '0.0.0.0', () => s.close(() => resolve(true)));
  });
}

/** The stack of a run: the one it already has, else a new one on the first free port range. */
export async function resolveStack(run: string): Promise<Stack> {
  const name = stackName(run);
  if (existsSync(fileOf(name))) return JSON.parse(readFileSync(fileOf(name), 'utf8')) as Stack;
  const taken = knownStacks().map((s) => s.slot);
  // Ask the operating system which of the candidate ports are free, then let the core choose.
  const free = new Map<number, boolean>();
  for (let slot = 1; slot <= 12; slot++) for (const p of allPorts(portsFor(slot))) free.set(p, await portFree(p));
  const stack = stackFor(name, chooseSlot(name, taken, (p) => free.get(p) ?? true));
  mkdirSync(join(SHARED, name), { recursive: true });
  writeFileSync(fileOf(name), JSON.stringify({ ...stack, createdAt: new Date().toISOString() }, null, 2) + '\n');
  return stack;
}

/** Runs docker for a stack; returns its exit code and, when `quiet`, what it printed. */
export function docker(s: Stack, args: string[], quiet = false): { code: number; out: string } {
  const r = spawnSync('docker', args, { cwd: ROOT, env: { ...process.env, ...stackEnv(s) }, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' });
  if (r.error) throw new Error(`could not run docker: ${r.error.message}`);
  return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** When each app image was built (undefined: never). */
function imagesBuiltAt(): Record<string, number | undefined> {
  const at: Record<string, number | undefined> = {};
  for (const image of APP_IMAGES) {
    const r = spawnSync('docker', ['image', 'inspect', image, '--format', '{{.Created}}'], { cwd: ROOT, encoding: 'utf8' });
    const t = r.status === 0 ? Date.parse(r.stdout.trim()) : NaN;
    at[image] = Number.isNaN(t) ? undefined : t;
  }
  return at;
}

/** When the code that goes into the images last changed: now if there is uncommitted work on it, else its last commit. */
function sourceChangedAt(): number {
  const git = (...args: string[]) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  const dirty = git('status', '--porcelain', '--', ...APP_SOURCES);
  if (dirty.status === 0 && dirty.stdout.trim()) return Date.now();
  const last = git('log', '-1', '--format=%ct', '--', ...APP_SOURCES);
  const t = Number(last.stdout.trim());
  return last.status === 0 && t > 0 ? t * 1000 : 0; // no git: nothing to compare with
}

export async function up(run: string, o: UpOptions = {}, quiet = false): Promise<Stack> {
  const s = await resolveStack(run);
  // An image older than the code is rebuilt: Docker would start it as it is and say nothing (F-024).
  if (!o.build) {
    const stale = staleImages(imagesBuiltAt(), sourceChangedAt());
    if (stale.length > 0) {
      if (!quiet) console.log(`${stale.join(' and ')} ${stale.length > 1 ? 'are' : 'is'} older than the code: building first`);
      o = { ...o, build: true };
    }
  }
  // Ours before Docker can make them root's (F-021).
  for (const dir of sharedFolders(s)) mkdirSync(join(ROOT, dir), { recursive: true });
  const r = docker(s, upArgs(s, o), quiet);
  if (r.code !== 0) throw new Error(`docker compose up failed for stack ${s.name}\n${r.out}`);
  return s;
}

/** Stops a stack and deletes its containers and volumes. The shared folder (logs, backups) stays unless `purge`. */
export async function down(run: string, purge = false, quiet = false): Promise<void> {
  const s = await resolveStack(run);
  docker(s, composeArgs(s, 'down', '-v', '--remove-orphans'), quiet);
  if (purge) purgeShared(s);
  else rmSync(fileOf(s.name), { force: true }); // the ports are free again; the logs and backups are kept
}

/** Deletes a stack's shared folder. On Linux the containers' files in it are root's: then a container deletes them. */
function purgeShared(s: Stack) {
  const dir = join(SHARED, s.name);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    if (!['EACCES', 'EPERM', 'ENOTEMPTY'].includes((e as { code?: string }).code ?? '')) throw e;
    spawnSync('docker', ['run', '--rm', '--user', 'root', '--entrypoint', 'sh', '-v', `${SHARED}:/shared`, 'gammon-gauntlet:local', '-c', `rm -rf '/shared/${s.name}'`], { stdio: 'ignore' });
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Waits until the stack's API answers (through the front end, so both are up). */
export async function waitReady(s: Stack, limitMs = 240_000): Promise<void> {
  const until = Date.now() + limitMs;
  let last = '';
  while (Date.now() < until) {
    try {
      const r = await fetch(`http://127.0.0.1:${s.ports.web}/api/health`, { signal: AbortSignal.timeout(3000) });
      if (r.ok) return;
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`stack ${s.name} did not answer on port ${s.ports.web} within ${limitMs / 1000} s (${last})`);
}

if (import.meta.main ?? process.argv[1]?.endsWith('stack.ts')) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = rest.filter((a) => a.startsWith('--'));
  const words = rest.filter((a) => !a.startsWith('--'));
  const flag = (name: string) => flags.includes(`--${name}`);
  const value = (name: string) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const run = (flag('lines') ? words.filter((w) => w !== value('lines')) : words)[0] ?? DEFAULT_STACK;
  try {
    if (cmd === 'up') {
      const s = await up(run, { lines: value('lines') === undefined ? undefined : Number(value('lines')), analytics: !flag('no-analytics'), build: flag('build') });
      console.log('waiting for the stack to answer...');
      await waitReady(s);
      console.log(describeStack(s).join('\n'));
    } else if (cmd === 'down') {
      await down(run, flag('purge'));
      console.log(`stack ${stackName(run)} is down${flag('purge') ? ' and its shared folder is deleted' : `; its logs and backups are still in shared/${stackName(run)}`}`);
    } else if (cmd === 'ps' || cmd === 'logs') {
      const s = await resolveStack(run);
      process.exit(docker(s, composeArgs(s, cmd, ...(cmd === 'logs' ? ['--tail', '100', ...words.slice(1)] : []))).code);
    } else if (cmd === 'list') {
      const stacks = knownStacks();
      if (stacks.length === 0) console.log('no stacks started from here');
      for (const s of stacks) console.log(describeStack(s).join('\n'));
    } else {
      console.error('usage: npm run stack -- up|down|ps|logs|list [name] [--lines N] [--no-analytics] [--build] [--purge]');
      process.exit(2);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
