// The failover drill on real containers: starts a stack of its own (frontend,
// backend, the four database nodes, the failover controller), sends runs to the
// MES without a pause, kills the primary database with `docker kill`, and checks
//   - a backup is promoted and the other two follow it,
//   - not one run is refused or lost while that happens,
//   - the failover and the router's switch are in the shared folder's logs,
//   - the old primary, started again, comes back as a backup and catches up.
//
// Needs Docker, and takes a minute or two, so it only runs when asked:
//   TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts
// (FAILOVER_KEEP=1 leaves the stack up afterwards to look at; FAILOVER_BUILD=1 builds the images first.)
// The same rules run on a fake cluster in failover.test.ts, in every `npm test`.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { containerOf, type Stack } from '../../../tools/stackCore.ts';
import { down, up, waitReady } from '../../../tools/stack.ts';
import type { DbLogEntry } from './dbLog.ts';
import { MariaCluster } from './mariaNode.ts';
import { gtidSeq, type NodeState } from './topology.ts';

const NODES = ['db-1', 'db-2', 'db-3', 'db-4'];
const RUN = 'failover-drill';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (process.env.TEST_DOCKER_FAILOVER) {
  describe('database failover in Docker', () => {
    let stack: Stack;
    let cluster: MariaCluster;
    const portOf = (node: string) => stack.ports.db[NODES.indexOf(node)];
    const states = () => Promise.all(NODES.map((n) => cluster.status(n)));
    const logOf = (src: string): DbLogEntry[] => {
      const dir = join(import.meta.dirname, '..', '..', '..', 'shared', RUN, 'logs');
      return readdirSync(dir)
        .filter((f) => f.startsWith(`${src}-`))
        .sort()
        .flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as DbLogEntry));
    };
    /** Counts on one node, asked directly (the MES account, through the node's published port). */
    const counts = async (node: string) => {
      const c = await mysql.createConnection({ host: '127.0.0.1', port: portOf(node), user: 'mes', password: 'mes-dev-password', database: 'mes', connectTimeout: 5000 });
      try {
        const [[r]] = await c.query<mysql.RowDataPacket[]>(
          `SELECT (SELECT COUNT(*) FROM runs) AS runs, (SELECT COUNT(*) FROM run_results) AS results, (SELECT COUNT(*) FROM run_events) AS events,
                  (SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'mes' AND TABLE_NAME = 'run_events') AS events_engine`,
        );
        return { runs: Number(r.runs), results: Number(r.results), events: Number(r.events), eventsEngine: String(r.events_engine) };
      } finally {
        c.destroy();
      }
    };
    const until = async <T>(what: string, limitMs: number, look: () => Promise<T | null | undefined | false>): Promise<T> => {
      const end = Date.now() + limitMs;
      for (;;) {
        const v = await look().catch(() => null);
        if (v) return v;
        if (Date.now() > end) throw new Error(`timed out after ${limitMs / 1000} s waiting for ${what}`);
        await sleep(500);
      }
    };

    /** One whole run (start, a lot, end) through the front end, as a browser would send it. */
    const sent: { runId: string; ok: boolean; status: number; ms: number; error?: string }[] = [];
    let seq = 0;
    const sendRun = async () => {
      const runId = `drill-${Date.now().toString(36)}-${++seq}`;
      const at = Date.now();
      const events = [
        { type: 'RUN_STARTED', runId, seed: seq, source: 'web', upgradeLevels: 0, at },
        { type: 'LOT_COMPLETED', runId, lotNo: 1, sets: 10, good: 8, reworked: 1, scrapped: 1, escaped: 0, capital: 120, defects: [], cycleMs: 0, at: at + 1 },
        { type: 'RUN_ENDED', runId, reason: 'STOPPED', lots: 1, shipped: 9, capital: 120, kaizens: [], at: at + 2 },
      ];
      const t0 = Date.now();
      try {
        const r = await fetch(`http://127.0.0.1:${stack.ports.web}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(events), signal: AbortSignal.timeout(120_000) });
        sent.push({ runId, ok: r.ok, status: r.status, ms: Date.now() - t0 });
      } catch (e) {
        sent.push({ runId, ok: false, status: 0, ms: Date.now() - t0, error: (e as Error).message });
      }
    };

    beforeAll(async () => {
      await down(RUN, true, true).catch(() => {}); // a drill that was cut short
      stack = await up(RUN, { lines: 0, analytics: false, build: !!process.env.FAILOVER_BUILD }, true);
      await waitReady(stack);
      cluster = new MariaCluster({
        user: 'gg_admin', password: 'admin-dev-password', replUser: 'gg_repl', replPassword: 'repl-dev-password',
        address: (node) => ({ host: '127.0.0.1', port: portOf(node) }),
      });
    }, 600_000);

    afterAll(async () => {
      if (!process.env.FAILOVER_KEEP) await down(RUN, false, true);
    }, 120_000);

    it('kills the primary: a backup takes over, no run is lost, and the old primary rejoins as a backup', async () => {
      // --- before: db-1 is the primary, three backups copy from it, the event log is in MyRocks
      const before = await until('one primary and three backups', 60_000, async () => {
        const s = await states();
        return s.filter((n) => n.reachable && !n.readOnly).length === 1 && s.filter((n) => n.replica?.ioRunning && n.replica.sqlRunning).length === 3 ? s : null;
      });
      const primary = before.find((n) => !n.readOnly)!.name;
      expect(primary).toBe('db-1');
      for (let i = 0; i < 5; i++) await sendRun();
      expect(sent.every((s) => s.ok)).toBe(true);
      expect((await counts(primary)).eventsEngine).toBe('ROCKSDB');

      // --- runs keep coming, four a second, while the primary is killed
      let stop = false;
      const load = (async () => {
        while (!stop) {
          void sendRun();
          await sleep(250);
        }
      })();
      await sleep(2000);
      const killedAt = Date.now();
      execFileSync('docker', ['kill', containerOf(stack, primary)], { stdio: 'pipe' });

      // --- a backup is promoted and the other two follow it
      const after = await until('a backup to be promoted', 60_000, async () => {
        const s = await states();
        const p = s.find((n) => n.reachable && !n.readOnly);
        return p && p.name !== primary && s.filter((n) => n.replica?.masterHost === p.name && n.replica.ioRunning).length === 2 ? s : null;
      });
      const promotedMs = Date.now() - killedAt;
      const next = after.find((n: NodeState) => n.reachable && !n.readOnly)!.name;
      expect(['db-2', 'db-3', 'db-4']).toContain(next);
      expect(after.find((n) => n.name === primary)!.reachable).toBe(false);

      // --- keep the load on for a while on the new primary, then let every request finish
      await sleep(4000);
      stop = true;
      await load;
      await until('every request to be answered', 150_000, async () => sent.length === seq);

      // Not one run was refused: the ones caught by the failover waited and then went through.
      const failed = sent.filter((s) => !s.ok);
      expect(failed, `refused runs: ${JSON.stringify(failed.slice(0, 5))}`).toEqual([]);
      const slowest = Math.max(...sent.map((s) => s.ms));
      console.log(`failover drill: ${sent.length} runs sent, primary ${primary} -> ${next} in ${promotedMs} ms, slowest request ${slowest} ms`);
      expect(slowest).toBeLessThan(60_000);

      // Every run is in the books on the new primary, each with its one result row.
      const books = await until('every run to be recorded', 30_000, async () => {
        const c = await counts(next);
        return c.runs === sent.length && c.results === sent.length ? c : null;
      });
      expect(books.events).toBeGreaterThanOrEqual(sent.length * 3);
      // And the backups have them too.
      for (const n of NODES.filter((x) => x !== primary && x !== next)) {
        await until(`${n} to have every run`, 30_000, async () => (await counts(n)).results === sent.length);
      }
      // The MES itself (through the front end) sees them all.
      await until('the dashboard to count every run', 30_000, async () => {
        const d = (await (await fetch(`http://127.0.0.1:${stack.ports.web}/api/dashboard`)).json()) as { kpis: { runsStarted: number } };
        return d.kpis.runsStarted === sent.length;
      });

      // --- the logs in the shared folder tell the story
      const failover = logOf('db-failover');
      const kinds = failover.map((e) => e.kind);
      for (const k of ['controller_started', 'node_down', 'primary_unreachable', 'failover_start', 'promoted', 'following', 'failover_done']) expect(kinds).toContain(k);
      // (The first node_down entries are the nodes still starting when the controller came up.)
      expect(failover.find((e) => e.kind === 'node_down' && e.wasPrimary)).toMatchObject({ node: primary });
      expect(failover.find((e) => e.kind === 'failover_done')).toMatchObject({ lost: primary, primary: next });
      const router = logOf('db-router');
      expect(router.find((e) => e.kind === 'writer_lost')).toMatchObject({ node: primary });
      expect(router.find((e) => e.kind === 'writer_changed')).toMatchObject({ from: primary, to: next });

      // --- recovery: the old primary is started again and becomes a backup of the new one
      execFileSync('docker', ['start', containerOf(stack, primary)], { stdio: 'pipe' });
      const rejoined = await until(`${primary} to rejoin as a backup and catch up`, 90_000, async () => {
        const s = await states();
        const old = s.find((n) => n.name === primary)!;
        const p = s.find((n) => n.name === next)!;
        return old.reachable && old.readOnly && old.replica?.masterHost === next && old.replica.ioRunning && old.replica.sqlRunning && gtidSeq(old.gtidCurrentPos) >= gtidSeq(p.gtidCurrentPos) ? s : null;
      });
      // Still exactly one node takes writes, and it is not the old primary.
      expect(rejoined.filter((n) => n.reachable && !n.readOnly).map((n) => n.name)).toEqual([next]);
      expect((await counts(primary)).results).toBe(sent.length);
      expect(logOf('db-failover').find((e) => e.kind === 'following' && e.node === primary)).toMatchObject({ primary: next, reason: 'rejoin' });

      // And the MES still takes runs afterwards.
      await sendRun();
      expect(sent.at(-1)!.ok).toBe(true);
    }, 480_000);
  });
} else {
  describe.skip('database failover in Docker (set TEST_DOCKER_FAILOVER=1 to run)', () => {
    it('skipped', () => {});
  });
}
