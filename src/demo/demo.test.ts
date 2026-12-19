// The demo build's MES in the page: the same answers as the server's routes, a
// plant with a past the moment it starts, and the player's own runs kept for
// the next visit.

import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { buildSections, type AnalyticsData } from '../ui/analyticsData.ts';
import { BrowserMes, KEEP_CHARS, routeApiTo, STORAGE_KEY } from './browserMes.ts';
import { keepRunning, lineId, seedPlant, VirtualLine } from './virtualLines.ts';

const NOW = Date.UTC(2026, 11, 19, 9);

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

function aRun(seed: number): RunEvent[] {
  const run = new FactoryRun({ runId: `mine-${seed}`, seed, plant: { product: 'classic', levels: {}, installed: [] }, rng: makeRng(seed), source: 'web' });
  const events: RunEvent[] = [];
  let t = NOW;
  simulateRun(run, (e) => events.push(e), () => (t += 1000));
  return events;
}

describe('the demo MES in the page', () => {
  it('answers the routes the server has', async () => {
    const mes = new BrowserMes();
    expect(await mes.handle('GET', '/api/health')).toEqual({ status: 200, body: { ok: true, demo: true } });
    const events = aRun(3);
    for (let i = 0; i < events.length; i += 50) {
      expect(await mes.handle('POST', '/api/events', JSON.stringify(events.slice(i, i + 50)))).toMatchObject({ status: 200 });
    }
    const dash = (await mes.handle('GET', '/api/dashboard')).body as { kpis: { runsStarted: number; lotsCompleted: number }; recentRuns: { source: string }[] };
    expect(dash.kpis).toMatchObject({ runsStarted: 1, lotsCompleted: events.filter((e) => e.type === 'LOT_COMPLETED').length });
    expect(dash.recentRuns[0].source).toBe('web');
    const analytics = (await mes.handle('GET', '/api/analytics')).body as AnalyticsData;
    expect(analytics.rows.totals[0].n).toBe(dash.kpis.lotsCompleted);
    // What the server turns down, this turns down the same way.
    expect(await mes.handle('POST', '/api/events', '{nope')).toEqual({ status: 400, body: { error: 'bad_json' } });
    expect(await mes.handle('POST', '/api/events', JSON.stringify({ type: 'LOT_COMPLETED', runId: 'x' }))).toEqual({ status: 400, body: { error: 'bad_event' } });
    expect(await mes.handle('POST', '/api/events', JSON.stringify(Array.from({ length: 51 }, () => events[0])))).toEqual({ status: 400, body: { error: 'too_many' } });
    expect((await mes.handle('POST', '/api/log', '[]')).status).toBe(200);
    expect((await mes.handle('POST', '/api/tools/LINE-01/START')).status).toBe(503);
    expect((await mes.handle('GET', '/api/nothing')).status).toBe(404);
    // A browser cannot pass itself off as a line.
    await mes.handle('POST', '/api/events', JSON.stringify({ ...events[0], runId: 'fake-line', source: 'tool', toolId: 'LINE-09' }));
    const after = (await mes.handle('GET', '/api/dashboard')).body as { recentRuns: { runId: string; source: string; toolId: string | null }[] };
    expect(after.recentRuns.find((r) => r.runId === 'fake-line')).toMatchObject({ source: 'web', toolId: null });
  });

  it('keeps the player\u2019s runs in the browser and plays them back on the next visit', async () => {
    const storage = memory();
    const first = new BrowserMes(storage);
    const events = aRun(4).slice(0, 50);
    expect(events.length).toBeGreaterThan(5);
    await first.handle('POST', '/api/events', JSON.stringify(events));
    expect(JSON.parse(storage.m.get(STORAGE_KEY)!)).toHaveLength(events.length);

    const next = new BrowserMes(storage);
    expect(await next.restore()).toBe(events.length);
    const a = (await first.handle('GET', '/api/dashboard')).body as { kpis: unknown };
    const b = (await next.handle('GET', '/api/dashboard')).body as { kpis: unknown };
    expect(b.kpis).toEqual(a.kpis);
    // Something else under the key, or nothing: an empty record, no error.
    storage.setItem(STORAGE_KEY, '{"not":"a list"');
    expect(await new BrowserMes(storage).restore()).toBe(0);
    expect(await new BrowserMes(null).restore()).toBe(0);
  });

  it('what it keeps stays under its limit: the oldest events go first', async () => {
    const storage = memory();
    const mes = new BrowserMes(storage);
    const events = aRun(5);
    const week = events.find((e) => e.type === 'LOT_DETAIL')!;
    const size = JSON.stringify(week).length;
    const many = Math.ceil((KEEP_CHARS * 1.3) / size);
    for (let i = 0; i < many; i += 50) {
      const batch = Array.from({ length: Math.min(50, many - i) }, (_, k) => ({ ...week, runId: `big-${i + k}` }));
      expect((await mes.handle('POST', '/api/events', JSON.stringify(batch))).status).toBe(200);
    }
    expect(storage.m.get(STORAGE_KEY)!.length).toBeLessThanOrEqual(KEEP_CHARS + size);
    expect(mes.keptEvents).toBeLessThan(many);
    const kept = JSON.parse(storage.m.get(STORAGE_KEY)!) as { runId: string }[];
    expect(kept.at(-1)!.runId).toBe(`big-${many - 1}`);
  });

  it('sends /api requests to the MES in the page and leaves the rest to the network', async () => {
    const asked: string[] = [];
    const target = { fetch: (async (input: RequestInfo | URL) => (asked.push(String(input)), new Response('page'))) as typeof fetch };
    const undo = routeApiTo(new BrowserMes(), target);
    expect(await (await target.fetch('/api/health')).json()).toEqual({ ok: true, demo: true });
    expect((await target.fetch('https://example.org/api/health?x=1')).status).toBe(200);
    expect((await target.fetch('/api/events', { method: 'POST', body: '[]' })).status).toBe(200);
    expect(await (await target.fetch('/assets/app.js')).text()).toBe('page');
    expect(asked).toEqual(['/assets/app.js']);
    undo();
    await target.fetch('/api/health');
    expect(asked).toEqual(['/assets/app.js', '/api/health']);
  });
});

describe('the demo plant', () => {
  it('has three lines with a past the moment it starts: runs, reviews, purchases, and a dashboard with something on every page', async () => {
    const mes = new BrowserMes();
    const lines = await seedPlant(mes.store, NOW);
    expect(lines.map((l) => l.toolId)).toEqual([lineId(1), lineId(2), lineId(3)]);
    const dash = (await mes.handle('GET', '/api/dashboard')).body as {
      kpis: { runsStarted: number; lotsCompleted: number; setsShipped: number };
      equipment: { toolId: string; state: string; runs: number }[];
      history: { timeline: { at: number }[] };
    };
    expect(dash.equipment.map((e) => [e.toolId, e.state])).toEqual([['LINE-01', 'ONLINE'], ['LINE-02', 'ONLINE'], ['LINE-03', 'ONLINE']]);
    expect(dash.kpis.runsStarted).toBeGreaterThanOrEqual(6);
    expect(dash.kpis.lotsCompleted).toBeGreaterThan(150);
    expect(dash.kpis.setsShipped).toBeGreaterThan(1000);
    // All of it in the past, none of it older than the lines.
    const times = dash.history.timeline.map((t) => t.at);
    expect(Math.max(...times)).toBeLessThanOrEqual(NOW);
    expect(Math.min(...times)).toBeGreaterThan(NOW - 3_600_000);

    const analytics = (await mes.handle('GET', '/api/analytics')).body as AnalyticsData;
    const rows = (t: string) => analytics.tables.find((x) => x.table === t)!.rows;
    expect(rows('lot_details')).toBe(dash.kpis.lotsCompleted);
    expect(rows('run_reviews')).toBeGreaterThanOrEqual(3);
    expect(rows('purchases')).toBeGreaterThan(5);
    // Every analytics page has a chart with something to draw.
    for (const s of buildSections(analytics)) {
      const drawn = s.charts.filter((c) => (c.type === 'bars' ? c.rows.length > 0 : c.type === 'trend' ? c.series.some((x) => x.values.some((v) => v !== 0)) : true));
      expect(drawn.length, s.id).toBeGreaterThan(0);
    }
  });

  it('is the same plant every time', async () => {
    const play = async () => {
      const mes = new BrowserMes();
      await seedPlant(mes.store, NOW);
      return ((await mes.handle('GET', '/api/dashboard')).body as { kpis: unknown }).kpis;
    };
    expect(await play()).toEqual(await play());
  });

  it('a line gets better: it spends what its runs earn, and its later runs ship more', () => {
    const line = new VirtualLine('LINE-01', 7001);
    const shipped: number[] = [];
    let bought = 0;
    for (let s = 0; s < 400 && shipped.length < 6; s++) {
      for (const e of line.step(NOW + s * 1000).events) {
        if (e.type === 'RUN_ENDED') shipped.push(e.shipped);
        if (e.type === 'PURCHASE') bought++;
      }
    }
    expect(shipped.length).toBe(6);
    expect(bought).toBeGreaterThan(3);
    expect(Math.max(...shipped.slice(3))).toBeGreaterThan(shipped[0]);
  });

  it('keeps running: a line takes a step each turn, and stops when told to', async () => {
    const mes = new BrowserMes();
    const lines = [new VirtualLine('LINE-01', 1), new VirtualLine('LINE-02', 2)];
    let t = NOW;
    const stop = keepRunning(mes.store, lines, 5, () => (t += 1000));
    await new Promise((r) => setTimeout(r, 80));
    stop();
    const runs = ((await mes.handle('GET', '/api/dashboard')).body as { kpis: { runsStarted: number } }).kpis.runsStarted;
    expect(runs).toBe(2);
    await new Promise((r) => setTimeout(r, 30));
    const lots = ((await mes.handle('GET', '/api/dashboard')).body as { kpis: { lotsCompleted: number } }).kpis.lotsCompleted;
    await new Promise((r) => setTimeout(r, 30));
    expect(((await mes.handle('GET', '/api/dashboard')).body as { kpis: { lotsCompleted: number } }).kpis.lotsCompleted).toBe(lots);
  });
});

describe('the demo leaderboard', () => {
  it('without a shared MES, it is this browser\u2019s own: the plant\u2019s lines and whoever played here', async () => {
    const mes = new BrowserMes();
    await seedPlant(mes.store, NOW, 2, 30);
    const events = aRun(8).map((e) => (e.type === 'RUN_STARTED' ? { ...e, player: 'Visitor' } : e));
    for (let i = 0; i < events.length; i += 50) await mes.handle('POST', '/api/events', JSON.stringify(events.slice(i, i + 50)));
    const b = (await mes.handle('GET', '/api/leaderboard')).body as { scope: string; weeksPlayed: number; players: number; top: { player: string; source: string }[] };
    expect(b.scope).toBe('browser');
    expect(b.weeksPlayed).toBe(events.filter((e) => e.type === 'LOT_COMPLETED').length);
    expect(b.players).toBe(1);
    expect(b.top.some((r) => r.player === 'Visitor')).toBe(true);
    expect(b.top.some((r) => r.source === 'tool')).toBe(true);
  });

  it('with a shared MES, the player\u2019s events go there too and its leaderboard is shown; when it is away, this browser\u2019s is', async () => {
    const sent: { url: string; body?: string }[] = [];
    let up = true;
    const target = {
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({ url: String(input), body: init?.body as string | undefined });
        if (!up) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify({ scope: 'server', weeksPlayed: 1234, top: [] }), { status: 200 });
      }) as typeof fetch,
    };
    const undo = routeApiTo(new BrowserMes(), target, 'https://mes.example.org/');
    const events = aRun(9).slice(0, 5);
    expect((await target.fetch('/api/events', { method: 'POST', body: JSON.stringify(events) })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.map((s) => s.url)).toEqual(['https://mes.example.org/api/events']);
    expect(JSON.parse(sent[0].body!)).toHaveLength(5);
    expect(await (await target.fetch('/api/leaderboard')).json()).toMatchObject({ scope: 'server', weeksPlayed: 1234 });
    up = false;
    expect(await (await target.fetch('/api/leaderboard')).json()).toMatchObject({ scope: 'browser' });
    // A bad batch stays here: nothing is sent on.
    const before = sent.length;
    expect((await target.fetch('/api/events', { method: 'POST', body: '{nope' })).status).toBe(400);
    expect(sent.length).toBe(before);
    undo();
  });
});
