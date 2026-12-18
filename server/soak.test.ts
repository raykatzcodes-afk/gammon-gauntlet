// Seed soak: plays many whole runs and checks what must hold for every seed,
// end to end: the simulation's own accounting, the MES validator, the SECS-II
// S6F11 round trip and the MES totals. CI shards it by seed range and
// profile; locally it plays a small default range.
//
// A profile is a stage of a plant's life, and each seed plays one of that
// stage's plants, so a shard covers every product, board material, part
// option, machine tier, staff class, robot and giga project:
//   fresh  what a new player has: the classic set and the first purchases
//   mid    a plant part way up: smart and tracker sets, Mk II machines, a crew
//   maxed  everything owned, on the mil-spec and autonomous sets
//
//   SOAK_SEED_FROM  first seed (default 1)
//   SOAK_SEEDS      how many seeds (default 60)
//   SOAK_PROFILE    fresh | mid | maxed | all (default all)

import { describe, expect, it } from 'vitest';
import { isDeepStrictEqual } from 'node:util';
import { canUse, canUseOption, FactoryRun, simulateRun, type Plant } from '../src/factory/sim.ts';
import { makeRng } from '../src/factory/rng.ts';
import {
  EVENT, GIGAS, KAIZEN_EVERY, LOOKBACK_LOTS, MATERIALS, MAX_LEVEL, OPTION, OPTIONS, PRODUCT, ROBOTS, ROLES, SHOP_STATIONS, SLOTS, STATION, UPGRADES,
  WORKSHOPS, routeFor, type MaterialId, type ProductId, type Spec,
} from '../src/factory/content.ts';
import { reviewRun } from '../src/factory/review.ts';
import { parseEvent, type RunEvent } from '../src/telemetry/events.ts';
import { decode, encode } from './secs/secs2.ts';
import { eventReport, parseEventReport } from './secs/gem.ts';
import { MemoryStore } from './mes/memoryStore.ts';

/** A plant and the build spec it starts its runs on. */
interface Case {
  name: string;
  plant: Plant;
  material?: MaterialId;
  spec?: Spec;
}

const levels = (n: number) => Object.fromEntries(UPGRADES.map((u) => [u.id, n]));
const mk = (n: number) => Object.fromEntries(WORKSHOPS.map((w) => [w.id, n]));
const tests = (tier: number) => SHOP_STATIONS.filter((st) => st.tier <= tier && st.kind === 'test').map((st) => st.id);
const all = (tier: number) => SHOP_STATIONS.filter((st) => st.tier <= tier).map((st) => st.id);
const everyOption = OPTIONS.filter((o) => o.unlockCost > 0).map((o) => o.id);
/** The dearest option of each slot. */
const luxury: Spec = Object.fromEntries(SLOTS.map((sl) => [sl.id, OPTIONS.filter((o) => o.slot === sl.id).at(-1)!.id]));
const plant = (product: ProductId, over: Partial<Plant> = {}): Plant => ({ product, levels: {}, installed: [], ...over });

const PROFILES: Record<string, Case[]> = {
  fresh: [
    { name: 'new factory', plant: plant('classic', { workers: 4 }) },
    { name: 'short-handed', plant: plant('classic', { workers: 2 }) },
    { name: 'first tests', plant: plant('classic', { workers: 5, installed: ['MOIST', 'CMM', 'WEIGH'], levels: { cnc: 1, quality: 1 } }) },
    { name: 'bamboo and cheap parts', plant: plant('classic', { workers: 5, materials: ['wood', 'bamboo'], options: ['hw_steel', 'fin_oil'] }), material: 'bamboo', spec: { hardware: 'hw_steel', finish: 'fin_oil' } },
    { name: 'first smart sets', plant: plant('smart', { workers: 6 }) },
  ],
  mid: [
    { name: 'smart, tested', plant: plant('smart', { levels: levels(2), installed: tests(1), mk: mk(2), workers: 12, crew: { engineer: 2, manager: 1 } }) },
    { name: 'polymer line', plant: plant('smart', { levels: levels(2), installed: all(1), mk: mk(2), workers: 14, materials: ['wood', 'plastic', 'metal'], options: ['pt_screen', 'ch_urea', 'di_precision', 'hw_stainless', 'ln_suede', 'fin_poly'], robots: { roomba: 3, agv: 2, cobot: 2 } }), material: 'plastic', spec: { points: 'pt_screen', checkers: 'ch_urea', dice: 'di_precision', hardware: 'hw_stainless', lining: 'ln_suede', finish: 'fin_poly' } },
    { name: 'tracker in aluminium', plant: plant('tracker', { levels: levels(3), installed: tests(2), mk: mk(2), workers: 16, materials: ['wood', 'metal'], crew: { engineer: 3, manager: 2, technician: 2, inspector: 2 }, giga: ['sawmill', 'second_shift', 'academy'] }), material: 'metal' },
    { name: 'tracker, no tests bought', plant: plant('tracker', { levels: levels(2), mk: mk(2), workers: 10 }) },
    { name: 'classic, all materials', plant: plant('classic', { levels: levels(3), installed: all(0), mk: mk(3), workers: 8, materials: MATERIALS.map((m) => m.id), options: everyOption, giga: ['foundry', 'resin_plant'] }), material: 'gemstone', spec: luxury },
  ],
  maxed: [
    { name: 'autonomous, everything', plant: plant('autonomous', { levels: levels(MAX_LEVEL), installed: all(4), mk: mk(3), materials: MATERIALS.map((m) => m.id), options: everyOption, giga: GIGAS.map((g) => g.id), crew: Object.fromEntries(ROLES.map((r) => [r.id, r.max])), robots: Object.fromEntries(ROBOTS.map((r) => [r.id, r.max])), workers: 40 }), material: 'carbon', spec: luxury },
    { name: 'mil-spec, everything', plant: plant('milspec', { levels: levels(MAX_LEVEL), installed: all(3), mk: mk(3), materials: MATERIALS.map((m) => m.id), options: everyOption, giga: GIGAS.filter((g) => g.tier <= 3).map((g) => g.id), workers: 30, crew: { engineer: 6, manager: 4 } }), material: 'metal' },
    { name: 'autonomous, bare', plant: plant('autonomous') },
    { name: 'classic, maxed levels', plant: plant('classic', { levels: levels(MAX_LEVEL) }) },
    { name: 'mil-spec, tests only', plant: plant('milspec', { levels: levels(4), installed: tests(3), mk: mk(2), workers: 22 }) },
  ],
};

const from = Number(process.env.SOAK_SEED_FROM ?? 1);
const count = Number(process.env.SOAK_SEEDS ?? 60);
const profile = process.env.SOAK_PROFILE ?? 'all';
const profiles = profile === 'all' ? Object.keys(PROFILES) : [profile];
const MAX_LOTS = 200;
const T0 = Date.UTC(2026, 0, 1);
const TOOL = 'LINE-07';

if (!Number.isInteger(from) || from < 0 || !Number.isInteger(count) || count < 1 || from + count - 1 > 0xffffffff) {
  throw new Error(`bad soak range ${from} + ${count}`);
}
for (const p of profiles) if (!PROFILES[p]) throw new Error(`unknown SOAK_PROFILE ${p}`);

function play(seed: number, c: Case) {
  const run = new FactoryRun({ runId: `soak-${seed}`, seed, plant: c.plant, rng: makeRng(seed), source: 'tool', toolId: TOOL, material: c.material, spec: c.spec });
  const events: RunEvent[] = [];
  let tick = 0;
  // 10 ms steps: GEM CLOCK carries centiseconds.
  simulateRun(run, (e) => events.push(e), () => T0 + 10 * tick++, MAX_LOTS);
  return { run, events };
}

/** What the run itself must satisfy, week by week, beyond what it reports: the books, the route, the material, the review. */
function checkRun(run: FactoryRun, events: RunEvent[], c: Case): string | null {
  const history = run.history;
  let route = events[0].type === 'RUN_STARTED' ? (events[0].route ?? []) : [];
  const lotEvents = events.filter((e) => e.type === 'LOT_COMPLETED');
  for (const [i, lot] of history.entries()) {
    const e = lotEvents[i];
    if (!e) return `week ${lot.lotNo} was never reported`;
    // The books of the week.
    const m = lot.money;
    if (lot.capital !== m.sales - m.warranty - m.materials - m.wages) return `week ${lot.lotNo}: profit is not sales less costs`;
    if (m.sales !== (lot.good + lot.reworked) * lot.price) return `week ${lot.lotNo}: sales are not shipped sets times the price`;
    if (m.warranty !== lot.escaped * lot.returnCost) return `week ${lot.lotNo}: returns are not escapes times the return cost`;
    if (m.materials !== Math.round(lot.sets.length * lot.unitCost)) return `week ${lot.lotNo}: materials are not sets started times the unit cost`;
    if (!(lot.price > 0) || !(lot.unitCost > 0) || m.wages < 0) return `week ${lot.lotNo}: a price, cost or wage is not positive`;
    if (lot.sets.length < 2) return `week ${lot.lotNo}: fewer than 2 sets`;
    if (e.capital !== lot.capital || e.sets !== lot.sets.length) return `week ${lot.lotNo}: the report differs from the week`;
    // The route in force: the one last reported; this week's defects and catches all happened on it.
    if (e.route) route = e.route;
    const expected = routeFor(run.plant.product, run.plant.installed, lot.material).map((st) => st.id);
    if (route.join() !== expected.join()) return `week ${lot.lotNo}: the MES was told a route that is not the ${lot.material} route`;
    const on = new Set(route);
    for (const set of lot.sets) {
      if (set.defectAt && !on.has(set.defectAt)) return `week ${lot.lotNo}: a defect at ${set.defectAt}, which is not on the route`;
      if (set.caughtAt && !on.has(set.caughtAt)) return `week ${lot.lotNo}: a catch at ${set.caughtAt}, which is not on the route`;
      if (set.caughtAt && STATION[set.caughtAt].kind === 'process' && set.caughtAt !== 'PACK') return `week ${lot.lotNo}: ${set.caughtAt} caught a defect but is not a test`;
      if ((set.outcome === 'GOOD') !== (set.defectAt === null)) return `week ${lot.lotNo}: ${set.serial} is ${set.outcome} with${set.defectAt ? '' : 'out'} a defect`;
    }
    // The material: one the plant may use, and not one whose supplier is down that week.
    if (!canUse(run.plant, lot.material)) return `week ${lot.lotNo}: built in ${lot.material}, which the plant cannot use`;
    if (lot.events.some((ev) => EVENT[ev.id].blocksMaterial && ev.material === lot.material)) return `week ${lot.lotNo}: built in ${lot.material} while its supplier was down`;
    for (const ev of lot.events) {
      if (ev.weeksLeft < 1 || ev.weeksLeft > EVENT[ev.id].weeks) return `week ${lot.lotNo}: ${ev.id} has ${ev.weeksLeft} weeks left`;
      // (Its station need not be on this week's route: a tariff on kiln energy outlasts a switch from walnut to polymer.)
      if (ev.station && !STATION[ev.station]) return `week ${lot.lotNo}: ${ev.id} at ${ev.station}, which is not a station`;
    }
    if (new Set(lot.events.map((ev) => ev.id)).size !== lot.events.length) return `week ${lot.lotNo}: the same event twice`;
    if (lot.staff.onSite > lot.staff.workers || lot.staff.need < 1) return `week ${lot.lotNo}: staff figures do not add up`;
  }
  // The spec the run started on is one the plant could use.
  for (const id of Object.values(run.buildSpec)) if (!canUseOption(run.plant, id) || !OPTION[id]) return `spec uses ${id}, which the plant cannot`;
  // The review agrees with the run.
  const r = reviewRun(run);
  if (r.weeks !== history.length || r.shipped !== run.shipped) return 'the review counts weeks or sets differently from the run';
  if (r.good + r.reworked + r.scrapped + r.returned !== r.started) return 'the review loses sets';
  if (r.money.profit !== history.reduce((sum, l) => sum + l.capital, 0)) return 'the review profit is not the sum of the weeks';
  if (r.parts.reduce((sum, p) => sum + p.points, 0) !== r.score || r.score < 0 || r.score > 100) return `the review score ${r.score} is not the sum of its parts`;
  if (!(r.payout >= 100 * (PRODUCT[c.plant.product].tier + 1))) return `the bonus ${r.payout} is under its floor`;
  for (const cause of r.causes) if (cause.reworked + cause.scrapped + cause.returned !== cause.count || cause.lost < 0) return `the review cause at ${cause.station} does not add up`;
  return null;
}

/** Every invariant one run's events must satisfy; returns the first broken one. */
function check(seed: number, events: RunEvent[]): string | null {
  const first = events[0];
  const last = events.at(-1)!;
  if (first.type !== 'RUN_STARTED' || first.seed !== seed) return 'does not start with its RUN_STARTED';
  if (last.type !== 'RUN_ENDED') return 'does not end with RUN_ENDED';
  if (events.filter((e) => e.type === 'RUN_STARTED' || e.type === 'RUN_ENDED').length !== 2) return 'more than one start or end';

  const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
  const picks = events.filter((e) => e.type === 'KAIZEN_PICKED');
  let shipped = 0;
  let capital = 0;
  for (const [i, l] of lots.entries()) {
    if (l.lotNo !== i + 1) return `lot ${i + 1} numbered ${l.lotNo}`;
    if (l.good + l.reworked + l.scrapped + l.escaped !== l.sets) return `lot ${l.lotNo} loses sets`;
    const defects = l.defects.reduce((s, d) => s + d.count, 0);
    if (defects > l.sets) return `lot ${l.lotNo} has more defects than sets`;
    if (l.reworked + l.scrapped + l.escaped > defects) return `lot ${l.lotNo} fails sets that had no defect`;
    if (new Set(l.defects.map((d) => `${d.station}|${d.code}`)).size !== l.defects.length) return `lot ${l.lotNo} counts a defect twice`;
    shipped += l.good + l.reworked;
    capital += l.capital;
  }
  for (const p of picks) {
    if (p.lotNo % KAIZEN_EVERY !== 0 || p.lotNo > lots.length) return `kaizen picked after lot ${p.lotNo}`;
  }
  if (new Set(picks.map((p) => p.kaizen)).size !== picks.length) return 'same kaizen picked twice';

  if (last.lots !== lots.length) return `RUN_ENDED says ${last.lots} lots, saw ${lots.length}`;
  if (last.shipped !== shipped) return `RUN_ENDED says ${last.shipped} shipped, lots add up to ${shipped}`;
  if (last.capital !== Math.max(0, capital)) return `RUN_ENDED capital ${last.capital}, lots add up to ${capital}`;
  if (last.kaizens.join() !== picks.map((p) => p.kaizen).join()) return 'RUN_ENDED kaizens differ from the picks';
  if (last.reason === 'QUALITY_HOLD' && lots.length < LOOKBACK_LOTS) return 'quality hold before a full window';
  if (last.reason === 'STOPPED' && lots.length !== MAX_LOTS) return 'stopped early without a STOP';

  for (const [i, e] of events.entries()) {
    if (parseEvent(JSON.parse(JSON.stringify(e))) === null) return `event ${i} (${e.type}) fails the MES validator`;
    const wire = parseEventReport(decode(encode(eventReport(i + 1, e))), TOOL);
    if (!isDeepStrictEqual(wire, e)) return `event ${i} (${e.type}) changes over S6F11`;
  }
  return null;
}

describe.each(profiles)('seed soak (%s)', (name) => {
  it(`seeds ${from}..${from + count - 1}: replay, accounting, books, routes, review, validator, S6F11 and MES totals hold`, async () => {
    const cases = PROFILES[name];
    const stationSets = new Map<string, number>();
    const stationDefects = new Map<string, number>();
    const longest = new Map<string, number>();
    let stoppedAtCap = 0;
    const store = new MemoryStore();
    const failures: string[] = [];
    let lotsTotal = 0;
    let setsTotal = 0;
    let shippedTotal = 0;
    for (let seed = from; seed < from + count; seed++) {
      const c = cases[seed % cases.length];
      const { run, events } = play(seed, c);
      const again = play(seed, c).events;
      if (!isDeepStrictEqual(again, events)) failures.push(`seed ${seed} (${c.name}): does not replay`);
      const broken = check(seed, events) ?? checkRun(run, events, c);
      if (broken) failures.push(`seed ${seed} (${c.name}): ${broken}`);
      if (run.over === 'STOPPED') stoppedAtCap++;
      longest.set(c.name, Math.max(longest.get(c.name) ?? 0, run.lotsDone));
      // What the MES should end up saying about each station: the sets of the weeks it was on the route, and its defects.
      let route: string[] = [];
      for (const e of events) {
        if (e.type === 'RUN_STARTED') route = e.route ?? [];
        if (e.type !== 'LOT_COMPLETED') continue;
        if (e.route) route = e.route;
        for (const st of route) stationSets.set(st, (stationSets.get(st) ?? 0) + e.sets);
        for (const d of e.defects) stationDefects.set(d.station, (stationDefects.get(d.station) ?? 0) + d.count);
      }
      for (const e of events) {
        await store.record(e);
        if (e.type === 'LOT_COMPLETED') {
          lotsTotal++;
          setsTotal += e.sets;
          shippedTotal += e.good + e.reworked;
        }
      }
      if (failures.length >= 10) break;
    }
    expect(failures).toEqual([]);

    const d = await store.dashboard();
    expect(d.kpis).toMatchObject({ runsStarted: count, runsActive: 0, lotsCompleted: lotsTotal, setsStarted: setsTotal, setsShipped: shippedTotal });
    expect(d.equipment).toEqual([]);
    // Station by station, the MES counts each week against the route it ran (the material changes it week to week).
    for (const y of d.stationYield) {
      expect(y.sets, `${y.station} sets`).toBe(stationSets.get(y.station));
      expect(y.defects, `${y.station} defects`).toBe(stationDefects.get(y.station) ?? 0);
    }
    expect(d.stationYield.length).toBe(stationSets.size);
    // History and insights are the same sets and runs again.
    expect(d.history.timeline.reduce((sum, b) => sum + b.sets, 0)).toBe(setsTotal);
    expect(d.history.products.reduce((sum, p) => sum + p.runs, 0)).toBe(count);
    expect(d.insights.outcomes.good + d.insights.outcomes.reworked).toBe(shippedTotal);
    // No plant, however well equipped, runs for ever (F-008).
    expect(stoppedAtCap, `runs that reached the ${MAX_LOTS}-week cap; longest per plant: ${JSON.stringify(Object.fromEntries(longest))}`).toBe(0);
  }, 600_000);
});
