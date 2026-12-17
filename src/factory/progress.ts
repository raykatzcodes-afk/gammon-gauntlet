// Spending capital on permanent upgrades between runs. Pure functions, used by
// the browser's upgrade shop and by the headless lines.

import { MAX_LEVEL, UPGRADES, upgradeCost, type Levels, type UpgradeId } from './content.ts';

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
