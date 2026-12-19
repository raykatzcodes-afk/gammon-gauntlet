// Spending capital between runs: upgrade levels, stations and products. Pure
// functions, used by the browser's shop and by the headless lines.

import {
  CLASS_LABEL, DEALS, GIGA, GIGAS, MATERIAL, MATERIALS, RESTOCK, MAX_LEVEL, MAX_MK, OPTION, OPTIONS, PRODUCT, PRODUCTS, SHOP_STATIONS, SLOTS, STAFF, STATION,
  ROBOT, ROBOTS, ROLE, ROLES, UPGRADE, UPGRADES, WORKSHOP, WORKSHOP_OF, WORKSHOPS, hireCost, improvementCap, robotCost, roleCap, roleHireCost,
  routeFor, upgradeCost,
  type DefectClass, type GigaId, type RobotId, type RoleId, type Levels, type MaterialId, type OptionId, type ProductId, type StationId, type UpgradeId, type WorkshopId,
} from './content.ts';
import { coverage, fittedOf, lineFor, mkOf, staffNeed, type Plant } from './sim.ts';
import { MAX_SLOTS, MODULE, MODULES, START_SLOTS, slotCost, type LineModule, type ModuleId } from './modules.ts';
import type { Rng } from './rng.ts';

/** Everything a factory owns between runs. `plant.product` is what the next run builds. */
/**
 * What a shutdown does to the plant. The staff leave and the materials and
 * part options in house are used up (walnut and the standard options are
 * always there). Machines, improvements, stations, giga projects, robots and
 * product tooling stay. What was qualified before is remembered: restocking it
 * is cheaper than qualifying it the first time.
 */
export function carryOver(o: Owned): Owned {
  const { plant } = o;
  const known = [...new Set([...(o.known ?? []), ...(plant.materials ?? []).filter((m) => m !== 'wood'), ...(plant.options ?? [])])];
  // Owners (shareholders) stay; the staff leave.
  const stays = Object.fromEntries(ROLES.filter((r) => r.stays && (plant.crew?.[r.id] ?? 0) > 0).map((r) => [r.id, plant.crew![r.id]]));
  return { ...o, known, plant: { ...plant, workers: STAFF.start, crew: stays, materials: ['wood'], options: [] } };
}

export interface Owned {
  plant: Plant;
  /** Products unlocked (classic is always there). */
  products: ProductId[];
  /** Materials and part options qualified at some point (restocking one costs less). */
  known?: readonly string[];
  /** Runs finished (line modules unlock with them). */
  runs?: number;
}

export const NEW_FACTORY: Owned = {
  plant: { product: 'classic', levels: {}, installed: [], mk: {}, workers: STAFF.start, materials: ['wood'], giga: [], options: [], crew: {}, robots: {} },
  products: ['classic'],
};

/** What the next level of an upgrade costs, or null when it is maxed. */
export function nextCost(levels: Levels, id: UpgradeId): number | null {
  const level = levels[id] ?? 0;
  return level >= MAX_LEVEL ? null : upgradeCost(id, level);
}

/** Highest level an improvement can reach now: a workshop's improvements are capped by its Mk. */
export function levelCap(plant: Plant, id: UpgradeId): number {
  const ws = WORKSHOP_OF[id];
  return ws ? improvementCap(mkOf(plant, ws)) : MAX_LEVEL;
}

/** Buys one level if the bank covers it. */
export function buy(levels: Levels, id: UpgradeId, bank: number): { levels: Levels; cost: number } | null {
  const cost = nextCost(levels, id);
  if (cost === null || cost > bank) return null;
  return { levels: { ...levels, [id]: (levels[id] ?? 0) + 1 }, cost };
}

/** Installs a station if the bank covers it. */
export function buyStation(installed: readonly StationId[], id: StationId, bank: number): { installed: StationId[]; cost: number } | null {
  const price = STATION[id]?.price;
  if (price === undefined || installed.includes(id) || price > bank) return null;
  return { installed: [...installed, id], cost: price };
}

/** Unlocks a product if the previous tier is unlocked and the bank covers it. */
export function buyProduct(products: readonly ProductId[], id: ProductId, bank: number): { products: ProductId[]; cost: number } | null {
  const p = PRODUCT[id];
  const prev = PRODUCTS.find((q) => q.tier === p.tier - 1);
  if (products.includes(id) || (prev && !products.includes(prev.id)) || p.unlockCost > bank) return null;
  return { products: [...products, id], cost: p.unlockCost };
}

/** Buys the cheapest affordable level (ties go to the upgrade listed first). */
export function buyCheapest(levels: Levels, bank: number): { id: UpgradeId; levels: Levels; cost: number } | null {
  let best: { id: UpgradeId; cost: number } | null = null;
  for (const u of UPGRADES) {
    const cost = nextCost(levels, u.id);
    if (cost !== null && cost <= bank && (!best || cost < best.cost)) best = { id: u.id, cost };
  }
  if (!best) return null;
  return { id: best.id, levels: { ...levels, [best.id]: (levels[best.id] ?? 0) + 1 }, cost: best.cost };
}

export const totalLevels = (levels: Levels) => Object.values(levels).reduce((s, n) => s + (n ?? 0), 0);

export interface ClassCoverage {
  cls: DefectClass;
  label: string;
  /** Stations on the route that can cause it. */
  sources: StationId[];
  /** Chance a defect of this class made at the first such station is caught before shipping (worst case is later). */
  caughtPct: number;
}

/** For each defect class the product's route can make: how much of it the line's tests would catch. */
export function coverageReport(plant: Plant): ClassCoverage[] {
  const line = lineFor(plant, []);
  const out = new Map<DefectClass, ClassCoverage>();
  line.route.forEach((s, i) => {
    if (s.kind !== 'process') return;
    for (const d of s.defects) {
      if (!d.cls) continue;
      // Judge from the last station that can make it: the hardest case to catch.
      const caughtPct = Math.round(100 * coverage(line, d.cls, i));
      const row = out.get(d.cls);
      if (!row) out.set(d.cls, { cls: d.cls, label: CLASS_LABEL[d.cls], sources: [s.id], caughtPct });
      else {
        if (!row.sources.includes(s.id)) row.sources.push(s.id);
        row.caughtPct = Math.min(row.caughtPct, caughtPct);
      }
    }
  });
  return [...out.values()];
}

export type Purchase =
  | { kind: 'level'; id: UpgradeId; cost: number }
  | { kind: 'station'; id: StationId; cost: number }
  | { kind: 'product'; id: ProductId; cost: number }
  | { kind: 'mk'; id: WorkshopId; cost: number }
  | { kind: 'material'; id: MaterialId; cost: number }
  | { kind: 'option'; id: OptionId; cost: number }
  | { kind: 'giga'; id: GigaId; cost: number }
  | { kind: 'crew'; id: RoleId; cost: number }
  | { kind: 'robot'; id: RobotId; cost: number }
  | { kind: 'module'; id: ModuleId; cost: number }
  | { kind: 'slot'; id: 'line'; cost: number }
  | { kind: 'hire'; id: 'worker'; cost: number };

/** What can be bought while a run is going (it takes effect next week). Products and giga projects wait for the shutdown. */
export const MID_RUN: readonly Purchase['kind'][] = ['level', 'station', 'mk', 'material', 'option', 'hire', 'crew', 'robot', 'module', 'slot'];

/** A shop item on sale until the next run ends. */
export interface Deal {
  kind: Purchase['kind'];
  id: string;
  pct: number;
}

/** The price of a material or option: less when the plant has qualified it before and only needs the stock again. */
const restock = (o: Owned, id: string, price: number) => ((o.known ?? []).includes(id) ? Math.max(10, Math.round((price * RESTOCK) / 10) * 10) : price);

const topTier = (o: Owned) => Math.max(...o.products.map((p) => PRODUCT[p].tier));

/** A line module is available once the plant has built its tier of product and finished enough runs. */
export const unlocked = (o: Owned, x: LineModule) => topTier(o) >= x.unlock.tier && (o.runs ?? 0) >= x.unlock.runs;

/** The modules available now, and the next ones to come (the nearest unlock first). */
export function moduleUnlocks(o: Owned): { open: LineModule[]; next: { tier: number; runs: number; count: number } | null } {
  const open = MODULES.filter((x) => unlocked(o, x));
  const shut = MODULES.filter((x) => !unlocked(o, x)).sort((a, b) => a.unlock.tier - b.unlock.tier || a.unlock.runs - b.unlock.runs);
  if (!shut.length) return { open, next: null };
  const first = shut[0].unlock;
  return { open, next: { ...first, count: shut.filter((x) => x.unlock.tier === first.tier && x.unlock.runs === first.runs).length } };
}

/** Tool slots on the line. */
export const slotsOf = (plant: Plant) => plant.slots ?? START_SLOTS;

/**
 * Puts an owned module into the line's slots (at the end) or takes it out. Null when that cannot be done: not owned,
 * no free slot, already in, or a second module of the same software layer (one ERP, one MES, one host, one BI tool).
 */
export function fitModule(plant: Plant, id: ModuleId, on: boolean): Plant | null {
  const x = MODULE[id];
  const fitted = plant.fitted ?? [];
  if (!x || !(plant.modules ?? []).includes(id)) return null;
  if (!on) return fitted.includes(id) ? { ...plant, fitted: fitted.filter((f) => f !== id) } : null;
  if (fitted.includes(id) || fitted.length >= slotsOf(plant)) return null;
  if (x.group && fitted.some((f) => MODULE[f]?.group === x.group)) return null;
  return { ...plant, fitted: [...fitted, id] };
}

/** Swaps a module into the place of one in a slot (the other goes back to the shelf). Null when it cannot. */
export function swapModule(plant: Plant, out: ModuleId, inn: ModuleId): Plant | null {
  const fitted = plant.fitted ?? [];
  const at = fitted.indexOf(out);
  const x = MODULE[inn];
  if (at < 0 || !x || !(plant.modules ?? []).includes(inn) || fitted.includes(inn)) return null;
  if (x.group && fitted.some((f, i) => i !== at && MODULE[f]?.group === x.group)) return null;
  return { ...plant, fitted: fitted.map((f, i) => (i === at ? inn : f)) };
}

/** Why a module cannot go in a slot now, or null when it can. */
export function fitBlock(plant: Plant, id: ModuleId): string | null {
  const x = MODULE[id];
  const fitted = plant.fitted ?? [];
  if (!x) return 'Unknown module';
  if (fitted.includes(id)) return 'Already in a slot';
  const same = x.group && fitted.find((f) => MODULE[f]?.group === x.group);
  if (same) return `Only one of its kind: ${MODULE[same].name} is in a slot (swap them)`;
  if (fitted.length >= slotsOf(plant)) return 'Every slot is full: take a module out, or buy another slot';
  return null;
}

/**
 * A headless line's view of a module: it fits in a free slot, works (has the layer it needs), keeps the power within
 * supply, and the line's week (sets x what each clears, less wages and a price on defects) is no worse with it.
 */
export function worthFitting(o: Owned, id: ModuleId): boolean {
  const plant = { ...o.plant, modules: [...(o.plant.modules ?? []), id] };
  const after = fitModule(plant, id, true);
  if (!after) return false;
  const f = fittedOf(after).find((x) => x.module.id === id);
  if (!f?.active) return false;
  const week = (p: Plant) => {
    const l = lineFor(p, []);
    if (l.modules.power.over > 0) return -Infinity;
    const defects = l.route.reduce((sum, st) => sum + st.baseDefect * (l.defectMult[st.id] ?? 1), 0);
    return l.lotSize * (l.margin - l.materialCost) * (1 - defects) - l.wages - l.lotSize * l.returnCost * defects * (1 - l.detectBoost);
  };
  return week(after) >= week(o.plant);
}

/** Modules in slots that do nothing for want of the layer under them. */
export const idleModules = (plant: Plant) => fittedOf(plant).filter((f) => !f.active).map((f) => f.module);

/** List price of an item, or null when it cannot be bought right now (owned, maxed, locked). */
export function listPrice(o: Owned, kind: Purchase['kind'], id: string): number | null {
  const { plant } = o;
  switch (kind) {
    case 'level': {
      const u = UPGRADE[id as UpgradeId];
      if (!u || u.tier > topTier(o)) return null;
      const level = plant.levels[u.id] ?? 0;
      return level >= levelCap(plant, u.id) ? null : nextCost(plant.levels, u.id);
    }
    case 'station': {
      const s = STATION[id];
      return s?.price === undefined || s.tier > topTier(o) || plant.installed.includes(id) ? null : s.price;
    }
    case 'product': {
      const p = PRODUCT[id as ProductId];
      const prev = p && PRODUCTS.find((q) => q.tier === p.tier - 1);
      return !p || o.products.includes(p.id) || (prev && !o.products.includes(prev.id)) ? null : p.unlockCost;
    }
    case 'mk': {
      const w = WORKSHOP[id as WorkshopId];
      if (!w || w.tier > topTier(o)) return null;
      const mk = mkOf(plant, w.id);
      return mk >= MAX_MK ? null : w.tiers[mk].cost;
    }
    case 'option': {
      const op = OPTION[id];
      return !op || op.unlockCost === 0 || (plant.options ?? []).includes(id) ? null : restock(o, id, op.unlockCost);
    }
    case 'giga': {
      const g = GIGA[id as GigaId];
      return !g || g.tier > topTier(o) || (plant.giga ?? []).includes(g.id) ? null : g.cost;
    }
    case 'material': {
      const m = MATERIAL[id as MaterialId];
      return !m || (plant.materials ?? ['wood']).includes(m.id) ? null : restock(o, id, m.unlockCost);
    }
    case 'crew': {
      const r = ROLE[id as RoleId];
      if (!r || (r.tier !== undefined && r.tier > topTier(o))) return null;
      const have = plant.crew?.[r.id] ?? 0;
      if (have >= roleCap(r.id, routeFor(plant.product, plant.installed).length)) return null;
      const academy = (plant.giga ?? []).reduce((m, g) => m * (GIGA[g].hireMult ?? 1), 1);
      return Math.round((roleHireCost(r.id, have) * academy) / 10) * 10;
    }
    case 'robot': {
      const r = ROBOT[id as RobotId];
      if (!r || r.tier > topTier(o)) return null;
      const have = plant.robots?.[r.id] ?? 0;
      return have >= r.max ? null : robotCost(r.id, have);
    }
    case 'module': {
      const x = MODULE[id];
      return !x || !unlocked(o, x) || (plant.modules ?? []).includes(id) ? null : x.price;
    }
    case 'slot': {
      const have = slotsOf(plant);
      return have >= MAX_SLOTS ? null : slotCost(have);
    }
    case 'hire': {
      const workers = plant.workers ?? STAFF.start;
      // Past STAFF.maxExtra times what the line needs, more hands add nothing (see staffEffect).
      if (workers >= STAFF.maxExtra * staffNeeded(plant)) return null;
      const academy = (plant.giga ?? []).reduce((m, g) => m * (GIGA[g].hireMult ?? 1), 1);
      return Math.round((hireCost(workers) * academy) / 10) * 10;
    }
  }
}

/** Price after any deal on it. */
export function priceOf(o: Owned, kind: Purchase['kind'], id: string, deals: readonly Deal[] = []): number | null {
  const list = listPrice(o, kind, id);
  if (list === null) return null;
  const d = deals.find((x) => x.kind === kind && x.id === id);
  return d ? Math.round((list * (100 - d.pct)) / 100 / 10) * 10 : list;
}

/** Buys an item if the bank covers it (deals applied); null otherwise. */
export function purchase(o: Owned, kind: Purchase['kind'], id: string, bank: number, deals: readonly Deal[] = []): { owned: Owned; cost: number } | null {
  const cost = priceOf(o, kind, id, deals);
  if (cost === null || cost > bank) return null;
  return { owned: applyPurchase(o, { kind, id, cost } as Purchase), cost };
}

/** Everything that could be bought now, at list price. */
function catalogue(o: Owned): Purchase[] {
  const out: Purchase[] = [];
  const add = (kind: Purchase['kind'], id: string) => {
    const cost = listPrice(o, kind, id);
    if (cost !== null) out.push({ kind, id, cost } as Purchase);
  };
  for (const u of UPGRADES) add('level', u.id);
  for (const s of SHOP_STATIONS) add('station', s.id);
  for (const p of PRODUCTS) add('product', p.id);
  for (const w of WORKSHOPS) add('mk', w.id);
  for (const m of MATERIALS) add('material', m.id);
  for (const op of OPTIONS) add('option', op.id);
  for (const g of GIGAS) add('giga', g.id);
  for (const r of ROLES) add('crew', r.id);
  for (const r of ROBOTS) add('robot', r.id);
  for (const x of MODULES) add('module', x.id);
  // Another slot is only worth it once the ones there are full.
  if ((o.plant.fitted ?? []).length >= slotsOf(o.plant)) add('slot', 'line');
  return out;
}

/** A few random items on sale, rolled when a run ends. */
export function rollDeals(o: Owned, rng: Rng): Deal[] {
  const pool = catalogue(o);
  const deals: Deal[] = [];
  while (deals.length < DEALS.count && pool.length) {
    const p = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    deals.push({ kind: p.kind, id: p.id, pct: DEALS.pcts[Math.floor(rng() * DEALS.pcts.length)] });
  }
  return deals;
}

/** Workers the next run's route needs. */
export const staffNeeded = (plant: Plant) => staffNeed(routeFor(plant.product, plant.installed), plant);

/**
 * What a headless line buys next with its bank, or null when nothing is worth it yet:
 *  1. workers, when the line is short-handed,
 *  2. a test station for a defect class its product barely catches (cheapest that helps most),
 *  3. the next product, once it can afford it with room to spare, and switches to it,
 *  4. otherwise the cheapest upgrade level, workshop Mk, material or station that suits its product.
 */
export function nextPurchase(owned: Owned, bank: number): Purchase | null {
  const { plant } = owned;
  const tier = PRODUCT[plant.product].tier;
  // A plant with no headcount on record is taken as fully staffed.
  if (plant.workers !== undefined && plant.workers < staffNeeded(plant)) {
    const cost = listPrice(owned, 'hire', 'worker') ?? hireCost(plant.workers);
    return cost <= bank ? { kind: 'hire', id: 'worker', cost } : null;
  }
  const weak = coverageReport(plant).filter((c) => c.caughtPct < 50);
  if (weak.length) {
    const fixes = SHOP_STATIONS.filter(
      (s) => s.kind === 'test' && s.tier <= tier && !plant.installed.includes(s.id) && weak.some((w) => (s.covers?.[w.cls] ?? 0) >= 0.4),
    ).sort((a, b) => a.price! - b.price!);
    if (fixes.length) return fixes[0].price! <= bank ? { kind: 'station', id: fixes[0].id, cost: fixes[0].price! } : null;
  }
  const next = PRODUCTS.find((p) => p.tier === tier + 1);
  if (next && !owned.products.includes(next.id) && bank >= next.unlockCost * 1.5) return { kind: 'product', id: next.id, cost: next.unlockCost };

  let best: Purchase | null = null;
  for (const p of catalogue(owned)) {
    if (p.kind === 'product') continue;
    // Line modules are trades: a line takes one only if it fits now and its week does not come out worse (F-038).
    if (p.kind === 'module' && !worthFitting(owned, p.id)) continue;
    if (p.kind === 'level' && UPGRADE[p.id].tier > tier) continue;
    if (p.kind === 'station' && STATION[p.id].tier > tier) continue;
    if (p.kind === 'mk' && WORKSHOP[p.id].tier > tier) continue;
    if (p.kind === 'giga' && GIGA[p.id].tier > tier) continue;
    // HR and shareholders are the player's calls (no casino; auto-restart), not the headless lines'.
    if (p.kind === 'crew' && (p.id === 'hr' || p.id === 'shareholder')) continue;
    // People and robots cost money every week: a line takes one on only while its payroll stays under a fifth of what a week clears.
    if (p.kind === 'crew' || p.kind === 'robot') {
      const after = lineFor(applyPurchase(owned, p).plant, []);
      if (after.wages > 0.2 * after.lotSize * (after.margin - after.materialCost)) continue;
    }
    if (p.cost <= bank && (!best || p.cost < best.cost)) best = p;
  }
  return best;
}

/** A purchase in plain words, for logs. */
export function describe(p: Purchase, after: Owned): string {
  switch (p.kind) {
    case 'level': return `${UPGRADE[p.id].name} level ${after.plant.levels[p.id]}`;
    case 'station': return `station ${STATION[p.id].name}`;
    case 'product': return `product ${PRODUCT[p.id].name} (now building it)`;
    case 'mk': return `${WORKSHOP[p.id].tiers[mkOf(after.plant, p.id) - 1].name} (${p.id} Mk ${mkOf(after.plant, p.id)})`;
    case 'material': return `material ${MATERIAL[p.id].name}`;
    case 'option': return `${SLOTS.find((sl) => sl.id === OPTION[p.id].slot)!.name.toLowerCase()} option ${OPTION[p.id].name}`;
    case 'giga': return `giga project ${GIGA[p.id].name}`;
    case 'crew': return `${ROLE[p.id].name.toLowerCase()} #${after.plant.crew?.[p.id]}`;
    case 'robot': return `${ROBOT[p.id].name.toLowerCase()} #${after.plant.robots?.[p.id]}`;
    case 'hire': return `worker #${after.plant.workers}`;
    case 'module': return `line module ${MODULE[p.id].name}`;
    case 'slot': return `tool slot #${slotsOf(after.plant)}`;
  }
}

/** Applies a purchase (already checked affordable). A new product becomes the one built. */
export function applyPurchase(owned: Owned, p: Purchase): Owned {
  const { plant } = owned;
  switch (p.kind) {
    case 'level':
      return { ...owned, plant: { ...plant, levels: { ...plant.levels, [p.id]: (plant.levels[p.id] ?? 0) + 1 } } };
    case 'station':
      return { ...owned, plant: { ...plant, installed: [...plant.installed, p.id] } };
    case 'product':
      return { products: [...owned.products, p.id], plant: { ...plant, product: p.id } };
    case 'mk':
      return { ...owned, plant: { ...plant, mk: { ...plant.mk, [p.id]: mkOf(plant, p.id) + 1 } } };
    case 'material':
      return { ...owned, plant: { ...plant, materials: [...(plant.materials ?? ['wood']), p.id] } };
    case 'option':
      return { ...owned, plant: { ...plant, options: [...(plant.options ?? []), p.id] } };
    case 'giga':
      return { ...owned, plant: { ...plant, giga: [...(plant.giga ?? []), p.id] } };
    case 'crew':
      return { ...owned, plant: { ...plant, crew: { ...plant.crew, [p.id]: (plant.crew?.[p.id] ?? 0) + 1 } } };
    case 'robot':
      return { ...owned, plant: { ...plant, robots: { ...plant.robots, [p.id]: (plant.robots?.[p.id] ?? 0) + 1 } } };
    case 'hire':
      return { ...owned, plant: { ...plant, workers: (plant.workers ?? STAFF.start) + 1 } };
    case 'module': {
      // A module bought goes straight into a free slot when it can.
      const bought = { ...plant, modules: [...(plant.modules ?? []), p.id] };
      return { ...owned, plant: fitModule(bought, p.id, true) ?? bought };
    }
    case 'slot':
      return { ...owned, plant: { ...plant, slots: slotsOf(plant) + 1 } };
  }
}

/** Stations the next run will go through (handy for the UI). */
export const routeOf = (plant: Plant) => routeFor(plant.product, plant.installed);
