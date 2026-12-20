// The detail tables and the analytics over them: the same events into both MES
// stores give the same answers, a resend changes nothing, and what a line sends
// over SECS arrives as it was sent. The MariaDB half runs when TEST_DATABASE_URL
// points at a database it may wipe.

import { afterAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FactoryRun, simulateRun } from '../../src/factory/sim.ts';
import { makeRng } from '../../src/factory/rng.ts';
import { reviewRun } from '../../src/factory/review.ts';
import { parseEvent, type RunEvent } from '../../src/telemetry/events.ts';
import { runReviewed } from '../../src/telemetry/detail.ts';
import { eventReport, parseEventReport } from '../secs/gem.ts';
import { decode, encode } from '../secs/secs2.ts';
import { MemoryStore } from './memoryStore.ts';
import { openTestStore } from './testDatabase.ts';
import { cleanRow, insertSql, ROWSET_NAMES, ROWSETS, rowsOf, runQuery, sortRows, sqlOf, TABLE_NAMES, TABLES, type Rowsets } from './detailTables.ts';
import type { Store } from './store.ts';

const T = Date.UTC(2026, 11, 18, 12);

/** Three runs as the game would send them: weeks with their detail, purchases, a repair, the reviews. */
function season(): RunEvent[] {
  const events: RunEvent[] = [];
  const plants = [
    { product: 'classic', levels: {}, installed: [] },
    { product: 'smart', levels: { cnc: 2 }, installed: ['SPI', 'AOI'], crew: { servicer: 2 }, robots: { roomba: 1 }, mk: { CNC: 2 } },
    {
      product: 'classic', levels: { quality: 1 }, installed: ['MOIST'], materials: ['bamboo'],
      // Parts: the software stack in the plant row (a host, an MES on it, an ERP on that: the full stack), a laser marker
      // on the painting step under a cleanroom (clean patterning), and enough power-hungry parts to brown the line out.
      parts: [
        ['secs_gem_host', 'PLANT'], ['homegrown_mes', 'PLANT'], ['sapling_erp', 'PLANT'], ['hepa_room', 'PLANT'], ['chiller_loop', 'PLANT'],
        ['compressed_air', 'PLANT'], ['laser_marker', 'PAINT'], ['wide_belt', 'SAND'],
      ].map(([id, at], i) => ({ uid: `${id}#1`, id, trait: i === 6 ? 'calibrated' : 'standard', at })),
      slots: 8,
    },
  ] as const;
  plants.forEach((plant, i) => {
    const run = new FactoryRun({ runId: `season-${i + 1}`, seed: 40 + i, plant: plant as never, rng: makeRng(40 + i), source: 'web' });
    let t = T + i * 3_600_000;
    simulateRun(run, (e) => events.push(e), () => (t += 1000), 12);
    if (!run.over) events.push(run.stop(t + 1)!);
    events.push(runReviewed(run.runId, reviewRun(run), t + 2));
    events.push({ type: 'PURCHASE', runId: run.runId, lotNo: run.lotsDone, kind: 'station', id: 'WEIGH', cost: 800, bank: 1200 + i, midRun: i === 1, at: t + 3 });
    events.push({ type: 'MAINTENANCE', runId: run.runId, lotNo: 2, station: 'CNC', kind: 'service', cost: 60, at: t + 4 });
    events.push({ type: 'HOLIDAY', runId: run.runId, lotNo: 3, choice: i === 0 ? 'casino' : 'cash', cash: i === 0 ? 0 : 50, at: t + 5 });
    if (i === 0) {
      events.push({ type: 'SPIN', runId: run.runId, lotNo: 3, bet: 'red', stake: 100, landed: 7, delta: 100, at: t + 6 });
      events.push({ type: 'SPIN', runId: run.runId, lotNo: 3, bet: 'number-17', stake: 50, landed: 0, delta: -50, at: t + 7 });
    }
  });
  return events;
}

function suite(name: string, make: () => Promise<Store>) {
  describe(name, () => {
    let store: Store;
    afterAll(async () => store && (await store.close()));

    it('keeps the detail of every week, and a resend changes nothing', async () => {
      store = await make();
      const events = season();
      for (const e of events) await store.record(e);
      const once = await store.analytics();
      // Everything again (a line that timed out waiting for its S6F12, a failover that sends writes twice).
      for (const e of events) await store.record(e);
      const twice = await store.analytics();
      for (const n of ROWSET_NAMES) expect(sortRows(n, twice.rows[n]), n).toEqual(sortRows(n, once.rows[n]));
      expect(twice.tables).toEqual(once.tables);

      const weeks = events.filter((e) => e.type === 'LOT_DETAIL');
      const count = (t: string) => once.tables.find((x) => x.table === t)!.rows;
      expect(count('lot_details')).toBe(weeks.length);
      expect(count('run_reviews')).toBe(3);
      expect(count('purchases')).toBe(3);
      expect(count('maintenance_actions')).toBe(3);
      expect(count('lot_options')).toBe(weeks.length * 6);
      // Only the third run had parts: eight a week, all working; its weeks drew 10 power against 6, a brownout.
      const third = weeks.filter((e) => e.runId === 'season-3');
      expect(count('lot_modules')).toBe(third.length * 8);
      expect(once.rows.byModule.filter((r) => Number(r.active) === 1)).toHaveLength(8);
      expect(once.rows.byModuleCat.map((r) => r.cat).sort()).toEqual(['fab', 'litho', 'software', 'tool']);
      expect(once.rows.byPartStation.map((r) => r.station).sort()).toEqual(['PAINT', 'PLANT', 'PLANT', 'SAND']);
      expect(once.rows.byTrait.map((r) => r.trait).sort()).toEqual(['calibrated', 'standard']);
      expect(once.rows.byCombo.map((r) => r.combo).sort()).toEqual(['clean_patterning', 'full_stack']);
      expect(count('lot_combos')).toBe(third.length * 2);
      expect(once.rows.byBrownout).toEqual(expect.arrayContaining([expect.objectContaining({ brownout: 1, n: third.length, runs: 1 }), expect.objectContaining({ brownout: 0, runs: 2 })]));
      expect(Number(once.rows.totals[0].pay_modules)).toBeGreaterThan(0);
      expect(count('lot_stations')).toBeGreaterThan(weeks.length * 10);
      expect(count('plant_items')).toBeGreaterThan(5);
      // The bill of materials: a row a part a week (the board stock as STOCK), and the spend adds up to the week's materials.
      expect(count('lot_bom')).toBe(weeks.reduce((n, e) => n + (e.type === 'LOT_DETAIL' ? (e.bom ?? []).length : 0), 0));
      expect(once.rows.byBom.some((r) => r.station === 'STOCK')).toBe(true);
      const bomSpend = once.rows.byBom.reduce((n, r) => n + Number(r.spend), 0);
      const materials = weeks.reduce((n, e) => n + (e.type === 'LOT_DETAIL' ? e.money.materials : 0), 0);
      expect(Math.abs(bomSpend - materials) / materials).toBeLessThan(0.02);

      // The totals are the weeks added up.
      const [tot] = once.rows.totals;
      const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
      const sum = (f: (l: Extract<RunEvent, { type: 'LOT_COMPLETED' }>) => number) => lots.reduce((s, l) => s + f(l as never), 0);
      expect(tot).toMatchObject({ n: weeks.length, runs: 3, sets: sum((l) => l.sets), reworked: sum((l) => l.reworked), scrapped: sum((l) => l.scrapped), escapes: sum((l) => l.escaped), capital: sum((l) => l.capital) });
      expect(tot.good).toBe(sum((l) => l.good));
      // By material and by product they still add up to the same.
      for (const set of [once.rows.byMaterial, once.rows.byProduct, once.rows.byWeek]) expect(set.reduce((s, r) => s + Number(r.sets), 0)).toBe(tot.sets);
      expect(once.rows.byProduct.map((r) => r.product).sort()).toEqual(['classic', 'smart']);
      // What was made at a station is what the flow says left it.
      const made = once.rows.byStation.reduce((s, r) => s + Number(r.defects) + Number(r.false_fails), 0);
      expect(made).toBe(once.rows.flow.reduce((s, r) => s + Number(r.count), 0));
      expect(made).toBe(Number(tot.faults));
      // Where a fault was made and what caught it are stations ('' = nothing caught it), as they were sent.
      const flows = events.flatMap((e) => (e.type === 'LOT_DETAIL' ? e.flow : []));
      expect([...new Set(once.rows.flow.map((r) => r.made_at))].sort()).toEqual([...new Set(flows.map((f) => f.madeAt))].sort());
      expect([...new Set(once.rows.flow.map((r) => r.caught_at))].sort()).toEqual([...new Set(flows.map((f) => f.caughtAt))].sort());
      expect(once.rows.recentLots.length).toBe(Math.min(60, weeks.length));
      expect(Number(once.rows.recentLots[0].completed_at)).toBeGreaterThan(T);
      expect(once.rows.purchasesByKind).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'station', mid_run: 1, n: 1, cost: 800 }), expect.objectContaining({ kind: 'station', mid_run: 0, n: 2, cost: 1600 })]));
      expect(once.rows.actions).toEqual([expect.objectContaining({ station: 'CNC', kind: 'service', n: 3, cost: 180 })]);
      expect(once.rows.reviews.reduce((s, r) => s + Number(r.n), 0)).toBe(3);
      // Holidays and the casino: one casino trip, two cash prizes; two spins, net +$50.
      expect(once.rows.holidays).toEqual(expect.arrayContaining([expect.objectContaining({ choice: 'casino', n: 1, cash: 0 }), expect.objectContaining({ choice: 'cash', n: 2, cash: 100 })]));
      expect(once.rows.casino.reduce((s, r) => s + Number(r.delta), 0)).toBe(50);
      expect(once.rows.casino.map((r) => r.bet).sort()).toEqual(['number-17', 'red']);
      expect(once.eventLog.find((x) => x.type === 'LOT_DETAIL')!.n).toBeGreaterThanOrEqual(weeks.length);
    });
  });
}

suite('in memory', async () => new MemoryStore());
const url = process.env.TEST_DATABASE_URL;
if (url) suite('MariaDbStore detail', () => openTestStore(url));

describe.skipIf(!url)('both stores (set TEST_DATABASE_URL)', () => {
  it('answer every analytics query the same', async () => {
    const memory = new MemoryStore();
    const maria = await openTestStore(url!);
    try {
      for (const e of season()) {
        await memory.record(e);
        await maria.record(e);
      }
      const a = (await memory.analytics()).rows;
      const b = (await maria.analytics()).rows;
      for (const n of ROWSET_NAMES) expect(sortRows(n, b[n]), n).toEqual(sortRows(n, a[n]));
    } finally {
      await maria.close();
    }
  });
});

describe('the detail tables', () => {
  // Every migration: the detail tables began in 007, and later ones add more (009: holidays and the casino; 010: the line modules).
  const dir = join(import.meta.dirname, '..', 'db', 'migrations');
  const migration = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');

  it('F-044: every text column an analytics query groups by comes back from MariaDB as text, not NaN', () => {
    // The MariaDB rows go through cleanRow, which makes a number of every column it does not know as text.
    const text = new Set([...migration.matchAll(/^\s{2}([a-z_0-9]+)\s+(?:VARCHAR|CHAR|ENUM|TEXT)\b/gm)].map((m) => m[1]));
    for (const [name, q] of Object.entries(ROWSETS)) {
      for (const k of q.keys) if (typeof k === 'string' && text.has(k)) expect(cleanRow({ [k]: 'x' })[k], `${name}.${k}`).toBe('x');
    }
  });

  it('the migration has every table with every column the store writes, and its key', () => {
    for (const t of TABLE_NAMES) {
      const m = new RegExp(`CREATE TABLE ${t} \\(([\\s\\S]*?)\\) ENGINE`).exec(migration);
      expect(m, t).not.toBeNull();
      const cols = [...m![1].matchAll(/^\s{2}([a-z_0-9]+)\s+[A-Z]/gm)].map((x) => x[1]);
      // Later migrations add columns: ALTER TABLE t ADD COLUMN c ... AFTER b (010: the line modules).
      for (const alter of migration.matchAll(new RegExp(`ALTER TABLE ${t}\\b([\\s\\S]*?);`, 'g'))) {
        for (const [, c, after] of alter[1].matchAll(/ADD COLUMN ([a-z_0-9]+)[^,;]*?AFTER ([a-z_0-9]+)/g)) cols.splice(cols.indexOf(after) + 1, 0, c);
      }
      expect(cols, t).toEqual([...TABLES[t].cols]);
      expect(m![1], t).toContain(`PRIMARY KEY (${TABLES[t].pk.join(', ')})`);
      expect(insertSql(t)).toContain(`INSERT IGNORE INTO ${t} (`);
    }
  });

  it('every query reads columns its table has', () => {
    for (const n of ROWSET_NAMES) {
      const q = ROWSETS[n];
      const cols = new Set<string>(TABLES[q.from].cols);
      for (const c of q.sums) expect(cols.has(c), `${n}.${c}`).toBe(true);
      for (const k of q.keys) if (typeof k === 'string') expect(cols.has(k), `${n}.${k}`).toBe(true);
      expect(sqlOf(q)).toMatch(new RegExp(`^SELECT .* FROM ${q.from}\\b`));
    }
    expect(sqlOf(ROWSETS.byWear)).toBe("SELECT LEAST(wear_weeks DIV 3, 7) AS band, COUNT(*) AS n, SUM(sets) AS sets, SUM(defects) AS defects, SUM(caught) AS caught, SUM(false_fails) AS false_fails, SUM(escapes) AS escapes, SUM(scrapped) AS scrapped, SUM(wear_weeks) AS wear_weeks, SUM(rate_ppm) AS rate_ppm, SUM(mk) AS mk FROM lot_stations WHERE kind = 'process' GROUP BY band");
  });

  it('a query with nothing to read answers nothing, and the totals answer zeros', () => {
    expect(runQuery(ROWSETS.byMaterial, [])).toEqual([]);
    expect(runQuery(ROWSETS.totals, [])[0]).toMatchObject({ n: 0, sets: 0, runs: 0 });
  });

  it('a week is the same rows however it arrived: over HTTP as JSON, or over HSMS as a SECS-II report', () => {
    const events = season();
    for (const type of ['PLANT_REPORTED', 'LOT_DETAIL', 'PURCHASE', 'MAINTENANCE', 'RUN_REVIEWED', 'HOLIDAY', 'SPIN'] as const) {
      const e = events.find((x) => x.type === type)!;
      const wire = decode(encode(eventReport(1, e)));
      const back = parseEvent(parseEventReport(wire, 'LINE-01'));
      // (CLOCK carries centiseconds: the time comes back rounded down to 10 ms.)
      expect(back, type).toEqual({ ...e, at: Math.floor(e.at / 10) * 10 });
      expect(rowsOf(back as never).length).toBeGreaterThan(0);
    }
  });

  it('all rows of one season fit their columns', () => {
    const rows = season().flatMap((e) => (e.type === 'LOT_COMPLETED' || e.type === 'RUN_STARTED' || e.type === 'KAIZEN_PICKED' || e.type === 'RUN_ENDED' ? [] : rowsOf(e)));
    expect(rows.length).toBeGreaterThan(200);
    for (const { table, row } of rows) expect(Object.keys(row), table).toEqual([...TABLES[table].cols]);
    const sets = {} as Rowsets;
    for (const n of ROWSET_NAMES) sets[n] = runQuery(ROWSETS[n], rows.filter((r) => r.table === ROWSETS[n].from).map((r) => r.row));
    expect(sets.byStation.length).toBeGreaterThan(10);
  });
});
