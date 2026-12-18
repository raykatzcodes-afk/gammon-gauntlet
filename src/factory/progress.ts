// Spending capital between runs: upgrade levels, stations and products. Pure
// functions, used by the browser's shop and by the headless lines.

import {
  CLASS_LABEL, MAX_LEVEL, PRODUCT, PRODUCTS, SHOP_STATIONS, STATION, UPGRADES, routeFor, upgradeCost,
  type DefectClass, type Levels, type ProductId, type StationId, type UpgradeId,
} from './content.ts';
import { coverage, lineFor, type Plant } from './sim.ts';

/** Everything a factory owns between runs. `plant.product` is what the next run builds. */
export interface Owned {
  plant: Plant;
  /** Products unlocked (classic is always there). */
  products: ProductId[];
}

export const NEW_FACTORY: Owned = { plant: { product: 'classic', levels: {}, installed: [] }, products: ['classic'] };

/** What the next level of an upgrade costs, or null when it is maxed. */
export function nextCost(levels: Levels, id: UpgradeId): number | null {
  const level = levels[id] ?? 0;
  return level >= MAX_LEVEL ? null : upgradeCost(id, level);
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
  | { kind: 'product'; id: ProductId; cost: number };

/**
 * What a headless line buys next with its bank, or null when nothing is worth it yet:
 *  1. a test station for a defect class its product barely catches (cheapest that helps most),
 *  2. the next product, once it can afford it with room to spare, and switches to it,
 *  3. otherwise the cheapest upgrade level or station that suits its product.
 */
export function nextPurchase(owned: Owned, bank: number): Purchase | null {
  const { plant } = owned;
  const tier = PRODUCT[plant.product].tier;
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
  for (const u of UPGRADES) {
    const cost = nextCost(plant.levels, u.id);
    if (u.tier <= tier && cost !== null && cost <= bank && (!best || cost < best.cost)) best = { kind: 'level', id: u.id, cost };
  }
  for (const s of SHOP_STATIONS) {
    if (s.tier <= tier && !plant.installed.includes(s.id) && s.price! <= bank && (!best || s.price! < best.cost)) {
      best = { kind: 'station', id: s.id, cost: s.price! };
    }
  }
  return best;
}

/** Applies a purchase (already checked affordable by nextPurchase). A new product becomes the one built. */
export function applyPurchase(owned: Owned, p: Purchase): Owned {
  const { plant } = owned;
  switch (p.kind) {
    case 'level':
      return { ...owned, plant: { ...plant, levels: { ...plant.levels, [p.id]: (plant.levels[p.id] ?? 0) + 1 } } };
    case 'station':
      return { ...owned, plant: { ...plant, installed: [...plant.installed, p.id] } };
    case 'product':
      return { products: [...owned.products, p.id], plant: { ...plant, product: p.id } };
  }
}

/** Stations the next run will go through (handy for the UI). */
export const routeOf = (plant: Plant) => routeFor(plant.product, plant.installed);
