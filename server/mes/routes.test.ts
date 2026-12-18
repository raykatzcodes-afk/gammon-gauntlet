// A run's route can change from week to week (a new board material, a station
// bought mid-run): the lot report carries the new route, over HTTP and SECS/GEM,
// and the MES counts each lot against the route it actually went down.
import { readFileSync } from 'node:fs';
import { describe, expect, it, afterAll } from 'vitest';
import { FactoryRun, type Plant } from '../../src/factory/sim.ts';
import { makeRng } from '../../src/factory/rng.ts';
import { MemoryStore } from './memoryStore.ts';
import { MariaDbStore } from './mariaDbStore.ts';
import { bucketFor, investmentBands, runLengthBands, type Store } from './store.ts';
import { decode, encode } from '../secs/secs2.ts';
import { eventReport, parseEventReport } from '../secs/gem.ts';
import { lockTestDatabase } from './testDbLock.ts';

const plant = (over: Partial<Plant> = {}): Plant => ({ product: 'classic', levels: {}, installed: [], ...over });
const newRun = (p: Plant, seed = 5) => new FactoryRun({ runId: `r-${seed}-${Math.random().toString(36).slice(2, 8)}`, seed, plant: p, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });

// The same check against MariaDB (migration 004) when a throwaway database is given.
const stores: [string, () => Promise<Store>][] = [['MemoryStore', async () => new MemoryStore()]];
const url = process.env.TEST_DATABASE_URL;
// Take turns with the other database test files (see testDbLock.ts).
const releaseDb = url ? await lockTestDatabase(url) : undefined;
afterAll(async () => releaseDb?.());
if (url) {
  stores.push(['MariaDbStore', async () => {
    const store = await MariaDbStore.connect(url);
    const pool = (store as unknown as { pool: import('mysql2/promise').Pool }).pool;
    await pool.query('SET FOREIGN_KEY_CHECKS = 0; TRUNCATE lot_defects; TRUNCATE run_kaizens; TRUNCATE run_stations; TRUNCATE lots; TRUNCATE runs; SET FOREIGN_KEY_CHECKS = 1;');
    return store;
  }]);
}

describe('routes that change mid-run', () => {
  it.each(stores)('switching material mid-run changes the route, and %s counts each lot against the route it ran', async (_name, open) => {
    const run = newRun(plant({ materials: ['wood', 'plastic'], mk: { MOULD: 2 } }), 11);
    const store = await open();
    await store.record(run.start(0));
    const first = run.nextLot(1);
    for (const e of first.events) await store.record(e);
    run.setMaterial('plastic');
    const second = run.nextLot(2);
    for (const e of second.events) await store.record(e);
    const lot2 = second.events[0];
    expect(lot2.type === 'LOT_COMPLETED' && lot2.route).toEqual(expect.arrayContaining(['RESIN', 'MOULD']));

    const yields = new Map((await store.dashboard()).stationYield.map((y) => [y.station, y]));
    const sets1 = first.lot.sets.length;
    const sets2 = second.lot.sets.length;
    // The kiln saw only the walnut week, the moulding press only the polymer week, CNC both.
    expect(yields.get('KILN')?.sets).toBe(sets1);
    expect(yields.get('MOULD')?.sets).toBe(sets2);
    expect(yields.get('CNC')?.sets).toBe(sets1 + sets2);
    // A resent lot changes nothing.
    for (const e of second.events) await store.record(e);
    const again = new Map((await store.dashboard()).stationYield.map((y) => [y.station, y]));
    expect(again.get('MOULD')?.sets).toBe(sets2);
    await store.close?.();
  });

  it('a lot with a route survives SECS/GEM, and one without stays without', () => {
    const run = newRun(plant({ materials: ['wood', 'plastic'], mk: { MOULD: 2 } }), 3);
    run.start(0);
    const plain = run.nextLot(1000).events[0];
    run.setMaterial('plastic');
    const changed = run.nextLot(2000).events[0];
    for (const e of [plain, changed]) {
      const back = parseEventReport(decode(encode(eventReport(1, e))), 'LINE-01');
      expect(back).toMatchObject({ type: 'LOT_COMPLETED', lotNo: (e as { lotNo: number }).lotNo });
      expect((back as { route?: string[] }).route).toEqual((e as { route?: string[] }).route);
    }
  });
});

describe('dashboard insights', () => {
  it('bands finished runs by length and by investment', () => {
    expect(runLengthBands([1, 5, 6, 12, 12])).toEqual([
      { from: 1, to: 5, runs: 2 },
      { from: 6, to: 10, runs: 1 },
      { from: 11, to: 15, runs: 2 },
    ]);
    expect(investmentBands([{ upgradeLevels: 0, shipped: 50, lots: 6 }, { upgradeLevels: 9, shipped: 70, lots: 9 }, { upgradeLevels: 25, shipped: 400, lots: 30 }])).toEqual([
      { from: 0, to: 9, runs: 2, avgShipped: 60, avgLots: 7.5 },
      { from: 20, to: 29, runs: 1, avgShipped: 400, avgLots: 30 },
    ]);
  });

  it.each(stores)('%s adds up where the sets went, the pace, how runs ended and what each line made', async (_name, open) => {
    const store = await open();
    let t = Date.UTC(2026, 11, 18, 10, 0, 0);
    const totals = { good: 0, reworked: 0, scrapped: 0, escaped: 0, capital: 0, sets: 0 };
    for (const seed of [21, 22]) {
      const run = newRun(plant(), seed);
      await store.record(run.start(t));
      while (!run.over) {
        t += 20_000;
        const { lot, events } = run.nextLot(t);
        for (const e of events) await store.record(e);
        totals.good += lot.good;
        totals.reworked += lot.reworked;
        totals.scrapped += lot.scrapped;
        totals.escaped += lot.escaped;
        totals.capital += lot.capital;
        totals.sets += lot.sets.length;
      }
    }
    const { insights, kpis } = await store.dashboard();
    expect(insights.outcomes).toEqual({ good: totals.good, reworked: totals.reworked, scrapped: totals.scrapped, escaped: totals.escaped });
    expect(insights.capital).toBe(totals.capital);
    expect(insights.throughput.reduce((s, m) => s + m.sets, 0)).toBe(totals.sets);
    expect(insights.endReasons).toEqual([{ reason: 'QUALITY_HOLD', runs: 2 }]);
    expect(insights.runLengths.reduce((s, b) => s + b.runs, 0)).toBe(2);
    expect(insights.investment).toEqual([expect.objectContaining({ from: 0, to: 9, runs: 2 })]);
    expect(insights.lines).toEqual([expect.objectContaining({ toolId: 'LINE-01', runs: 2, shipped: kpis.setsShipped })]);

    // History: the same sets and money, over time and run by run.
    const { history, defectPareto } = await store.dashboard();
    const add = (f: (b: (typeof history.timeline)[number]) => number) => history.timeline.reduce((s, b) => s + f(b), 0);
    expect(add((b) => b.sets)).toBe(totals.sets);
    expect(add((b) => b.shipped)).toBe(kpis.setsShipped);
    expect(add((b) => b.capital)).toBe(totals.capital);
    expect(add((b) => b.lots)).toBe(kpis.lotsCompleted);
    expect(history.timeline.map((b) => b.at)).toEqual([...history.timeline.map((b) => b.at)].sort((a, b) => a - b));
    expect(history.timeline.every((b) => b.at % history.bucketMs === 0)).toBe(true);
    expect(history.runs).toHaveLength(2);
    expect(history.runs.reduce((s, r) => s + r.started, 0)).toBe(totals.sets);
    expect(history.runs.reduce((s, r) => s + r.shipped, 0)).toBe(kpis.setsShipped);
    expect(history.records.mostShipped?.shipped).toBe(Math.max(...history.runs.map((r) => r.shipped)));
    expect(history.records.longest?.lots).toBe(Math.max(...history.runs.map((r) => r.lots)));
    expect(history.records.bestWeek?.capital).toBeGreaterThan(0);
    expect(history.products).toEqual([expect.objectContaining({ product: 'classic', runs: 2, yieldPct: kpis.lineYieldPct })]);
    // The defect trend rows add up to each station's total, and never to more than all defects.
    for (const t of history.defectTrend) expect(t.perBucket.reduce((s, n) => s + n, 0)).toBe(t.total);
    expect(history.defectTrend.reduce((s, t) => s + t.total, 0)).toBeLessThanOrEqual(defectPareto.reduce((s, d) => s + d.count, 0));
    expect(history.defectTrend.length).toBeGreaterThan(0);
    await store.close?.();
  });
});

describe('SQL the store sends', () => {
  it('F-010: no column alias is a MariaDB reserved word (ESCAPED broke the dashboard query on a real server)', () => {
    // Words MariaDB reserves that are tempting names here; the in-memory store never parses SQL, so only this catches them without a database.
    const reserved = ['escaped', 'rows', 'groups', 'lines', 'range', 'rank', 'window', 'over', 'keys', 'condition', 'option', 'order', 'group', 'limit', 'check'];
    const sql = readFileSync(new URL('./mariaDbStore.ts', import.meta.url), 'utf8');
    const aliases = [...sql.matchAll(/\bAS\s+([A-Za-z_]+)\b/g)].map((m) => m[1].toLowerCase());
    expect(aliases.length).toBeGreaterThan(10);
    expect(aliases.filter((a) => reserved.includes(a))).toEqual([]);
  });
});

describe('history buckets', () => {
  it('uses the smallest bucket that fits the whole record into 48', () => {
    const min = 60_000;
    expect(bucketFor(0)).toBe(min / 6);
    expect(bucketFor(7 * min)).toBe(min / 6);
    expect(bucketFor(8 * min)).toBe(min);
    expect(bucketFor(47 * min)).toBe(min);
    expect(bucketFor(48 * min)).toBe(5 * min);
    expect(bucketFor(3 * 60 * min)).toBe(5 * min);
    expect(bucketFor(40 * 60 * min)).toBe(60 * min);
    expect(bucketFor(20 * 24 * 60 * min)).toBe(24 * 60 * min);
    expect(bucketFor(400 * 24 * 60 * min)).toBe(7 * 24 * 60 * min);
  });
});
