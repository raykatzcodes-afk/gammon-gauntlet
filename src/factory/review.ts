// The review of a finished run: what was made and earned, why the plant shut
// down, the defect sources that cost the most with why each hurt and what
// would fix it, and a grade that pays a bonus into the bank.

import {
  CLASS_LABEL, DEFECT_LABEL, GIGAS, LOOKBACK_LOTS, MATERIAL, OPTION, PRODUCT, PRODUCTS, ROLE, SHOP_STATIONS, STAFF, STATION, UPGRADE, UPGRADES, WORKSHOP, EVENT,
  type DefectClass, type StationId,
} from './content.ts';
import { coverage, mkOf, type FactoryRun, type LotResult } from './sim.ts';
import { coverageReport, listPrice, staffNeeded, type Owned, type Purchase } from './progress.ts';

export interface Cause {
  station: StationId;
  name: string;
  /** What went wrong, in words. */
  label: string;
  count: number;
  reworked: number;
  scrapped: number;
  returned: number;
  /** Parts thrown away and returns paid because of it. */
  lost: number;
  why: string;
  fix: string;
  /** What the fix points at in the shop, when it is something to buy. */
  buy: { kind: 'station' | 'level' | 'mk' | 'crew'; id: string } | null;
}

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface RunReview {
  weeks: number;
  started: number;
  shipped: number;
  good: number;
  reworked: number;
  scrapped: number;
  returned: number;
  /** Shipped / started, and good first time / started, in percent. */
  shipPct: number;
  firstPassPct: number;
  money: { sales: number; materials: number; wages: number; warranty: number; profit: number };
  bestWeek: { week: number; profit: number } | null;
  worstWeek: { week: number; profit: number } | null;
  /** The weeks that tripped the shutdown, and what failed in them. */
  shutdown: { weeks: number[]; failurePct: number; limit: number; scrapped: number; returned: number; causes: Cause[] } | null;
  /** The defect sources that cost the most over the whole run. */
  causes: Cause[];
  /** Things that made it worse: wear, short staffing, events. */
  notes: string[];
  score: number;
  parts: { label: string; points: number; max: number; detail: string }[];
  grade: Grade;
  payout: number;
}

/** Share of the run's profit paid as a bonus, by grade. */
export const PAYOUT: Record<Grade, number> = { S: 0.6, A: 0.4, B: 0.25, C: 0.12, D: 0.05 };
const GRADES: [Grade, number][] = [['S', 85], ['A', 70], ['B', 50], ['C', 30], ['D', 0]];

const pct = (n: number, of: number) => (of ? Math.round((1000 * n) / of) / 10 : 0);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function causesOf(run: FactoryRun, lots: readonly LotResult[]): Cause[] {
  const line = run.line;
  const index = new Map(line.route.map((s, i) => [s.id, i]));
  const tier = PRODUCT[run.plant.product].tier;
  const m = new Map<string, Cause & { cls: DefectClass | null }>();
  for (const lot of lots) {
    for (const s of lot.sets) {
      if (!s.defectAt || !s.code) continue;
      const key = `${s.defectAt}|${s.code}`;
      const st = STATION[s.defectAt];
      const c = m.get(key) ?? {
        station: s.defectAt, name: st.name, cls: s.cls,
        label: st.kind === 'test' ? 'good sets wrongly failed' : (DEFECT_LABEL[s.code] ?? s.code).toLowerCase(),
        count: 0, reworked: 0, scrapped: 0, returned: 0, lost: 0, why: '', fix: '', buy: null,
      };
      c.count++;
      if (s.outcome === 'REWORKED') c.reworked++;
      else if (s.outcome === 'SCRAPPED') {
        c.scrapped++;
        c.lost += lot.unitCost;
      } else if (s.outcome === 'ESCAPED') {
        c.returned++;
        c.lost += lot.unitCost + lot.returnCost;
      }
      m.set(key, c);
    }
  }
  const out = [...m.values()].sort((a, b) => b.lost - a.lost || b.count - a.count);
  for (const c of out) {
    const st = STATION[c.station];
    // What would cut it at the source: the station's improvement, a better machine, engineers.
    const improvement = UPGRADES.find((u) => u.cut?.stations?.includes(c.station) || u.cut?.areas?.includes(st.area));
    const tool = WORKSHOP[c.station];
    const canLevel = improvement && (run.plant.levels[improvement.id] ?? 0) < 5;
    const canMk = tool && mkOf(run.plant, tool.id) < 3;
    const atSource = [
      canLevel ? `more levels of ${improvement.name}` : null,
      canMk ? `the next ${st.name} machine (${tool.tiers[mkOf(run.plant, tool.id)].name})` : null,
      'process engineers',
    ].filter(Boolean);
    const sourceBuy: Cause['buy'] = canLevel ? { kind: 'level', id: improvement.id } : canMk ? { kind: 'mk', id: tool.id } : { kind: 'crew', id: 'engineer' };
    if (st.kind === 'test') {
      c.why = `${st.name} failed ${c.count} good sets; ${c.scrapped} were scrapped at retest.`;
      c.fix = 'Test station firmware cuts false fails by 30% a level.';
      c.buy = { kind: 'level', id: 'firmware' };
    } else if (c.returned >= c.scrapped && c.returned > 0) {
      const caught = c.cls ? Math.round(100 * coverage(line, c.cls, index.get(c.station) ?? -1)) : 0;
      const test = c.cls
        ? SHOP_STATIONS.filter((t) => t.kind === 'test' && t.tier <= tier && !run.plant.installed.includes(t.id) && (t.covers?.[c.cls!] ?? 0) > 0).sort(
            (a, b) => b.covers![c.cls!]! - a.covers![c.cls!]! || a.price! - b.price!,
          )[0]
        : undefined;
      c.why = `${c.returned} of ${c.count} reached customers: the line catches only ${caught}% of ${c.cls ? CLASS_LABEL[c.cls].toLowerCase() : 'these'} faults made here.`;
      c.fix = test ? `Buy the ${test.name} ($${test.price!.toLocaleString()}): it catches ${Math.round(test.covers![c.cls!]! * 100)}% of them.` : `Hire inspectors or raise test firmware; or cut it at the source with ${atSource[0]}.`;
      c.buy = test ? { kind: 'station', id: test.id } : sourceBuy;
    } else if (c.scrapped > 0) {
      c.why = `Caught ${c.count - c.returned} times, but rework saved only ${c.reworked}; ${c.scrapped} were scrapped.`;
      c.fix = `Rework technicians and the quality system save more; or cut it at the source with ${atSource.slice(0, 2).join(' or ')}.`;
      c.buy = sourceBuy;
    } else {
      c.why = `Caught and reworked every time (${c.reworked}), which still costs time.`;
      c.fix = `Cut it at the source with ${atSource.slice(0, 2).join(' or ')}.`;
      c.buy = sourceBuy;
    }
  }
  return out;
}

export function reviewRun(run: FactoryRun): RunReview {
  const lots = run.history;
  const sum = (f: (l: LotResult) => number) => lots.reduce((s, l) => s + f(l), 0);
  const started = sum((l) => l.sets.length);
  const good = sum((l) => l.good);
  const reworked = sum((l) => l.reworked);
  const scrapped = sum((l) => l.scrapped);
  const returned = sum((l) => l.escaped);
  const shipped = good + reworked;
  const money = {
    sales: sum((l) => l.money.sales), materials: sum((l) => l.money.materials), wages: sum((l) => l.money.wages), warranty: sum((l) => l.money.warranty),
    profit: sum((l) => l.capital),
  };
  const byProfit = [...lots].sort((a, b) => b.capital - a.capital);
  const last = lots.slice(-LOOKBACK_LOTS);
  const held = run.over === 'QUALITY_HOLD' && lots.length > 0;

  const notes: string[] = [];
  const line = run.line;
  if (lots.length > 1) notes.push(`Wear: by week ${lots.length} every defect rate was ${((1 + line.ramp) ** (lots.length - 1)).toFixed(1)}× what it was in week 1.`);
  const short = lots.filter((l) => l.staff.onSite < l.staff.need);
  if (short.length) notes.push(`Short-handed in ${short.length} of ${lots.length} weeks (fewer sets, more defects).`);
  const bad = new Map<string, number>();
  for (const l of lots) for (const e of l.events) if (!EVENT[e.id].good) bad.set(EVENT[e.id].name, (bad.get(EVENT[e.id].name) ?? 0) + 1);
  if (bad.size) notes.push(`Bad weeks: ${[...bad].map(([name, n]) => `${name} (${n} wk)`).join(', ')}.`);
  if (lots.length > 30) notes.push('Past week 30 the rework crew falls behind a worn-out line: it saves 3% fewer sets every week.');

  const shipPct = pct(shipped, started);
  const margin = money.sales > 0 ? money.profit / money.sales : 0;
  const parts = [
    { label: 'Weeks the plant ran', max: 30, points: Math.round(30 * clamp01(lots.length / 30)), detail: `${lots.length} weeks (30 for full marks)` },
    { label: 'Sets shipped of those started', max: 30, points: Math.round(30 * clamp01((shipPct - 80) / 17)), detail: `${shipPct}% (97% for full marks)` },
    { label: 'Kept defects from customers', max: 20, points: Math.round(20 * (1 - clamp01(pct(returned, started) / 8))), detail: `${pct(returned, started)}% returned` },
    { label: 'Profit margin', max: 20, points: Math.round(20 * clamp01(margin / 0.5)), detail: `${Math.round(margin * 100)}% of sales kept` },
  ];
  const score = parts.reduce((s, p) => s + p.points, 0);
  const grade = GRADES.find(([, min]) => score >= min)![0];
  const tier = PRODUCT[run.plant.product].tier;

  return {
    weeks: lots.length, started, shipped, good, reworked, scrapped, returned,
    shipPct, firstPassPct: pct(good, started),
    money,
    bestWeek: byProfit.length ? { week: byProfit[0].lotNo, profit: byProfit[0].capital } : null,
    worstWeek: byProfit.length ? { week: byProfit[byProfit.length - 1].lotNo, profit: byProfit[byProfit.length - 1].capital } : null,
    shutdown: held
      ? {
          weeks: last.map((l) => l.lotNo),
          failurePct: lots[lots.length - 1].rollingPct,
          limit: line.shutdownPct,
          scrapped: last.reduce((s, l) => s + l.scrapped, 0),
          returned: last.reduce((s, l) => s + l.escaped, 0),
          causes: causesOf(run, last).slice(0, 3),
        }
      : null,
    causes: causesOf(run, lots).slice(0, 6),
    notes,
    score, parts, grade,
    // A share of what the run earned, with a small floor so a bad run still pays something.
    payout: Math.max(100 * (tier + 1), Math.round((Math.max(0, money.profit) * PAYOUT[grade]) / 10) * 10),
  };
}

/** Something worth buying before the next run, with the reason it is on the list. */
export interface Advice {
  kind: Purchase['kind'];
  id: string;
  title: string;
  why: string;
  /** What it costs now (list price, before any deal). */
  cost: number;
  /** Buying it and everything above it on the list fits the bank. */
  fits: boolean;
}

const MAX_ADVICE = 7;

/**
 * What to buy between runs, most useful first: the crew the line needs, then a
 * fix for each failure that cost the most, then the gaps in test coverage,
 * then stock to bring back, then what the rest of the bank could go to (a giga
 * project, the next product). It is worked out from what the plant owns now,
 * so an item drops off the list once it is bought.
 */
export function recommend(review: RunReview, owned: Owned, bank: number): Advice[] {
  const out: Advice[] = [];
  const seen = new Set<string>();
  // The last two places are kept for where the rest of the bank could go (a giga project, the next product).
  let limit = MAX_ADVICE - 2;
  const add = (kind: Purchase['kind'], id: string, title: string, why: string) => {
    const key = `${kind}|${id}`;
    const cost = listPrice(owned, kind, id);
    if (cost === null || seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push({ kind, id, title, why, cost, fits: false });
  };
  const { plant } = owned;
  const tier = PRODUCT[plant.product].tier;

  // 1. A line without its crew makes fewer sets and more defects from week 1.
  const need = staffNeeded(plant);
  const workers = plant.workers ?? STAFF.start;
  if (workers < need) add('hire', 'worker', `Hire ${need - workers} operator${need - workers === 1 ? '' : 's'}`, `The line needs ${need} and you have ${workers}: short-handed, it makes fewer sets and more defects.`);

  // 2. The failures that cost the most, each with the thing that fixes it.
  for (const c of [...(review.shutdown?.causes ?? []), ...review.causes]) {
    if (!c.buy) continue;
    const title =
      c.buy.kind === 'station' ? STATION[c.buy.id].name
      : c.buy.kind === 'level' ? `${UPGRADE[c.buy.id as keyof typeof UPGRADE].name}: next level`
      : c.buy.kind === 'mk' ? `${STATION[c.buy.id].name}: ${WORKSHOP[c.buy.id].tiers[mkOf(plant, c.buy.id)]?.name ?? 'next machine'}`
      : `Hire a ${ROLE[c.buy.id as keyof typeof ROLE].name.toLowerCase()}`;
    add(c.buy.kind, c.buy.id, title, `${c.name}: ${c.label} cost $${Math.round(c.lost).toLocaleString()} (${c.scrapped} scrapped, ${c.returned} returned).`);
  }

  // 3. Kinds of defect the tests barely catch.
  for (const gap of coverageReport(plant).filter((g) => g.caughtPct < 50)) {
    const test = SHOP_STATIONS.filter((t) => t.kind === 'test' && t.tier <= tier && !plant.installed.includes(t.id) && (t.covers?.[gap.cls] ?? 0) > 0).sort(
      (a, b) => b.covers![gap.cls]! - a.covers![gap.cls]! || a.price! - b.price!,
    )[0];
    if (test) add('station', test.id, test.name, `Your tests catch only ${gap.caughtPct}% of ${gap.label.toLowerCase()} faults; this one catches ${Math.round(test.covers![gap.cls]! * 100)}%.`);
  }

  // 4. Stock the shutdown used up, at the restock price.
  for (const id of owned.known ?? []) {
    if (id in MATERIAL) add('material', id, `Restock ${MATERIAL[id as keyof typeof MATERIAL].name}`, 'You have qualified it before, so the stock costs a quarter of the first price.');
    else if (id in OPTION) add('option', id, `Restock ${OPTION[id].name}`, 'Used up in the shutdown; a quarter of the first price to bring it back.');
  }

  // 5. Where the rest of the bank could go.
  limit = MAX_ADVICE;
  const giga = GIGAS.filter((g) => g.tier <= tier && !(plant.giga ?? []).includes(g.id)).sort((a, b) => a.cost - b.cost)[0];
  if (giga) add('giga', giga.id, `Giga project: ${giga.name}`, giga.text);
  const next = PRODUCTS.find((p) => p.tier === tier + 1);
  if (next && !owned.products.includes(next.id)) add('product', next.id, `Tool up for the ${next.name}`, `Sells for $${next.margin} over its parts, against $${PRODUCT[plant.product].margin} now, but brings new kinds of defect.`);

  // What fits, buying down the list in order.
  let left = bank;
  for (const a of out) {
    a.fits = a.cost <= left;
    if (a.fits) left -= a.cost;
  }
  return out;
}
