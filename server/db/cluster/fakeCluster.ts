// A cluster of database nodes that lives in memory, for the failover tests: nodes
// can be killed and started, take writes when they are the primary, and copy
// their primary's history the way replicas do. It answers the controller through
// the same interface as the real nodes (mariaNode.ts) and the router through
// fake pools, so the tests run the real failover rules and the real router.

import type { ClusterClient } from './controller.ts';
import type { Probe } from './router.ts';
import type { NodeState } from './topology.ts';

export interface FakeNode {
  name: string;
  serverId: number;
  up: boolean;
  readOnly: boolean;
  /** Every write the node holds, in order: the node's history. */
  rows: string[];
  /** Who it copies from. */
  master: string | null;
  /** Replication stopped by hand (STOP SLAVE). */
  stopped: boolean;
  /** Held back: it stays a replica but copies nothing (a replica that lags). */
  held: boolean;
  sqlErrno: number;
}

/** What the router holds for a node: enough to find it again. */
export interface FakePool {
  name: string;
}

const err = (code: string, errno: number, message: string) => Object.assign(new Error(message), { code, errno });

export class FakeCluster implements ClusterClient {
  readonly nodes = new Map<string, FakeNode>();
  /** Every order the controller gave, e.g. "promote db-2", "follow db-3 db-2". */
  readonly orders: string[] = [];
  /** Makes the next promotion of this node fail once. */
  failPromotionOf: string | null = null;

  constructor(names: readonly string[]) {
    names.forEach((name, i) => this.nodes.set(name, { name, serverId: i + 1, up: true, readOnly: true, rows: [], master: null, stopped: false, held: false, sqlErrno: 0 }));
  }

  node(name: string): FakeNode {
    const n = this.nodes.get(name);
    if (!n) throw new Error(`no node ${name}`);
    return n;
  }

  /** The node dies at once, as `docker kill` does. */
  kill(name: string) {
    this.node(name).up = false;
  }

  /** The node starts again. Like the real ones it comes up read-only, whatever it was before. */
  start(name: string) {
    const n = this.node(name);
    n.up = true;
    n.readOnly = true;
  }

  /** A write as the MES sends it. Fails the way MariaDB does when the node is gone or read-only. */
  write(name: string, row: string) {
    const n = this.node(name);
    if (!n.up) throw err('ECONNREFUSED', -111, `connect ECONNREFUSED ${name}:3306`);
    if (n.readOnly) throw err('ER_OPTION_PREVENTS_STATEMENT', 1290, 'The MariaDB server is running with the --read-only option so it cannot execute this statement');
    if (!n.rows.includes(row)) n.rows.push(row); // idempotent, like the store's writes
    this.replicate();
  }

  /** Every live replica copies what its primary has and it lacks (called after each write; call it again after changing the cluster). */
  replicate() {
    for (let pass = 0; pass < this.nodes.size; pass++) {
      for (const n of this.nodes.values()) {
        if (!n.up || !n.master || n.stopped || n.held || n.sqlErrno) continue;
        const m = this.nodes.get(n.master);
        if (!m?.up || this.diverged(n, m)) continue;
        n.rows = [...m.rows];
      }
    }
  }

  /** The replica holds something its primary does not: it cannot carry on from there. */
  private diverged(n: FakeNode, m: FakeNode): boolean {
    return n.rows.some((r, i) => m.rows[i] !== r);
  }

  private gtid(n: FakeNode): string {
    return n.rows.length ? `0-1-${n.rows.length}` : '';
  }

  async status(name: string): Promise<NodeState> {
    const n = this.node(name);
    if (!n.up) return { name, reachable: false, error: 'ECONNREFUSED', readOnly: true, serverId: 0, gtidCurrentPos: '', replica: null };
    const m = n.master ? this.nodes.get(n.master) : undefined;
    const connected = !!m?.up && !n.stopped;
    const diverged = !!m?.up && this.diverged(n, m);
    return {
      name,
      reachable: true,
      readOnly: n.readOnly,
      serverId: n.serverId,
      gtidCurrentPos: this.gtid(n),
      replica: n.master
        ? {
            masterHost: n.master,
            ioRunning: connected && !diverged,
            sqlRunning: !n.stopped && !n.sqlErrno,
            ioErrno: diverged ? 1236 : connected || n.stopped ? 0 : 2003,
            ioError: diverged ? 'Got fatal error 1236 from master when reading data from binary log' : connected || n.stopped ? '' : `Can't connect to server on '${n.master}'`,
            sqlErrno: n.sqlErrno,
            sqlError: n.sqlErrno ? 'Could not execute Write_rows_v1 event' : '',
            secondsBehind: connected && !diverged ? (m && m.rows.length > n.rows.length ? 30 : 0) : null,
            gtidIoPos: this.gtid(n),
          }
        : null,
    };
  }

  private live(name: string): FakeNode {
    const n = this.node(name);
    if (!n.up) throw err('ECONNREFUSED', -111, `connect ECONNREFUSED ${name}:3306`);
    return n;
  }

  async promote(name: string): Promise<void> {
    this.orders.push(`promote ${name}`);
    const n = this.live(name);
    if (this.failPromotionOf === name) {
      this.failPromotionOf = null;
      throw new Error('promotion failed');
    }
    n.master = null;
    n.stopped = false;
    n.held = false;
    n.readOnly = false;
  }

  async follow(name: string, primary: string): Promise<void> {
    this.orders.push(`follow ${name} ${primary}`);
    const n = this.live(name);
    n.readOnly = true;
    n.master = primary;
    n.stopped = false;
    this.replicate();
  }

  async demote(name: string): Promise<void> {
    this.orders.push(`demote ${name}`);
    this.live(name).readOnly = true;
  }

  async startReplication(name: string): Promise<void> {
    this.orders.push(`start ${name}`);
    this.live(name).stopped = false;
    this.replicate();
  }

  /** The pools the router is given, one for each node. */
  pools(): { name: string; pool: FakePool }[] {
    return [...this.nodes.keys()].map((name) => ({ name, pool: { name } }));
  }

  /** What a node tells the router. */
  probe = async (pool: FakePool): Promise<Probe> => {
    const s = await this.status(pool.name);
    if (!s.reachable) throw err('ECONNREFUSED', -111, `connect ECONNREFUSED ${pool.name}:3306`);
    return { readOnly: s.readOnly, replicating: !!s.replica && s.replica.ioRunning && s.replica.sqlRunning, lagSeconds: s.replica?.secondsBehind ?? null };
  };

  /** Who is writable, and who copies from whom: "db-1* db-2<db-1 db-3<db-1 (db-4 down)". */
  picture(): string {
    return [...this.nodes.values()].map((n) => (!n.up ? `(${n.name} down)` : !n.readOnly ? `${n.name}*` : n.master ? `${n.name}<${n.master}` : n.name)).join(' ');
  }
}
