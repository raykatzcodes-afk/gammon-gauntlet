// Sends run events to the MES. Play never waits on it: events are queued and
// posted in the background, and kept for the next try if the server is away.
// It also counts how the posting goes (telemetryStats) and tells listeners
// (the game log) what it was given and what it had to drop.

import type { RunEvent } from './events.ts';

const MAX_QUEUE = 300;
let queue: RunEvent[] = [];
let sending = false;

export interface TelemetryStats {
  queued: number;
  /** When the post now in flight was sent, or null when none is. */
  pendingSince: number | null;
  postsOk: number;
  postsFailed: number;
  postsRejected: number;
  /** Events thrown away because the queue was full. */
  dropped: number;
}

const stats: TelemetryStats = { queued: 0, pendingSince: null, postsOk: 0, postsFailed: 0, postsRejected: 0, dropped: 0 };

export const telemetryStats = (): TelemetryStats => ({ ...stats, queued: queue.length });

/** What report() was given, and the events a full queue made it drop. */
export type ReportListener = (events: RunEvent[], dropped: RunEvent[]) => void;
const listeners: ReportListener[] = [];
export function onReport(fn: ReportListener): () => void {
  listeners.push(fn);
  return () => void listeners.splice(listeners.indexOf(fn), 1);
}

/** A week's detail is a few kB: a post carries as many events as fit in this, and never more than 50. */
export const BATCH_BYTES = 200_000;

/** The events of the next post: from the front of the queue, at least one. */
export function nextBatch(q: readonly RunEvent[]): RunEvent[] {
  const batch: RunEvent[] = [];
  let size = 2;
  for (const e of q.slice(0, 50)) {
    size += JSON.stringify(e).length + 1;
    if (batch.length > 0 && size > BATCH_BYTES) break;
    batch.push(e);
  }
  return batch;
}

export function report(events: RunEvent[]): void {
  if (events.length === 0) return;
  const all = [...queue, ...events];
  const dropped = all.length > MAX_QUEUE ? all.slice(0, all.length - MAX_QUEUE) : [];
  stats.dropped += dropped.length;
  queue = all.slice(-MAX_QUEUE);
  for (const fn of listeners) {
    try {
      fn(events, dropped);
    } catch {
      // The log must never stop the game from reporting.
    }
  }
  void flush();
}

async function flush(): Promise<void> {
  if (sending || queue.length === 0) return;
  sending = true;
  const batch = nextBatch(queue);
  stats.pendingSince = Date.now();
  try {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
      keepalive: true,
    });
    // The answer is read to its end: a request whose answer nobody reads is never finished, and is reported as
    // aborted when the page goes away, though the MES took the events (finding F-029).
    await res.arrayBuffer().catch(() => {});
    // 4xx means the batch itself is bad: drop it rather than retry forever.
    if (res.ok || (res.status >= 400 && res.status < 500)) queue = queue.slice(batch.length);
    if (res.ok) stats.postsOk++;
    else if (res.status < 500) stats.postsRejected++;
    else stats.postsFailed++;
  } catch {
    // Offline or no server (plain `vite` dev): keep the events for later.
    stats.postsFailed++;
  } finally {
    sending = false;
    stats.pendingSince = null;
  }
  if (queue.length > 0) setTimeout(() => void flush(), 5000);
}
