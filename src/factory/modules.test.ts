import { describe, expect, it } from 'vitest';
import { CATEGORIES, COMBOS, MAX_SLOTS, MODULE, MODULES, PLANT_ROW, START_SLOTS, TRAITS, combosOf, copyPrice, fitsStation, slotCost, traitFor, withTrait } from './modules.ts';
import { moduleEffects } from './floor.ts';
import { EVENT, STATION, routeFor } from './content.ts';
import { bestPlace, carryOver, fitBlock, fitPart, idleParts, listPrice, moduleUnlocks, nextTrait, placesFor, purchase, swapPart, weekValue, type Owned } from './progress.ts';
import { defectRate, detectChance, lineFor, placedOf, powerOf, socketsAt, type OwnedPart, type Plant } from './sim.ts';
import { parseDetail } from '../telemetry/detail.ts';

const base: Plant = { product: 'classic', levels: {}, installed: [], materials: ['wood'], crew: {}, robots: {} };
/** A plant with these parts fitted, as [id, where] (trait standard; a plant part goes in the plant row), and room for all. */
const withParts = (list: [string, string?][], plant: Plant = base): Plant => ({
  ...plant,
  slots: MAX_SLOTS,
  parts: list.map(([id, at], i): OwnedPart => ({ uid: `${id}#${i + 1}`, id, trait: 'standard', at: at ?? (MODULE[id].scope === 'plant' ? PLANT_ROW : undefined) })),
});
type L = ReturnType<typeof lineFor>;
const processDefects = (l: L, id: string) => STATION[id].baseDefect * (l.defectMult[id] ?? 1);

describe('parts: the catalogue', () => {
  it('F-039: has 150+ parts, 10+ in every category, each with a gain and a cost on its card', () => {
    expect(MODULES.length).toBeGreaterThanOrEqual(150);
    for (const c of CATEGORIES) expect(MODULES.filter((x) => x.cat === c.id).length, c.id).toBeGreaterThanOrEqual(10);
    const noGain = MODULES.filter((x) => !moduleEffects(x).some((e) => e.good)).map((x) => x.id);
    const noCost = MODULES.filter((x) => !moduleEffects(x).some((e) => !e.good)).map((x) => x.id);
    expect(noGain).toEqual([]);
    expect(noCost).toEqual([]);
  });

  it('ids are unique, fit the MES columns and name stations and events that exist', () => {
    expect(new Set(MODULES.map((x) => x.id)).size).toBe(MODULES.length);
    const items = [
      ...MODULES.map((x) => ({ kind: 'module', id: x.id, qty: 2 })),
      ...MODULES.slice(0, 25).map((x) => ({ kind: 'fitted', id: x.id, qty: 1 })),
      { kind: 'slots', id: 'line', qty: 25 },
    ];
    expect(parseDetail({ type: 'PLANT_REPORTED', runId: 'r1', lotNo: 0, product: 'classic', items, at: 1 })).not.toBeNull();
    for (const x of MODULES) {
      expect(x.id.length, x.id).toBeLessThanOrEqual(24);
      for (const s of x.fits?.stations ?? []) expect(STATION[s], `${x.id}: ${s}`).toBeTruthy();
      for (const c of x.cut ?? []) for (const s of c.stations ?? []) expect(STATION[s], `${x.id}: ${s}`).toBeTruthy();
      for (const e of x.shield ?? []) expect(EVENT[e], `${x.id}: ${e}`).toBeTruthy();
      // A station part fits some station of the catalogue; a plant part has no station effects (there is no station).
      if (x.scope === 'station') expect(Object.values(STATION).some((st) => fitsStation(x, st)), x.id).toBe(true);
      else expect(x.defects ?? x.catch ?? x.catchClasses ?? x.falseFails ?? x.wear ?? x.partsCost, x.id).toBeUndefined();
    }
  });

  it('the classic line has choices from the first run: a part for most of its steps', () => {
    const open = moduleUnlocks({ plant: base, products: ['classic'], runs: 0 }).open;
    const route = routeFor('classic', []);
    const covered = route.filter((st) => open.some((x) => fitsStation(x, st)));
    expect(covered.length / route.length).toBeGreaterThan(0.75);
  });

  it('unlocks a few at a time: a new factory sees under a third, a seasoned one all', () => {
    const first = moduleUnlocks(carryOver({ plant: base, products: ['classic'] }));
    expect(first.open.length).toBeGreaterThan(10);
    expect(first.open.length).toBeLessThan(MODULES.length / 3);
    expect(first.next?.count).toBeGreaterThan(0);
    const late = moduleUnlocks({ plant: base, products: ['classic', 'smart', 'tracker', 'milspec', 'autonomous'], runs: 50 });
    expect(late.open.length).toBe(MODULES.length);
    expect(late.next).toBeNull();
  });
});

describe('parts: capacity, sockets and copies', () => {
  it('capacity starts at 3, costs more each time, and stops at 25', () => {
    let o: Owned = { plant: base, products: ['classic'] };
    expect(listPrice(o, 'slot', 'line')).toBe(slotCost(START_SLOTS));
    let last = 0;
    for (let i = START_SLOTS; i < MAX_SLOTS; i++) {
      const r = purchase(o, 'slot', 'line', 1e12)!;
      expect(r.cost).toBeGreaterThan(last);
      last = r.cost;
      o = r.owned;
    }
    expect(o.plant.slots).toBe(MAX_SLOTS);
    expect(listPrice(o, 'slot', 'line')).toBeNull();
  });

  it('sockets: a machine one per Mk, a test two, other stations one, the plant row eight', () => {
    expect(socketsAt(base, 'CNC')).toBe(1);
    expect(socketsAt({ ...base, mk: { CNC: 3 } }, 'CNC')).toBe(3);
    expect(socketsAt(base, 'TEST')).toBe(2);
    expect(socketsAt(base, PLANT_ROW)).toBe(8);
  });

  it('a part goes only where it fits, into a free socket, within capacity; plant parts only in the plant row', () => {
    const own = (id: string): OwnedPart => ({ uid: `${id}#1`, id, trait: 'standard' });
    const p: Plant = { ...base, slots: 3, parts: ['carbide_bits', 'vacuum_table', 'secs_gem_host', 'excel_host', 'kanban_cards'].map(own) };
    expect(fitBlock(p, 'carbide_bits#1', 'SAND')).toMatch(/Does not fit/);
    expect(fitBlock(p, 'carbide_bits#1', PLANT_ROW)).toMatch(/station/);
    expect(fitBlock(p, 'secs_gem_host#1', 'CNC')).toMatch(/plant row/);
    const a = fitPart(p, 'carbide_bits#1', 'CNC')!;
    expect(fitBlock(a, 'vacuum_table#1', 'CNC')).toMatch(/socket/);
    const b = fitPart(a, 'secs_gem_host#1', PLANT_ROW)!;
    expect(fitBlock(b, 'excel_host#1', PLANT_ROW)).toMatch(/Only one of its kind/);
    const c = swapPart(b, 'secs_gem_host#1', 'excel_host#1')!;
    expect(c.parts!.find((x) => x.uid === 'excel_host#1')!.at).toBe(PLANT_ROW);
    expect(c.parts!.find((x) => x.uid === 'secs_gem_host#1')!.at).toBeUndefined();
    expect(fitPart(c, 'secs_gem_host#1', null)).toBeNull(); // already on the shelf
    const three = fitPart(c, 'vacuum_table#1', 'CARVE')!;
    expect(fitBlock(three, 'kanban_cards#1', PLANT_ROW)).toMatch(/carries 3/);
    expect(fitPart(three, 'carbide_bits#1', null)!.parts!.find((x) => x.uid === 'carbide_bits#1')!.at).toBeUndefined();
  });

  it('every copy comes with the trait the shop showed; copies of one part can differ', () => {
    const o: Owned = { plant: base, products: ['classic'], runs: 0 };
    const t1 = nextTrait(o, 'carbide_bits');
    const r1 = purchase(o, 'module', 'carbide_bits', 1e9, [], 'CNC')!;
    expect(r1.owned.plant.parts![0]).toMatchObject({ uid: 'carbide_bits#1', trait: t1, at: 'CNC' });
    expect(r1.cost).toBe(copyPrice(MODULE.carbide_bits, t1));
    const seen = new Set(MODULES.flatMap((x) => [0, 1, 2, 3].map((n) => traitFor(x.id, n, 0))));
    expect(seen.size).toBe(TRAITS.length);
    expect(traitFor('carbide_bits', 2, 5)).toBe(traitFor('carbide_bits', 2, 5));
  });

  it('a trait moves the numbers both ways', () => {
    const x = MODULE.carbide_bits;
    expect(withTrait(x, 'bargain').defects!).toBeGreaterThan(x.defects!);
    expect(copyPrice(x, 'bargain')).toBeLessThan(copyPrice(x, 'standard'));
    expect(withTrait(x, 'calibrated').defects!).toBeLessThan(x.defects!);
    expect(withTrait(x, 'calibrated').upkeep).toBeGreaterThan(0);
    expect(withTrait(x, 'refurbished').wear).toBeGreaterThan(1);
    // Supplying power is a gain: a stronger copy supplies more; an Energy Star copy draws one less.
    expect(withTrait(MODULE.diesel_genset, 'prototype').power!).toBeLessThan(MODULE.diesel_genset.power!);
    expect(withTrait(MODULE.euv_scanner, 'energy').power!).toBe(MODULE.euv_scanner.power! - 1);
  });
});

describe('parts: on the stations', () => {
  it('F-040: a station part changes the station it sits on and no other', () => {
    const plain = lineFor(base, []);
    const onCnc = lineFor(withParts([['carbide_bits', 'CNC']]), []);
    expect(processDefects(onCnc, 'CNC')).toBeCloseTo(processDefects(plain, 'CNC') * 0.7, 9);
    for (const st of plain.route) if (st.id !== 'CNC') expect(processDefects(onCnc, st.id), st.id).toBeCloseTo(processDefects(plain, st.id), 9);
    // Its cost lands on the same station: the bits' parts bill.
    expect(onCnc.materialCost).toBeGreaterThan(plain.materialCost);
    // Moved to the carving station, it helps there instead.
    const onCarve = lineFor(withParts([['carbide_bits', 'CARVE']]), []);
    expect(processDefects(onCarve, 'CNC')).toBeCloseTo(processDefects(plain, 'CNC'), 9);
    expect(processDefects(onCarve, 'CARVE')).toBeLessThan(processDefects(plain, 'CARVE'));
  });

  it('F-040: a metrology part teaches a test a class it did not catch; a test part trades catches for false fails', () => {
    const plain = lineFor(base, []);
    expect(detectChance(plain, 'TEST', 'COAT')).toBe(0);
    const ell = lineFor(withParts([['ellipsometer', 'TEST']]), []);
    expect(detectChance(ell, 'TEST', 'COAT')).toBeGreaterThan(0.1);
    expect(detectChance(ell, 'TEST', 'FINISH')).toBeGreaterThan(detectChance(plain, 'TEST', 'FINISH'));
    const tight = lineFor(withParts([['guard_band', 'TEST']]), []);
    expect(detectChance(tight, 'TEST', 'DIM')).toBeGreaterThan(detectChance(plain, 'TEST', 'DIM'));
    expect(tight.defectMult.TEST).toBeGreaterThan(plain.defectMult.TEST);
    const loose = lineFor(withParts([['loose_limits', 'TEST']]), []);
    expect(detectChance(loose, 'TEST', 'DIM')).toBeLessThan(detectChance(plain, 'TEST', 'DIM'));
    expect(loose.defectMult.TEST).toBeLessThan(plain.defectMult.TEST);
  });

  it('F-040: a part that slows wear makes its station climb slower, one that speeds it faster', () => {
    const l = lineFor(withParts([['diamond_bits', 'CNC'], ['hvlp_gun', 'FINISH']]), []);
    const plain = lineFor(base, []);
    const climb = (x: L, id: string) => defectRate(x, id, 20) / defectRate(x, id, 1);
    expect(climb(l, 'CNC')).toBeLessThan(climb(plain, 'CNC'));
    expect(climb(l, 'FINISH')).toBeGreaterThan(climb(plain, 'FINISH'));
    expect(climb(l, 'SAND')).toBeCloseTo(climb(plain, 'SAND'), 9);
  });

  it('a part on a station off the line does nothing but cost, and says why', () => {
    const p = withParts([['carbide_bits', 'MACH']]);
    const idle = idleParts(p);
    expect(idle).toHaveLength(1);
    expect(idle[0].why).toMatch(/not on this week/);
    expect(processDefects(lineFor(p, []), 'CNC')).toBeCloseTo(processDefects(lineFor(base, []), 'CNC'), 9);
  });
});

describe('parts: the plant row', () => {
  it('the ERP needs an MES, the MES a SECS/GEM host: without the layer under it a part is idle', () => {
    const erpOnly = withParts([['sapling_erp']]);
    expect(placedOf(erpOnly)[0].active).toBe(false);
    expect(idleParts(erpOnly)[0].why).toMatch(/needs an MES/);
    expect(placedOf(withParts([['sapling_erp'], ['homegrown_mes']])).every((f) => !f.active)).toBe(true);
    const stack = withParts([['sapling_erp'], ['homegrown_mes'], ['secs_gem_host']]);
    expect(placedOf(stack).every((f) => f.active)).toBe(true);
    expect(lineFor(erpOnly, []).payroll.modules).toBeGreaterThan(0);
    expect(lineFor(erpOnly, []).margin).toBe(lineFor(base, []).margin);
    expect(lineFor(stack, []).margin).toBeGreaterThan(lineFor(base, []).margin);
  });

  it('power: generators supply it, big tools draw it, and over the supply the line browns out', () => {
    expect(powerOf(base)).toEqual({ supply: 6, draw: 0, over: 0 });
    const hungry = withParts([['laser_marker', 'PAINT'], ['wide_belt', 'SAND'], ['hepa_room'], ['chiller_loop'], ['compressed_air']]);
    expect(powerOf(hungry).over).toBe(4);
    const fed = withParts([['laser_marker', 'PAINT'], ['wide_belt', 'SAND'], ['hepa_room'], ['chiller_loop'], ['compressed_air'], ['diesel_genset']]);
    expect(powerOf(fed).over).toBe(0);
    expect(lineFor(hungry, []).modules.power.over).toBe(4);
  });
});

describe('parts: combos', () => {
  it('full stack: a host, an MES and an ERP together', () => {
    const stack = withParts([['secs_gem_host'], ['homegrown_mes'], ['sapling_erp']]);
    expect(lineFor(stack, []).modules.combos.map((c) => c.id)).toContain('full_stack');
    expect(lineFor(withParts([['secs_gem_host'], ['homegrown_mes']]), []).modules.combos).toEqual([]);
  });

  it("closed loop: metrology on the test right after a tooled step cuts that step's defects further", () => {
    const alone = lineFor(withParts([['torque_drivers', 'ASSY']]), []);
    const loop = lineFor(withParts([['torque_drivers', 'ASSY'], ['calipers', 'TEST']]), []);
    expect(loop.modules.combos.map((c) => c.id)).toContain('closed_loop');
    expect(processDefects(loop, 'ASSY')).toBeCloseTo(processDefects(alone, 'ASSY') * 0.85, 9);
  });

  it('matched set: two parts of one category on one machine', () => {
    const two = withParts([['carbide_bits', 'CNC'], ['vacuum_table', 'CNC']], { ...base, mk: { CNC: 2 } });
    const l = lineFor(two, []);
    expect(l.modules.combos.map((c) => c.id)).toContain('matched_set');
    expect(processDefects(l, 'CNC')).toBeCloseTo(processDefects(lineFor({ ...base, mk: { CNC: 2 } }, []), 'CNC') * 0.7 * 0.75 * 0.9, 9);
  });

  it('every combo is described, and none fires on an empty plant', () => {
    for (const c of COMBOS) expect(c.text.length, c.id).toBeGreaterThan(20);
    expect(combosOf([], routeFor('classic', []))).toEqual([]);
  });
});

describe('parts: the headless lines', () => {
  it('F-038: a line fits a part only where its week comes out better, and some part does that on a new line', () => {
    const o: Owned = { plant: { ...base, slots: 3 }, products: ['classic'], runs: 0 };
    expect(placesFor(o.plant, 'sapling_erp')).toEqual([PLANT_ROW]);
    expect(bestPlace(o, 'sapling_erp')).toBeNull();
    const good = moduleUnlocks(o).open.find((x) => bestPlace(o, x.id) !== null);
    expect(good).toBeTruthy();
    const after = purchase(o, 'module', good!.id, 1e9, [], bestPlace(o, good!.id)!)!.owned.plant;
    expect(weekValue(after)).toBeGreaterThan(weekValue(o.plant));
  });
});
