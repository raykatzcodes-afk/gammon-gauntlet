// The detail a run reports on top of the four book-keeping events (events.ts):
// what the plant was made of, how every week went station by station and dollar
// by dollar, what was bought, what was repaired, and how the run was graded.
// The MES stores each in a table of its own (server/db/migrations/007_run_detail.sql)
// and the dashboard's analytics read them.
//
// Every number on the wire is a whole number, so the same event goes over HTTP as
// JSON and over HSMS as SECS-II items without a float in it:
//   ...X10    a percentage times 10      (12.5% = 125)
//   ...Pm     a factor or chance per mille (0.85 = 850)
//   ...Ppm    a chance per million
//   ...Cents  dollars times 100

import { RIVALS, TUNES, tuneIds } from '../factory/rivals.ts';
import {
  BOSS_LEVELS, BREWS, EVENTS, GIGAS, KAIZENS, MATERIAL_IDS, OPTIONS, PRODUCT_IDS, ROBOTS, ROLES, SLOTS, STATION, STATION_IDS, STATIONS, UPGRADES, STANDARD,
  type MaterialId, type ProductId, type StationId,
} from '../factory/content.ts';
import type { FactoryRun, Line, LotResult } from '../factory/sim.ts';
import { COMBOS, MAX_SLOTS, MODULE, MODULES, PLANT_ROW, TRAIT } from '../factory/modules.ts';
import type { RunReview } from '../factory/review.ts';

/** module: a line module bought; fitted: one in a slot (qty = the slot, from 1); slots: the line's tool slots. */
export const ITEM_KINDS = ['level', 'station', 'mk', 'crew', 'robot', 'material', 'option', 'giga', 'workers', 'module', 'fitted', 'slots', 'rival', 'tune', 'boss', 'brew'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** One thing the plant owns: an improvement level, a bought station, a machine tier, staff, a robot, a qualified material... */
export interface PlantItem {
  kind: ItemKind;
  id: string;
  qty: number;
}

/** What the plant is made of. Sent with the first week of a run and again whenever it changed (something bought mid-run). */
export interface PlantReported {
  type: 'PLANT_REPORTED';
  runId: string;
  /** Weeks done when this was the plant: 0 = as the run started. */
  lotNo: number;
  product: ProductId;
  items: PlantItem[];
  at: number;
}

export interface StationWeek {
  id: StationId;
  /** Weeks of wear it carried into the week. */
  wear: number;
  /** Chance of a defect (a test: of failing a good set) for each set, per million. */
  ratePpm: number;
  /** Its machine tier, 1-3. */
  mk: number;
}

export const OUTCOMES = ['REWORKED', 'SCRAPPED', 'ESCAPED'] as const;

/** Sets that picked up the same fault at the same station and ended the same way. */
export interface Flow {
  madeAt: StationId;
  code: string;
  /** The defect class, '' when it has none (a test failing a good set). */
  cls: string;
  /** The station that caught it, '' when nothing did (a customer found it). */
  caughtAt: string;
  outcome: (typeof OUTCOMES)[number];
  count: number;
}

/** Everything about one week that LOT_COMPLETED leaves out. Sent right after it. */
export interface LotDetail {
  type: 'LOT_DETAIL';
  runId: string;
  lotNo: number;
  product: ProductId;
  material: MaterialId;
  sets: number;
  money: { sales: number; warranty: number; materials: number; wages: number };
  /** What a shipped set sold for, what one cost in parts and materials, what a return costs. */
  price: number;
  unitCostCents: number;
  returnCost: number;
  failureX10: number;
  rollingX10: number;
  /** The limits the week was judged against. */
  warnX10: number;
  shutdownX10: number;
  warning: boolean;
  shutdown: boolean;
  staff: { need: number; workers: number; onSite: number };
  /** `modules` (the fitted parts' upkeep) since migration 010; older clients leave it out. */
  payroll: { operators: number; crew: number; robots: number; modules?: number };
  /**
   * The parts fitted this week (since migration 010): `slot` numbers them from 1, `at` is the station or PLANT, the copy's
   * trait, and whether it worked. With the combos they made and the power drawn against the plant's supply.
   */
  modules?: { id: string; slot: number; at: string; trait: string; active: boolean }[];
  combos?: string[];
  power?: { supply: number; draw: number };
  /**
   * The bill of materials (since migration 011): each part of a set by the station that uses it (STOCK for the board
   * stock), its list price and what it cost this week, in cents a set. Older clients leave it out.
   */
  bom?: { station: string; listCents: number; costCents: number }[];
  /** Where the week's lot size came from: the base lot, then each factor on it. */
  throughput: { base: number; materialPm: number; automationPm: number; staffingPm: number; eventsPm: number; gigaPm: number };
  reworkPm: number;
  detectBoostPm: number;
  /** Events going on in the week, and the one announced for next week ('' = none). */
  events: { id: string; weeksLeft: number; target: string }[];
  news: string;
  /** What the servicers did after the week. */
  maintenance: { day: number; station: StationId; kind: 'repair' | 'service' }[];
  /** The part picked for every slot. */
  spec: { slot: string; option: string }[];
  stations: StationWeek[];
  flow: Flow[];
  at: number;
}

export const PURCHASE_KINDS = ['level', 'station', 'product', 'mk', 'material', 'option', 'giga', 'crew', 'robot', 'hire', 'module', 'slot', 'rival', 'tune', 'boss', 'brew'] as const;

export interface PurchaseMade {
  type: 'PURCHASE';
  runId: string;
  /** Weeks of the run done when it was bought. */
  lotNo: number;
  kind: (typeof PURCHASE_KINDS)[number];
  id: string;
  cost: number;
  /** The bank after paying. */
  bank: number;
  /** Bought while the line was running (false = between runs). */
  midRun: boolean;
  at: number;
}

/** The plant manager paid for a repair or a service (the servicers' own rounds are in LOT_DETAIL). */
export interface MaintenanceDone {
  type: 'MAINTENANCE';
  runId: string;
  lotNo: number;
  station: StationId;
  kind: 'repair' | 'service';
  cost: number;
  at: number;
}

export const GRADES = ['S', 'A', 'B', 'C', 'D'] as const;

/** The run review: how the run was graded and what it paid, sent when the run is over. */
export interface RunReviewed {
  type: 'RUN_REVIEWED';
  runId: string;
  grade: (typeof GRADES)[number];
  score: number;
  payout: number;
  weeks: number;
  money: { sales: number; materials: number; wages: number; warranty: number; profit: number };
  bestWeek: number;
  worstWeek: number;
  /** The share of sets that failed in the weeks that shut the line down (0 when it was stopped by hand). */
  shutdownFailureX10: number;
  /** The station that cost the run the most, '' when nothing went wrong. */
  topCause: string;
  topCauseLost: number;
  /** The points of each part of the score. */
  parts: { label: string; points: number; max: number }[];
  at: number;
}

export const HOLIDAY_CHOICES = ['casino', 'cash', 'hr'] as const;

/** A company holiday's answer: the casino, the cash prize, or HR's no-gambling cash prize. */
export interface HolidayChoice {
  type: 'HOLIDAY';
  runId: string;
  lotNo: number;
  choice: (typeof HOLIDAY_CHOICES)[number];
  /** The cash prize paid (0 for the casino). */
  cash: number;
  at: number;
}

/** One spin at the holiday roulette table, played with the bank. */
export interface RouletteSpin {
  type: 'SPIN';
  runId: string;
  lotNo: number;
  /** The bet as the table names it: red, odd, dozen-2, number-17... */
  bet: string;
  stake: number;
  /** Where the ball landed, 0-36. */
  landed: number;
  /** What the bank gained (negative: lost). */
  delta: number;
  at: number;
}

export type DetailEvent = PlantReported | LotDetail | PurchaseMade | MaintenanceDone | RunReviewed | HolidayChoice | RouletteSpin;
export const DETAIL_TYPES = ['PLANT_REPORTED', 'LOT_DETAIL', 'PURCHASE', 'MAINTENANCE', 'RUN_REVIEWED', 'HOLIDAY', 'SPIN'] as const;
/** A detail event, by its type: what the stores keep in the detail tables (one list, so a new type cannot be left out). */
export const isDetailEvent = (e: { type: string }): e is DetailEvent => (DETAIL_TYPES as readonly string[]).includes(e.type);

// ---- building them from a run ------------------------------------------------

const pm = (x: number) => Math.round(x * 1000);
const x10 = (pct: number) => Math.round(pct * 10);

/** The plant of a run as a list of what it owns. */
export function plantItems(run: Pick<FactoryRun, 'plant'>): PlantItem[] {
  const p = run.plant;
  const items: PlantItem[] = [];
  const add = (kind: ItemKind, id: string, qty: number) => {
    if (qty > 0) items.push({ kind, id, qty });
  };
  for (const [id, n] of Object.entries(p.levels)) add('level', id, n ?? 0);
  for (const id of p.installed) add('station', id, 1);
  for (const [id, n] of Object.entries(p.mk ?? {})) add('mk', id, n ?? 0);
  for (const [id, n] of Object.entries(p.crew ?? {})) add('crew', id, n ?? 0);
  for (const [id, n] of Object.entries(p.robots ?? {})) add('robot', id, n ?? 0);
  for (const id of p.materials ?? []) add('material', id, 1);
  for (const id of p.options ?? []) add('option', id, 1);
  for (const id of p.giga ?? []) add('giga', id, 1);
  if (p.workers !== undefined) add('workers', 'operator', p.workers);
  // Parts: copies owned of each, and how many of them are fitted.
  const copies = new Map<string, [number, number]>();
  for (const x of p.parts ?? []) {
    const c = copies.get(x.id) ?? [0, 0];
    copies.set(x.id, [c[0] + 1, c[1] + (x.at ? 1 : 0)]);
  }
  for (const [id, [n, on]] of copies) {
    add('module', id, n);
    add('fitted', id, on);
  }
  if (p.slots !== undefined) add('slots', 'line', p.slots);
  // Rivals: 1 = owned, on the shelf; 2 = standing in its step. Upgrade paths: 'CNC:ab', qty = levels bought.
  for (const id of p.rivals ?? []) add('rival', id, Object.values(p.chosen ?? {}).includes(id) ? 2 : 1);
  for (const [id, t] of Object.entries(p.tune ?? {})) if (t) add('tune', `${id}:${t}`, t.length);
  // The boss: its level as the id ('3' = site boss), the runs it has left to restart as qty (a retired one is not listed).
  if (p.boss && p.boss.runs > 0) add('boss', String(p.boss.level), p.boss.runs);
  // The beerbots' brew: its tier as the id, the beerbots pouring it as qty.
  if (p.robots?.beerbot) add('brew', String(p.brew ?? 1), p.robots.beerbot);
  return items.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

export function plantReported(run: Pick<FactoryRun, 'plant' | 'runId'>, lotNo: number, at: number): PlantReported {
  return { type: 'PLANT_REPORTED', runId: run.runId, lotNo, product: run.plant.product, items: plantItems(run), at };
}

/** The same faults of a week counted together: where each was made, what caught it and how the set ended. */
export function flowOf(sets: LotResult['sets']): Flow[] {
  const m = new Map<string, Flow>();
  for (const s of sets) {
    if (!s.defectAt || !s.code || s.outcome === 'GOOD') continue;
    const key = `${s.defectAt}|${s.code}|${s.caughtAt ?? ''}|${s.outcome}`;
    const f = m.get(key) ?? { madeAt: s.defectAt, code: s.code, cls: s.cls ?? '', caughtAt: s.caughtAt ?? '', outcome: s.outcome, count: 0 };
    f.count++;
    m.set(key, f);
  }
  return [...m.values()];
}

export interface WeekFacts {
  runId: string;
  product: ProductId;
  /** The line the week ran on. */
  line: Line;
  lot: LotResult;
  /** Each route station's wear going into the week, its defect chance for the week, and its machine tier. */
  stations: StationWeek[];
  spec: { slot: string; option: string }[];
  at: number;
}

export function lotDetail(w: WeekFacts): LotDetail {
  const { line, lot } = w;
  const t = line.throughput;
  return {
    type: 'LOT_DETAIL', runId: w.runId, lotNo: lot.lotNo, product: w.product, material: lot.material, sets: lot.sets.length,
    money: { ...lot.money },
    price: Math.round(lot.price), unitCostCents: Math.round(lot.unitCost * 100), returnCost: Math.round(lot.returnCost),
    failureX10: x10(lot.failurePct), rollingX10: x10(lot.rollingPct), warnX10: x10(line.warnPct), shutdownX10: x10(line.shutdownPct),
    warning: lot.warning, shutdown: lot.shutdown,
    staff: { ...lot.staff },
    payroll: { operators: Math.round(line.payroll.operators), crew: Math.round(line.payroll.crew), robots: Math.round(line.payroll.robots), modules: Math.round(line.payroll.modules) },
    modules: line.modules.fitted.slice(0, MAX_SLOTS).map((f, i) => ({ id: f.id, slot: i + 1, at: f.at, trait: f.trait, active: f.active })),
    combos: line.modules.combos.map((c) => c.id),
    power: { supply: line.modules.power.supply, draw: line.modules.power.draw },
    bom: line.costs.map((c) => ({ station: c.station ?? BOM_STOCK, listCents: Math.round(c.list * 100), costCents: Math.round(c.cost * 100) })),
    throughput: { base: Math.round(t.base), materialPm: pm(t.material), automationPm: pm(t.automation), staffingPm: pm(t.staffing), eventsPm: pm(t.events), gigaPm: pm(t.giga) },
    reworkPm: pm(line.reworkSuccess), detectBoostPm: pm(line.detectBoost),
    events: lot.events.map((e) => ({ id: e.id, weeksLeft: e.weeksLeft, target: e.station ?? e.material ?? '' })),
    news: lot.news?.id ?? '',
    maintenance: lot.maintenance.map((m) => ({ ...m })),
    spec: w.spec,
    stations: w.stations,
    flow: flowOf(lot.sets),
    at: w.at,
  };
}

/** The resolved build spec: the option of every slot, the standard one where nothing was picked. */
export function specOf(spec: Partial<Record<string, string>>): { slot: string; option: string }[] {
  return SLOTS.map((sl) => ({ slot: sl.id, option: spec[sl.id] ?? STANDARD[sl.id] }));
}

export function runReviewed(runId: string, r: RunReview, at: number): RunReviewed {
  const top = r.causes[0];
  return {
    type: 'RUN_REVIEWED', runId, grade: r.grade, score: Math.round(r.score), payout: Math.max(0, Math.round(r.payout)), weeks: r.weeks,
    money: { sales: Math.round(r.money.sales), materials: Math.round(r.money.materials), wages: Math.round(r.money.wages), warranty: Math.round(r.money.warranty), profit: Math.round(r.money.profit) },
    bestWeek: Math.round(r.bestWeek?.profit ?? 0), worstWeek: Math.round(r.worstWeek?.profit ?? 0),
    shutdownFailureX10: x10(r.shutdown?.failurePct ?? 0),
    topCause: top?.station ?? '', topCauseLost: Math.round(top?.lost ?? 0),
    parts: r.parts.slice(0, 8).map((p) => ({ label: p.label.slice(0, 32), points: Math.round(p.points), max: Math.round(p.max) })),
    at,
  };
}

// ---- checking one that came over the wire -------------------------------------

const RUN_ID = /^[A-Za-z0-9-]{1,40}$/;
const STATION_SET = new Set<string>(STATION_IDS);
/** The board stock's row in a bill of materials (it has no station). */
export const BOM_STOCK = 'STOCK';
const PRODUCT_SET = new Set<string>(PRODUCT_IDS);
const MATERIAL_SET = new Set<string>(MATERIAL_IDS);
const EVENT_SET = new Set<string>(EVENTS.map((e) => e.id));
const OPTION_SET = new Set<string>(OPTIONS.map((o) => o.id));
const SLOT_SET = new Set<string>(SLOTS.map((s) => s.id));
const MODULE_SET = new Set<string>(MODULES.map((x) => x.id));
const COMBO_SET = new Set<string>(COMBOS.map((c) => c.id));
const CODES = new Set<string>(STATIONS.flatMap((s) => s.defects.map((d) => d.code)));
const CLASSES = new Set<string>(['', ...STATIONS.flatMap((s) => s.defects.map((d) => d.cls ?? ''))]);
/** Every id something owned can have, by kind. */
const ITEM_IDS: Record<ItemKind | 'product' | 'hire' | 'slot', Set<string>> = {
  level: new Set(UPGRADES.map((u) => u.id)),
  station: STATION_SET,
  mk: STATION_SET,
  crew: new Set(ROLES.map((r) => r.id)),
  robot: new Set(ROBOTS.map((r) => r.id)),
  material: MATERIAL_SET,
  option: OPTION_SET,
  giga: new Set(GIGAS.map((g) => g.id)),
  workers: new Set(['operator']),
  product: PRODUCT_SET,
  hire: new Set(['worker']),
  module: MODULE_SET,
  fitted: MODULE_SET,
  slots: new Set(['line']),
  slot: new Set(['line']),
  rival: new Set(RIVALS.map((x) => x.id)),
  // A tune purchase is 'CNC:2b'; a plant item is the station with its paths as qty-less id 'CNC:ab'.
  tune: new Set(STATIONS.flatMap((s) => [...tuneIds(s), ...TUNES.filter(Boolean).map((t) => `${s.id}:${t}`)])),
  boss: new Set(BOSS_LEVELS.map((b) => String(b.level))),
  brew: new Set(BREWS.map((b) => String(b.tier))),
};
/** (Kaizens are not owned by the plant; listed so a new kind of id is noticed here.) */
void KAIZENS;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const intIn = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const list = (v: unknown, max: number, ok: (x: Rec) => boolean): v is Rec[] => Array.isArray(v) && v.length <= max && v.every((x) => isRec(x) && ok(x));
const ints = (o: unknown, keys: readonly string[], lo: number, hi: number) => isRec(o) && keys.every((k) => intIn(o[k], lo, hi));
const MONEY = 100_000_000;

/** Checks a detail event that came over the wire; null when it is not one, or not one we accept. */
export function parseDetail(raw: unknown): DetailEvent | null {
  if (!isRec(raw)) return null;
  const e = raw;
  if (typeof e.runId !== 'string' || !RUN_ID.test(e.runId) || !intIn(e.at, 0, 9e15)) return null;
  switch (e.type) {
    case 'PLANT_REPORTED': {
      const ok =
        intIn(e.lotNo, 0, 10000) && typeof e.product === 'string' && PRODUCT_SET.has(e.product) &&
        list(e.items, 400, (i) => typeof i.kind === 'string' && (ITEM_KINDS as readonly string[]).includes(i.kind) && typeof i.id === 'string' && ITEM_IDS[i.kind as ItemKind].has(i.id) && intIn(i.qty, 1, 100000));
      return ok ? (e as unknown as PlantReported) : null;
    }
    case 'LOT_DETAIL': {
      const ok =
        intIn(e.lotNo, 1, 10000) && typeof e.product === 'string' && PRODUCT_SET.has(e.product) &&
        typeof e.material === 'string' && MATERIAL_SET.has(e.material) && intIn(e.sets, 1, 1000) &&
        ints(e.money, ['sales', 'warranty', 'materials', 'wages'], 0, MONEY) &&
        intIn(e.price, 0, MONEY) && intIn(e.unitCostCents, 0, MONEY) && intIn(e.returnCost, 0, MONEY) &&
        intIn(e.failureX10, 0, 1000) && intIn(e.rollingX10, 0, 1000) && intIn(e.warnX10, 0, 1000) && intIn(e.shutdownX10, 0, 1000) &&
        typeof e.warning === 'boolean' && typeof e.shutdown === 'boolean' &&
        ints(e.staff, ['need', 'workers', 'onSite'], 0, 100000) && ints(e.payroll, ['operators', 'crew', 'robots'], 0, MONEY) &&
        ints(e.throughput, ['base', 'materialPm', 'automationPm', 'staffingPm', 'eventsPm', 'gigaPm'], 0, 1_000_000) &&
        intIn(e.reworkPm, 0, 1000) && intIn(e.detectBoostPm, -1000, 1000) &&
        ((e.payroll as Rec).modules === undefined || intIn((e.payroll as Rec).modules, 0, MONEY)) &&
        (e.modules === undefined ||
          list(e.modules, MAX_SLOTS, (x) =>
            typeof x.id === 'string' && MODULE_SET.has(x.id) && intIn(x.slot, 1, MAX_SLOTS) && typeof x.active === 'boolean' &&
            typeof x.trait === 'string' && x.trait in TRAIT &&
            typeof x.at === 'string' && (x.at === PLANT_ROW ? MODULE[x.id].scope === 'plant' : x.at in STATION && MODULE[x.id].scope === 'station'))) &&
        (e.combos === undefined || (Array.isArray(e.combos) && e.combos.length <= COMBOS.length * 4 && e.combos.every((c) => typeof c === 'string' && COMBO_SET.has(c)))) &&
        (e.power === undefined || ints(e.power, ['supply', 'draw'], 0, 10000)) &&
        (e.bom === undefined ||
          list(e.bom, STATION_IDS.length + 1, (x) => typeof x.station === 'string' && (x.station === BOM_STOCK || STATION_SET.has(x.station)) && intIn(x.listCents, 0, MONEY) && intIn(x.costCents, 0, MONEY))) &&
        list(e.events, 40, (x) => typeof x.id === 'string' && EVENT_SET.has(x.id) && intIn(x.weeksLeft, 0, 1000) && typeof x.target === 'string' && (x.target === '' || STATION_SET.has(x.target) || MATERIAL_SET.has(x.target))) &&
        typeof e.news === 'string' && (e.news === '' || EVENT_SET.has(e.news)) &&
        list(e.maintenance, 200, (x) => intIn(x.day, 0, 6) && typeof x.station === 'string' && STATION_SET.has(x.station) && (x.kind === 'repair' || x.kind === 'service')) &&
        list(e.spec, SLOTS.length, (x) => typeof x.slot === 'string' && SLOT_SET.has(x.slot) && typeof x.option === 'string' && OPTION_SET.has(x.option)) &&
        list(e.stations, STATION_IDS.length, (x) => typeof x.id === 'string' && STATION_SET.has(x.id) && intIn(x.wear, 0, 10000) && intIn(x.ratePpm, 0, 1_000_000) && intIn(x.mk, 1, 9)) &&
        list(e.flow, e.sets as number, (x) =>
          typeof x.madeAt === 'string' && STATION_SET.has(x.madeAt) && typeof x.code === 'string' && CODES.has(x.code) &&
          typeof x.cls === 'string' && CLASSES.has(x.cls) && typeof x.caughtAt === 'string' && (x.caughtAt === '' || STATION_SET.has(x.caughtAt)) &&
          (OUTCOMES as readonly unknown[]).includes(x.outcome) && intIn(x.count, 1, 1000));
      if (!ok) return null;
      const d = e as unknown as LotDetail;
      // No more faults than sets, and a fault nothing caught is an escape (and the other way round).
      if (d.flow.reduce((s, f) => s + f.count, 0) > d.sets) return null;
      if (d.flow.some((f) => (f.caughtAt === '') !== (f.outcome === 'ESCAPED'))) return null;
      return d;
    }
    case 'PURCHASE': {
      const ok =
        intIn(e.lotNo, 0, 10000) && typeof e.kind === 'string' && (PURCHASE_KINDS as readonly string[]).includes(e.kind) &&
        typeof e.id === 'string' && ITEM_IDS[e.kind as keyof typeof ITEM_IDS].has(e.id) &&
        intIn(e.cost, 0, 1_000_000_000) && intIn(e.bank, 0, 2_000_000_000) && typeof e.midRun === 'boolean';
      return ok ? (e as unknown as PurchaseMade) : null;
    }
    case 'MAINTENANCE': {
      const ok = intIn(e.lotNo, 0, 10000) && typeof e.station === 'string' && STATION_SET.has(e.station) && (e.kind === 'repair' || e.kind === 'service') && intIn(e.cost, 0, MONEY);
      return ok ? (e as unknown as MaintenanceDone) : null;
    }
    case 'RUN_REVIEWED': {
      const ok =
        (GRADES as readonly unknown[]).includes(e.grade) && intIn(e.score, 0, 100) && intIn(e.payout, 0, 1_000_000_000) && intIn(e.weeks, 0, 10000) &&
        isRec(e.money) && ints(e.money, ['sales', 'materials', 'wages', 'warranty'], 0, 2_000_000_000) && intIn(e.money.profit, -2_000_000_000, 2_000_000_000) &&
        intIn(e.bestWeek, -MONEY, MONEY) && intIn(e.worstWeek, -MONEY, MONEY) && intIn(e.shutdownFailureX10, 0, 1000) &&
        typeof e.topCause === 'string' && (e.topCause === '' || STATION_SET.has(e.topCause)) && intIn(e.topCauseLost, 0, 2_000_000_000) &&
        list(e.parts, 8, (x) => typeof x.label === 'string' && x.label.length <= 32 && intIn(x.points, 0, 100) && intIn(x.max, 0, 100));
      return ok ? (e as unknown as RunReviewed) : null;
    }
    case 'HOLIDAY': {
      const ok = intIn(e.lotNo, 0, 10000) && (HOLIDAY_CHOICES as readonly unknown[]).includes(e.choice) && intIn(e.cash, 0, 1_000_000) && (e.choice !== 'casino' || e.cash === 0);
      return ok ? (e as unknown as HolidayChoice) : null;
    }
    case 'SPIN': {
      const ok =
        intIn(e.lotNo, 0, 10000) && typeof e.bet === 'string' && /^[a-z0-9-]{1,16}$/.test(e.bet) && intIn(e.stake, 1, 2_000_000_000) &&
        intIn(e.landed, 0, 36) && intIn(e.delta, -2_000_000_000, 2_000_000_000) && (e.delta as number) >= -(e.stake as number);
      return ok ? (e as unknown as RouletteSpin) : null;
    }
    default:
      return null;
  }
}
