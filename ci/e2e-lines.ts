// End to end without Docker: starts the MES (server/main.ts) and LINES headless
// production lines (tools/line.ts) as real processes, lets the lines report over
// HSMS, then checks the MES through its HTTP API:
//   - every line came online with its own equipment id and finished its runs
//   - every run ended, and its lots are in the dashboard
//   - a remote command (S2F41 START) reaches a line and starts another run
//   - a line that goes away is marked OFFLINE
//   - the host never had to reject a message (S9Fx) or fail a report
// Uses the memory store, or MariaDB when DATABASE_URL is set.
//
//   LINES=3 node ci/e2e-lines.ts

import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Dashboard } from '../server/mes/store.ts';

const ROOT = join(import.meta.dirname, '..');
const LINES = Number(process.env.LINES ?? 2);
const RUNS = Number(process.env.RUNS ?? 2);
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS ?? 90_000);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

const procs: ChildProcess[] = [];
const output: string[] = [];
function start(name: string, file: string, env: Record<string, string>) {
  const p = spawn(process.execPath, [file], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const keep = (b: Buffer) => {
    for (const line of b.toString().split('\n').filter(Boolean)) {
      output.push(`${name}| ${line}`);
      console.log(`${name}| ${line}`);
    }
  };
  p.stdout!.on('data', keep);
  p.stderr!.on('data', keep);
  procs.push(p);
  return p;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const deadline = Date.now() + TIMEOUT_MS;
async function until<T>(what: string, probe: () => Promise<T | undefined>): Promise<T> {
  while (Date.now() < deadline) {
    const v = await probe().catch(() => undefined);
    if (v !== undefined) return v;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function fail(msg: string): never {
  throw new Error(msg);
}

async function main() {
  const http = await freePort();
  const hsms = await freePort();
  const api = `http://127.0.0.1:${http}`;
  const dashboard = async () => (await (await fetch(`${api}/api/dashboard`)).json()) as Dashboard;

  start('mes', 'server/main.ts', { PORT: String(http), HSMS_PORT: String(hsms) });
  await until('the MES', async () => ((await fetch(`${api}/api/health`)).ok ? true : undefined));
  const before = await dashboard();

  const lines = Array.from({ length: LINES }, (_, i) =>
    start(`line${i + 1}`, 'tools/line.ts', { HOST: '127.0.0.1', HSMS_PORT: String(hsms), DEVICE_ID: String(i + 1), RUNS: String(RUNS), PACE_MS: '0' }),
  );

  const want = before.kpis.runsStarted + LINES * RUNS;
  const d = await until(`${LINES * RUNS} finished runs`, async () => {
    const d = await dashboard();
    // Every finished run ends on a quality hold, so each line's hold alarm (S5F1, sent after the run) stays set.
    const held = d.equipment.length >= LINES && d.equipment.every((e) => e.activeAlarms.some((a) => /hold/i.test(a)));
    return d.kpis.runsStarted >= want && d.kpis.runsActive === 0 && held ? d : undefined;
  });
  const ids = d.equipment.map((e) => e.toolId).sort();
  const expected = Array.from({ length: LINES }, (_, i) => `LINE-${String(i + 1).padStart(2, '0')}`);
  if (JSON.stringify(ids) !== JSON.stringify(expected)) fail(`equipment ${ids} != ${expected}`);
  if (d.equipment.some((e) => e.state !== 'ONLINE')) fail('a line is not ONLINE');
  if (d.kpis.runsStarted !== want) fail(`expected ${want} runs, MES has ${d.kpis.runsStarted}`);
  if (d.kpis.lotsCompleted - before.kpis.lotsCompleted < LINES * RUNS * 3) fail('too few lots reached the MES');
  for (const e of d.equipment) if (e.runs < RUNS) fail(`${e.toolId} reported ${e.runs} runs, expected ${RUNS}`);
  console.log(`OK ${LINES} line(s), ${d.kpis.runsStarted} runs, ${d.kpis.lotsCompleted} lots, line yield ${d.kpis.lineYieldPct}%`);

  // Remote command: S2F41 START 1 run on LINE-01.
  const r = await fetch(`${api}/api/tools/LINE-01/START?runs=1`, { method: 'POST' });
  const { hcack } = (await r.json()) as { hcack: number };
  if (hcack !== 0) fail(`START got HCACK ${hcack}`);
  await until('the commanded run', async () => {
    const d = await dashboard();
    return d.kpis.runsStarted === want + 1 && d.kpis.runsActive === 0 ? d : undefined;
  });
  console.log('OK S2F41 START ran one more run');

  // A line that disconnects goes OFFLINE.
  lines[0].kill('SIGTERM');
  await until('LINE-01 OFFLINE', async () => {
    const d = await dashboard();
    return d.equipment.find((e) => e.toolId === 'LINE-01')?.state === 'OFFLINE' ? true : undefined;
  });
  if (LINES > 1 && (await dashboard()).equipment.filter((e) => e.state === 'ONLINE').length !== LINES - 1) fail('other lines dropped');
  console.log('OK a disconnected line goes OFFLINE');

  const problems = output.filter((l) => /failed validation|S9F|run aborted|ACKC6 [^0]|Error|refused/.test(l));
  if (problems.length) fail(`problems in the logs:\n${problems.join('\n')}`);
}

main()
  .then(() => {
    console.log('e2e OK');
    for (const p of procs) p.kill('SIGTERM');
    process.exit(0);
  })
  .catch((e: Error) => {
    console.error(`e2e FAILED: ${e.message}`);
    for (const p of procs) p.kill('SIGKILL');
    process.exit(1);
  });
