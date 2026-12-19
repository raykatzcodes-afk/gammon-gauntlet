// HTTP side of the MES: the browser posts run events and reads the dashboard;
// in production the same server also serves the built game from dist/.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { parseEvent } from '../src/telemetry/events.ts';
import type { Analytics, Leaderboard, Store } from './mes/store.ts';
import { LineError, type Host } from './host.ts';
import { parseLogPost, type RunLog } from './runLog.ts';

/** A batch of events: a week's detail is a few kB, and a batch has up to 50 events. */
const MAX_BODY = 1024 * 1024;
const ANALYTICS_FRESH_MS = 4000;
const LEADERBOARD_FRESH_MS = 2000;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export interface ApiOptions {
  port: number;
  store: Store;
  host?: Host;
  /** The running log that browsers and the soak harness add to (POST /api/log). */
  runLog?: RunLog;
  /**
   * Another site allowed to use the API from a browser (CORS), e.g. https://someone.github.io: the demo build on
   * GitHub Pages reporting to this MES so its counter and leaderboard are everyone's. '*' allows any site.
   */
  corsOrigin?: string;
  /** Folder with the built front end; omitted in development (Vite serves it). */
  staticDir?: string;
  log?: (s: string) => void;
}

export function startApi({ port, store, host, runLog, staticDir, corsOrigin, log = console.log }: ApiOptions): Promise<Server> {
  let board: { at: number; body: Promise<Leaderboard> } | null = null;
  let analytics: { at: number; body: Promise<Analytics> } | null = null;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://local');
    // Another site's pages may use the API only when this MES was told so; the answer names that one site.
    if (corsOrigin && url.pathname.startsWith('/api/')) {
      res.setHeader('access-control-allow-origin', corsOrigin);
      res.setHeader('vary', 'origin');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' });
        return res.end();
      }
    }
    try {
      if (url.pathname === '/api/health') return send(res, 200, { ok: true });

      if (url.pathname === '/api/events' && req.method === 'POST') {
        let raw: unknown;
        try {
          raw = JSON.parse(await readBody(req));
        } catch {
          return send(res, 400, { error: 'bad_json' });
        }
        const list = Array.isArray(raw) ? raw : [raw];
        if (list.length > 50) return send(res, 400, { error: 'too_many' });
        const events = list.map(parseEvent);
        if (events.some((e) => e === null)) return send(res, 400, { error: 'bad_event' });
        // Browsers can only report web runs; line runs arrive over HSMS.
        for (const e of events) await store.record(e!.type === 'RUN_STARTED' ? { ...e!, source: 'web', toolId: undefined } : e!);
        return send(res, 200, { accepted: events.length });
      }

      // Entries for the running log from a browser or the soak harness.
      if (url.pathname === '/api/log' && req.method === 'POST') {
        if (!runLog) return send(res, 404, { error: 'no_run_log' });
        let raw: unknown;
        try {
          raw = JSON.parse(await readBody(req));
        } catch {
          return send(res, 400, { error: 'bad_json' });
        }
        const entries = parseLogPost(raw, Date.now());
        if (!entries) return send(res, 400, { error: 'bad_entry' });
        for (const e of entries) runLog.write(e);
        return send(res, 200, { accepted: entries.length });
      }

      if (url.pathname === '/api/dashboard' && req.method === 'GET') {
        return send(res, 200, await store.dashboard());
      }

      // How much everyone has played and the best runs: asked for by every open game, so answered from the last answer for a moment.
      if (url.pathname === '/api/leaderboard' && req.method === 'GET') {
        if (!board || Date.now() - board.at > LEADERBOARD_FRESH_MS) board = { at: Date.now(), body: store.leaderboard() };
        try {
          return send(res, 200, await board.body);
        } catch (e) {
          board = null;
          throw e;
        }
      }

      // The analytics over the detail tables. Thirty queries: answered from the last answer while it is fresh.
      if (url.pathname === '/api/analytics' && req.method === 'GET') {
        if (!analytics || Date.now() - analytics.at > ANALYTICS_FRESH_MS) analytics = { at: Date.now(), body: store.analytics() };
        try {
          return send(res, 200, await analytics.body);
        } catch (e) {
          analytics = null;
          throw e;
        }
      }

      // Remote command to a line (S2F41), e.g. POST /api/tools/LINE-01/START?runs=5
      const cmd = /^\/api\/tools\/(LINE-\d{2,5})\/(START|STOP)$/.exec(url.pathname);
      if (cmd && req.method === 'POST') {
        if (!host) return send(res, 503, { error: 'no_host' });
        // An unknown or offline line is the caller's mistake (404), not a server error.
        if (!host.tools().includes(cmd[1])) return send(res, 404, { error: 'not_connected' });
        const runs = Math.min(100, Math.max(1, Number(url.searchParams.get('runs') ?? 1) || 1));
        try {
          const hcack = await host.command(cmd[1], cmd[2] as 'START' | 'STOP', cmd[2] === 'START' ? { RUNS: runs } : {});
          return send(res, 200, { hcack });
        } catch (e) {
          // The line dropped between the check and the command, or did not answer: its state, not a server fault.
          if (e instanceof LineError) return send(res, e.code === 'not_connected' ? 404 : e.code === 'dropped' ? 409 : 504, { error: `line_${e.code}`.replace('line_not_connected', 'not_connected') });
          throw e;
        }
      }

      if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not_found' });
      if (staticDir && (req.method === 'GET' || req.method === 'HEAD')) return serveStatic(staticDir, url.pathname, res);
      send(res, 404, { error: 'not_found' });
    } catch (e) {
      log(`${req.method} ${url.pathname}: ${(e as Error).message}`);
      if (!res.headersSent) send(res, 500, { error: 'server_error' });
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

async function serveStatic(root: string, path: string, res: ServerResponse) {
  const base = normalize(root);
  let file = normalize(join(base, decodeURIComponent(path)));
  if (file !== base && !file.startsWith(base + sep)) return send(res, 403, { error: 'forbidden' });
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    // A page the app routes itself (/mes) falls back to index.html. A file that is not there does not: a script
    // or stylesheet answered with HTML cannot run, and with parts of the game loaded on demand an open tab does ask
    // for last week's files after a deploy (finding F-014).
    if (extname(file) !== '' || file.startsWith(join(base, 'assets') + sep)) return send(res, 404, { error: 'not_found' });
    file = join(base, 'index.html'); // single-page app
  }
  try {
    const body = await readFile(file);
    const immutable = file.includes(`${sep}assets${sep}`);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(body);
  } catch {
    send(res, 404, { error: 'not_found' });
  }
}
