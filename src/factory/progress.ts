// Spending capital between runs: upgrade levels, stations and products. Pure
// functions, used by the browser's shop and by the headless lines.

import {
  CLASS_LABEL, DEALS, GIGA, GIGAS, MATERIAL, MATERIALS, RESTOCK, MAX_LEVEL, MAX_MK, OPTION, OPTIONS, PRODUCT, PRODUCTS, SHOP_STATIONS, SLOTS, STAFF, STATION,
  BEER_MAX, BOSS_LEVELS, BREWS, ROBOT, ROBOTS, ROLE, ROLES, UPGRADE, UPGRADES, WORKSHOP, WORKSHOP_OF, WORKSHOPS, hireCost, improvementCap, robotCost, roleCap, roleHireCost,
  routeFor, upgradeCost, RUN_OPEN, USE_TIER, type Station,
  type Boss, type DefectClass, type GigaId, type RobotId, type RoleId, type Levels, type MaterialId, type OptionId, type ProductId, type StationId, type UpgradeId, type WorkshopId,
} from './content.ts';
import { coverage, defectRate, lineFor, mkOf, placedOf, socketsAt, staffNeed, type OwnedPart, type Plant } from './sim.ts';
import { RIVAL, RIVALS, parseTune, treeFor, type Rival, type RivalId } from './rivals.ts';
import { copyPrice, fitsStation, MAX_SLOTS, MODULE, MODULES, PLANT_ROW, START_SLOTS, slotCost, traitFor, type LineModule, type ModuleGroup, type ModuleId, type TraitId } from './modules.ts';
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
  // (The boss stays too: plant.boss is carried over with the rest of the plant.)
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
  /** Stations bought and taken off the line (a stored fab step still opens the next). */
  stored?: readonly StationId[];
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
  | { kind: 'module'; id: ModuleId; cost: number; at?: string }
  | { kind: 'slot'; id: 'line'; cost: number }
  | { kind: 'rival'; id: RivalId; cost: number }
  | { kind: 'tune'; id: string; cost: number }
  | { kind: 'boss'; id: string; cost: number }
  /** The beerbots' brew, a tier up (id: the tier, '2' to '4'). */
  | { kind: 'brew'; id: string; cost: number }
  | { kind: 'hire'; id: 'worker'; cost: number };

/** What can be bought while a run is going (it takes effect next week). Giga projects wait for the shutdown; products don't (F-052). */
export const MID_RUN: readonly Purchase['kind'][] = ['level', 'station', 'mk', 'material', 'option', 'hire', 'crew', 'robot', 'module', 'slot', 'rival', 'tune', 'boss', 'product', 'brew'];

/**
 * Who starts the next run by itself when one ends: a shareholder (for ever) or else a boss with runs left, which
 * uses one up. Null when nobody can. `boss` is what the plant's boss is left with after this restart (a boss whose
 * last run this was retires: runs 0).
 */
export function autoRestarter(plant: Plant): { by: 'shareholder' | 'boss'; boss?: Boss } | null {
  if ((plant.crew?.shareholder ?? 0) > 0) return { by: 'shareholder' };
  const b = plant.boss;
  if (b && b.runs > 0) return { by: 'boss', boss: { level: b.level, runs: b.runs - 1 } };
  return null;
}

/**
 * Whether a boss of this level can be hired: its product tier is tooled for, and it is a step up from the boss the
 * plant has, or the plant has none (a boss with no runs left has retired).
 */
export function bossOpen(o: Owned, level: number): boolean {
  const b = BOSS_LEVELS[level - 1];
  if (!b || b.tier > topTier(o)) return false;
  const cur = o.plant.boss;
  return !cur || cur.runs <= 0 || level > cur.level;
}

/** A shop item on sale until the next run ends. */
export interface Deal {
  kind: Purchase['kind'];
  id: string;
  pct: number;
}

/** The price of a material or option: less when the plant has qualified it before and only needs the stock again. */
const restock = (o: Owned, id: string, price: number) => ((o.known ?? []).includes(id) ? Math.max(10, Math.round((price * RESTOCK) / 10) * 10) : price);

const topTier = (o: Owned) => Math.max(...o.products.map((p) => PRODUCT[p].tier));

/**
 * A station is for sale once its tier of product is built; a test or aid of a higher tier with work on a lower
 * product (USE_TIER) also opens after RUN_OPEN finished runs.
 */
export const stationOpen = (o: Owned, s: Station) =>
  (s.tier <= topTier(o) || (USE_TIER[s.id] <= topTier(o) && (o.runs ?? 0) >= RUN_OPEN[s.tier])) && stepBefore(o, s);
/** A wafer-fab step opens once the step before it is bought (on the line or in storage). */
export const stepBefore = (o: Owned, s: Station) => !s.after || o.plant.installed.includes(s.after) || (o.stored ?? []).includes(s.after);
/** A rival is for sale once its step's product is built, enough runs are finished, and its step is on the line or in the shop. */
export const rivalOpen = (o: Owned, x: Rival) => STATION[x.of].tier <= topTier(o) && (o.runs ?? 0) >= x.runs;
/** Rivals for sale or owned, and how many more unlock later (and when the next does). */
export function rivalUnlocks(o: Owned): { open: Rival[]; next: { runs: number; count: number } | null } {
  const open = RIVALS.filter((x) => rivalOpen(o, x));
  const shut = RIVALS.filter((x) => !rivalOpen(o, x) && STATION[x.of].tier <= topTier(o)).sort((a, b) => a.runs - b.runs);
  return { open, next: shut.length ? { runs: shut[0].runs, count: shut.filter((x) => x.runs === shut[0].runs).length } : null };
}
/** Puts a rival the plant owns in its step, or (null) the standard station back. Null when it cannot. */
export function chooseRival(plant: Plant, station: StationId, rival: RivalId | null): Plant | null {
  if (rival !== null && (RIVAL[rival]?.of !== station || !(plant.rivals ?? []).includes(rival))) return null;
  const chosen = { ...plant.chosen };
  if (rival === null) delete chosen[station];
  else chosen[station] = rival;
  return { ...plant, chosen };
}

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

/**
 * Where to get the layer a part needs (an MES, a SECS/GEM host...): the copy already in the plant
 * row (it may be missing a layer of its own), else one on the shelf, else the cheapest one open in
 * the bin to buy. `locked` when none has unlocked yet, with the nearest unlock.
 */
export type Supplier =
  | { kind: 'fitted' | 'shelf'; id: ModuleId; uid: string }
  | { kind: 'buy'; id: ModuleId }
  | { kind: 'locked'; id: ModuleId; tier: number; runs: number };
export function supplierFor(o: Owned, group: ModuleGroup): Supplier | null {
  const mine = partsOf(o.plant).filter((p) => MODULE[p.id]?.group === group);
  const fitted = mine.find((p) => p.at === PLANT_ROW);
  if (fitted) return { kind: 'fitted', id: fitted.id, uid: fitted.uid };
  const shelf = mine.find((p) => !p.at);
  if (shelf) return { kind: 'shelf', id: shelf.id, uid: shelf.uid };
  const all = MODULES.filter((x) => x.group === group);
  const open = all.filter((x) => unlocked(o, x)).sort((a, b) => a.price - b.price);
  if (open.length) return { kind: 'buy', id: open[0].id };
  const soon = [...all].sort((a, b) => a.unlock.tier - b.unlock.tier || a.unlock.runs - b.unlock.runs)[0];
  return soon ? { kind: 'locked', id: soon.id, tier: soon.unlock.tier, runs: soon.unlock.runs } : null;
}

/** Whether the layer a part needs is in the plant row (null: it needs none). */
export const needMet = (plant: Plant, x: LineModule): boolean | null =>
  x.needs ? partsOf(plant).some((p) => p.at === PLANT_ROW && MODULE[p.id]?.group === x.needs) : null;

/** How many parts the line can carry in all. */
export const slotsOf = (plant: Plant) => plant.slots ?? START_SLOTS;
export const partsOf = (plant: Plant): readonly OwnedPart[] => plant.parts ?? [];
/** Parts fitted somewhere (a station or the plant row). */
export const fittedCount = (plant: Plant) => partsOf(plant).filter((p) => p.at).length;
/** Copies of a part the plant has bought. */
export const copiesOf = (plant: Plant, id: ModuleId) => partsOf(plant).filter((p) => p.id === id).length;
/** The trait the next copy of a part comes with (the shop shows it before you buy). */
export const nextTrait = (o: Owned, id: ModuleId): TraitId => traitFor(id, copiesOf(o.plant, id), o.runs ?? 0);
/** At most this many copies of one station part (plant parts: one). */
export const MAX_COPIES = 4;

/** Why a part cannot go at `at` (a station or PLANT_ROW) now, or null when it can. */
export function fitBlock(plant: Plant, uid: string, at: string): string | null {
  const part = partsOf(plant).find((p) => p.uid === uid);
  const x = part && MODULE[part.id];
  if (!part || !x) return 'Not owned';
  if (part.at === at) return 'Already there';
  const others = partsOf(plant).filter((p) => p.uid !== uid && p.at === at);
  if (at === PLANT_ROW) {
    if (x.scope !== 'plant') return 'Goes on a station, not in the plant row';
    const same = x.group && others.find((p) => MODULE[p.id]?.group === x.group);
    if (same) return `Only one of its kind: ${MODULE[same.id].name} is in the plant row (swap them)`;
  } else {
    const st = STATION[at];
    if (!st) return 'No such station';
    if (x.scope !== 'station') return 'Goes in the plant row';
    if (!routeFor(plant.product, plant.installed).some((s) => s.id === at)) return `${st.name} is not on the line`;
    if (!fitsStation(x, st)) return `Does not fit ${st.name}`;
  }
  if (others.length >= socketsAt(plant, at)) return at === PLANT_ROW ? 'The plant row is full' : `Every socket on ${STATION[at].name} is taken (a higher Mk adds sockets)`;
  if (!part.at && fittedCount(plant) >= slotsOf(plant)) return `The line carries ${slotsOf(plant)} parts: buy more capacity, or take one off`;
  return null;
}

/** Puts a part at a station or in the plant row, or back on the shelf (`at` null). Null when it cannot go there. */
export function fitPart(plant: Plant, uid: string, at: string | null): Plant | null {
  const part = partsOf(plant).find((p) => p.uid === uid);
  if (!part) return null;
  if (at !== null && fitBlock(plant, uid, at)) return null;
  if (at === null && !part.at) return null;
  return { ...plant, parts: partsOf(plant).map((p) => (p.uid === uid ? { ...p, at: at ?? undefined } : p)) };
}

/** Puts a part in the place of a fitted one, which goes back to the shelf. Null when it cannot. */
export function swapPart(plant: Plant, outUid: string, inUid: string): Plant | null {
  const out = partsOf(plant).find((p) => p.uid === outUid);
  if (!out?.at || outUid === inUid) return null;
  const freed = { ...plant, parts: partsOf(plant).map((p) => (p.uid === outUid ? { ...p, at: undefined } : p)) };
  return fitPart(freed, inUid, out.at);
}

/** Places on this plant's line where a part could go now (a free socket it fits), the plant row for a plant part. */
export function placesFor(plant: Plant, id: ModuleId): string[] {
  const x = MODULE[id];
  if (!x) return [];
  const probe: Plant = { ...plant, parts: [...partsOf(plant), { uid: '?', id, trait: 'standard' }] };
  const at = x.scope === 'plant' ? [PLANT_ROW] : routeFor(plant.product, plant.installed).map((s) => s.id as string);
  return at.filter((a) => !fitBlock(probe, '?', a));
}

/**
 * A week of the line in dollars, for comparing plants: sets times what each clears, less wages, less returns for
 * the faults the tests let through (so a part that makes a test catch more counts too). `week` is the week of the
 * run: defects climb week on week, so a test or a part that slows wear is worth more later (default week 1).
 */
export function weekValue(plant: Plant, week = 1): number {
  return weekFigures(plant, week).value;
}

/**
 * weekValue's sums, with the share of sets that fail (scrapped or returned), the figure the quality hold watches.
 * Rough: one fault a set at most, a caught fault reworked at the line's rework rate, a false fail usually passing.
 */
export function weekFigures(plant: Plant, week = 1): { value: number; failPct: number } {
  const l = lineFor(plant, []);
  if (l.modules.power.over > 0) return { value: -Infinity, failPct: 100 };
  let faults = 0;
  let escapes = 0;
  let falseFails = 0;
  l.route.forEach((st, i) => {
    const rate = defectRate(l, st.id, week);
    if (st.kind === 'test') {
      falseFails += rate;
      return;
    }
    if (st.kind !== 'process') return;
    const cls = st.defects.find((d) => d.cls)?.cls;
    faults += rate;
    escapes += rate * (cls ? 1 - coverage(l, cls, i) : 1);
  });
  const scrapped = Math.max(0, faults - escapes) * (1 - l.reworkSuccess) + falseFails * 0.3;
  const shipped = l.lotSize * Math.max(0, 1 - faults * (1 - l.reworkSuccess) - falseFails * 0.3);
  const value = shipped * l.margin - l.lotSize * l.materialCost - l.wages - l.lotSize * escapes * l.returnCost;
  return { value, failPct: Math.min(100, (scrapped + escapes) * 100) };
}

/** Where a headless line would put a new copy of a part: the place that leaves its week best, if better than now. */
export function bestPlace(o: Owned, id: ModuleId, now = weekValue(o.plant)): string | null {
  const plant = o.plant;
  if (fittedCount(plant) >= slotsOf(plant)) return null;
  const uid = `${id}#new`;
  const probe: Plant = { ...plant, parts: [...partsOf(plant), { uid, id, trait: nextTrait(o, id) }] };
  let best: { at: string; v: number } | null = null;
  for (const at of placesFor(plant, id).slice(0, 8)) {
    const after = fitPart(probe, uid, at);
    if (!after) continue;
    const placed = placedOf(after).find((p) => p.part.uid === uid);
    if (!placed?.active) continue;
    const v = weekValue(after);
    if (v > now && (!best || v > best.v)) best = { at, v };
  }
  return best?.at ?? null;
}

/** Fitted parts that do nothing, and why. */
export const idleParts = (plant: Plant) => placedOf(plant).filter((p) => !p.active);

/** How many of a robot the plant may have: beerbots stop at one with an HR manager, BEER_MAX without. */
export const beerCap = (plant: Plant, id: RobotId) => (id === 'beerbot' ? ((plant.crew?.hr ?? 0) > 0 ? 1 : BEER_MAX) : ROBOT[id].max);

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
      return s?.price === undefined || !stationOpen(o, s) || plant.installed.includes(id) ? null : s.price;
    }
    case 'rival': {
      const x = RIVAL[id];
      if (!x || !rivalOpen(o, x) || (plant.rivals ?? []).includes(id)) return null;
      return x.price;
    }
    case 'boss':
      return bossOpen(o, Number(id)) ? BOSS_LEVELS[Number(id) - 1].price : null;
    case 'tune': {
      const t = parseTune(id);
      if (!t) return null;
      const st = STATION[t.station];
      // On the line: a standard step of the product (or lower), or a station bought and installed.
      if (st.price === undefined ? st.tier > PRODUCT[plant.product].tier : !plant.installed.includes(st.id)) return null;
      const cur = plant.tune?.[st.id] ?? '';
      // The next level, or another path at a level already bought.
      if (t.level > cur.length + 1 || cur[t.level - 1] === t.path) return null;
      return treeFor(st)[t.level - 1]?.price ?? null;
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
      return have >= beerCap(plant, r.id) ? null : robotCost(r.id, have);
    }
    case 'brew': {
      // The next tier only, for a plant that has a beerbot to pour it.
      const b = BREWS[Number(id) - 1];
      return !b || b.tier !== (plant.brew ?? 1) + 1 || !(plant.robots?.beerbot ?? 0) ? null : b.price;
    }
    case 'module': {
      const x = MODULE[id];
      if (!x || !unlocked(o, x)) return null;
      if (copiesOf(plant, id) >= (x.scope === 'plant' ? 1 : MAX_COPIES)) return null;
      return copyPrice(x, nextTrait(o, id));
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
export function purchase(o: Owned, kind: Purchase['kind'], id: string, bank: number, deals: readonly Deal[] = [], at?: string): { owned: Owned; cost: number } | null {
  const cost = priceOf(o, kind, id, deals);
  if (cost === null || cost > bank) return null;
  return { owned: applyPurchase(o, { kind, id, cost, ...(kind === 'module' && at ? { at } : {}) } as Purchase), cost };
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
  for (const x of RIVALS) add('rival', x.id);
  for (const b of BOSS_LEVELS) add('boss', String(b.level));
  for (const b of BREWS) add('brew', String(b.tier));
  for (const st of routeFor(o.plant.product, o.plant.installed)) {
    const cur = o.plant.tune?.[st.id] ?? '';
    if (cur.length < 3) for (const c of ['a', 'b']) add('tune', `${st.id}:${cur.length + 1}${c}`);
  }
  // More capacity is only worth it once the line carries all it can.
  if (fittedCount(o.plant) >= slotsOf(o.plant)) add('slot', 'line');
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
  const all = catalogue(owned);
  for (const p of all) {
    if (p.kind === 'product' || p.kind === 'module' || p.kind === 'rival' || p.kind === 'tune') continue;
    if (p.kind === 'level' && UPGRADE[p.id].tier > tier) continue;
    if (p.kind === 'station' && STATION[p.id].tier > tier) continue;
    if (p.kind === 'mk' && WORKSHOP[p.id].tier > tier) continue;
    if (p.kind === 'giga' && GIGA[p.id].tier > tier) continue;
    // HR and shareholders are the player's calls (no casino; auto-restart), not the headless lines'.
    // Beerbots too: their hangovers are a gamble a headless line does not take.
    if (p.kind === 'boss' || p.kind === 'brew' || (p.kind === 'robot' && p.id === 'beerbot') || (p.kind === 'crew' && (p.id === 'hr' || p.id === 'shareholder'))) continue;
    // People and robots cost money every week: a line takes one on only while its payroll stays under a fifth of what a week clears.
    if (p.kind === 'crew' || p.kind === 'robot') {
      const after = lineFor(applyPurchase(owned, p).plant, []);
      if (after.wages > 0.2 * after.lotSize * (after.margin - after.materialCost)) continue;
    }
    if (p.cost <= bank && (!best || p.cost < best.cost)) best = p;
  }
  // Parts are trades: a line takes one only where it leaves its week better than now (F-038). Cheapest first, and only
  // ones cheaper than the best other buy, so the search stays short.
  const parts = all.filter((p) => p.kind === 'module' && p.cost <= bank && (!best || p.cost < best.cost)).sort((a, b) => a.cost - b.cost);
  const now = weekValue(plant);
  for (const p of parts.slice(0, 12)) {
    const at = bestPlace(owned, p.id, now);
    if (at) return { ...p, at } as Purchase;
  }
  // Rivals and upgrade paths are trades too: only one that leaves the week better (cheapest first, a few at most).
  const stationBuys = all.filter((p) => (p.kind === 'rival' || p.kind === 'tune') && p.cost <= bank && (!best || p.cost < best.cost)).sort((a, b) => a.cost - b.cost);
  for (const p of stationBuys.slice(0, 4)) {
    const after = applyPurchase(owned, p).plant;
    if (p.kind === 'rival' && !routeFor(plant.product, plant.installed).some((x) => x.id === RIVAL[p.id].of)) continue;
    if (weekValue(after) > now) return p;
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
    case 'module': {
      const got = partsOf(after.plant).filter((x) => x.id === p.id).at(-1);
      const where = got?.at === PLANT_ROW ? 'in the plant row' : got?.at ? `on ${STATION[got.at]?.name ?? got.at}` : 'on the shelf';
      return `part ${MODULE[p.id].name}${got ? ` (${got.trait})` : ''} ${where}`;
    }
    case 'slot': return `capacity for part #${slotsOf(after.plant)}`;
    case 'rival': return `rival station ${RIVAL[p.id].name} in place of ${STATION[RIVAL[p.id].of].name}`;
    case 'boss': return `${BOSS_LEVELS[Number(p.id) - 1].name.toLowerCase()} (auto-restart for ${BOSS_LEVELS[Number(p.id) - 1].runs} runs)`;
    case 'brew': return `beerbot brew ${BREWS[Number(p.id) - 1].name}`;
    case 'tune': {
      const t = parseTune(p.id)!;
      const l = treeFor(STATION[t.station])[t.level - 1];
      return `${STATION[t.station].name} level ${t.level}: ${l[t.path].name}`;
    }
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
      // A copy comes with the trait the shop showed; it goes where asked (or, for a plant part, into the plant row) if it can.
      const n = copiesOf(plant, p.id);
      const uid = `${p.id}#${n + 1}`;
      const bought: Plant = { ...plant, parts: [...partsOf(plant), { uid, id: p.id, trait: nextTrait(owned, p.id) }] };
      const at = p.at ?? (MODULE[p.id]?.scope === 'plant' ? PLANT_ROW : undefined);
      return { ...owned, plant: (at && fitPart(bought, uid, at)) || bought };
    }
    case 'slot':
      return { ...owned, plant: { ...plant, slots: slotsOf(plant) + 1 } };
    case 'rival': {
      // A rival bought goes straight into its step.
      const x = RIVAL[p.id];
      return { ...owned, plant: { ...plant, rivals: [...(plant.rivals ?? []), p.id], chosen: { ...plant.chosen, [x.of]: p.id } } };
    }
    case 'brew':
      return { ...owned, plant: { ...plant, brew: Number(p.id) } };
    case 'boss': {
      const b = BOSS_LEVELS[Number(p.id) - 1];
      return { ...owned, plant: { ...plant, boss: { level: b.level, runs: b.runs } } };
    }
    case 'tune': {
      const t = parseTune(p.id)!;
      const cur = plant.tune?.[t.station] ?? '';
      const next = cur.slice(0, t.level - 1) + t.path + cur.slice(t.level);
      return { ...owned, plant: { ...plant, tune: { ...plant.tune, [t.station]: next } } };
    }
  }
}

/** Stations the next run will go through (handy for the UI). */
export const routeOf = (plant: Plant) => routeFor(plant.product, plant.installed);
