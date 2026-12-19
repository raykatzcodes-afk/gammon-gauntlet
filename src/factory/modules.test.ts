import { describe, expect, it } from 'vitest';
import { CATEGORIES, MAX_SLOTS, MODULE, MODULES, START_SLOTS, slotCost } from './modules.ts';
import { moduleEffects } from './floor.ts';
import { EVENT, STATION } from './content.ts';
import { carryOver, fitBlock, fitModule, idleModules, listPrice, moduleUnlocks, purchase, swapModule, worthFitting, type Owned } from './progress.ts';
import { fittedOf, lineFor, powerOf, type Plant } from './sim.ts';
import { parseDetail } from '../telemetry/detail.ts';

const base: Plant = { product: 'classic', levels: {}, installed: [], materials: ['wood'], crew: {}, robots: {} };
const withModules = (ids: string[], fitted = ids, slots = 25): Plant => ({ ...base, modules: ids, fitted, slots });

describe('line modules: the catalogue', () => {
  it('F-039: has about a hundred modules in every category, each with a gain and a cost on its card', () => {
    expect(MODULES.length).toBeGreaterThanOrEqual(100);
    for (const c of CATEGORIES) expect(MODULES.filter((x) => x.cat === c.id).length, c.id).toBeGreaterThanOrEqual(8);
    const noGain = MODULES.filter((x) => !moduleEffects(x).some((e) => e.good)).map((x) => x.id);
    const noCost = MODULES.filter((x) => !moduleEffects(x).some((e) => !e.good)).map((x) => x.id);
    expect(noGain).toEqual([]);
    expect(noCost).toEqual([]);
  });

  it('ids are unique, fit the MES columns and name stations and events that exist', () => {
    expect(new Set(MODULES.map((x) => x.id)).size).toBe(MODULES.length);
    // The MES takes every one of them in a plant report, owned and in a slot, and the slots.
    const items = [
      ...MODULES.map((x) => ({ kind: 'module', id: x.id, qty: 1 })),
      ...MODULES.slice(0, 25).map((x, i) => ({ kind: 'fitted', id: x.id, qty: i + 1 })),
      { kind: 'slots', id: 'line', qty: 25 },
    ];
    expect(parseDetail({ type: 'PLANT_REPORTED', runId: 'r1', lotNo: 0, product: 'classic', items, at: 1 })).not.toBeNull();
    for (const x of MODULES) {
      expect(x.id.length, x.id).toBeLessThanOrEqual(24);
      for (const c of x.cut ?? []) for (const s of c.stations ?? []) expect(STATION[s], `${x.id}: ${s}`).toBeTruthy();
      for (const e of x.shield ?? []) expect(EVENT[e], `${x.id}: ${e}`).toBeTruthy();
    }
  });

  it('unlocks a few at a time: a new factory sees under a fifth of them, a seasoned one all', () => {
    const first = moduleUnlocks(carryOver({ plant: base, products: ['classic'] }));
    expect(first.open.length).toBeGreaterThan(5);
    expect(first.open.length).toBeLessThan(MODULES.length / 5);
    expect(first.next?.count).toBeGreaterThan(0);
    const late = moduleUnlocks({ plant: base, products: ['classic', 'smart', 'tracker', 'milspec', 'autonomous'], runs: 50 });
    expect(late.open.length).toBe(MODULES.length);
    expect(late.next).toBeNull();
  });

  it('a locked module has no price; an unlocked one does, once', () => {
    const o: Owned = { plant: base, products: ['classic'] };
    const locked = MODULES.find((x) => x.unlock.tier > 0)!;
    const open = moduleUnlocks(o).open[0];
    expect(listPrice(o, 'module', locked.id)).toBeNull();
    expect(listPrice(o, 'module', open.id)).toBeGreaterThan(0);
    const bought = purchase(o, 'module', open.id, 1e9)!;
    expect(bought.owned.plant.fitted).toContain(open.id);
    expect(listPrice(bought.owned, 'module', open.id)).toBeNull();
  });
});

describe('line modules: slots', () => {
  it('start at 3, cost more each time, and stop at 25', () => {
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

  it('a module only goes into a free slot, once, and one of each software layer', () => {
    const p: Plant = { ...base, modules: ['secs_gem_host', 'gem300_host', 'diesel_genset', 'solar_roof'], fitted: [], slots: 3 };
    const a = fitModule(p, 'secs_gem_host', true)!;
    expect(fitModule(a, 'secs_gem_host', true)).toBeNull();
    expect(fitModule(a, 'gem300_host', true)).toBeNull();
    expect(fitBlock(a, 'gem300_host')).toMatch(/Only one of its kind/);
    const b = swapModule(a, 'secs_gem_host', 'gem300_host')!;
    expect(b.fitted).toEqual(['gem300_host']);
    const full = fitModule(fitModule(b, 'diesel_genset', true)!, 'solar_roof', true)!;
    expect(full.fitted).toHaveLength(3);
    expect(fitBlock({ ...full, modules: [...full.modules!, 'secs_gem_host'] }, 'recipe_server')).toBeTruthy();
    expect(fitModule(full, 'solar_roof', false)!.fitted).toEqual(['gem300_host', 'diesel_genset']);
    expect(fitModule(p, 'not_owned', true)).toBeNull();
  });
});

describe('line modules: on the line', () => {
  it('the ERP needs an MES, the MES a SECS/GEM host: without the layer under it a module is idle', () => {
    const erpOnly = withModules(['sapling_erp']);
    expect(fittedOf(erpOnly)[0].active).toBe(false);
    expect(idleModules(erpOnly).map((x) => x.id)).toEqual(['sapling_erp']);
    const noHost = withModules(['sapling_erp', 'homegrown_mes']);
    expect(fittedOf(noHost).every((f) => !f.active)).toBe(true);
    const stack = withModules(['sapling_erp', 'homegrown_mes', 'secs_gem_host']);
    expect(fittedOf(stack).every((f) => f.active)).toBe(true);
    // An idle module still costs its upkeep.
    expect(lineFor(erpOnly, []).payroll.modules).toBeGreaterThan(0);
    expect(lineFor(erpOnly, []).margin).toBe(lineFor(base, []).margin);
    expect(lineFor(stack, []).margin).toBeGreaterThan(lineFor(base, []).margin);
  });

  it('power: generators supply it, big tools draw it, and over the supply the line browns out', () => {
    expect(powerOf(base)).toEqual({ supply: 6, draw: 0, over: 0 });
    const euv = withModules(['euv_scanner', 'ion_implant']);
    expect(powerOf(euv).over).toBe(4);
    const fed = withModules(['euv_scanner', 'ion_implant', 'diesel_genset']);
    expect(powerOf(fed).over).toBe(0);
    const out = lineFor(euv, []);
    const ok = lineFor(withModules(['euv_scanner', 'ion_implant', 'diesel_genset']), []);
    expect(out.lotSize).toBeLessThan(ok.lotSize);
    expect(out.modules.power.over).toBe(4);
  });

  it('a module changes the line the way its card says', () => {
    const recipe = lineFor(withModules(['secs_gem_host', 'recipe_server']), []);
    const host = lineFor(withModules(['secs_gem_host']), []);
    const defects = (l: typeof host) => l.route.reduce((s, st) => s + st.baseDefect * (l.defectMult[st.id] ?? 1), 0);
    expect(defects(recipe)).toBeLessThan(defects(host));
    expect(recipe.lotSize).toBeLessThanOrEqual(host.lotSize);
    const solar = MODULE.solar_roof;
    expect(moduleEffects(solar).some((e) => e.good && /⚡/.test(e.text))).toBe(true);
  });

  it('F-038: a headless line fits only what pays and keeps the power within supply, but there is something that pays', () => {
    const o: Owned = { plant: { ...base, modules: [], fitted: [], slots: 3 }, products: ['classic'], runs: 0 };
    expect(worthFitting(o, 'sapling_erp')).toBe(false);
    expect(worthFitting(o, 'euv_scanner')).toBe(false);
    expect(moduleUnlocks(o).open.some((x) => worthFitting(o, x.id))).toBe(true);
  });
});
