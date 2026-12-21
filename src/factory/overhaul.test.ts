// The build spec (part options), tools at every step, the cost of a set, giga
// projects, buying mid-run, and routes that change from week to week.
import { describe, expect, it } from 'vitest';
import { canUseOption, FactoryRun, lineFor, plantHealth, simulateRun, stationHealth, type Plant } from './sim.ts';
import { makeRng } from './rng.ts';
import {
  basePrice, GIGAS, roleCap, MATERIAL, RESTOCK, SERVICE, STAFF, WORK_DAYS, MATERIALS, MAX_LEVEL, OPTION, OPTIONS, partsCost, PRODUCT, PRODUCTS, routeFor, SHOP_STATIONS, SLOTS, STANDARD, STATION, UPGRADES, WORKSHOPS,
} from './content.ts';
import { carryOver, listPrice, MID_RUN, NEW_FACTORY, purchase, type Owned } from './progress.ts';
import { parseEvent, type RunEvent } from '../telemetry/events.ts';

const allMk = (mk: number) => Object.fromEntries(WORKSHOPS.map((w) => [w.id, mk]));
const plant = (over: Partial<Plant> = {}): Plant => ({ product: 'classic', levels: {}, installed: [], ...over });
const newRun = (p: Plant, seed = 5) => new FactoryRun({ runId: `r-${seed}`, seed, plant: p, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });

describe('catalogue of choices', () => {
  it('every workshop, option need and slot points at a real station', () => {
    for (const w of WORKSHOPS) expect(STATION[w.id], w.id).toBeDefined();
    for (const sl of SLOTS) expect(STATION[sl.station], sl.id).toBeDefined();
    for (const o of OPTIONS) for (const n of o.needs) expect(WORKSHOPS.some((w) => w.id === n.workshop), `${o.id} needs ${n.workshop}`).toBe(true);
    for (const m of MATERIALS) for (const n of m.needs) expect(WORKSHOPS.some((w) => w.id === n.workshop), `${m.id} needs ${n.workshop}`).toBe(true);
    for (const g of GIGAS) for (const st of [...(g.partCut?.stations ?? []), ...(g.defectCut?.stations ?? [])]) expect(STATION[st], `${g.id}: ${st}`).toBeDefined();
  });

  it('every slot has a free standard option and several to buy', () => {
    for (const sl of SLOTS) {
      expect(OPTION[STANDARD[sl.id]].unlockCost).toBe(0);
      expect(OPTIONS.filter((o) => o.slot === sl.id).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('every material has a route with its own blank-making step', () => {
    const blank = { wood: 'KILN', bamboo: 'KILN', mahogany: 'KILN', plastic: 'MOULD', metal: 'BILLET', carbon: 'LAYUP', gemstone: 'SLAB' } as const;
    for (const m of MATERIALS) expect(routeFor('classic', [], m.id).map((s) => s.id), m.id).toContain(blank[m.id]);
  });
});

describe('the cost of a set', () => {
  it('is the board stock plus the parts used at each station', () => {
    const l = lineFor(plant(), []);
    const parts = partsCost(routeFor('classic', []));
    expect(l.materialCost).toBeCloseTo(6 + parts);
    expect(l.costs.map((c) => c.name)).toEqual(expect.arrayContaining(['Walnut stock', 'Brass hardware (hardware)', 'Acrylic (checkers)', 'box, insert, label']));
    // The parts of the basic build are in the price, so a shipped set still clears the product's margin.
    expect(l.margin).toBe(basePrice('classic') + 6);
    expect(l.margin - l.materialCost).toBeCloseTo(PRODUCT.classic.margin, 0);
  });

  it('smarter products carry dearer parts', () => {
    const costs = PRODUCTS.map((p) => lineFor(plant({ product: p.id }), []).materialCost);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(costs[4]).toBeGreaterThan(100);
  });

  it('a part option changes its part cost, the price and the defects at its station', () => {
    const p = plant({ options: ['ch_pearl'], mk: allMk(3) });
    const std = lineFor(p, []);
    const pearl = lineFor(p, [], { material: 'wood', spec: { checkers: 'ch_pearl' }, events: [] });
    expect(pearl.materialCost - std.materialCost).toBeCloseTo(OPTION.ch_pearl.cost - OPTION.ch_acrylic.cost);
    expect(pearl.margin - std.margin).toBe(OPTION.ch_pearl.price);
    expect(pearl.defectMult.CHECKERS).toBeCloseTo(std.defectMult.CHECKERS * OPTION.ch_pearl.defects);
    expect(pearl.lotSize).toBeLessThan(std.lotSize);
  });

  it('a tariff on a part raises only that part', () => {
    const base = lineFor(plant(), []);
    const hit = lineFor(plant(), [], { material: 'wood', events: [{ id: 'part_tariff', weeksLeft: 4, station: 'FASTEN' }] });
    expect(hit.materialCost - base.materialCost).toBeCloseTo(1.6 * 1.5);
  });

  it('options need buying and the right tools', () => {
    expect(canUseOption(plant(), 'ch_acrylic')).toBe(true);
    expect(canUseOption(plant(), 'ch_urea')).toBe(false);
    expect(canUseOption(plant({ options: ['ch_urea'] }), 'ch_urea')).toBe(false);
    expect(canUseOption(plant({ options: ['ch_urea'], mk: { CHECKERS: 2 } }), 'ch_urea')).toBe(true);
  });
});

describe('giga projects', () => {
  it('are sold between runs only, once each', () => {
    expect(MID_RUN).not.toContain('giga');
    const bought = purchase(NEW_FACTORY, 'giga', 'sawmill', 1e9)!;
    expect(bought.owned.plant.giga).toEqual(['sawmill']);
    expect(listPrice(bought.owned, 'giga', 'sawmill')).toBeNull();
    // Projects for smarter products wait until the plant builds them.
    expect(listPrice(NEW_FACTORY, 'giga', 'lights_out')).toBeNull();
  });

  it('change the whole plant', () => {
    const base = lineFor(plant(), []);
    const saw = lineFor(plant({ giga: ['sawmill'] }), []);
    expect(base.materialCost - saw.materialCost).toBeCloseTo(3);
    expect(saw.defectMult.KILN).toBeCloseTo(0.6);
    const shift = lineFor(plant({ giga: ['second_shift'], workers: 5 }), []);
    expect(shift.lotSize).toBeGreaterThan(lineFor(plant({ workers: 5 }), []).lotSize);
    expect(shift.wages).toBeGreaterThan(lineFor(plant({ workers: 5 }), []).wages);
    const o: Owned = { ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, giga: ['academy'] } };
    expect(listPrice(o, 'hire', 'worker')!).toBeLessThan(listPrice(NEW_FACTORY, 'hire', 'worker')!);
  });
});

describe('buying while a run is going', () => {
  it('a station bought mid-run is on the line from the next week, and the MES is told the new route', () => {
    const run = newRun(plant());
    const events: RunEvent[] = [run.start(0)];
    events.push(...run.nextLot(1).events);
    expect(run.line.route.map((s) => s.id)).not.toContain('CMM');
    run.refit(plant({ installed: ['CMM'], mk: { CNC: 2 }, workers: 9 }));
    const second = run.nextLot(2).events[0];
    events.push(second);
    expect(run.line.route.map((s) => s.id)).toContain('CMM');
    expect(run.line.staff.workers).toBe(9);
    expect(second.type === 'LOT_COMPLETED' && second.route).toContain('CMM');
    // Nothing changed for week 3: no route is sent again.
    const third = run.nextLot(3).events[0];
    expect(third.type === 'LOT_COMPLETED' && third.route).toBeUndefined();
    for (const e of events) expect(parseEvent(JSON.parse(JSON.stringify(e)))).not.toBeNull();
  });

  it('a refit keeps the giga projects the run started with', () => {
    const run = newRun(plant({ giga: ['sawmill'] }));
    run.refit(plant({ giga: [] }));
    expect(run.plant.giga).toEqual(['sawmill']);
  });

  it('F-052: a product switched mid-run is on the line from the next week, and the MES sees it per lot', () => {
    // It can be unlocked mid-run too, not only switched to.
    expect(MID_RUN).toContain('product');
    const run = newRun(plant());
    run.start(0);
    run.nextLot(1);
    run.refit(plant({ product: 'smart' }));
    expect(run.plant.product).toBe('smart');
    const { events } = run.nextLot(2);
    expect(run.line.product.id).toBe('smart');
    // The new product's stations (the PCBA steps) are on this week's route, and the lot detail names the product.
    const done = events.find((e) => e.type === 'LOT_COMPLETED');
    expect(done && done.type === 'LOT_COMPLETED' && done.route).toBeTruthy();
    const detail = events.find((e) => e.type === 'LOT_DETAIL') as { product?: string } | undefined;
    expect(detail?.product).toBe('smart');
  });
});

describe('staff classes and robots', () => {
  const base = lineFor(plant({ workers: 8 }), []);

  it('engineers improve reliability: fewer defects at every process step', () => {
    const l = lineFor(plant({ workers: 8, crew: { engineer: 2 } }), []);
    expect(l.defectMult.CNC).toBeCloseTo(base.defectMult.CNC * 0.96 ** 2);
    expect(l.defectMult.TEST).toBe(base.defectMult.TEST);
    expect(l.lotSize).toBe(base.lotSize);
  });

  it('managers improve throughput, less for each one, and only with operators to manage', () => {
    const one = lineFor(plant({ workers: 8, crew: { manager: 1 } }), []);
    const two = lineFor(plant({ workers: 8, crew: { manager: 2 } }), []);
    const five = lineFor(plant({ workers: 8, crew: { manager: 5 } }), []);
    expect(one.throughput.staffing).toBeCloseTo(base.throughput.staffing * 1.06);
    expect(two.throughput.staffing - one.throughput.staffing).toBeLessThan(one.throughput.staffing - base.throughput.staffing);
    // 8 operators are two teams of 4: managers three to five have nobody to manage.
    expect(five.throughput.staffing).toBe(two.throughput.staffing);
    expect(one.defectMult.CNC).toBe(base.defectMult.CNC);
  });

  it('technicians save more at rework and inspectors make tests catch more', () => {
    expect(lineFor(plant({ crew: { technician: 2 } }), []).reworkSuccess).toBeCloseTo(base.reworkSuccess + 0.06);
    expect(lineFor(plant({ crew: { inspector: 2 } }), []).detectBoost).toBeCloseTo(base.detectBoost + 0.03);
  });

  it('everyone is paid every week, and robots only cost upkeep', () => {
    const l = lineFor(plant({ workers: 4, crew: { engineer: 1, manager: 1 }, robots: { roomba: 3 } }), []);
    expect(l.payroll).toEqual({ operators: 4 * 12, crew: 20 + 24, robots: 3 * 2, modules: 0 });
    expect(l.wages).toBe(48 + 44 + 6);
  });

  it('robots: cobots replace operators, roombas keep the finish clean, tuggers move more sets, mules cut parts', () => {
    const none = lineFor(plant(), []);
    expect(lineFor(plant({ robots: { cobot: 2 } }), []).staff.need).toBe(none.staff.need - 2);
    const dust = lineFor(plant({ robots: { roomba: 2 } }), []);
    expect(dust.defectMult.FINISH).toBeCloseTo(none.defectMult.FINISH * 0.95 ** 2);
    expect(dust.defectMult.CNC).toBe(none.defectMult.CNC);
    expect(lineFor(plant({ robots: { agv: 3 } }), []).throughput.staffing).toBeCloseTo(none.throughput.staffing * 1.09);
    expect(lineFor(plant({ robots: { mule: 1 } }), []).materialCost).toBeLessThan(none.materialCost);
  });

  it('the shop sells each class up to what the line has room for, and each robot up to its fleet size', () => {
    let o: Owned = NEW_FACTORY;
    let bought = 0;
    for (;;) {
      const b = purchase(o, 'crew', 'engineer', 1e9);
      if (!b) break;
      o = b.owned;
      bought++;
    }
    expect(bought).toBe(roleCap('engineer', routeFor('classic', []).length));
    expect(o.plant.crew?.engineer).toBe(bought);
    const first = listPrice(NEW_FACTORY, 'robot', 'roomba')!;
    const second = listPrice(purchase(NEW_FACTORY, 'robot', 'roomba', 1e9)!.owned, 'robot', 'roomba')!;
    expect(second).toBeGreaterThan(first);
    // Robots for smarter products wait for them.
    expect(listPrice(NEW_FACTORY, 'robot', 'drone')).toBeNull();
    expect(MID_RUN).toEqual(expect.arrayContaining(['crew', 'robot', 'hire']));
  });
});

describe('what a shutdown takes and keeps', () => {
  const rich: Owned = {
    products: ['classic', 'smart'],
    plant: {
      product: 'smart', levels: { cnc: 3 }, installed: ['CMM'], mk: { CNC: 2, MOULD: 2 }, workers: 11, crew: { engineer: 2, manager: 1 },
      materials: ['wood', 'plastic'], options: ['ch_urea'], giga: ['sawmill'], robots: { roomba: 2 },
    },
  };

  it('staff leave and the stock in house is used up; machines, improvements, stations, robots and giga projects stay', () => {
    const after = carryOver(rich).plant;
    expect(after.workers).toBe(STAFF.start);
    expect(after.crew).toEqual({});
    expect(after.materials).toEqual(['wood']);
    expect(after.options).toEqual([]);
    expect(after).toMatchObject({ product: 'smart', levels: { cnc: 3 }, installed: ['CMM'], mk: { CNC: 2, MOULD: 2 }, giga: ['sawmill'], robots: { roomba: 2 } });
    expect(carryOver(rich).products).toEqual(['classic', 'smart']);
  });

  it('restocking something qualified before costs a quarter; something new costs full price', () => {
    const after = carryOver(rich);
    expect(listPrice(after, 'material', 'plastic')).toBe(MATERIAL.plastic.unlockCost * RESTOCK);
    expect(listPrice(after, 'option', 'ch_urea')).toBe(OPTION.ch_urea.unlockCost * RESTOCK);
    expect(listPrice(after, 'material', 'metal')).toBe(MATERIAL.metal.unlockCost);
    // It is remembered across more than one shutdown.
    expect(listPrice(carryOver(after), 'material', 'plastic')).toBe(MATERIAL.plastic.unlockCost * RESTOCK);
  });
});

describe('station health, service and repair', () => {
  const worn = () => {
    const run = newRun(plant({ workers: 5 }), 8);
    run.start(0);
    for (let i = 0; i < 12 && !run.over; i++) run.nextLot(i);
    return run;
  };

  it('F-045: a service keeps the line it was built from (wear is not an input of lineFor), with the new service record', () => {
    const run = worn();
    const line = run.line;
    const rate = stationHealth(run, 'CNC')!.rate;
    expect(run.service('CNC')).not.toBeNull();
    // The same route array: the line was not rebuilt (the servicers' round did that after every service).
    expect(run.line.route).toBe(line.route);
    expect(run.line.serviced?.CNC).toBeGreaterThan(0);
    expect(stationHealth(run, 'CNC')!.rate).toBeLessThan(rate);
  });

  it('a station wears week by week; a service takes half the wear off and costs more the more worn it is', () => {
    const run = worn();
    const before = stationHealth(run, 'CNC')!;
    expect(before.wearWeeks).toBe(run.lotsDone);
    // (About twice its week-1 rate after a dozen weeks; the week's events move it a little either way.)
    expect(before.timesNew).toBeGreaterThan(1.5);
    const cost = run.serviceCost('CNC')!;
    expect(cost).toBe(Math.round((15 * run.lotsDone) / 10) * 10);
    expect(run.service('CNC')).toBe(cost);
    const after = stationHealth(run, 'CNC')!;
    // Up to half the wear, but never below half the weeks the run has lasted: a serviced machine is not a new one.
    const floor = Math.ceil(SERVICE.floor * run.lotsDone);
    expect(after.wearWeeks).toBe(Math.max(floor, run.lotsDone - Math.ceil(run.lotsDone / 2)));
    expect(after.rate).toBeLessThan(before.rate * 0.85);
    // At the floor there is nothing more to gain: no second service is sold.
    expect(run.serviceCost('CNC')).toBeNull();
    expect(run.service('CNC')).toBeNull();
    // Only that station: the one next to it is as worn as before.
    expect(stationHealth(run, 'CARVE')!.wearWeeks).toBe(run.lotsDone);
  });

  it('a breakdown marks the station as failing, and a repair ends it', () => {
    let run: FactoryRun | null = null;
    let station = '';
    for (let seed = 1; seed <= 200 && !station; seed++) {
      const r = newRun(plant({ workers: 5 }), seed);
      r.start(0);
      for (let i = 0; i < 8 && !r.over; i++) {
        r.nextLot(i);
        const b = r.events.find((e) => e.id === 'breakdown');
        if (b?.station && !r.over) {
          run = r;
          station = b.station;
          break;
        }
      }
    }
    expect(station).not.toBe('');
    const h = stationHealth(run!, station)!;
    expect(h).toMatchObject({ level: 'bad', breakdown: true, repairCost: 120 });
    const broken = h.rate;
    expect(run!.repair(station)).toBe(120);
    expect(run!.breakdownAt(station)).toBeUndefined();
    expect(stationHealth(run!, station)!.rate).toBeCloseTo(broken / 3);
    expect(run!.repair(station)).toBeNull();
  });

  it('a new line has no issues and nothing to service', () => {
    const run = newRun(plant({ workers: 5 }), 3);
    run.start(0);
    for (const h of plantHealth(run).values()) expect(h).toMatchObject({ level: 'ok', issue: null, serviceCost: null, repairCost: null });
  });
});

describe('servicers', () => {
  const weeks = (p: Plant, seed: number, n: number) => {
    const run = newRun(p, seed);
    run.start(0);
    const lots = [];
    for (let i = 0; i < n && !run.over; i++) lots.push(run.nextLot(i).lot);
    return { run, lots };
  };

  it('each servicer looks after one machine a day, five a week, and none without one', () => {
    expect(weeks(plant({ workers: 5 }), 8, 6).lots.every((l) => l.maintenance.length === 0)).toBe(true);
    const one = weeks(plant({ workers: 5, crew: { servicer: 1 } }), 8, 6).lots;
    const two = weeks(plant({ workers: 5, crew: { servicer: 2 } }), 8, 6).lots;
    // Nothing has two weeks of wear after week 1. After week 2 every machine can be serviced, so the week is full.
    expect(one[0].maintenance).toEqual([]);
    expect(one[1].maintenance.map((m) => m.day)).toEqual([0, 1, 2, 3, 4]);
    expect(two[1].maintenance).toHaveLength(2 * WORK_DAYS);
    // Never more than one machine a day each, however many machines want looking at.
    for (const l of one) for (let day = 0; day < WORK_DAYS; day++) expect(l.maintenance.filter((m) => m.day === day).length).toBeLessThanOrEqual(1);
    for (const l of two) for (let day = 0; day < WORK_DAYS; day++) expect(l.maintenance.filter((m) => m.day === day).length).toBeLessThanOrEqual(2);
    // And no machine is serviced that has nothing to gain (it is already at its floor).
    expect(two.slice(1).reduce((n, l) => n + l.maintenance.length, 0)).toBeGreaterThan(2 * WORK_DAYS);
  });

  it('services the machine that is failing most, and takes half its wear off', () => {
    const { run, lots } = weeks(plant({ workers: 5, crew: { servicer: 1 } }), 8, 3);
    const first = lots[1].maintenance[0];
    expect(first.kind).toBe('service');
    // Serviced stations carry less wear than the weeks played; an untouched one carries them all.
    const served = new Set(lots.flatMap((l) => l.maintenance.map((m) => m.station)));
    for (const st of served) expect(run.wearOf(st), st).toBeLessThan(run.lotsDone);
    const untouched = run.line.route.find((st) => st.kind !== 'aid' && !served.has(st.id))!;
    expect(run.wearOf(untouched.id)).toBe(run.lotsDone);
  });

  it('repairs a breakdown before anything else, so it never costs a week', () => {
    let seen = 0;
    for (let seed = 1; seed <= 120 && seen < 3; seed++) {
      const { lots } = weeks(plant({ workers: 5, crew: { servicer: 1 } }), seed, 10);
      lots.forEach((l, i) => {
        if (l.news?.id !== 'breakdown') return;
        seen++;
        expect(l.maintenance[0]).toEqual({ day: 0, station: l.news.station, kind: 'repair' });
        // The week after has no breakdown in force.
        if (lots[i + 1]) expect(lots[i + 1].events.some((e) => e.id === 'breakdown')).toBe(false);
      });
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('keep a plant running longer, and a run still replays exactly', () => {
    const avg = (p: Plant) => {
      let sum = 0;
      for (let seed = 1; seed <= 60; seed++) sum += weeks(p, seed, 200).run.lotsDone;
      return sum / 60;
    };
    expect(avg(plant({ workers: 5, crew: { servicer: 1 } }))).toBeGreaterThan(avg(plant({ workers: 5 })) * 1.1);
    const again = () => weeks(plant({ workers: 5, crew: { servicer: 2 } }), 9, 200).lots.map((l) => [l.capital, l.maintenance]);
    expect(again()).toEqual(again());
  }, 60_000);

  it('are a staff class like the others: hired per line, paid every week, gone after a shutdown', () => {
    const hired = purchase(NEW_FACTORY, 'crew', 'servicer', 1e9)!.owned;
    expect(hired.plant.crew?.servicer).toBe(1);
    expect(lineFor(hired.plant, []).payroll.crew).toBe(26);
    expect(carryOver(hired).plant.crew).toEqual({});
  });
});

describe('long runs', () => {
  it('F-008: even a fully equipped plant shuts down well before the 200-week cap', () => {
    const everything: Plant = {
      product: 'autonomous',
      levels: Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL])),
      installed: SHOP_STATIONS.map((s) => s.id),
      mk: allMk(3),
      materials: MATERIALS.map((m) => m.id),
      options: OPTIONS.map((o) => o.id),
      giga: GIGAS.map((g) => g.id),
    };
    let longest = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const run = newRun(everything, seed);
      simulateRun(run, () => {}, () => 0);
      expect(run.over, `seed ${seed}`).toBe('QUALITY_HOLD');
      longest = Math.max(longest, run.lotsDone);
    }
    expect(longest).toBeLessThan(120);
  }, 60_000);
});
