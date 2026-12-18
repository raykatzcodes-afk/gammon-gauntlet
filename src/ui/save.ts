// The player's progress, kept in this browser: banked capital, permanent
// upgrade levels, stations bought, products unlocked, the product the next run
// builds, and the local high-score table.

import { UPGRADES, MAX_LEVEL, PRODUCT_IDS, SHOP_STATIONS, type Levels, type ProductId, type StationId, type UpgradeId } from '../factory/content.ts';
import type { Plant } from '../factory/sim.ts';

export interface Score {
  shipped: number;
  lots: number;
  capital: number;
  upgradeLevels: number;
  product: ProductId;
  at: number;
}

export interface Save {
  bank: number;
  levels: Levels;
  installed: StationId[];
  products: ProductId[];
  product: ProductId;
  runs: number;
  scores: Score[];
  autoPick: boolean;
}

const KEY = 'gammon-gauntlet-save';
export const MAX_SCORES = 10;
export const EMPTY: Save = { bank: 0, levels: {}, installed: [], products: ['classic'], product: 'classic', runs: 0, scores: [], autoPick: true };

const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
const isProduct = (p: unknown): p is ProductId => typeof p === 'string' && (PRODUCT_IDS as readonly string[]).includes(p);
const BUYABLE = new Set(SHOP_STATIONS.map((s) => s.id));

export const plantOf = (s: Save): Plant => ({ product: s.product, levels: s.levels, installed: s.installed });

/** Reads the save, dropping anything that does not look right (a hand-edited or old save). */
export function loadSave(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (!raw || typeof raw !== 'object') return EMPTY;
    const levels: Levels = {};
    for (const u of UPGRADES) {
      const n = raw.levels?.[u.id as UpgradeId];
      if (isCount(n)) levels[u.id] = Math.min(MAX_LEVEL, n as number);
    }
    const installed = Array.isArray(raw.installed) ? [...new Set(raw.installed.filter((id) => typeof id === 'string' && BUYABLE.has(id)))] : [];
    const products: ProductId[] = ['classic', ...(Array.isArray(raw.products) ? raw.products.filter((p) => isProduct(p) && p !== 'classic') : [])];
    const scores = Array.isArray(raw.scores)
      ? raw.scores.filter((s) => s && isCount(s.shipped) && isCount(s.lots) && isCount(s.capital) && isCount(s.at)).slice(0, MAX_SCORES)
      : [];
    return {
      bank: isCount(raw.bank) ? (raw.bank as number) : 0,
      levels,
      installed,
      products: [...new Set(products)],
      product: isProduct(raw.product) && products.includes(raw.product) ? raw.product : 'classic',
      runs: isCount(raw.runs) ? (raw.runs as number) : 0,
      scores: scores.map((s) => ({ ...s, upgradeLevels: isCount(s.upgradeLevels) ? s.upgradeLevels : 0, product: isProduct(s.product) ? s.product : 'classic' })),
      autoPick: raw.autoPick !== false,
    };
  } catch {
    return EMPTY;
  }
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Storage blocked or full: progress lasts until the tab closes.
  }
}

/** Adds a run to the table; returns the new table and the run's rank (1-based, or null if it did not make it). */
export function addScore(scores: readonly Score[], s: Score): { scores: Score[]; rank: number | null } {
  const all = [...scores, s].sort((a, b) => b.shipped - a.shipped || a.at - b.at).slice(0, MAX_SCORES);
  const i = all.indexOf(s);
  return { scores: all, rank: i < 0 ? null : i + 1 };
}
