// The MES's way to its databases. It holds a connection pool for every node,
// sends writes to the one node that takes them (the primary) and reads to a
// replica that is keeping up, and when the primary is lost it waits for the
// failover controller to promote a replica, finds it and sends the write again.
// The store's writes are safe to send twice (mariaDbStore.ts), so a write that
// was cut off half-way is simply repeated on the new primary.
//
// With one node (a plain DATABASE_URL) it is the same thing with nothing to choose.

import type { DbLog } from './dbLog.ts';

/** What a node says about itself when the router asks. */
export interface Probe {
  /** The node refuses writes: it is a replica (or a primary that has not been given its writes yet). */
  readOnly: boolean;
  /** It is copying from a primary and both replication threads run. */
  replicating: boolean;
  /** Seconds behind its primary; null when not known. */
  lagSeconds: number | null;
}

export interface RouterNode<P> {
  name: string;
  pool: P;
}

export interface RouterOptions<P> {
  nodes: RouterNode<P>[];
  /** Asks a node how it is. Throws when the node cannot be reached. */
  probe: (pool: P) => Promise<Probe>;
  /** Closes a node's pool. */
  end?: (pool: P) => Promise<void>;
  log?: DbLog;
  /** How long a write waits for a primary before it gives up. Default 60 s. */
  waitMs?: number;
  /** Pause between looks for a primary. Default 500 ms. */
  retryMs?: number;
  /** Where reads go: a replica that keeps up (falling back to the primary), or always the primary. Default 'replica' with more than one node. */
  reads?: 'replica' | 'primary';
  /** A replica further behind than this gets no reads. Default 5 s. */
  maxLagSeconds?: number;
  /** How long a chosen replica is kept before it is checked again. Default 5 s. */
  readerTtlMs?: number;
  /** How long a node may take to answer a probe. Default 3 s. */
  probeMs?: number;
  /** How long a node that did not answer is left alone before it is asked again. Default 2 s. */
  downRetryMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** mysql2 / Node error codes that mean "this node is gone or no longer takes writes", not "the statement is wrong". */
const LOST_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST', 'PROTOCOL_SEQUENCE_TIMEOUT', 'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR', 'PROTOCOL_ENQUEUE_AFTER_QUIT',
  'ER_OPTION_PREVENTS_STATEMENT', 'ER_SERVER_SHUTDOWN', 'ER_CONNECTION_KILLED', 'ER_CON_COUNT_ERROR', 'ER_READ_ONLY_MODE', 'POOL_CLOSED',
]);
/** 1290 read-only, 1053 shutting down, 1927 connection killed, 2006/2013 gone away, 1040 too many connections, 1836 read-only mode. */
const LOST_ERRNOS = new Set([1290, 1053, 1927, 2006, 2013, 1040, 1836]);

/** True for an error that a failover explains: the write should be sent again to whoever is primary now. */
export function isNodeLost(e: unknown): boolean {
  const err = e as { code?: string; errno?: number; message?: string; fatal?: boolean };
  if (err?.code && LOST_CODES.has(err.code)) return true;
  if (typeof err?.errno === 'number' && LOST_ERRNOS.has(err.errno)) return true;
  return /closed state|connection is closed|Pool is closed|read-only option|connect ETIMEDOUT/i.test(String(err?.message ?? ''));
}

/** A write that waited this long for a primary is flagged in the log as finding F-018. */
export const SLOW_FAILOVER_MS = 15_000;

export class NoPrimaryError extends Error {
  constructor(waitedMs: number, last: string) {
    super(`no database node took the write within ${waitedMs} ms (${last})`);
    this.name = 'NoPrimaryError';
  }
}

export class ClusterRouter<P> {
  private readonly o: Required<Omit<RouterOptions<P>, 'log' | 'end'>> & Pick<RouterOptions<P>, 'log' | 'end'>;
  private writer: RouterNode<P> | null = null;
  private lastWriter: string | null = null;
  private lostAt: number | null = null;
  private reader: RouterNode<P> | null = null;
  private readerAt = 0;
  private finding: Promise<RouterNode<P> | null> | null = null;
  /** Questions to nodes that have not been answered yet (one for each node at most). */
  private asking = new Map<string, Promise<Probe | null>>();
  /** Nodes that did not answer, and when they may be asked again. */
  private downUntil = new Map<string, number>();
  /** Times the router moved its writes to another node. */
  switches = 0;
  /** Writes that had to be sent again. */
  retries = 0;

  constructor(o: RouterOptions<P>) {
    if (o.nodes.length === 0) throw new Error('the router needs at least one database node');
    this.o = {
      waitMs: 60_000, retryMs: 500, maxLagSeconds: 5, readerTtlMs: 5000, probeMs: 3000, downRetryMs: 2000,
      reads: o.nodes.length > 1 ? 'replica' : 'primary',
      now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      // (Options passed as undefined mean 'the default'.)
      ...(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as RouterOptions<P>),
    };
  }

  get nodes(): readonly RouterNode<P>[] {
    return this.o.nodes;
  }

  /** The node writes go to right now (null while there is none). */
  get writerName(): string | null {
    return this.writer?.name ?? null;
  }

  /** The pool of the node writes go to; throws when there is none (call write() to wait for one). */
  writerPool(): P {
    if (!this.writer) throw new Error('no primary database node is known yet');
    return this.writer.pool;
  }

  /**
   * Asks a node how it is; null when it does not answer in time. A node is never asked twice at once, and one that
   * did not answer is left alone for a moment: in Docker the name of a killed container takes seconds to fail to
   * resolve, each attempt holds one of Node's four lookup threads, and asking again on every retry starved the
   * lookups of the healthy nodes (finding F-018).
   */
  private async probe(n: RouterNode<P>): Promise<Probe | null> {
    if ((this.downUntil.get(n.name) ?? 0) > this.o.now()) return null;
    let asking = this.asking.get(n.name);
    if (!asking) {
      asking = (async () => this.o.probe(n.pool))().catch(() => null).finally(() => this.asking.delete(n.name));
      this.asking.set(n.name, asking);
    }
    let timer: NodeJS.Timeout | undefined;
    const answer = await Promise.race([
      asking,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), this.o.probeMs);
      }),
    ]);
    clearTimeout(timer);
    if (answer) this.downUntil.delete(n.name);
    else this.downUntil.set(n.name, this.o.now() + this.o.downRetryMs);
    return answer;
  }

  /** Asks every node and takes the one that accepts writes. Calls made at the same time share one look. */
  private findWriter(): Promise<RouterNode<P> | null> {
    this.finding ??= (async () => {
      try {
        const probes = await Promise.all(this.o.nodes.map(async (n) => ({ n, p: await this.probe(n) })));
        const writable = probes.filter((x) => x.p && !x.p.readOnly).map((x) => x.n);
        // Two writable nodes should not happen (the controller stops it); stay where we were if we can.
        const found = writable.find((n) => n.name === this.lastWriter) ?? writable[0] ?? null;
        if (found) this.setWriter(found, probes.filter((x) => x.p).map((x) => x.n.name));
        return found;
      } finally {
        this.finding = null;
      }
    })();
    return this.finding;
  }

  private setWriter(n: RouterNode<P>, up: string[]) {
    this.writer = n;
    const now = this.o.now();
    if (this.lastWriter === null) {
      this.o.log?.add('writer', { node: n.name, up });
    } else if (this.lastWriter !== n.name) {
      this.switches++;
      this.o.log?.add('writer_changed', { from: this.lastWriter, to: n.name, waitedMs: this.lostAt === null ? 0 : now - this.lostAt, up });
    } else if (this.lostAt !== null) {
      this.o.log?.add('writer_back', { node: n.name, waitedMs: now - this.lostAt });
    }
    this.lastWriter = n.name;
    this.lostAt = null;
    this.reader = null;
  }

  private loseWriter(n: RouterNode<P>, e: unknown) {
    if (this.writer !== n) return;
    this.writer = null;
    this.lostAt = this.o.now();
    const err = e as { code?: string; errno?: number; message?: string };
    this.o.log?.add('writer_lost', { node: n.name, error: err.code ?? err.message, errno: err.errno });
  }

  /**
   * Runs a write on the primary. If the primary is lost, waits for a new one (up to waitMs)
   * and runs the write again; any other error is the caller's.
   */
  async write<T>(work: (pool: P, node: string) => Promise<T>): Promise<T> {
    const started = this.o.now();
    let last = 'no node accepts writes';
    let tries = 0;
    for (;;) {
      const node = this.writer ?? (await this.findWriter());
      if (node) {
        try {
          const result = await work(node.pool, node.name);
          if (tries > 0) {
            const waitedMs = this.o.now() - started;
            this.o.log?.add('write_recovered', { node: node.name, tries: tries + 1, waitedMs });
            // A failover takes under ten seconds; a write that waited much longer was held up by something else.
            if (waitedMs >= SLOW_FAILOVER_MS) {
              this.o.log?.add('finding', { id: 'F-018', msg: `a write waited ${Math.round(waitedMs / 1000)} s for a primary (a failover should take under 10 s)`, data: { node: node.name, tries: tries + 1, waitedMs } });
            }
          }
          return result;
        } catch (e) {
          if (!isNodeLost(e)) throw e;
          last = `${node.name}: ${(e as { code?: string }).code ?? (e as Error).message}`;
          this.loseWriter(node, e);
        }
      }
      tries++;
      this.retries++;
      const waited = this.o.now() - started;
      if (waited >= this.o.waitMs) {
        this.o.log?.add('write_gave_up', { tries, waitedMs: waited, last });
        throw new NoPrimaryError(waited, last);
      }
      await this.o.sleep(this.o.retryMs);
    }
  }

  /** A replica that is keeping up, or null. */
  private async findReader(): Promise<RouterNode<P> | null> {
    const others = this.o.nodes.filter((n) => n !== this.writer);
    const probes = await Promise.all(others.map(async (n) => ({ n, p: await this.probe(n) })));
    const ok = probes.filter((x) => x.p && x.p.readOnly && x.p.replicating && x.p.lagSeconds !== null && x.p.lagSeconds <= this.o.maxLagSeconds);
    ok.sort((a, b) => a.p!.lagSeconds! - b.p!.lagSeconds!);
    return ok[0]?.n ?? null;
  }

  /** Runs a read on a replica that keeps up; on the primary when there is none, or when the replica fails. */
  async read<T>(work: (pool: P, node: string) => Promise<T>): Promise<T> {
    if (this.o.reads === 'replica') {
      const now = this.o.now();
      if (!this.reader || now - this.readerAt >= this.o.readerTtlMs) {
        const before = this.reader?.name ?? null;
        this.reader = await this.findReader();
        this.readerAt = now;
        if ((this.reader?.name ?? null) !== before) this.o.log?.add('reader', { node: this.reader?.name ?? null, was: before, fallback: this.reader ? undefined : 'primary' });
      }
      const reader = this.reader;
      if (reader) {
        try {
          return await work(reader.pool, reader.name);
        } catch (e) {
          if (!isNodeLost(e)) throw e;
          this.o.log?.add('reader_lost', { node: reader.name, error: (e as { code?: string }).code ?? (e as Error).message });
          if (this.reader === reader) this.reader = null;
        }
      }
    }
    return this.write(work);
  }

  async close(): Promise<void> {
    if (this.o.end) await Promise.all(this.o.nodes.map((n) => this.o.end!(n.pool).catch(() => {})));
  }
}
