// The player's progress, kept in this browser: banked capital, permanent
// upgrade levels, stations bought, products unlocked, the product the next run
// builds, workshop Mk tiers, materials, staff, the shop's current deals, and
// the local high-score table.

import { WEEKS_KEPT } from './survival.ts';
import {
  BOSS_LEVELS, BREWS, GIGA, MATERIAL_IDS, MAX_LEVEL, MAX_MK, OPTION, PRODUCT_IDS, ROBOTS, ROLES, SHOP_STATIONS, SLOTS, STAFF, STATION, UPGRADES, WORKSHOPS,
  type Boss, type Crew, type Fleet, type GigaId, type Levels, type MaterialId, type Mk, type OptionId, type ProductId, type Spec, type StationId, type UpgradeId,
} from '../factory/content.ts';
import type { OwnedPart, Plant } from '../factory/sim.ts';
import { listPrice, staffNeeded, type Deal } from '../factory/progress.ts';
import { MAX_SLOTS, MODULE, PLANT_ROW, START_SLOTS, TRAIT, type ModuleId } from '../factory/modules.ts';
import { RIVAL, type RivalId } from '../factory/rivals.ts';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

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
  /** Bought stations taken off the line: free to put back (the line builder). */
  stored: StationId[];
  products: ProductId[];
  product: ProductId;
  runs: number;
  scores: Score[];
  autoPick: boolean;
  mk: Mk;
  workers: number;
  materials: MaterialId[];
  /** The material the next week starts on. */
  material: MaterialId;
  deals: Deal[];
  /** Go straight on to the next week instead of stopping at the weekly report. */
  autoWeek: boolean;
  /** With a shareholder: when a run ends, the next one starts by itself. */
  autoRestart: boolean;
  giga: GigaId[];
  /** Part options qualified. */
  options: OptionId[];
  /** The option each slot starts the next week on. */
  spec: Spec;
  /** Engineers, managers, technicians and inspectors (operators are `workers`). */
  crew: Crew;
  robots: Fleet;
  /** Materials and part options qualified at some point: restocking one after a shutdown costs less. */
  known: string[];
  /** Parts bought (each copy with its trait and where it is fitted) and how many the line can carry. */
  parts: OwnedPart[];
  slots: number;
  /** Rival stations bought, the one standing in each step, and the upgrade paths bought (rivals.ts). */
  rivals: RivalId[];
  chosen: Partial<Record<StationId, RivalId>>;
  tune: Partial<Record<StationId, string>>;
  /** Modules the player has seen in the bin since they unlocked (the rest wear a NEW tag). */
  seenModules: ModuleId[];
  /** The boss: Auto-restart for the runs it has left (content.ts BOSS_LEVELS). */
  boss?: Boss;
  /** The beerbots' brew, BREWS tier (missing = 1). */
  brew?: number;
  /** Weeks survived: the longest run ever, and the last runs' weeks (oldest first), for the record chase (survival.ts). */
  bestWeeks: number;
  weeks: number[];
}

const KEY = 'gammon-gauntlet-save';
export const MAX_SCORES = 10;
export const EMPTY: Save = {
  bank: 0, levels: {}, installed: [], products: ['classic'], product: 'classic', runs: 0, scores: [], autoPick: true,
  mk: {}, workers: STAFF.start, materials: ['wood'], material: 'wood', deals: [], autoWeek: false, autoRestart: false, giga: [], options: [], spec: {},
  crew: {}, robots: {}, known: [], stored: [], parts: [], slots: START_SLOTS, seenModules: [], rivals: [], chosen: {}, tune: {},
  bestWeeks: 0, weeks: [],
};

const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
const isProduct = (p: unknown): p is ProductId => typeof p === 'string' && (PRODUCT_IDS as readonly string[]).includes(p);
const BUYABLE = new Set(SHOP_STATIONS.map((s) => s.id));

export const plantOf = (s: Save): Plant => ({
  product: s.product, levels: s.levels, installed: s.installed, mk: s.mk, workers: s.workers, materials: s.materials,
  giga: s.giga, options: s.options, crew: s.crew, robots: s.robots, parts: s.parts, slots: s.slots,
  rivals: s.rivals, chosen: s.chosen, tune: s.tune, boss: s.boss, brew: s.brew,
});
const isMaterial = (m: unknown): m is MaterialId => typeof m === 'string' && (MATERIAL_IDS as readonly string[]).includes(m);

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
    const mk: Mk = {};
    for (const w of WORKSHOPS) {
      const n = raw.mk?.[w.id];
      if (isCount(n) && (n as number) >= 1) mk[w.id] = Math.min(MAX_MK, n as number);
    }
    const materials: MaterialId[] = [...new Set<MaterialId>(['wood', ...(Array.isArray(raw.materials) ? raw.materials.filter(isMaterial) : [])])];
    const product = isProduct(raw.product) && products.includes(raw.product) ? raw.product : 'classic';
    // A save from before staffing: hire exactly what its line needs.
    const workers = isCount(raw.workers) && (raw.workers as number) >= 1
      ? (raw.workers as number)
      : Math.max(STAFF.start, staffNeeded({ product, levels, installed, mk }));
    const strings = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === 'string'))] : []);
    const giga = strings(raw.giga).filter((g) => g in GIGA) as GigaId[];
    const options = strings(raw.options).filter((o) => o in OPTION && OPTION[o].unlockCost > 0);
    const spec: Spec = {};
    for (const sl of SLOTS) {
      const id = raw.spec?.[sl.id];
      if (typeof id === 'string' && OPTION[id]?.slot === sl.id && (OPTION[id].unlockCost === 0 || options.includes(id))) spec[sl.id] = id;
    }
    const crew: Crew = {};
    for (const r of ROLES) {
      const n = raw.crew?.[r.id];
      if (isCount(n) && (n as number) > 0) crew[r.id] = Math.min(r.max, n as number);
    }
    const robots: Fleet = {};
    for (const r of ROBOTS) {
      const n = raw.robots?.[r.id];
      if (isCount(n) && (n as number) > 0) robots[r.id] = Math.min(r.max, n as number);
    }
    const slots = isCount(raw.slots) ? Math.max(START_SLOTS, Math.min(MAX_SLOTS, raw.slots as number)) : START_SLOTS;
    // Parts: known ids and traits, unique uids, fitted only at a station of the catalogue or the plant row, no more
    // fitted than the line carries. Where exactly a part may sit is checked again by the sim (an idle part says why).
    const parts: OwnedPart[] = [];
    let fitted = 0;
    for (const x of Array.isArray(raw.parts) ? raw.parts : []) {
      if (!x || typeof x.uid !== 'string' || typeof x.id !== 'string' || !(x.id in MODULE) || !(x.trait in TRAIT)) continue;
      if (parts.some((p) => p.uid === x.uid) || parts.length >= 200) continue;
      const placeOk = typeof x.at === 'string' && (x.at === PLANT_ROW ? MODULE[x.id].scope === 'plant' : x.at in STATION && MODULE[x.id].scope === 'station');
      const at = placeOk && fitted < slots ? (x.at as string) : undefined;
      if (at) fitted++;
      parts.push({ uid: x.uid.slice(0, 40), id: x.id as ModuleId, trait: x.trait, ...(at ? { at } : {}) });
    }
    // Rivals: known ids, each standing only in its own step. Upgrade paths: one a or b a level, three levels at most.
    const rivals = strings(raw.rivals).filter((x) => x in RIVAL) as RivalId[];
    const chosen: Partial<Record<StationId, RivalId>> = {};
    for (const [st, x] of Object.entries(isObj(raw.chosen) ? raw.chosen : {})) {
      if (typeof x === 'string' && rivals.includes(x) && RIVAL[x].of === st) chosen[st] = x;
    }
    const tune: Partial<Record<StationId, string>> = {};
    for (const [st, t] of Object.entries(isObj(raw.tune) ? raw.tune : {})) {
      if (st in STATION && typeof t === 'string' && /^[ab]{1,3}$/.test(t)) tune[st] = t;
    }
    // The boss: a known level and the runs it has left (never more than that level's).
    const rb = isObj(raw.boss) ? (raw.boss as Partial<Boss>) : null;
    const lvl = rb && BOSS_LEVELS.find((b) => b.level === rb.level);
    const boss = lvl && isCount(rb.runs) && rb.runs! <= lvl.runs ? { level: lvl.level, runs: rb.runs! } : undefined;
    // The brew: a known tier above the first (the first is the default).
    const brew = Number.isInteger(raw.brew) && (raw.brew as number) > 1 && (raw.brew as number) <= BREWS.length ? (raw.brew as number) : undefined;
    const pastWeeks = (Array.isArray(raw.weeks) ? raw.weeks : []).filter((w): w is number => isCount(w) && w <= 100000).slice(-WEEKS_KEPT);
    const base = {
      bestWeeks: 0, weeks: [] as number[],
      rivals, chosen, tune, boss, brew,
      parts, slots, seenModules: strings(raw.seenModules).filter((x) => x in MODULE),
      crew, robots, known: strings(raw.known).filter((k) => k in OPTION || (MATERIAL_IDS as readonly string[]).includes(k)),
      bank: 0, levels, installed, products: [...new Set(products)], product, runs: 0, scores: [], autoPick: true, mk, workers, materials,
      material: 'wood' as MaterialId, deals: [], autoWeek: false, autoRestart: false, giga, options, spec,
    };
    const deals = Array.isArray(raw.deals)
      ? raw.deals.filter(
          (d): d is Deal =>
            !!d && typeof d.kind === 'string' && typeof d.id === 'string' && isCount(d.pct) && d.pct > 0 && d.pct < 100 &&
            listPrice({ plant: { ...base, materials }, products: base.products }, d.kind, d.id) !== null,
        ).slice(0, 5)
      : [];
    return {
      ...base,
      deals,
      material: isMaterial(raw.material) && materials.includes(raw.material) ? raw.material : 'wood',
      autoWeek: raw.autoWeek === true,
      autoRestart: raw.autoRestart === true,
      bank: isCount(raw.bank) ? (raw.bank as number) : 0,
      levels,
      installed,
      stored: Array.isArray(raw.stored) ? [...new Set(raw.stored.filter((id) => typeof id === 'string' && BUYABLE.has(id) && !installed.includes(id)))] : [],
      runs: isCount(raw.runs) ? (raw.runs as number) : 0,
      scores: scores.map((s) => ({ ...s, upgradeLevels: isCount(s.upgradeLevels) ? s.upgradeLevels : 0, product: isProduct(s.product) ? s.product : 'classic' })),
      autoPick: raw.autoPick !== false,
      // An older save has no record yet: its high-score table knows the longest of its best runs.
      weeks: pastWeeks,
      bestWeeks: Math.max(isCount(raw.bestWeeks) ? (raw.bestWeeks as number) : 0, ...pastWeeks, ...scores.map((s) => (isCount(s.lots) ? s.lots : 0))),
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
