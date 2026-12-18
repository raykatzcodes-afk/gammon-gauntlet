// The failover rules of the MES database cluster, with no database in sight:
// given what each node says about itself, decide who is primary and what has to
// be done. The controller (controller.ts) asks the nodes, calls decide(), and
// carries out the actions; the tests drive the same function with a fake cluster.
//
// The cluster is one primary and its replicas (docker-compose.yml: db-1 .. db-4).
// Every node starts read-only (docker/db/conf/cluster.cnf); the only writable
// node is the one these rules make writable.

export interface ReplicaState {
  /** The node this one is copying from. */
  masterHost: string;
  /** The thread that fetches the primary's changes is connected. */
  ioRunning: boolean;
  /** The thread that applies them is running. */
  sqlRunning: boolean;
  ioErrno: number;
  ioError: string;
  sqlErrno: number;
  sqlError: string;
  /** Seconds behind the primary; null when not known (not connected). */
  secondsBehind: number | null;
  /** How far it has fetched (Gtid_IO_Pos): can be ahead of what it has applied. */
  gtidIoPos: string;
}

export interface NodeState {
  name: string;
  reachable: boolean;
  /** Why not, when it is not reachable. */
  error?: string;
  readOnly: boolean;
  serverId: number;
  /** The last transaction the node has (@@gtid_current_pos), e.g. "0-1-42". */
  gtidCurrentPos: string;
  /** null when the node copies from nobody (a primary, or a fresh node). */
  replica: ReplicaState | null;
}

export type Action =
  /** Make the node the writable primary (and stop it copying from anyone). */
  | { do: 'promote'; node: string; reason: 'bootstrap' | 'failover' | 'resume' }
  /** Make the node a read-only copy of the primary. */
  | { do: 'follow'; node: string; primary: string; reason: 'bootstrap' | 'failover' | 'rejoin' | 'repoint' }
  /** Take writes away from a node that should not have them. */
  | { do: 'demote'; node: string; reason: 'split_brain' | 'not_primary' }
  /** Start replication that was stopped by hand. */
  | { do: 'start_replication'; node: string };

/** Something worth a log line that needs no action. */
export interface Note {
  kind: 'waiting_for_nodes' | 'primary_unreachable' | 'no_candidate' | 'split_brain' | 'replica_broken';
  node?: string;
  detail: Record<string, unknown>;
}

export interface Memory {
  /** The node the controller last knew as primary. */
  primary: string | null;
  /** Checks in a row each node has failed. */
  misses: Record<string, number>;
  /** When the controller started (ms), for the bootstrap wait. */
  startedAt: number;
}

export interface Rules {
  /** Every node of the cluster, in order of preference (ties go to the first). */
  order: readonly string[];
  /** Checks in a row the primary must fail before a replica is promoted. */
  failAfter: number;
  /** How long a fresh cluster waits for every node to be up before choosing its first primary. */
  bootstrapWaitMs: number;
  now: number;
}

export interface Decision {
  /** The primary once the actions are done; null when there is none yet. */
  primary: string | null;
  actions: Action[];
  notes: Note[];
}

/** The sequence number of a GTID position in one domain: "0-1-42" → 42, "" → 0. */
export function gtidSeq(pos: string, domain = 0): number {
  let seq = 0;
  for (const part of pos.split(',')) {
    const m = /^\s*(\d+)-(\d+)-(\d+)\s*$/.exec(part);
    if (m && Number(m[1]) === domain) seq = Math.max(seq, Number(m[3]));
  }
  return seq;
}

/** How much of the primary's history a node holds: what it has, or has at least fetched. */
export const progress = (n: NodeState) => Math.max(gtidSeq(n.gtidCurrentPos), gtidSeq(n.replica?.gtidIoPos ?? ''));

/** The node with the most history; ties go to the earlier node in the cluster's order. */
export function mostAdvanced(nodes: readonly NodeState[], order: readonly string[]): NodeState | null {
  const rank = (n: NodeState) => (order.indexOf(n.name) < 0 ? order.length : order.indexOf(n.name));
  return [...nodes].sort((a, b) => progress(b) - progress(a) || rank(a) - rank(b))[0] ?? null;
}

/** The node most reachable replicas are copying from (how a restarted controller finds the primary). */
function mostFollowed(up: readonly NodeState[]): string | null {
  const votes = new Map<string, number>();
  for (const n of up) if (n.replica) votes.set(n.replica.masterHost, (votes.get(n.replica.masterHost) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/** The primary's binary log no longer holds what the replica asks for (it has changes the primary never saw, or is too far behind). */
const ER_MASTER_FATAL_ERROR_READING_BINLOG = 1236;

/** A replica that cannot carry on by itself: it needs a person, or a rebuild from a backup. */
export function brokenReason(r: ReplicaState): string | null {
  if (r.sqlErrno) return `cannot apply a change (${r.sqlErrno}): ${r.sqlError}`;
  if (r.ioErrno === ER_MASTER_FATAL_ERROR_READING_BINLOG) return `diverged from the primary (${r.ioErrno}): ${r.ioError}`;
  return null;
}

export function decide(nodes: readonly NodeState[], mem: Memory, rules: Rules): Decision {
  const actions: Action[] = [];
  const notes: Note[] = [];
  const up = nodes.filter((n) => n.reachable);
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const writable = up.filter((n) => !n.readOnly);

  let primary: string | null = null;
  let why: 'bootstrap' | 'failover' | null = null;

  if (writable.length === 1) {
    primary = writable[0].name;
  } else if (writable.length > 1) {
    // Two nodes taking writes. Keep the one we knew (else the one with the most history) and stop the rest.
    const keep = writable.find((n) => n.name === mem.primary) ?? mostAdvanced(writable, rules.order)!;
    primary = keep.name;
    notes.push({ kind: 'split_brain', detail: { writable: writable.map((n) => n.name), kept: keep.name } });
    for (const n of writable) if (n !== keep) actions.push({ do: 'demote', node: n.name, reason: 'split_brain' });
  } else {
    const believed = mem.primary ?? mostFollowed(up);
    if (!believed) {
      // A fresh cluster: nobody is writable and nobody copies from anybody.
      const waited = rules.now - mem.startedAt;
      if (up.length > 0 && (up.length === rules.order.length || waited >= rules.bootstrapWaitMs)) {
        primary = mostAdvanced(up, rules.order)!.name;
        why = 'bootstrap';
        actions.push({ do: 'promote', node: primary, reason: 'bootstrap' });
      } else {
        notes.push({ kind: 'waiting_for_nodes', detail: { up: up.map((n) => n.name), of: rules.order.length, waitedMs: waited } });
      }
    } else {
      const b = byName.get(believed);
      if (b?.reachable && !b.replica && up.every((n) => progress(n) <= progress(b))) {
        // The primary restarted (it comes back read-only) before anyone was promoted: give it its writes back.
        // (Not if a replica holds more than it does: then it lost its data, and it is no primary.)
        primary = believed;
        actions.push({ do: 'promote', node: believed, reason: 'resume' });
      } else if (b?.reachable) {
        // It is there but copying from someone else (or came back empty), and nobody is writable: choose again.
        primary = mostAdvanced(up, rules.order)!.name;
        why = 'failover';
        actions.push({ do: 'promote', node: primary, reason: 'failover' });
      } else {
        const misses = mem.misses[believed] ?? 0;
        if (misses < rules.failAfter) {
          notes.push({ kind: 'primary_unreachable', node: believed, detail: { misses, failAfter: rules.failAfter, error: b?.error } });
        } else {
          const best = mostAdvanced(up, rules.order);
          if (!best) {
            notes.push({ kind: 'no_candidate', node: believed, detail: { misses } });
          } else {
            primary = best.name;
            why = 'failover';
            actions.push({ do: 'promote', node: best.name, reason: 'failover' });
          }
        }
      }
    }
  }

  if (primary) {
    for (const n of up) {
      if (n.name === primary) continue;
      if (!n.readOnly && !actions.some((a) => a.do === 'demote' && a.node === n.name)) actions.push({ do: 'demote', node: n.name, reason: 'not_primary' });
      if (!n.replica || n.replica.masterHost !== primary) {
        actions.push({ do: 'follow', node: n.name, primary, reason: why ?? (n.replica ? 'repoint' : 'rejoin') });
      } else {
        const broken = brokenReason(n.replica);
        if (broken) notes.push({ kind: 'replica_broken', node: n.name, detail: { reason: broken, action: 'rebuild this node from a backup (docs/DATABASE.md)' } });
        else if (!n.replica.ioRunning && !n.replica.sqlRunning && !n.replica.ioErrno) actions.push({ do: 'start_replication', node: n.name });
      }
    }
  }

  return { primary, actions, notes };
}
