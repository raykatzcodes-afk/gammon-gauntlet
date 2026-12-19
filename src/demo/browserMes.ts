// The MES, run in the browser for the demo build. It is the server's own
// in-memory store (server/mes/memoryStore.ts) behind the same routes the server
// has (server/api.ts), so the game and the dashboard talk to it exactly as they
// talk to the real one: POST /api/events, GET /api/dashboard, GET /api/analytics.
//
// What is different from the real MES, and said so on the dashboard:
//   - no MariaDB: the record is in memory, and the player's own events are kept
//     in this browser's localStorage and played back on the next visit
//   - no HSMS: the production lines on the dashboard are simulated here
//     (virtualLines.ts) with the same simulation the headless lines run

import { MemoryStore } from '../../server/mes/memoryStore.ts';
import { parseEvent, type RunEvent } from '../telemetry/events.ts';

export const STORAGE_KEY = 'gammon-gauntlet-demo-mes';
/** The player's events kept for the next visit: about this many characters of JSON, oldest dropped first. */
export const KEEP_CHARS = 1_500_000;

export interface Answer {
  status: number;
  body: unknown;
}

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class BrowserMes {
  readonly store = new MemoryStore();
  private readonly storage: Kept | null;
  private kept: RunEvent[] = [];
  private size = 0;

  constructor(storage: Kept | null = null) {
    this.storage = storage;
  }

  /** Plays back the events this browser kept from earlier visits. Returns how many there were. */
  async restore(): Promise<number> {
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      // Not JSON any more: start empty.
    }
    if (!Array.isArray(raw)) return 0;
    for (const item of raw) {
      const e = parseEvent(item);
      if (!e) continue;
      await this.store.record(e);
      this.remember(e);
    }
    return this.kept.length;
  }

  private remember(e: RunEvent) {
    this.kept.push(e);
    this.size += JSON.stringify(e).length + 1;
    // Over the limit: the oldest fifth goes. (The store copes with a run whose start it never saw.)
    while (this.size > KEEP_CHARS && this.kept.length > 1) {
      for (const old of this.kept.splice(0, Math.max(1, Math.floor(this.kept.length / 5)))) this.size -= JSON.stringify(old).length + 1;
    }
  }

  private save() {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.kept));
    } catch {
      // Storage full or switched off: the record still lasts until the tab is closed.
    }
  }

  /** The player's events on record in this browser. */
  get keptEvents(): number {
    return this.kept.length;
  }

  /** Answers a request the way server/api.ts does. */
  async handle(method: string, path: string, body?: string): Promise<Answer> {
    if (path === '/api/health') return { status: 200, body: { ok: true, demo: true } };

    if (path === '/api/events' && method === 'POST') {
      let raw: unknown;
      try {
        raw = JSON.parse(body ?? '');
      } catch {
        return { status: 400, body: { error: 'bad_json' } };
      }
      const list = Array.isArray(raw) ? raw : [raw];
      if (list.length > 50) return { status: 400, body: { error: 'too_many' } };
      const events = list.map(parseEvent);
      if (events.some((e) => e === null)) return { status: 400, body: { error: 'bad_event' } };
      for (const e of events as RunEvent[]) {
        // A browser reports web runs, here as on the server.
        const mine: RunEvent = e.type === 'RUN_STARTED' ? { ...e, source: 'web', toolId: undefined } : e;
        await this.store.record(mine);
        this.remember(mine);
      }
      this.save();
      return { status: 200, body: { accepted: events.length } };
    }

    // The running log is a file on the server; here there is nowhere to keep it.
    if (path === '/api/log' && method === 'POST') return { status: 200, body: { accepted: 0 } };
    if (path === '/api/dashboard' && method === 'GET') return { status: 200, body: await this.store.dashboard() };
    if (path === '/api/analytics' && method === 'GET') return { status: 200, body: await this.store.analytics() };
    // This browser's own record: its plant's lines and whoever played here.
    if (path === '/api/leaderboard' && method === 'GET') return { status: 200, body: { ...(await this.store.leaderboard()), scope: 'browser' } };
    // Remote commands go to lines over HSMS: there is no HSMS host in a browser.
    if (/^\/api\/tools\//.test(path)) return { status: 503, body: { error: 'no_host' } };
    return { status: 404, body: { error: 'not_found' } };
  }
}

/**
 * Sends every request for /api/... to the MES in this page and leaves the rest to the network.
 * Returns the function that puts the real fetch back.
 *
 * With `globalMes` (the address of a real MES that allows this site, see CORS_ORIGIN in server/main.ts) the
 * counter and the leaderboard are everyone's: the player's events are sent there as well as kept here, and the
 * leaderboard is read from there. When it does not answer, the page's own leaderboard is shown instead.
 */
export function routeApiTo(mes: BrowserMes, target: { fetch: typeof fetch } = globalThis, globalMes = ''): () => void {
  const real = target.fetch;
  const remote = globalMes.replace(/\/+$/, '');
  target.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith('/') ? url.split(/[?#]/)[0] : new URL(url).pathname;
    if (!path.startsWith('/api/')) return real.call(target, input, init);
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    if (remote && path === '/api/leaderboard' && method === 'GET') {
      try {
        const res = await real.call(target, `${remote}/api/leaderboard`, { signal: AbortSignal.timeout(5000) });
        if (res.ok) return res;
      } catch {
        // The shared MES is away: fall through to this page's own.
      }
    }
    const answer = await mes.handle(method, path, body);
    // What this page accepted goes to the shared MES too. Play never waits on it, and its answer is read to the end (F-029).
    if (remote && path === '/api/events' && method === 'POST' && answer.status === 200) {
      void real
        .call(target, `${remote}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true })
        .then((res) => res.arrayBuffer())
        .catch(() => {});
    }
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  };
  return () => {
    target.fetch = real;
  };
}
