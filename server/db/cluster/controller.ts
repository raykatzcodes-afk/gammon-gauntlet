// The failover controller: every few seconds it asks each database node how it
// is, lets the rules in topology.ts decide, carries the decision out and writes
// down everything it saw and did (db-failover-*.jsonl).
//
//   first start     chooses the first primary and points the other nodes at it
//   primary lost    after `failAfter` failed checks, promotes the replica with the
//                   most history and points the others at it
//   node back       a returning node (the old primary included) becomes a replica
//                   of the current primary; it is never given writes back
//   replica stuck   says so (replica_broken): rebuild it from a backup
//
// It runs as its own container (docker-compose.yml: db-failover → main.ts).

import type { DbLog } from './dbLog.ts';
import { decide, progress, type Action, type Decision, type Memory, type NodeState } from './topology.ts';

/** What the controller needs from the nodes. mariaNode.ts talks to real ones; the tests use a fake cluster. */
export interface ClusterClient {
  /** How the node is. Never throws: a node that cannot be asked is `reachable: false`. */
  status(node: string): Promise<NodeState>;
  promote(node: string): Promise<void>;
  follow(node: string, primary: string): Promise<void>;
  demote(node: string): Promise<void>;
  startReplication(node: string): Promise<void>;
}

export interface ControllerOptions {
  /** Every node, in order of preference. */
  nodes: readonly string[];
  client: ClusterClient;
  log: DbLog;
  /** Failed checks in a row before the primary is given up on. Default 3. */
  failAfter?: number;
  /** How long a fresh cluster waits for all its nodes. Default 30 s. */
  bootstrapWaitMs?: number;
  /** How often the whole picture is logged even when nothing changes. Default 60 s. */
  statusEveryMs?: number;
  now?: () => number;
}

export interface Tick {
  states: NodeState[];
  decision: Decision;
}

export class FailoverController {
  readonly memory: Memory;
  private readonly o: Required<Omit<ControllerOptions, 'now'>> & { now: () => number };
  private downSince = new Map<string, number>();
  private lastTopology = '';
  private lastStatusAt = 0;
  private lastNote = new Map<string, string>();
  /** Failovers carried out since the start. */
  failovers = 0;

  constructor(o: ControllerOptions) {
    this.o = { failAfter: 3, bootstrapWaitMs: 30_000, statusEveryMs: 60_000, ...o, now: o.now ?? Date.now };
    this.memory = { primary: null, misses: {}, startedAt: this.o.now() };
    this.o.log.add('controller_started', { nodes: [...o.nodes], failAfter: this.o.failAfter, bootstrapWaitMs: this.o.bootstrapWaitMs });
  }

  /** One round: ask, decide, act, log. */
  async tick(): Promise<Tick> {
    const { log, client, now } = this.o;
    const states = await Promise.all(this.o.nodes.map((n) => client.status(n)));

    for (const s of states) {
      const before = this.memory.misses[s.name] ?? 0;
      if (s.reachable) {
        if (before > 0) log.add('node_up', { node: s.name, downMs: now() - (this.downSince.get(s.name) ?? now()), readOnly: s.readOnly, gtid: s.gtidCurrentPos, replicaOf: s.replica?.masterHost ?? null });
        this.memory.misses[s.name] = 0;
        this.downSince.delete(s.name);
      } else {
        this.memory.misses[s.name] = before + 1;
        if (before === 0) {
          this.downSince.set(s.name, now());
          log.add('node_down', { node: s.name, wasPrimary: s.name === this.memory.primary, error: s.error });
        }
      }
    }

    const decision = decide(states, this.memory, { order: this.o.nodes, failAfter: this.o.failAfter, bootstrapWaitMs: this.o.bootstrapWaitMs, now: now() });
    this.logNotes(decision);
    const done = await this.carryOut(decision, states);
    if (done && decision.primary && decision.primary !== this.memory.primary) {
      log.add('primary', { node: decision.primary, was: this.memory.primary });
      this.memory.primary = decision.primary;
    }
    this.logTopology(states, decision.actions.length > 0);
    return { states, decision };
  }

  private logNotes(d: Decision) {
    const seen = new Set<string>();
    for (const n of d.notes) {
      const key = `${n.kind}:${n.node ?? ''}`;
      seen.add(key);
      // A wait is logged when who is up changes; everything else every time it is seen changed.
      const rest: Record<string, unknown> = { ...n.detail };
      delete rest.waitedMs;
      const text = JSON.stringify(rest);
      if (this.lastNote.get(key) === text) continue;
      this.lastNote.set(key, text);
      this.o.log.add(n.kind, { ...(n.node ? { node: n.node } : {}), ...n.detail });
    }
    for (const key of [...this.lastNote.keys()]) if (!seen.has(key)) this.lastNote.delete(key);
  }

  /** Carries the actions out in order. False when one failed (the rest are left for the next round). */
  private async carryOut(d: Decision, states: NodeState[]): Promise<boolean> {
    const { log, client, now } = this.o;
    if (d.actions.length === 0) return true;
    const failover = d.actions.find((a): a is Extract<Action, { do: 'promote' }> => a.do === 'promote' && a.reason === 'failover');
    const startedAt = now();
    const lost = this.memory.primary;
    if (failover) {
      log.add('failover_start', {
        lost,
        promoting: failover.node,
        failedChecks: lost ? this.memory.misses[lost] ?? 0 : 0,
        downMs: lost && this.downSince.has(lost) ? now() - this.downSince.get(lost)! : 0,
        candidates: states.filter((s) => s.reachable).map((s) => ({ node: s.name, history: progress(s), gtid: s.gtidCurrentPos, fetched: s.replica?.gtidIoPos ?? null, behindS: s.replica?.secondsBehind ?? null })),
      });
    }
    // The promotion (or the demotions) first, one at a time; then every node that has to follow, all at once:
    // a replica can take seconds to let go of a primary that is gone, and they need not wait for each other.
    const first = d.actions.filter((a) => a.do !== 'follow' && a.do !== 'start_replication');
    const rest = d.actions.filter((a) => a.do === 'follow' || a.do === 'start_replication');
    const act = async (a: Action): Promise<boolean> => {
      const t0 = now();
      try {
        if (a.do === 'promote') await client.promote(a.node);
        else if (a.do === 'follow') await client.follow(a.node, a.primary);
        else if (a.do === 'demote') await client.demote(a.node);
        else await client.startReplication(a.node);
        const ms = now() - t0;
        if (a.do === 'promote') log.add('promoted', { node: a.node, reason: a.reason, ms });
        else if (a.do === 'follow') log.add('following', { node: a.node, primary: a.primary, reason: a.reason, ms });
        else if (a.do === 'demote') log.add('demoted', { node: a.node, reason: a.reason, ms });
        else log.add('replication_started', { node: a.node, ms });
        return true;
      } catch (e) {
        log.add('action_failed', { action: a, error: (e as Error).message, ms: now() - t0 });
        if (a.do === 'promote' && failover) log.add('failover_failed', { lost, promoting: failover.node, error: (e as Error).message });
        return false;
      }
    };
    for (const a of first) {
      // A promotion that failed leaves no primary to follow: try the whole decision again next round.
      if (!(await act(a)) && a.do === 'promote') return false;
    }
    await Promise.all(rest.map(act));
    if (failover) {
      this.failovers++;
      log.add('failover_done', {
        lost,
        primary: failover.node,
        outageMs: lost && this.downSince.has(lost) ? now() - this.downSince.get(lost)! : now() - startedAt,
        ms: now() - startedAt,
        followers: d.actions.filter((a) => a.do === 'follow').map((a) => a.node),
        next: lost ? `when ${lost} comes back it rejoins as a replica` : undefined,
      });
    }
    return true;
  }

  private logTopology(states: NodeState[], acted: boolean) {
    const { log, now } = this.o;
    const picture = {
      primary: this.memory.primary,
      replicas: states
        .filter((s) => s.reachable && s.replica)
        .map((s) => ({ node: s.name, of: s.replica!.masterHost, io: s.replica!.ioRunning, sql: s.replica!.sqlRunning })),
      down: states.filter((s) => !s.reachable).map((s) => s.name),
    };
    const key = JSON.stringify(picture);
    const detail = () => ({
      ...picture,
      nodes: states.map((s) => ({ node: s.name, up: s.reachable, readOnly: s.reachable ? s.readOnly : null, gtid: s.gtidCurrentPos || null, behindS: s.replica?.secondsBehind ?? null })),
    });
    // Not while actions are being carried out: the picture is of before them. The next round logs the result.
    if (!acted && key !== this.lastTopology) {
      this.lastTopology = key;
      this.lastStatusAt = now();
      log.add('topology', detail());
    } else if (now() - this.lastStatusAt >= this.o.statusEveryMs) {
      this.lastStatusAt = now();
      log.add('status', detail());
    }
  }

  /** Checks every `everyMs` until `stop` is called. A round that throws is logged and the loop carries on. */
  run(everyMs: number): { stop: () => void; done: Promise<void> } {
    let stopped = false;
    let wake: (() => void) | undefined;
    const done = (async () => {
      while (!stopped) {
        const started = Date.now();
        try {
          await this.tick();
        } catch (e) {
          this.o.log.add('tick_failed', { error: (e as Error).message });
        }
        // A round every everyMs, counted from its start: a check that waits on a dead node must not stretch the next.
        const pause = Math.max(100, everyMs - (Date.now() - started));
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, pause);
        });
      }
    })();
    return { stop: () => { stopped = true; wake?.(); }, done };
  }
}
