// The MES HTTP API against the in-memory store: event intake, the dashboard,
// remote commands without a host, and the static file server for the built game.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { LineError } from './host.ts';
import { startApi } from './api.ts';
import { MemoryStore } from './mes/memoryStore.ts';
import type { RunEvent } from '../src/telemetry/events.ts';
import type { Dashboard } from './mes/store.ts';

const at = Date.UTC(2026, 11, 16, 12);
let server: Server;
let base: string;
let root: string;
const logs: string[] = [];

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'gg-api-'));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'index.html'), '<!doctype html><title>gg</title>');
  await writeFile(join(root, 'assets', 'app-123.js'), 'console.log(1)');
  await writeFile(join(tmpdir(), 'gg-api-secret.txt'), 'secret');
  server = await startApi({ port: 0, store: new MemoryStore(), staticDir: root, log: (s) => logs.push(s) });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  await rm(root, { recursive: true, force: true });
  await rm(join(tmpdir(), 'gg-api-secret.txt'), { force: true });
});

const post = (path: string, body: string) => fetch(base + path, { method: 'POST', body, headers: { 'content-type': 'application/json' } });

describe('MES HTTP API', () => {
  it('answers health checks', async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ ok: true });
  });

  it('records browser runs as web runs, whatever they claim', async () => {
    const events: RunEvent[] = [
      { type: 'RUN_STARTED', runId: 'web-1', seed: 1, source: 'tool', toolId: 'LINE-09', upgradeLevels: 0, at },
      {
        type: 'LOT_COMPLETED', runId: 'web-1', lotNo: 1, sets: 10, good: 9, reworked: 0, scrapped: 1, escaped: 0,
        capital: 225, cycleMs: 0, defects: [{ station: 'CNC', code: 'TOOL_CHATTER', count: 1 }], at,
      },
    ];
    const r = await post('/api/events', JSON.stringify(events));
    expect(await r.json()).toEqual({ accepted: 2 });
    const d = (await (await fetch(`${base}/api/dashboard`)).json()) as Dashboard;
    expect(d.kpis).toMatchObject({ runsStarted: 1, lotsCompleted: 1, setsShipped: 9 });
    expect(d.recentRuns[0]).toMatchObject({ runId: 'web-1', source: 'web', toolId: null });
    expect(d.equipment).toEqual([]);
  });

  it('turns away bad input without storing any of it', async () => {
    expect((await post('/api/events', '{not json')).status).toBe(400);
    const many = JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ type: 'RUN_STARTED', runId: `r${i}`, seed: 1, source: 'web', upgradeLevels: 0, at })));
    expect(await (await post('/api/events', many)).json()).toEqual({ error: 'too_many' });
    const mixed = JSON.stringify([{ type: 'RUN_STARTED', runId: 'ok-1', seed: 1, source: 'web', upgradeLevels: 0, at }, { type: 'NOPE' }]);
    expect(await (await post('/api/events', mixed)).json()).toEqual({ error: 'bad_event' });
    const d = (await (await fetch(`${base}/api/dashboard`)).json()) as Dashboard;
    expect(d.recentRuns.map((r) => r.runId)).not.toContain('ok-1');
  });

  it('refuses bodies over 64 KiB', async () => {
    const r = await post('/api/events', JSON.stringify({ pad: 'x'.repeat(70 * 1024) })).catch(() => null);
    // Either a clean 400/500 or the server hanging up on the upload; never a 200.
    if (r) expect(r.status).not.toBe(200);
  });

  it('answers 503 for remote commands when no HSMS host is running', async () => {
    const r = await fetch(`${base}/api/tools/LINE-01/START?runs=3`, { method: 'POST' });
    expect(r.status).toBe(503);
    expect((await fetch(`${base}/api/tools/LINE-01/REBOOT`, { method: 'POST' })).status).toBe(404);
  });

  it('serves the built game, with long caching only for hashed assets', async () => {
    const page = await fetch(`${base}/`);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    const js = await fetch(`${base}/assets/app-123.js`);
    expect(js.headers.get('content-type')).toBe('text/javascript');
    expect(js.headers.get('cache-control')).toContain('immutable');
    // Unknown paths fall back to the single-page app, unknown API paths do not.
    expect(await (await fetch(`${base}/mes/anything`)).text()).toContain('<title>gg</title>');
    expect((await fetch(`${base}/api/nope`)).status).toBe(404);
  });

  it('F-014: answers 404 for a script or stylesheet that is not there, never the page', async () => {
    // An open tab asks for last week's lazily loaded chunk after a deploy. HTML with a 200 cannot run as a module.
    for (const path of ['/assets/Stage3D-00000000.js', '/assets/gone.css', '/old/bundle.js', '/favicon.ico']) {
      const r = await fetch(`${base}${path}`);
      expect(r.status, path).toBe(404);
      expect(r.headers.get('content-type'), path).not.toContain('text/html');
    }
    // A page the app routes itself still gets the app.
    const page = await fetch(`${base}/mes`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
  });

  it('does not serve files outside the static folder', async () => {
    for (const path of ['/..%2fgg-api-secret.txt', '/assets/..%2f..%2fgg-api-secret.txt', '/%2e%2e%2fgg-api-secret.txt']) {
      const r = await fetch(base + path);
      expect(await r.text()).not.toBe('secret');
    }
    expect((await fetch(`${base}/..%2fgg-api-secret.txt`)).status).toBe(403);
  });
});

describe('MES HTTP API remote commands', () => {
  it('answers 404 for a line that is not connected, and relays commands to one that is', async () => {
    const sent: unknown[] = [];
    const host = {
      server: null as never,
      tools: () => ['LINE-01'],
      command: async (toolId: string, rcmd: 'START' | 'STOP', params?: Record<string, number>) => {
        if (toolId !== 'LINE-01') throw new Error(`${toolId} is not connected`);
        sent.push([toolId, rcmd, params]);
        return 0;
      },
      close: async () => {},
    };
    const api = await startApi({ port: 0, store: new MemoryStore(), host, log: () => {} });
    const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    try {
      const missing = await fetch(`${url}/api/tools/LINE-02/START`, { method: 'POST' });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: 'not_connected' });
      const ok = await fetch(`${url}/api/tools/LINE-01/START?runs=500`, { method: 'POST' });
      expect(await ok.json()).toEqual({ hcack: 0 });
      expect(sent).toEqual([['LINE-01', 'START', { RUNS: 100 }]]);
      // A line that drops between the check and the command is a conflict with its state (409), and one that
      // never answers is a gateway timeout (504): neither is a server error (plan item 9).
      host.command = async (toolId: string) => {
        throw new LineError('dropped', toolId);
      };
      const dropped = await fetch(`${url}/api/tools/LINE-01/STOP`, { method: 'POST' });
      expect(dropped.status).toBe(409);
      expect(await dropped.json()).toEqual({ error: 'line_dropped' });
      host.command = async (toolId: string) => {
        throw new LineError('timeout', toolId);
      };
      expect((await fetch(`${url}/api/tools/LINE-01/STOP`, { method: 'POST' })).status).toBe(504);
      host.command = async (toolId: string) => {
        throw new LineError('not_connected', toolId);
      };
      const gone = await fetch(`${url}/api/tools/LINE-01/STOP`, { method: 'POST' });
      expect(gone.status).toBe(404);
      expect(await gone.json()).toEqual({ error: 'not_connected' });
    } finally {
      await new Promise((r) => api.close(r));
    }
  });
});

describe('MES HTTP API leaderboard', () => {
  it('answers the counter and the leaderboard, and takes a player\u2019s name with a run', async () => {
    await post('/api/events', JSON.stringify([
      { type: 'RUN_STARTED', runId: 'lb-1', seed: 1, source: 'web', upgradeLevels: 0, player: 'Ray', at },
      { type: 'LOT_COMPLETED', runId: 'lb-1', lotNo: 1, sets: 10, good: 10, reworked: 0, scrapped: 0, escaped: 0, capital: 100, defects: [], cycleMs: 0, at: at + 1 },
      { type: 'RUN_ENDED', runId: 'lb-1', reason: 'STOPPED', lots: 1, shipped: 10, capital: 100, kaizens: [], at: at + 2 },
    ]));
    const r = await fetch(`${base}/api/leaderboard`);
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
    const b = (await r.json()) as { weeksPlayed: number; top: { runId: string; player: string }[] };
    expect(b.weeksPlayed).toBeGreaterThanOrEqual(1);
    expect(b.top.find((x) => x.runId === 'lb-1')).toMatchObject({ player: 'Ray' });
    // A name that is not one is turned away with its run.
    expect((await post('/api/events', JSON.stringify({ type: 'RUN_STARTED', runId: 'lb-2', seed: 1, source: 'web', upgradeLevels: 0, player: '<img src=x>', at }))).status).toBe(400);
  });

  it('lets one other site use the API only when it was told to (CORS_ORIGIN)', async () => {
    const open = await startApi({ port: 0, store: new MemoryStore(), corsOrigin: 'https://example.github.io', log: () => {} });
    const url = `http://127.0.0.1:${(open.address() as AddressInfo).port}`;
    try {
      const pre = await fetch(`${url}/api/events`, { method: 'OPTIONS' });
      expect(pre.status).toBe(204);
      expect(pre.headers.get('access-control-allow-origin')).toBe('https://example.github.io');
      expect(pre.headers.get('access-control-allow-methods')).toContain('POST');
      expect((await fetch(`${url}/api/leaderboard`)).headers.get('access-control-allow-origin')).toBe('https://example.github.io');
    } finally {
      await new Promise((r) => open.close(r));
    }
  });
});
