// Sends run events to the MES. Play never waits on it: events are queued and
// posted in the background, and kept for the next try if the server is away.

import type { RunEvent } from './events.ts';

const MAX_QUEUE = 300;
let queue: RunEvent[] = [];
let sending = false;

export function report(events: RunEvent[]): void {
  if (events.length === 0) return;
  queue = [...queue, ...events].slice(-MAX_QUEUE);
  void flush();
}

async function flush(): Promise<void> {
  if (sending || queue.length === 0) return;
  sending = true;
  const batch = queue.slice(0, 50);
  try {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
      keepalive: true,
    });
    // 4xx means the batch itself is bad: drop it rather than retry forever.
    if (res.ok || (res.status >= 400 && res.status < 500)) queue = queue.slice(batch.length);
  } catch {
    // Offline or no server (plain `vite` dev): keep the events for later.
  } finally {
    sending = false;
  }
  if (queue.length > 0) setTimeout(() => void flush(), 5000);
}
