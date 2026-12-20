// Week-by-week play: materials, workshop Mk tiers, staffing, events and shop deals.
import { describe, expect, it } from 'vitest';
import { canUse, FactoryRun, lineFor, simulateRun, staffEffect, staffNeed, type Plant } from './sim.ts';
import { makeRng } from './rng.ts';
import { ELECTRONICS_AREAS, EVENT, EVENTS, eventText, KAIZENS, MATERIAL, MATERIALS, MAX_MK, STAFF, WORKSHOPS, hireCost, improvementCap, routeFor } from './content.ts';
import { listPrice, staffNeeded, NEW_FACTORY, nextPurchase, priceOf, purchase, rollDeals, type Owned } from './progress.ts';
import type { RunEvent } from '../telemetry/events.ts';

const allMk = (mk: number) => Object.fromEntries(WORKSHOPS.map((w) => [w.id, mk]));
const plant = (over: Partial<Plant> = {}): Plant => ({ product: 'classic', levels: {}, installed: [], ...over });

describe('materials', () => {
  it('walnut is free and usable from the start; the others need buying and the right machines', () => {
    expect(canUse(NEW_FACTORY.plant, 'wood')).toBe(true);
    for (const m of MATERIALS.filter((m) => m.id !== 'wood')) {
      expect(canUse(NEW_FACTORY.plant, m.id), m.id).toBe(false);
      // Owned but on Mk I machines: still not usable, unless it needs no special machine (bamboo).
      expect(canUse(plant({ materials: ['wood', m.id] }), m.id), m.id).toBe(m.needs.length === 0);
      expect(canUse(plant({ materials: ['wood', m.id], mk: allMk(3) }), m.id), m.id).toBe(true);
    }
  });

  it('change sets per week and price per set the way their cards say', () => {
    const p = plant({ materials: MATERIALS.map((m) => m.id), mk: allMk(3) });
    const wood = lineFor(p, [], { material: 'wood', events: [] });
    const plastic = lineFor(p, [], { material: 'plastic', events: [] });
    const gem = lineFor(p, [], { material: 'gemstone', events: [] });
    expect(plastic.lotSize).toBeGreaterThan(wood.lotSize);
    expect(gem.lotSize).toBeLessThan(wood.lotSize);
    expect(gem.margin).toBeGreaterThan(wood.margin);
    expect(plastic.margin).toBeLessThan(wood.margin);
    expect(gem.costs.find((c) => c.station === null)?.cost).toBe(MATERIAL.gemstone.cost);
  });
});

describe('workshops', () => {
  it('cap the improvement tied to them until they are upgraded', () => {
    const o: Owned = { ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, levels: { cnc: improvementCap(1) } } };
    expect(listPrice(o, 'level', 'cnc')).toBeNull();
    const up = purchase(o, 'mk', 'CNC', 1e9)!;
    expect(up.owned.plant.mk?.CNC).toBe(2);
    expect(listPrice(up.owned, 'level', 'cnc')).not.toBeNull();
  });

  it('stop at Mk III', () => {
    const o: Owned = { ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, mk: { CNC: MAX_MK } } };
    expect(listPrice(o, 'mk', 'CNC')).toBeNull();
  });

  it('automate: higher Mk makes more sets a week and needs fewer people', () => {
    const route = routeFor('tracker', []);
    const low = plant({ product: 'tracker' });
    const high = plant({ product: 'tracker', mk: allMk(3) });
    expect(staffNeed(route, high)).toBeLessThan(staffNeed(route, low));
    expect(lineFor(high, []).lotSize).toBeGreaterThan(lineFor(low, []).lotSize);
  });
});

describe('staff', () => {
  it('a short-handed line makes fewer sets and more defects; extra hands help less and less', () => {
    const short = staffEffect(5, 10);
    expect(short.throughput).toBeLessThan(1);
    expect(short.defects).toBeGreaterThan(1);
    expect(staffEffect(10, 10)).toEqual({ throughput: 1, defects: 1 });
    const gain15 = staffEffect(15, 10).throughput - 1;
    const gain2 = staffEffect(20, 10).throughput - 1;
    expect(gain2).toBeLessThan(2 * gain15);
    expect(staffEffect(400, 10).throughput).toBe(staffEffect(20, 10).throughput);
  });

  it('each hire costs more than the last, and the payroll is paid every week', () => {
    expect(hireCost(10)).toBeGreaterThan(hireCost(3));
    const l = lineFor(plant({ workers: 5 }), []);
    expect(l.wages).toBe(5 * STAFF.wage);
  });

  it('the shop stops hiring at twice what the line needs', () => {
    const need = staffNeeded(NEW_FACTORY.plant);
    const o: Owned = { ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, workers: STAFF.maxExtra * need } };
    expect(listPrice(o, 'hire', 'worker')).toBeNull();
  });

  it('a headless line hires when it is short-handed', () => {
    const o: Owned = { ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, workers: 1 } };
    expect(nextPurchase(o, 1e6)?.kind).toBe('hire');
  });
});

describe('weekly events', () => {
  function weeks(seed: number, p: Plant, n = 60) {
    const run = new FactoryRun({ runId: 'r', seed, plant: p, rng: makeRng(seed), source: 'tool' });
    run.start(0);
    const lots = [];
    for (let i = 0; i < n && !run.over; i++) {
      run.setMaterial(run.bestMaterial());
      lots.push(run.nextLot(i).lot);
    }
    return { run, lots };
  }
  const rich = plant({ product: 'classic', materials: ['wood', 'plastic', 'metal'], mk: allMk(3), levels: { quality: 5, finishing: 5, assembly: 5, packaging: 5, cnc: 5, carving: 5, lean: 5, firmware: 5 } });

  it('happen, and each lasts as many weeks as its card says', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const { lots } = weeks(seed, rich);
      lots.forEach((l, i) => {
        if (!l.news) return;
        seen.add(l.news.id);
        const later = lots.slice(i + 1, i + 1 + EVENT[l.news.id].weeks);
        for (const w of later) expect(w.events.some((e) => e.id === l.news!.id)).toBe(true);
      });
    }
    // (The beerbots' events have a roll of their own: beer.test.ts.)
    expect(seen.size).toBeGreaterThanOrEqual(EVENTS.filter((e) => !e.beer).length - 1);
  });

  it('a supplier going down forces a different material until it is back', () => {
    let checked = 0;
    for (let seed = 1; seed <= 80 && checked < 5; seed++) {
      const { lots } = weeks(seed, rich);
      for (const l of lots) {
        const out = l.events.find((e) => e.id === 'supplier_out');
        if (out) {
          expect(l.material).not.toBe(out.material);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a holiday halves the week and a tariff doubles the material', () => {
    const base = lineFor(rich, [], { material: 'metal', events: [] });
    const hol = lineFor(rich, [], { material: 'metal', events: [{ id: 'holiday', weeksLeft: 1 }] });
    expect(Math.abs(hol.lotSize - base.lotSize * 0.5)).toBeLessThanOrEqual(1);
    expect(hol.throughput.events).toBe(0.5);
    const tar = lineFor(rich, [], { material: 'metal', events: [{ id: 'tariff', weeksLeft: 4, material: 'metal' }] });
    const stock = (l: typeof base) => l.costs.find((c) => c.station === null)!.cost;
    expect(stock(tar)).toBe(2 * stock(base));
    expect(tar.materialCost - base.materialCost).toBeCloseTo(stock(base));
    const other = lineFor(rich, [], { material: 'wood', events: [{ id: 'tariff', weeksLeft: 4, material: 'metal' }] });
    expect(stock(other)).toBe(MATERIAL.wood.cost);
  });

  // What one event does to the line, everything else equal.
  const withEvent = (p: Plant, id: (typeof EVENTS)[number]['id'], station?: string) => ({
    calm: lineFor(p, [], { material: 'wood', events: [] }),
    hit: lineFor(p, [], { material: 'wood', events: [{ id, weeksLeft: 1, station }] }),
  });
  const smart = plant({ product: 'smart', installed: ['AOI', 'ICT'] });

  it('a shut trade route makes everything bought in dearer and the week smaller; a trade deal makes it cheaper', () => {
    const { calm, hit } = withEvent(plant(), 'trade_route');
    expect(hit.materialCost).toBeCloseTo(calm.materialCost * 1.4, 1);
    expect(hit.lotSize).toBeLessThan(calm.lotSize);
    expect(hit.costs.every((c, i) => c.cost > calm.costs[i].cost)).toBe(true);
    expect(withEvent(plant(), 'trade_deal').hit.materialCost).toBeCloseTo(calm.materialCost * 0.8, 1);
  });

  it('an ESD outbreak hits electronics and finishing, and leaves the saw alone', () => {
    const { calm, hit } = withEvent(smart, 'esd_outbreak');
    const zapped = hit.route.filter((st) => st.kind === 'process' && ELECTRONICS_AREAS.includes(st.area));
    expect(zapped.length).toBeGreaterThan(3);
    for (const st of zapped) expect(hit.defectMult[st.id], st.id).toBeCloseTo(calm.defectMult[st.id] * 1.8);
    expect(hit.defectMult.FINISH).toBeCloseTo(calm.defectMult.FINISH * 1.8);
    expect(hit.defectMult.CNC).toBe(calm.defectMult.CNC);
    // Tests are not machines that make defects: static does not change how often they fail a good set.
    expect(hit.defectMult.AOI).toBe(calm.defectMult.AOI);
  });

  it('a hallucinating inspection AI makes tests fail more good sets; an open-source fix makes them fail fewer', () => {
    const { calm, hit } = withEvent(smart, 'vision_drift');
    expect(hit.defectMult.AOI).toBeCloseTo(calm.defectMult.AOI * 2);
    expect(hit.defectMult.CNC).toBe(calm.defectMult.CNC);
    expect(withEvent(smart, 'maintainer_fix').hit.defectMult.ICT).toBeCloseTo(calm.defectMult.ICT * 0.5);
  });

  it('a hack, a cloud outage and a reply-all storm cost sets; consultants cost wages; going viral pays', () => {
    const calm = lineFor(plant({ workers: 6 }), [], { material: 'wood', events: [] });
    const w = (id: (typeof EVENTS)[number]['id']) => withEvent(plant({ workers: 6 }), id).hit;
    for (const id of ['ai_hack', 'cloud_outage', 'reply_all'] as const) expect(w(id).lotSize, id).toBeLessThan(calm.lotSize);
    expect(w('ai_scheduler').lotSize).toBeGreaterThan(calm.lotSize);
    expect(w('consultants').wages).toBe(Math.round(calm.wages * 1.25));
    expect(w('consultants').lotSize).toBe(calm.lotSize);
    expect(w('viral_clip').margin).toBeGreaterThan(calm.margin);
    expect(w('chatbot_sop').defectMult.CNC).toBeCloseTo(calm.defectMult.CNC * 1.35);
    expect(withEvent(smart, 'friday_deploy', 'FLASH').hit.defectMult.FLASH).toBeCloseTo(withEvent(smart, 'friday_deploy', 'FLASH').calm.defectMult.FLASH * 2.5);
  });

  it('gremlins of electronics and of tests stay away from a line that has neither', () => {
    // A bare classic line: no electronics for a Friday firmware push, no test station for the inspection AI.
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) for (const l of weeks(seed, plant(), 30).lots) if (l.news) seen.add(l.news.id);
    for (const e of EVENTS.filter((d) => d.needs === 'electronics')) expect(seen.has(e.id), e.id).toBe(false);
    expect(seen.has('esd_outbreak')).toBe(true); // static still spoils the lacquer
    // On a smart line with tests they all turn up, and a Friday push lands on an electronics station.
    const there = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      for (const l of weeks(seed, smart, 30).lots) {
        if (!l.news) continue;
        there.add(l.news.id);
        if (l.news.id === 'friday_deploy') expect(ELECTRONICS_AREAS).toContain(routeFor('smart', ['AOI', 'ICT']).find((st) => st.id === l.news!.station)!.area);
      }
    }
    for (const e of EVENTS.filter((d) => d.needs)) expect(there.has(e.id), e.id).toBe(true);
  });

  it('every event and every upgrade card says what it does, and the MES can store its id', () => {
    for (const e of EVENTS) {
      const text = eventText(e.id, 'the widgets');
      expect(text.length, e.id).toBeGreaterThan(30);
      expect(e.name.length, e.id).toBeLessThanOrEqual(40);
    }
    expect(new Set(EVENTS.map((e) => e.id)).size).toBe(EVENTS.length);
    // run_kaizens.kaizen is VARCHAR(24).
    for (const k of KAIZENS) expect(k.id.length, k.id).toBeLessThanOrEqual(24);
    expect(new Set(KAIZENS.map((k) => k.id)).size).toBe(KAIZENS.length);
    // More bad news than good, as in life, but there is good news.
    expect(EVENTS.filter((e) => e.good).length).toBeGreaterThanOrEqual(8);
  });

  it('the week report adds up: profit = sales - warranty - materials - wages', () => {
    const { lots } = weeks(3, rich, 20);
    for (const l of lots) expect(l.capital).toBe(l.money.sales - l.money.warranty - l.money.materials - l.money.wages);
  });

  it('runs still replay exactly from their seed', () => {
    const go = () => {
      const events: RunEvent[] = [];
      let t = 0;
      simulateRun(new FactoryRun({ runId: 'x', seed: 9, plant: rich, rng: makeRng(9), source: 'tool' }), (e) => events.push(e), () => t++);
      return events;
    };
    expect(go()).toEqual(go());
  });
});

describe('deals', () => {
  it('put a few items on sale, and the sale price is what you pay', () => {
    const deals = rollDeals(NEW_FACTORY, makeRng(4));
    expect(deals.length).toBe(3);
    for (const d of deals) {
      const list = listPrice(NEW_FACTORY, d.kind, d.id)!;
      const sale = priceOf(NEW_FACTORY, d.kind, d.id, deals)!;
      expect(sale).toBeLessThan(list);
      expect(purchase(NEW_FACTORY, d.kind, d.id, sale, deals)?.cost).toBe(sale);
      expect(purchase(NEW_FACTORY, d.kind, d.id, sale - 10, deals)).toBeNull();
    }
  });
});
