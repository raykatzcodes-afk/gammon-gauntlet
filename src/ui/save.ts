// The player's progress, kept in this browser: banked capital, permanent
// upgrade levels and the local high-score table.

import { UPGRADES, MAX_LEVEL, type Levels, type UpgradeId } from '../factory/content.ts';

export interface Score {
  shipped: number;
  lots: number;
  capital: number;
  upgradeLevels: number;
  at: number;
}

export interface Save {
  bank: number;
  levels: Levels;
  runs: number;
  scores: Score[];
  autoPick: boolean;
}

const KEY = 'gammon-gauntlet-save';
export const MAX_SCORES = 10;
export const EMPTY: Save = { bank: 0, levels: {}, runs: 0, scores: [], autoPick: true };

const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;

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
    const scores = Array.isArray(raw.scores)
      ? raw.scores.filter((s) => s && isCount(s.shipped) && isCount(s.lots) && isCount(s.capital) && isCount(s.at)).slice(0, MAX_SCORES)
      : [];
    return {
      bank: isCount(raw.bank) ? (raw.bank as number) : 0,
      levels,
      runs: isCount(raw.runs) ? (raw.runs as number) : 0,
      scores: scores.map((s) => ({ ...s, upgradeLevels: isCount(s.upgradeLevels) ? s.upgradeLevels : 0 })),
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
