// The analytics pages as data: built from what the MES answers for a few simulated
// runs, there are well over fifty figures, each has something to show, and the
// headline numbers are the runs' own numbers.

import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import { reviewRun } from '../factory/review.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { runReviewed } from '../telemetry/detail.ts';
import { buildSections, countFigures, fmt, type AnalyticsData, type Chart, type Row } from './analyticsData.ts';

/** The grouped sums the MES would answer, worked out here from the events (the stores' own tests check the real ones). */
function answer(events: RunEvent[]): AnalyticsData {
  const details = events.filter((e) => e.type === 'LOT_DETAIL');
  const sumOf = (rows: Row[], keys: string[]) => {
    const m = new Map<string, Row>();
    for (const r of rows) {
      const id = keys.map((k) => r[k]).join('|');
      const g = m.get(id) ?? { ...Object.fromEntries(keys.map((k) => [k, r[k]])), n: 0 };
      (g.n as number)++;
      for (const [k, v] of Object.entries(r)) if (!keys.includes(k) && typeof v === 'number') g[k] = Number(g[k] ?? 0) + v;
      m.set(id, g);
    }
    return [...m.values()];
  };
  const lots: Row[] = details.map((d) => {
    const by = (o: string) => d.flow.filter((f) => f.outcome === o).reduce((s, f) => s + f.count, 0);
    const faults = d.flow.reduce((s, f) => s + f.count, 0);
    return {
      week: d.lotNo, material: d.material, product: d.product, sets: d.sets, good: d.sets - faults, reworked: by('REWORKED'), scrapped: by('SCRAPPED'), escapes: by('ESCAPED'),
      false_fails: 0, faults, sales: d.money.sales, warranty: d.money.warranty, materials_cost: d.money.materials, wages: d.money.wages,
      capital: d.money.sales - d.money.warranty - d.money.materials - d.money.wages, price: d.price, unit_cost_cents: d.unitCostCents, return_cost: d.returnCost,
      failure_x10: d.failureX10, rolling_x10: d.rollingX10, warned: d.warning ? 1 : 0, staff_need: d.staff.need, staff_on_site: d.staff.onSite,
      route_len: d.stations.length, tests_on_line: 1, wear_sum: d.stations.reduce((s, x) => s + x.wear, 0), tp_base: d.throughput.base, rework_pm: d.reworkPm,
    };
  });
  const without = (rows: Row[], ...keys: string[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))) as Row);
  const stations: Row[] = details.flatMap((d) => d.stations.map((s) => ({ station: s.id, sets: d.sets, defects: d.flow.filter((f) => f.madeAt === s.id).reduce((n, f) => n + f.count, 0), caught: d.flow.filter((f) => f.caughtAt === s.id).reduce((n, f) => n + f.count, 0), wear_weeks: s.wear, rate_ppm: s.ratePpm })));
  const reviews: Row[] = events.filter((e) => e.type === 'RUN_REVIEWED').map((r) => ({ grade: r.grade, score: r.score, payout: r.payout, weeks: r.weeks, profit: r.money.profit, best_week: r.bestWeek, worst_week: r.worstWeek }));
  return {
    generatedAt: 1,
    rows: {
      totals: [{ ...sumOf(without(lots, 'week', 'material', 'product'), [])[0], runs: 2 }],
      byWeek: sumOf(without(lots, 'material', 'product'), ['week']),
      byMaterial: sumOf(without(lots, 'week', 'product'), ['material']).map((r) => ({ ...r, runs: 2 })),
      byProduct: sumOf(without(lots, 'week', 'material'), ['product']).map((r) => ({ ...r, runs: 2 })),
      byStation: sumOf(stations, ['station']),
      reviews: sumOf(reviews, ['grade']),
      recentLots: details.slice(-60).reverse().map((d) => ({ capital: d.money.sales - d.money.warranty - d.money.materials - d.money.wages, rolling_x10: d.rollingX10, shutdown_x10: d.shutdownX10 })),
    },
    eventLog: [{ type: 'LOT_COMPLETED', n: details.length }, { type: 'LOT_DETAIL', n: details.length }],
    tables: [{ table: 'lot_details', rows: details.length }, { table: 'lot_stations', rows: stations.length }],
  };
}

function season() {
  const events: RunEvent[] = [];
  for (const seed of [5, 6]) {
    const run = new FactoryRun({ runId: `an-${seed}`, seed, plant: { product: 'classic', levels: {}, installed: [] }, rng: makeRng(seed), source: 'web' });
    let t = 1_700_000_000_000 + seed * 1e6;
    simulateRun(run, (e) => events.push(e), () => (t += 1000));
    events.push(runReviewed(run.runId, reviewRun(run), t + 1));
  }
  return events;
}

const figures = (c: Chart): number =>
  c.type === 'bars' ? c.rows.length : c.type === 'trend' ? c.series.reduce((s, x) => s + x.values.filter((v) => v !== 0).length, 0) : c.type === 'share' ? c.parts.filter((p) => p.value > 0).length : c.type === 'heat' ? c.cells.flat().filter((v) => v > 0).length : c.body.length;

describe('the analytics pages', () => {
  const events = season();
  const sections = buildSections(answer(events));

  it('show well over fifty figures, every one with a title that is its own', () => {
    expect(countFigures(sections)).toBeGreaterThanOrEqual(100);
    expect(sections.map((s) => s.id)).toEqual(['money', 'quality', 'stations', 'materials', 'people', 'events', 'shop', 'modules', 'reviews', 'data']);
    const titles = sections.flatMap((s) => [...s.stats.map((x) => `${s.id}: ${x.label}`), ...s.charts.map((c) => `${s.id}: ${c.title}`)]);
    expect(new Set(titles).size).toBe(titles.length);
    for (const s of sections) {
      // Tiles come four to a row.
      expect(s.stats.length % 4, s.id).toBe(0);
      for (const c of s.charts) expect(c.sub.length, c.title).toBeGreaterThan(10);
    }
  });

  it('the headline figures are the runs\u2019 own', () => {
    const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
    const sales = events.filter((e) => e.type === 'LOT_DETAIL').reduce((s, d) => s + d.money.sales, 0);
    const profit = lots.reduce((s, l) => s + l.capital, 0);
    const sets = lots.reduce((s, l) => s + l.sets, 0);
    const money = sections.find((s) => s.id === 'money')!;
    expect(money.stats[0]).toMatchObject({ label: 'Sales', value: fmt.usd(sales) });
    expect(money.stats.find((s) => s.label === 'Profit per set started')!.value).toBe(fmt.usd2(profit / sets));
    const share = money.charts.find((c) => c.title === 'Where a dollar of sales goes')!;
    expect(share.type === 'share' && share.parts.reduce((s, p) => s + p.value, 0)).toBe(sales);
    // Profit by week: the average of the two runs' weeks, week 1 first.
    const byWeek = money.charts.find((c) => c.title === 'Profit by week of the run')!;
    const week1 = lots.filter((l) => l.lotNo === 1);
    expect(byWeek.type === 'trend' && byWeek.x[0]).toBe('1');
    expect(byWeek.type === 'trend' && byWeek.series[0].values[0]).toBe(Math.round((100 * week1.reduce((s, l) => s + l.capital, 0)) / week1.length) / 100);
    const quality = sections.find((s) => s.id === 'quality')!;
    const ended = quality.charts.find((c) => c.title === 'How sets ended, by week of the run')!;
    // The four shares of a week add up to all of it.
    if (ended.type === 'trend') for (let i = 0; i < ended.x.length; i++) expect(ended.series.reduce((s, x) => s + x.values[i], 0)).toBeCloseTo(100, 0);
    expect(sections.find((s) => s.id === 'reviews')!.stats[0].value).toBe('2');
  });

  it('with what a classic line sends, the charts about it have something to draw', () => {
    const drawn = sections.flatMap((s) => s.charts).filter((c) => figures(c) > 0).map((c) => c.title);
    expect(drawn).toEqual(expect.arrayContaining([
      'Profit by week of the run', 'Costs by week of the run', 'Price and cost of a set', 'Profit of the last weeks made', 'Failure rate by week of the run',
      'Defect rate by station', 'What each test caught', 'Most worn stations', 'Weeks on each material', 'Operators needed and on site', 'Grades', 'Rows in each detail table',
    ]));
  });

  it('an MES with nothing on record still gives every page, with zeros and no NaN', () => {
    const empty = buildSections({ generatedAt: 1, rows: {}, eventLog: [], tables: [] });
    expect(countFigures(empty)).toBe(countFigures(sections));
    for (const s of empty) for (const t of s.stats) expect(`${t.value} ${t.sub}`, t.label).not.toMatch(/NaN|Infinity|undefined/);
  });
});
