// The database cluster's failover, tested without a database: the real rules
// (topology.ts), the real controller and the real router, on a cluster of nodes
// that lives in memory (fakeCluster.ts) and can be killed at will.
// The same drill against real MariaDB containers is failover.docker.test.ts.

import { describe, expect, it } from 'vitest';
import { FailoverController } from './controller.ts';
import { DbLog } from './dbLog.ts';
import { FakeCluster, type FakePool } from './fakeCluster.ts';
import { ClusterRouter, isNodeLost, NoPrimaryError } from './router.ts';
import { brokenReason, decide, gtidSeq, mostAdvanced, type NodeState } from './topology.ts';

const NODES = ['db-1', 'db-2', 'db-3', 'db-4'];

/** A cluster, its controller and a clock the test moves. */
function plant(o: { failAfter?: number } = {}) {
  let now = Date.parse('2026-12-18T12:00:00Z');
  const cluster = new FakeCluster(NODES);
  const log = new DbLog({ src: 'db-failover', now: () => now });
  const controller = new FailoverController({ nodes: NODES, client: cluster, log, failAfter: o.failAfter ?? 3, bootstrapWaitMs: 30_000, now: () => now });
  /** One check of the controller, two seconds later (as the real one does). */
  const round = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      now += 2000;
      await controller.tick();
    }
  };
  return { cluster, log, controller, round, advance: (ms: number) => { now += ms; }, now: () => now };
}

/** The MES's side: a router over the same cluster. While it waits for a primary, the controller gets its rounds. */
function mes(p: ReturnType<typeof plant>, o: { waitMs?: number; reads?: 'replica' | 'primary' } = {}) {
  const log = new DbLog({ src: 'db-router', now: p.now });
  const router = new ClusterRouter<FakePool>({
    nodes: p.cluster.pools(),
    probe: p.cluster.probe,
    log,
    waitMs: o.waitMs ?? 60_000,
    retryMs: 2000,
    reads: o.reads,
    readerTtlMs: 0,
    now: p.now,
    sleep: () => p.round(),
  });
  const write = (row: string) => router.write(async (pool) => p.cluster.write(pool.name, row));
  const readFrom = () => router.read(async (pool) => pool.name);
  return { router, log, write, readFrom };
}

const node = (name: string, o: Partial<NodeState> = {}): NodeState => ({ name, reachable: true, readOnly: true, serverId: 1, gtidCurrentPos: '', replica: null, ...o });
const replicaOf = (masterHost: string, o: Partial<NonNullable<NodeState['replica']>> = {}) => ({
  masterHost, ioRunning: true, sqlRunning: true, ioErrno: 0, ioError: '', sqlErrno: 0, sqlError: '', secondsBehind: 0, gtidIoPos: '', ...o,
});

describe('database failover rules', () => {
  it('read a GTID position', () => {
    expect(gtidSeq('0-1-42')).toBe(42);
    expect(gtidSeq('')).toBe(0);
    expect(gtidSeq('1-9-7,0-2-13')).toBe(13);
    expect(gtidSeq('1-9-7', 0)).toBe(0);
  });

  it('take the replica with the most history, counting what it has fetched but not yet applied', () => {
    const a = node('db-2', { gtidCurrentPos: '0-1-10', replica: replicaOf('db-1', { gtidIoPos: '0-1-10' }) });
    const b = node('db-3', { gtidCurrentPos: '0-1-9', replica: replicaOf('db-1', { gtidIoPos: '0-1-12' }) });
    expect(mostAdvanced([a, b], NODES)!.name).toBe('db-3');
    // A tie goes to the earlier node.
    expect(mostAdvanced([node('db-4'), node('db-2')], NODES)!.name).toBe('db-2');
  });

  it('wait for every node before choosing the first primary, but not for ever', () => {
    const mem = { primary: null, misses: {}, startedAt: 0 };
    const rules = { order: NODES, failAfter: 3, bootstrapWaitMs: 30_000 };
    const three = [node('db-1'), node('db-2'), node('db-3'), node('db-4', { reachable: false })];
    const early = decide(three, mem, { ...rules, now: 5000 });
    expect(early.actions).toEqual([]);
    expect(early.notes[0].kind).toBe('waiting_for_nodes');
    const late = decide(three, mem, { ...rules, now: 30_000 });
    expect(late.primary).toBe('db-1');
    expect(late.actions.map((a) => `${a.do} ${a.node}`)).toEqual(['promote db-1', 'follow db-2', 'follow db-3']);
  });

  it('do not hand writes back to a primary that came back empty', () => {
    // db-1 was primary, restarted with a wiped data folder: it is reachable, copies from nobody, and has nothing.
    const states = [node('db-1'), node('db-2', { gtidCurrentPos: '0-1-50', replica: replicaOf('db-1') }), node('db-3', { gtidCurrentPos: '0-1-50', replica: replicaOf('db-1') })];
    const d = decide(states, { primary: 'db-1', misses: {}, startedAt: 0 }, { order: NODES, failAfter: 3, bootstrapWaitMs: 0, now: 1 });
    expect(d.primary).toBe('db-2');
    expect(d.actions[0]).toEqual({ do: 'promote', node: 'db-2', reason: 'failover' });
    expect(d.actions).toContainEqual({ do: 'follow', node: 'db-1', primary: 'db-2', reason: 'failover' });
  });

  it('tell a replica that needs a rebuild from one that is only reconnecting', () => {
    expect(brokenReason(replicaOf('db-1', { ioRunning: false, ioErrno: 2003, ioError: "Can't connect" }))).toBeNull();
    expect(brokenReason(replicaOf('db-1', { ioRunning: false, ioErrno: 1236, ioError: 'fatal error 1236' }))).toMatch(/diverged/);
    expect(brokenReason(replicaOf('db-1', { sqlRunning: false, sqlErrno: 1062, sqlError: 'Duplicate entry' }))).toMatch(/cannot apply/);
  });
});

describe('database failover controller', () => {
  it('starts a fresh cluster: the first node becomes primary, the other three copy from it', async () => {
    const p = plant();
    await p.round();
    expect(p.cluster.picture()).toBe('db-1* db-2<db-1 db-3<db-1 db-4<db-1');
    expect(p.controller.memory.primary).toBe('db-1');
    expect(p.log.kinds()).toEqual(expect.arrayContaining(['controller_started', 'promoted', 'following', 'primary']));
    // Nothing more to do on the next round, and the picture is written down once.
    const orders = p.cluster.orders.length;
    await p.round(3);
    expect(p.cluster.orders.length).toBe(orders);
    expect(p.log.kinds().filter((k) => k === 'topology')).toHaveLength(1);
  });

  it('kills the primary: after three failed checks a backup is promoted and the other two follow it', async () => {
    const p = plant();
    await p.round();
    p.cluster.write('db-1', 'run-1');
    p.cluster.kill('db-1');

    await p.round(2);
    // Two failed checks are not enough: nobody has been promoted yet.
    expect(p.cluster.picture()).toBe('(db-1 down) db-2<db-1 db-3<db-1 db-4<db-1');
    await p.round();
    expect(p.cluster.picture()).toBe('(db-1 down) db-2* db-3<db-2 db-4<db-2');
    expect(p.controller.memory.primary).toBe('db-2');
    expect(p.controller.failovers).toBe(1);

    // The new primary takes writes and the backups get them.
    p.cluster.write('db-2', 'run-2');
    for (const n of ['db-2', 'db-3', 'db-4']) expect(p.cluster.node(n).rows).toEqual(['run-1', 'run-2']);
  });

  it('logs the failover step by step', async () => {
    const p = plant();
    await p.round();
    p.cluster.kill('db-1');
    await p.round(3);

    const kinds = p.log.kinds();
    const from = kinds.indexOf('node_down');
    expect(kinds.slice(from)).toEqual(['node_down', 'primary_unreachable', 'topology', 'primary_unreachable', 'failover_start', 'promoted', 'following', 'following', 'failover_done', 'primary']);
    const find = (kind: string) => p.log.entries.find((e) => e.kind === kind)!;
    expect(find('node_down')).toMatchObject({ node: 'db-1', wasPrimary: true, error: 'ECONNREFUSED' });
    expect(find('failover_start')).toMatchObject({ lost: 'db-1', promoting: 'db-2', failedChecks: 3 });
    expect((find('failover_start').candidates as { node: string }[]).map((c) => c.node)).toEqual(['db-2', 'db-3', 'db-4']);
    expect(find('failover_done')).toMatchObject({ lost: 'db-1', primary: 'db-2', followers: ['db-3', 'db-4'], outageMs: 4000 });
    expect(p.log.entries.at(-1)).toMatchObject({ kind: 'primary', node: 'db-2', was: 'db-1' });
    // Every entry carries its time and its source.
    for (const e of p.log.entries) expect(e).toMatchObject({ src: 'db-failover', t: expect.stringMatching(/^2026-12-18T12:0/) });
    // The round after the failover writes the new picture down.
    await p.round();
    expect(p.log.entries.at(-1)).toMatchObject({ kind: 'topology', primary: 'db-2', down: ['db-1'] });
  });

  it('promotes the backup with the most history, not simply the next one', async () => {
    const p = plant();
    await p.round();
    p.cluster.write('db-1', 'run-1');
    p.cluster.node('db-2').held = true; // db-2 falls behind
    p.cluster.write('db-1', 'run-2');
    p.cluster.kill('db-1');
    await p.round(3);
    expect(p.cluster.picture()).toBe('(db-1 down) db-2<db-3 db-3* db-4<db-3');
    p.cluster.node('db-2').held = false;
    p.cluster.replicate();
    expect(p.cluster.node('db-2').rows).toEqual(['run-1', 'run-2']);
  });

  it('does not fail over for a primary that is back within three checks: it gets its writes back', async () => {
    const p = plant();
    await p.round();
    p.cluster.kill('db-1');
    await p.round(2);
    p.cluster.start('db-1'); // back, read-only as every node starts
    await p.round();
    expect(p.cluster.picture()).toBe('db-1* db-2<db-1 db-3<db-1 db-4<db-1');
    expect(p.controller.failovers).toBe(0);
    expect(p.log.kinds()).toEqual(expect.arrayContaining(['node_down', 'node_up']));
    expect(p.log.entries.find((e) => e.kind === 'promoted' && e.reason === 'resume')).toMatchObject({ node: 'db-1' });
  });

  it('recovery: the old primary comes back as a backup of the new one and is never given writes', async () => {
    const p = plant();
    await p.round();
    p.cluster.write('db-1', 'run-1');
    p.cluster.kill('db-1');
    await p.round(3);
    p.cluster.write('db-2', 'run-2');

    p.cluster.start('db-1');
    await p.round();
    expect(p.cluster.picture()).toBe('db-1<db-2 db-2* db-3<db-2 db-4<db-2');
    expect(p.cluster.node('db-1').rows).toEqual(['run-1', 'run-2']); // caught up with what it missed
    expect(p.log.entries.find((e) => e.kind === 'node_up')).toMatchObject({ node: 'db-1', downMs: 6000 });
    expect(p.log.entries.find((e) => e.kind === 'following' && e.node === 'db-1')).toMatchObject({ primary: 'db-2', reason: 'rejoin' });
    // And it stays that way.
    await p.round(3);
    expect(p.cluster.picture()).toBe('db-1<db-2 db-2* db-3<db-2 db-4<db-2');
  });

  it('recovery: an old primary holding a write the backups never got is reported for a rebuild, not papered over', async () => {
    const p = plant();
    await p.round();
    for (const n of ['db-2', 'db-3', 'db-4']) p.cluster.node(n).held = true;
    p.cluster.write('db-1', 'only-on-db-1');
    p.cluster.kill('db-1');
    await p.round(3);
    p.cluster.write('db-2', 'run-2');
    p.cluster.start('db-1');
    await p.round(2);
    expect(p.cluster.node('db-1').readOnly).toBe(true);
    expect(p.log.entries.find((e) => e.kind === 'replica_broken')).toMatchObject({ node: 'db-1', reason: expect.stringMatching(/diverged/), action: expect.stringMatching(/rebuild/) });
    // Said once, not every two seconds.
    await p.round(5);
    expect(p.log.kinds().filter((k) => k === 'replica_broken')).toHaveLength(1);
  });

  it('a backup going down is no failover; when it is back it carries on', async () => {
    const p = plant();
    await p.round();
    p.cluster.kill('db-3');
    await p.round(5);
    expect(p.cluster.picture()).toBe('db-1* db-2<db-1 (db-3 down) db-4<db-1');
    expect(p.controller.failovers).toBe(0);
    p.cluster.write('db-1', 'run-1');
    p.cluster.start('db-3');
    await p.round();
    p.cluster.replicate();
    expect(p.cluster.node('db-3').rows).toEqual(['run-1']);
    expect(p.log.kinds()).toEqual(expect.arrayContaining(['node_down', 'node_up']));
  });

  it('survives losing two primaries in a row', async () => {
    const p = plant();
    await p.round();
    p.cluster.write('db-1', 'run-1');
    p.cluster.kill('db-1');
    await p.round(3);
    p.cluster.write('db-2', 'run-2');
    p.cluster.kill('db-2');
    await p.round(3);
    expect(p.cluster.picture()).toBe('(db-1 down) (db-2 down) db-3* db-4<db-3');
    p.cluster.write('db-3', 'run-3');
    expect(p.cluster.node('db-4').rows).toEqual(['run-1', 'run-2', 'run-3']);
    expect(p.controller.failovers).toBe(2);
  });

  it('a controller that restarts while the primary is down still fails over (it finds the primary from the backups)', async () => {
    const p = plant();
    await p.round();
    p.cluster.kill('db-1');
    // A new controller: it remembers nothing.
    const log = new DbLog({ src: 'db-failover', now: p.now });
    const fresh = new FailoverController({ nodes: NODES, client: p.cluster, log, failAfter: 3, now: p.now });
    for (let i = 0; i < 3; i++) await fresh.tick();
    expect(p.cluster.picture()).toBe('(db-1 down) db-2* db-3<db-2 db-4<db-2');
    expect(log.entries.find((e) => e.kind === 'failover_done')).toMatchObject({ primary: 'db-2' });
  });

  it('two writable nodes (split brain): keeps the one it knew and takes the writes from the other', async () => {
    const p = plant();
    await p.round();
    p.cluster.node('db-3').readOnly = false; // someone switched it by hand
    await p.round();
    expect(p.cluster.node('db-3').readOnly).toBe(true);
    expect(p.cluster.picture()).toBe('db-1* db-2<db-1 db-3<db-1 db-4<db-1');
    expect(p.log.entries.find((e) => e.kind === 'split_brain')).toMatchObject({ writable: ['db-1', 'db-3'], kept: 'db-1' });
    expect(p.log.entries.find((e) => e.kind === 'demoted')).toMatchObject({ node: 'db-3', reason: 'split_brain' });
  });

  it('a promotion that fails is logged and tried again on the next check', async () => {
    const p = plant();
    await p.round();
    p.cluster.kill('db-1');
    p.cluster.failPromotionOf = 'db-2';
    await p.round(3);
    expect(p.controller.memory.primary).toBe('db-1'); // nothing changed yet
    expect(p.log.kinds()).toEqual(expect.arrayContaining(['action_failed', 'failover_failed']));
    await p.round();
    expect(p.cluster.picture()).toBe('(db-1 down) db-2* db-3<db-2 db-4<db-2');
  });

  it('with every node down there is nobody to promote, and it says so', async () => {
    const p = plant();
    await p.round();
    for (const n of NODES) p.cluster.kill(n);
    await p.round(4);
    expect(p.log.entries.find((e) => e.kind === 'no_candidate')).toMatchObject({ node: 'db-1' });
    // The first node back with the data becomes primary again.
    p.cluster.start('db-1');
    await p.round();
    expect(p.cluster.node('db-1').readOnly).toBe(false);
  });

  it('writes its log as one JSON line for each entry, in a file for the day', async () => {
    const lines: [string, string][] = [];
    let now = Date.parse('2026-12-18T23:59:59Z');
    const log = new DbLog({ src: 'db-failover', dir: '/shared/logs', now: () => now, append: (file, line) => lines.push([file.replaceAll('\\', '/'), line]) });
    log.add('node_down', { node: 'db-1' });
    now += 2000;
    log.add('failover_done', { primary: 'db-2' });
    expect(lines.map((l) => l[0])).toEqual(['/shared/logs/db-failover-2026-12-18.jsonl', '/shared/logs/db-failover-2026-12-19.jsonl']);
    expect(JSON.parse(lines[1][1])).toEqual({ t: '2026-12-19T00:00:01.000Z', src: 'db-failover', kind: 'failover_done', primary: 'db-2' });
    expect(lines[1][1].endsWith('\n')).toBe(true);
  });
});

describe('database router', () => {
  it('finds the primary and writes there; the backups refuse writes', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    await m.write('run-1');
    expect(m.router.writerName).toBe('db-1');
    expect(p.cluster.node('db-4').rows).toEqual(['run-1']);
    expect(() => p.cluster.write('db-2', 'x')).toThrow(/read-only/);
    expect(m.log.entries[0]).toMatchObject({ kind: 'writer', node: 'db-1', up: NODES });
  });

  it('kills the primary mid-work: the write waits for the failover, lands on the new primary and nothing is lost', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    await m.write('run-1');
    await m.write('run-2');

    p.cluster.kill('db-1');
    await m.write('run-3'); // waits while the controller counts three failed checks and promotes db-2
    await m.write('run-4');

    expect(m.router.writerName).toBe('db-2');
    expect(m.router.switches).toBe(1);
    for (const n of ['db-2', 'db-3', 'db-4']) expect(p.cluster.node(n).rows).toEqual(['run-1', 'run-2', 'run-3', 'run-4']);

    expect(m.log.kinds()).toEqual(['writer', 'writer_lost', 'writer_changed', 'write_recovered']);
    expect(m.log.entries[1]).toMatchObject({ node: 'db-1', error: 'ECONNREFUSED' });
    expect(m.log.entries[2]).toMatchObject({ from: 'db-1', to: 'db-2', waitedMs: 6000, up: ['db-2', 'db-3', 'db-4'] });
    expect(m.log.entries[3]).toMatchObject({ node: 'db-2', tries: 4, waitedMs: 6000 });

    // Recovery: the old primary returns as a backup and receives what it missed; the MES stays on the new primary.
    p.cluster.start('db-1');
    await p.round();
    await m.write('run-5');
    expect(m.router.writerName).toBe('db-2');
    expect(p.cluster.node('db-1').rows).toEqual(['run-1', 'run-2', 'run-3', 'run-4', 'run-5']);
  });

  it('writes sent at the same moment all get through a failover, each exactly once', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    await m.write('run-0');
    p.cluster.kill('db-1');
    await Promise.all(Array.from({ length: 20 }, (_, i) => m.write(`run-${i + 1}`)));
    const rows = p.cluster.node('db-2').rows;
    expect(rows).toHaveLength(21);
    expect(new Set(rows).size).toBe(21);
  });

  it('gives up with a clear error when no primary turns up in time', async () => {
    const p = plant({ failAfter: 1000 }); // a controller that never fails over
    await p.round();
    const m = mes(p, { waitMs: 10_000 });
    p.cluster.kill('db-1');
    await expect(m.write('run-1')).rejects.toThrow(NoPrimaryError);
    await expect(m.write('run-1')).rejects.toThrow(/no database node took the write within 10000 ms/);
    expect(m.log.entries.find((e) => e.kind === 'write_gave_up')).toMatchObject({ waitedMs: 10_000 });
  });

  it('passes on errors that are not about a lost node (a bad statement is not retried)', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    let calls = 0;
    const bad = Object.assign(new Error("Table 'mes.nope' doesn't exist"), { code: 'ER_NO_SUCH_TABLE', errno: 1146 });
    await expect(m.router.write(async () => { calls++; throw bad; })).rejects.toBe(bad);
    expect(calls).toBe(1);
    expect(m.router.writerName).toBe('db-1');
  });

  it('knows which errors mean the node is gone', () => {
    for (const code of ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST', 'ER_OPTION_PREVENTS_STATEMENT']) expect(isNodeLost({ code })).toBe(true);
    expect(isNodeLost({ errno: 1290 })).toBe(true);
    expect(isNodeLost(new Error("Can't add new command when connection is in closed state"))).toBe(true);
    expect(isNodeLost({ code: 'ER_DUP_ENTRY', errno: 1062 })).toBe(false);
    expect(isNodeLost({ code: 'ER_PARSE_ERROR', errno: 1064 })).toBe(false);
    expect(isNodeLost(new Error('boom'))).toBe(false);
  });

  it('reads from a backup that keeps up, never from one that lags, and from the primary when no backup will do', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    await m.write('run-1');
    expect(await m.readFrom()).toBe('db-2');

    p.cluster.node('db-2').held = true;
    await m.write('run-2'); // db-2 is now behind
    expect(await m.readFrom()).toBe('db-3');

    for (const n of ['db-3', 'db-4']) p.cluster.kill(n);
    expect(await m.readFrom()).toBe('db-1');
    expect(m.log.entries.filter((e) => e.kind === 'reader').map((e) => e.node)).toEqual(['db-2', 'db-3', null]);
  });

  it('a read that hits a backup just as it dies is answered by the primary', async () => {
    const p = plant();
    await p.round();
    const m = mes(p);
    await m.write('run-1');
    const answer = await m.router.read(async (pool) => {
      if (pool.name === 'db-2') throw Object.assign(new Error('Connection lost'), { code: 'PROTOCOL_CONNECTION_LOST' });
      return pool.name;
    });
    expect(answer).toBe('db-1');
    expect(m.log.kinds()).toContain('reader_lost');
  });

  it('F-018: a dead node is asked once, not again on every retry while its last question is still unanswered', async () => {
    // In Docker a killed container's name takes 2-4 s to fail to resolve, and each lookup holds one of Node's four
    // lookup threads. Asking the dead node again every half second filled all four, and the new primary could not
    // be reached either: writes that should have waited 8 s waited 20-36 s (the 2026-12-18 drill).
    const p = plant();
    await p.round();
    let asking = 0;
    let most = 0;
    let asked = 0;
    const router = new ClusterRouter<FakePool>({
      nodes: p.cluster.pools(),
      probe: (pool) => {
        if (p.cluster.node(pool.name).up) return p.cluster.probe(pool);
        // A dead node: the question hangs (it never answers within the test).
        asked++;
        most = Math.max(most, ++asking);
        return new Promise(() => {});
      },
      probeMs: 5,
      retryMs: 2000,
      now: p.now,
      sleep: () => p.round(),
    });
    await router.write(async (pool) => p.cluster.write(pool.name, 'run-1'));
    p.cluster.kill('db-1');
    await router.write(async (pool) => p.cluster.write(pool.name, 'run-2')); // four looks for a primary before db-2 is promoted
    expect(router.writerName).toBe('db-2');
    expect(most).toBe(1);
    expect(asked).toBe(1);
  });

  it('F-018: a write that waited 15 s or more for a primary is flagged in the log; a normal failover is not', async () => {
    const quick = plant();
    await quick.round();
    const a = mes(quick);
    await a.write('run-1');
    quick.cluster.kill('db-1');
    await a.write('run-2'); // 6 s: three checks, as designed
    expect(a.log.kinds()).not.toContain('finding');

    const slow = plant({ failAfter: 8 }); // a controller that takes 16 s to give up on the primary
    await slow.round();
    const b = mes(slow);
    await b.write('run-1');
    slow.cluster.kill('db-1');
    await b.write('run-2');
    expect(b.log.entries.find((e) => e.kind === 'finding')).toMatchObject({ id: 'F-018', msg: 'a write waited 16 s for a primary (a failover should take under 10 s)', data: { node: 'db-2', waitedMs: 16_000 } });
  });

  it('with one node (a plain DATABASE_URL) reads and writes go to it, and it waits out a restart', async () => {
    let now = 0;
    const one = new FakeCluster(['database']);
    one.node('database').readOnly = false;
    const log = new DbLog({ src: 'db-router', now: () => now });
    const router = new ClusterRouter<FakePool>({
      nodes: one.pools(), probe: one.probe, log, now: () => now,
      sleep: async (ms) => { now += ms; if (now >= 1500) { one.start('database'); one.node('database').readOnly = false; } },
    });
    expect(await router.read(async (pool) => pool.name)).toBe('database');
    one.kill('database');
    await router.write(async (pool) => one.write(pool.name, 'run-1'));
    expect(one.node('database').rows).toEqual(['run-1']);
    expect(log.kinds()).toEqual(['writer', 'writer_lost', 'writer_back', 'write_recovered']);
  });
});
