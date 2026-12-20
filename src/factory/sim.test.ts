import { MODULES } from './modules.ts';
import { describe, expect, it } from 'vitest';
import { FactoryRun, lineFor, defectRate, simulateRun, pressure, coverage, detectChance, type Plant } from './sim.ts';
import { makeRng } from './rng.ts';
import {
  GIGAS, KAIZEN, KAIZEN_EVERY, KAIZENS, LOOKBACK_LOTS, MATERIALS, MAX_LEVEL, MAX_MK, OPTIONS, WORKSHOPS, PRODUCT, PRODUCTS, SHOP_STATIONS, STATION, STATIONS, UPGRADES,
  routeFor, upgradeCost, type Levels, type ProductId,
} from './content.ts';
import { applyPurchase, buy, buyCheapest, buyProduct, buyStation, coverageReport, NEW_FACTORY, nextCost, nextPurchase, type Owned } from './progress.ts';
import { measure } from './measure.ts';
import { parseEvent, type RunEvent } from '../telemetry/events.ts';

const plantOf = (levels: Levels = {}, product: ProductId = 'classic', installed: string[] = []): Plant => ({ product, levels, installed });

function play(seed: number, plant: Plant = plantOf()) {
  const run = new FactoryRun({ runId: `run-${seed}`, seed, plant, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });
  const events: RunEvent[] = [];
  let t = 0;
  simulateRun(run, (e) => events.push(e), () => t++);
  return { run, events };
}

const maxed: Levels = Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL]));
const avgLots = (plant: Plant, n = 200) => {
  let sum = 0;
  for (let s = 1; s <= n; s++) sum += play(s, plant).run.lotsDone;
  return sum / n;
};
const avgCapital = (plant: Plant, n = 200) => {
  let sum = 0;
  for (let s = 1; s <= n; s++) sum += play(s, plant).run.capital;
  return sum / n;
};
const testsUpTo = (tier: number) => SHOP_STATIONS.filter((s) => s.kind === 'test' && s.tier <= tier).map((s) => s.id);

describe('catalogue', () => {
  it('has a big line of unique stations in process order', () => {
    expect(STATIONS.length).toBeGreaterThanOrEqual(80);
    expect(new Set(STATIONS.map((s) => s.id)).size).toBe(STATIONS.length);
    for (const s of STATIONS) expect(s.id.length).toBeLessThanOrEqual(16);
    const codes = STATIONS.flatMap((s) => s.defects.map((d) => d.code));
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c.length).toBeLessThanOrEqual(24);
  });

  it('gives every process defect a class some test can catch', () => {
    for (const s of STATIONS.filter((x) => x.kind === 'process')) {
      for (const d of s.defects) {
        expect(d.cls, d.code).toBeDefined();
        expect(STATIONS.some((t) => t.kind === 'test' && (t.covers?.[d.cls!] ?? 0) > 0), d.code).toBe(true);
      }
    }
  });

  it('only lets aids and kaizens point at stations that exist', () => {
    for (const s of STATIONS) for (const id of s.aids?.stations ?? []) expect(STATION[id], `${s.id} -> ${id}`).toBeDefined();
    for (const k of KAIZENS) for (const c of k.cut ?? []) for (const id of c.stations ?? []) expect(STATION[id], `${k.id} -> ${id}`).toBeDefined();
  });

  it('builds each product down its own route', () => {
    // A walnut classic set: the board, then the pieces and hardware, then assembly, test and packing.
    expect(routeFor('classic', []).map((s) => s.id)).toEqual([
      'SOURCE', 'KILN', 'GLUE', 'CNC', 'CARVE', 'SAND', 'PAINT', 'FINISH', 'CHECKERS', 'DICE', 'FASTEN', 'FELT', 'ASSY', 'TEST', 'PACK',
    ]);
    // Each material makes its board blank its own way.
    const polymer = routeFor('classic', [], 'plastic').map((s) => s.id);
    expect(polymer).toEqual(expect.arrayContaining(['RESIN', 'MOULD']));
    expect(polymer).not.toEqual(expect.arrayContaining(['KILN']));
    expect(routeFor('classic', [], 'metal').map((s) => s.id)).toContain('BILLET');
    expect(routeFor('classic', [], 'gemstone').map((s) => s.id)).toContain('SLAB');
    const smart = routeFor('smart', []).map((s) => s.id);
    expect(smart).toEqual(expect.arrayContaining(['PASTE', 'REFLOW', 'FCT', 'BLE', 'LEDBAR']));
    expect(smart).not.toContain('GASKET');
    // A bought station joins only the routes of its tier and up.
    expect(routeFor('classic', ['RFTEST']).map((s) => s.id)).not.toContain('RFTEST');
    expect(routeFor('smart', ['RFTEST']).map((s) => s.id)).toContain('RFTEST');
    const lengths = PRODUCTS.map((p) => routeFor(p.id, []).length);
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  });
});

describe('factory run', () => {
  it('replays exactly from its seed', () => {
    expect(play(42).events).toEqual(play(42).events);
    expect(play(42).events).not.toEqual(play(43).events);
  });

  it('reports events the MES accepts, in a valid order', () => {
    const { events, run } = play(7, plantOf({}, 'milspec', ['PRESS', 'IPTEST', 'RFTEST']));
    expect(events[0]).toMatchObject({ type: 'RUN_STARTED', product: 'milspec' });
    expect(events[0].type === 'RUN_STARTED' && events[0].route).toContain('IPTEST');
    expect(events.at(-1)).toMatchObject({ type: 'RUN_ENDED', reason: 'QUALITY_HOLD', lots: run.lotsDone, shipped: run.shipped });
    for (const e of events) expect(parseEvent(JSON.parse(JSON.stringify(e)))).not.toBeNull();
    const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
    expect(lots.map((l) => l.lotNo)).toEqual(lots.map((_, i) => i + 1));
  });

  it('accounts for every set and counts each defect once', () => {
    const run = new FactoryRun({ runId: 'r', seed: 3, plant: plantOf({}, 'tracker', ['AOI', 'RFTEST']), rng: makeRng(3), source: 'web' });
    for (let i = 0; i < 5 && !run.over; i++) {
      const { lot, events } = run.nextLot(i);
      expect(lot.good + lot.reworked + lot.scrapped + lot.escaped).toBe(lot.sets.length);
      const lc = events[0];
      if (lc.type !== 'LOT_COMPLETED') throw new Error('expected a lot');
      const defective = lot.sets.filter((s) => s.defectAt).length;
      expect(lc.defects.reduce((s, d) => s + d.count, 0)).toBe(defective);
      // Only defective sets can be reworked, scrapped or escape.
      expect(lot.sets.filter((s) => s.outcome !== 'GOOD' && !s.defectAt)).toEqual([]);
    }
  });

  it('only shuts down on a full window of lots, and stops making lots after', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { run } = play(seed);
      expect(run.lotsDone).toBeGreaterThanOrEqual(LOOKBACK_LOTS);
      const last = run.history.at(-1)!;
      expect(last.shutdown).toBe(true);
      // (The limit of the line itself: an upgrade card can move it a point or two either way.)
      expect(last.rollingPct).toBeGreaterThanOrEqual(run.line.shutdownPct);
      expect(() => run.nextLot(0)).toThrow(/over/);
    }
  });

  it('gets harder every lot', () => {
    const line = lineFor(plantOf(), []);
    expect(pressure(line, 1)).toBe(1);
    expect(defectRate(line, 'CNC', 10)).toBeGreaterThan(defectRate(line, 'CNC', 2));
    // Stations not on the route make nothing.
    expect(defectRate(line, 'PASTE', 1)).toBe(0);
  });

  it('offers kaizen cards every few lots, never the same twice, and only ones that suit the product', () => {
    const { events } = play(11, plantOf({ quality: 2, firmware: 2 }));
    const picks = events.filter((e) => e.type === 'KAIZEN_PICKED');
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) expect(p.lotNo % KAIZEN_EVERY).toBe(0);
    expect(new Set(picks.map((p) => p.kaizen)).size).toBe(picks.length);
    for (let s = 1; s <= 50; s++) {
      for (const p of play(s, plantOf(maxed)).events) if (p.type === 'KAIZEN_PICKED') expect(KAIZEN[p.kaizen].tier ?? 0).toBe(0);
    }
  });

  it('kaizens change the line the way their cards say', () => {
    const base = lineFor(plantOf(), []);
    expect(lineFor(plantOf(), ['fresh_end_mills']).defectMult.CNC).toBeCloseTo(base.defectMult.CNC * 0.5);
    expect(lineFor(plantOf(), ['overtime']).lotSize).toBe(base.lotSize + 3);
    expect(lineFor(plantOf(), ['andon_cord']).shutdownPct).toBe(base.shutdownPct + 3);
    const smart = plantOf({}, 'smart', ['RFTEST']);
    expect(lineFor(smart, ['esd_audit']).defectMult.REFLOW).toBeCloseTo(lineFor(smart, []).defectMult.REFLOW * 0.6);
    expect(detectChance(lineFor(smart, ['golden_unit']), 'RFTEST', 'RF')).toBeCloseTo(detectChance(lineFor(smart, []), 'RFTEST', 'RF') + 0.15);
  });

  it('upgrades make runs last longer, but a maxed factory still shuts down', () => {
    const none = avgLots(plantOf());
    const some = avgLots(plantOf(Object.fromEntries(UPGRADES.map((u) => [u.id, 2]))));
    const all = avgLots(plantOf(maxed));
    expect(some).toBeGreaterThan(none * 2);
    expect(all).toBeGreaterThan(some);
    expect(all).toBeLessThan(150);
  }, 60_000);
});

describe('test stations', () => {
  it('catch only the defect classes they test for', () => {
    const bare = lineFor(plantOf({}, 'smart'), []);
    expect(coverage(bare, 'RF')).toBe(0);
    const tested = lineFor(plantOf({}, 'smart', ['RFTEST', 'BTTEST']), []);
    expect(coverage(tested, 'RF')).toBeGreaterThan(0.8);
    expect(detectChance(tested, 'RFTEST', 'SEAL')).toBe(0);

    // With no RF test, every RF fault reaches a customer.
    const sets = Array.from({ length: 150 }, (_, i) => play(i + 1, plantOf({}, 'smart')).run.history.flatMap((l) => l.sets)).flat();
    const rf = sets.filter((s) => s.cls === 'RF');
    expect(rf.length).toBeGreaterThan(0);
    expect(rf.every((s) => s.outcome === 'ESCAPED')).toBe(true);
  });

  it('pay for themselves on a smart product', () => {
    expect(avgCapital(plantOf({}, 'smart', testsUpTo(1)))).toBeGreaterThan(avgCapital(plantOf({}, 'smart')) * 1.5);
  });

  it('report the gaps in coverage', () => {
    const gaps = (installed: string[]) => coverageReport(plantOf({}, 'milspec', installed)).filter((c) => c.caughtPct === 0).map((c) => c.cls);
    expect(gaps([])).toEqual(expect.arrayContaining(['SEAL', 'RF', 'SEC']));
    expect(gaps(['PRESS', 'IPTEST'])).not.toContain('SEAL');
  });

  it('show readings in limits for a pass and one out of limits for a fail', () => {
    const pass = measure('RFTEST', 'L001-01', false);
    expect(pass.map((m) => m.name)).toEqual(['Freq error', 'Noise floor', 'TX power']);
    expect(pass.every((m) => m.ok)).toBe(true);
    expect(measure('RFTEST', 'L001-01', false)).toEqual(pass);
    for (const st of STATIONS.filter((s) => s.readings?.length)) {
      for (let i = 1; i <= 20; i++) {
        const serial = `L00${i}-0${i % 10}`;
        const ok = measure(st.id, serial, false);
        expect(ok.every((m) => m.ok)).toBe(true);
        const bad = measure(st.id, serial, true);
        expect(bad.filter((m) => !m.ok)).toHaveLength(1);
        // The reading shown as failed really is past its limit.
        const r = st.readings![bad.findIndex((m) => !m.ok)];
        const v = Number.parseFloat(bad.find((m) => !m.ok)!.text);
        expect((r.lo !== null && v < r.lo) || (r.hi !== null && v > r.hi), `${st.id} ${r.name} ${v}`).toBe(true);
        ok.forEach((m, j) => {
          const rr = st.readings![j];
          const x = Number.parseFloat(m.text);
          expect(rr.lo === null || x >= rr.lo, `${st.id} ${rr.name} ${x}`).toBe(true);
          expect(rr.hi === null || x <= rr.hi, `${st.id} ${rr.name} ${x}`).toBe(true);
        });
      }
    }
  });
});

describe('shop', () => {
  it('charges more for each level and stops at the max', () => {
    expect(upgradeCost('cnc', 1)).toBeGreaterThan(upgradeCost('cnc', 0));
    expect(nextCost({ cnc: MAX_LEVEL }, 'cnc')).toBeNull();
    expect(buy({}, 'cnc', 0)).toBeNull();
    expect(buy({}, 'cnc', 10_000)).toEqual({ levels: { cnc: 1 }, cost: upgradeCost('cnc', 0) });
  });

  it('buys the cheapest affordable level', () => {
    const b = buyCheapest({}, 10_000);
    expect(b?.cost).toBe(Math.min(...UPGRADES.map((u) => u.baseCost)));
    expect(buyCheapest(maxed, 1e9)).toBeNull();
  });

  it('installs a station once, and never one that comes with a product', () => {
    expect(buyStation([], 'PRESS', 100)).toBeNull();
    expect(buyStation([], 'PRESS', 1e6)).toEqual({ installed: ['PRESS'], cost: STATION.PRESS.price });
    expect(buyStation(['PRESS'], 'PRESS', 1e6)).toBeNull();
    expect(buyStation([], 'PASTE', 1e6)).toBeNull();
  });

  it('unlocks products one tier at a time', () => {
    expect(buyProduct(['classic'], 'tracker', 1e9)).toBeNull();
    expect(buyProduct(['classic'], 'smart', PRODUCT.smart.unlockCost - 1)).toBeNull();
    expect(buyProduct(['classic'], 'smart', 1e9)).toEqual({ products: ['classic', 'smart'], cost: PRODUCT.smart.unlockCost });
  });

  it('lets a headless line fill its test gaps first, then climb to better products', () => {
    const owned: Owned = { products: ['classic', 'smart'], plant: plantOf({}, 'smart') };
    const p = nextPurchase(owned, 100_000);
    expect(p?.kind).toBe('station');
    expect(STATION[p!.id as string].kind).toBe('test');

  });

  // F-003: in swarm 2026-12-17 every headless line had bought all 45 levels by run 6-10. With products and
  // stations to buy, a line should keep climbing for a long while, and still get somewhere.
  it('F-003: a headless line does not run out of things to buy within 50 runs, but does climb', () => {
    for (const line of [1, 2, 3]) {
      let o = NEW_FACTORY;
      let bank = 0;
      for (let run = 1; run <= 50; run++) {
        bank += play(line * 1000 + run, o.plant).run.capital;
        for (let q = nextPurchase(o, bank); q; q = nextPurchase(o, bank)) {
          o = applyPurchase(o, q);
          bank -= q.cost;
        }
      }
      const levelsLeft = UPGRADES.reduce((n, u) => n + MAX_LEVEL - (o.plant.levels[u.id] ?? 0), 0);
      const stationsLeft = SHOP_STATIONS.length - o.plant.installed.length;
      const productsLeft = PRODUCTS.length - o.products.length;
      const mkLeft = WORKSHOPS.reduce((n, w) => n + MAX_MK - (o.plant.mk?.[w.id] ?? 1), 0);
      const materialsLeft = MATERIALS.length - (o.plant.materials?.length ?? 1);
      const optionsLeft = OPTIONS.filter((op) => op.unlockCost > 0).length - (o.plant.options?.length ?? 0);
      const gigaLeft = GIGAS.length - (o.plant.giga?.length ?? 0);
      // F-038: line modules and tool slots are things to buy too (a line only takes a module that does not hurt its week).
      const modulesLeft = MODULES.length - new Set((o.plant.parts ?? []).map((x) => x.id)).size;
      expect(levelsLeft + stationsLeft + productsLeft + mkLeft + materialsLeft + optionsLeft + gigaLeft + modulesLeft, `line ${line}`).toBeGreaterThan(0);
      expect(PRODUCT[o.plant.product].tier, `line ${line}`).toBeGreaterThanOrEqual(2);
    }
    // About 21 s on a desktop; shared CI runners are 2-3x slower and vary, so 60 s was hit at random (F-045).
  }, 180_000);
});
