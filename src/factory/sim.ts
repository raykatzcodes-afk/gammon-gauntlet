// The factory rules. A run makes lots of one product until quality gets so
// bad the factory shuts down (a quality hold). Everything random comes from a
// seeded RNG, so a run replays exactly from its seed: the tests, the browser
// and the headless lines (tools/line.ts) all use this same code.
//
// How one set goes down its route (content.ts routeFor), station by station:
//   process  may give the set a defect of some class (at most one per set)
//   test     catches the set's defect with its chance for that class (0 if it
//            does not cover the class); a good set may be false-failed. A
//            caught set goes to rework, which saves it or scraps it. Rework is
//            easy when the test sits right after the step that made the fault,
//            and rarely works on an electronics fault once it is potted. A
//            false-failed set usually passes its retest.
//   aid      nothing happens; it makes other stations better (see lineFor)
//   PACK     the packing station's own label scan catches `packCheck` of its
//            own defects (repacked)
// A defect no test catches ESCAPES to a customer and comes back as a return.
// Failures = scrapped + escaped. When the failure rate over the last three lots
// reaches the shutdown limit, the run is over.
//
// Time goes week by week: one lot is one week. Each week the plant picks a
// material (wood, polymer, aluminium, gem), pays wages and material, and may be
// hit by an event (a tariff, a supplier going down, a breakdown, a rush order...)
// that lasts a few weeks. How many sets a week makes depends on the material,
// the workshops' Mk (automation) and whether the line has the staff it needs.

import {
  FAB_CHAIN, FAB_FEEDS, OWN_SILICON, BEER_CAP, BEER_MAX, BEER_RISK, BEER_SAFE, BREWS,
  BASE, basePrice, CREW, ELECTRONICS_AREAS, EVENT, EVENT_CHANCE, EVENTS, GIGA, KAIZEN, KAIZEN_EVERY, KAIZENS, LOOKBACK_LOTS, MATERIAL, MATERIALS, MK_DEFECTS, MK_THROUGHPUT,
  OPTION, OPTIONS, POTTED_CLASSES, PRODUCT, ROBOTS, ROLES, SERVICE, SLOTS, TIER_PRICE, WORK_DAYS, STAFF, STANDARD, STATION, UPGRADES, WORKSHOPS, routeFor,
  type Boss, type Crew, type DefectClass, type EventId, type Fleet, type Giga, type GigaId, type KaizenId, type Levels, type Material, type MaterialId, type Mk, type OptionId, type PartOption, type Product, type ProductId, type SlotId, type Spec,
  type Station, type StationId, type WorkshopId,
} from './content.ts';
import { pick, type Rng } from './rng.ts';
import {
  BASE_POWER, BROWNOUT, combosOf, fitsStation, MODULE, PLANT_ROW, PLANT_SOCKETS, withTrait,
  type ComboHit, type LineModule, type ModuleFx, type ModuleId, type TraitId,
} from './modules.ts';
import { RIVAL, TAKT_CAP, tuneFx, type RivalId } from './rivals.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { lotDetail, plantItems, plantReported, specOf } from '../telemetry/detail.ts';

/** What the plant owns going into a run: the product it builds, upgrade levels and stations bought. */
export interface Plant {
  product: ProductId;
  levels: Levels;
  installed: readonly StationId[];
  /** Workshop Mk tiers (missing = Mk I). */
  mk?: Mk;
  /** Workers on the payroll (missing = exactly what the line needs). */
  workers?: number;
  /** Materials qualified (missing = walnut only). */
  materials?: readonly MaterialId[];
  /** Giga projects built. */
  giga?: readonly GigaId[];
  /** Part options qualified, beyond each slot's standard one. */
  options?: readonly OptionId[];
  /** Engineers, managers, technicians and inspectors on the payroll (operators are `workers`). */
  crew?: Crew;
  /** Robots owned, by kind. */
  robots?: Fleet;
  /** Parts owned (modules.ts): each copy with its trait, and where it is fitted (a station, the plant row, or the shelf). */
  parts?: readonly OwnedPart[];
  /** How many parts the line can carry in all (missing = START_SLOTS). */
  slots?: number;
  /** Rival stations bought (rivals.ts). */
  rivals?: readonly RivalId[];
  /** The rival standing in each step, by the step's id (missing = the standard station). */
  chosen?: Partial<Record<StationId, RivalId>>;
  /** Upgrade paths bought, by station: one letter a level ('ab' = level 1 path a, level 2 path b). */
  tune?: Partial<Record<StationId, string>>;
  /** The boss (content.ts BOSS_LEVELS): Auto-restart for the runs it has left. Stays when the plant shuts down. */
  boss?: Boss;
  /** The beerbots' brew, BREWS tier (missing = 1). */
  brew?: number;
}

/** A copy of a part the plant owns. */
export interface OwnedPart {
  /** `${id}#${n}`: n counts the copies of that part ever bought. */
  uid: string;
  id: ModuleId;
  trait: TraitId;
  /** A station, PLANT_ROW, or missing: on the shelf. */
  at?: string;
}

function copyPlant(p: Plant): Plant {
  return {
    product: p.product, levels: { ...p.levels }, installed: [...p.installed], mk: { ...p.mk }, workers: p.workers,
    materials: p.materials ? [...p.materials] : undefined, giga: p.giga ? [...p.giga] : undefined,
    options: p.options ? [...p.options] : undefined, crew: { ...p.crew }, robots: { ...p.robots },
    parts: p.parts ? p.parts.map((x) => ({ ...x })) : undefined, slots: p.slots,
    rivals: p.rivals ? [...p.rivals] : undefined, chosen: p.chosen ? { ...p.chosen } : undefined, tune: p.tune ? { ...p.tune } : undefined,
    boss: p.boss ? { ...p.boss } : undefined,
    brew: p.brew,
  };
}

/**
 * The beerbots: how many the plant has, how many pour (HR allows one), the brew, and the week's chance that the line
 * has had too much (a tipsy week or a hangover day). Parts with beerRisk change the chance.
 */
export function beerOf(plant: Plant, route?: readonly Station[]): { bots: number; poured: number; brew: (typeof BREWS)[number]; chance: number } {
  const bots = plant.robots?.beerbot ?? 0;
  const poured = Math.min(bots, (plant.crew?.hr ?? 0) > 0 ? 1 : BEER_MAX);
  const brew = BREWS[Math.min(BREWS.length, Math.max(1, plant.brew ?? 1)) - 1];
  const over = Math.max(0, poured - BEER_SAFE);
  const parts = over > 0 ? moduleFx(plant, route).reduce((p, x) => p * (x.beerRisk ?? 1), 1) : 1;
  return { bots, poured, brew, chance: Math.min(BEER_CAP, over * BEER_RISK * brew.risk * parts) };
}

const gigasOf = (plant: Plant): Giga[] => (plant.giga ?? []).map((g) => GIGA[g]);
const gigaProd = (plant: Plant, f: (g: Giga) => number | undefined) => gigasOf(plant).reduce((p, g) => p * (f(g) ?? 1), 1);

/** A fitted part: where it is, its effects (its trait applied), and whether it works, with the reason when it does not. */
export interface Placed {
  part: OwnedPart;
  module: LineModule;
  fx: ModuleFx;
  at: string;
  active: boolean;
  /** Why it does nothing ('' when it works). */
  why: string;
}

/** Sockets at a place: the plant row has PLANT_SOCKETS; a machine one per Mk tier, a test two, any other station one. */
export function socketsAt(plant: Plant, at: string): number {
  if (at === PLANT_ROW) return PLANT_SOCKETS;
  const st = STATION[at];
  if (!st) return 0;
  if (WORKSHOPS.some((w) => w.id === at)) return mkOf(plant, at as WorkshopId);
  return st.kind === 'test' ? 2 : 1;
}

/**
 * Every fitted part, and which of them work. A station part works on a station of the route that it fits; a part
 * that needs a layer of the software stack (an MES needs a SECS/GEM host, an ERP an MES) works only when that layer
 * is in the plant row and working itself.
 */
export function placedOf(plant: Plant, route: readonly Station[] = routeFor(plant.product, plant.installed)): Placed[] {
  const onRoute = new Set(route.map((s) => s.id));
  const fitted = (plant.parts ?? []).filter((p) => p.at && MODULE[p.id]);
  const plantRow = fitted.filter((p) => p.at === PLANT_ROW).map((p) => MODULE[p.id]);
  const works = (x: LineModule, seen = 0): boolean => {
    if (!x.needs) return true;
    const under = plantRow.find((y) => y.group === x.needs);
    return !!under && seen < 4 && works(under, seen + 1);
  };
  return fitted.map((part) => {
    const module = MODULE[part.id];
    const at = part.at!;
    let why = '';
    if (module.scope === 'plant' && at !== PLANT_ROW) why = 'belongs in the plant row';
    else if (module.scope === 'station' && at === PLANT_ROW) why = 'belongs on a station';
    else if (module.scope === 'station' && !onRoute.has(at as StationId)) why = 'its station is not on this week\'s line';
    else if (module.scope === 'station' && !fitsStation(module, STATION[at])) why = 'does not fit this station';
    else if (!works(module)) why = `needs ${GROUP_NAME[module.needs!]} working in the plant row`;
    return { part, module, fx: withTrait(module, part.trait), at, active: why === '', why };
  });
}
const GROUP_NAME = { erp: 'an ERP', mes: 'an MES', host: 'a SECS/GEM host', bi: 'a BI tool' } as const;

/** The combos the working parts make on this route. */
export const combosFor = (placed: readonly Placed[], route: readonly Station[]): ComboHit[] =>
  combosOf(placed.filter((p) => p.active).map((p) => ({ uid: p.part.uid, module: p.module, trait: p.part.trait, at: p.at })), route);

/**
 * The parts placed on a route, the working ones, their combos and the station mods, worked out once for a plant and
 * a route. lineFor asks for them four times (itself, powerOf, moduleFx and staffNeed): on a line of 100+ stations
 * that was most of a run's time (F-045). Kept for the last (plant, route) pair only, by identity; routeFor makes a
 * new route each call, so the answer never outlives the lineFor that asked.
 */
let partsMemo: { plant: Plant; route: readonly Station[]; v: { placed: Placed[]; working: Placed[]; combos: ComboHit[]; mods: StationMod[] } } | null = null;
function partsOn(plant: Plant, route: readonly Station[]) {
  if (partsMemo && partsMemo.plant === plant && partsMemo.route === route) return partsMemo.v;
  const placed = placedOf(plant, route);
  const v = { placed, working: placed.filter((p) => p.active), combos: combosFor(placed, route), mods: stationMods(plant, route) };
  partsMemo = { plant, route, v };
  return v;
}

/** Power the working parts draw and what the plant can supply, in ⚡. Over the supply, the line browns out. */
export function powerOf(plant: Plant, route?: readonly Station[]): { supply: number; draw: number; over: number } {
  const r = route ?? routeFor(plant.product, plant.installed);
  const { working, combos, mods } = partsOn(plant, r);
  const fx = [...working.map((p) => p.fx), ...combos.map((c) => c.fx), ...mods.map((m) => m.fx)];
  const supply = BASE_POWER + fx.reduce((s, x) => s + ((x.power ?? 0) < 0 ? -x.power! : 0), 0);
  const draw = fx.reduce((s, x) => s + Math.max(0, x.power ?? 0), 0);
  return { supply, draw, over: Math.max(0, draw - supply) };
}

/** A rival standing in a step, or an upgrade path bought for it: what it does to that station. */
export interface StationMod {
  at: StationId;
  src: 'rival' | 'tune' | 'station';
  id: string;
  fx: ModuleFx;
}

/** The rival in a step (owned and meant for it), if any. */
export const rivalAt = (plant: Plant, id: StationId) => {
  const r = plant.chosen?.[id];
  return r && RIVAL[r]?.of === id && (plant.rivals ?? []).includes(r) ? RIVAL[r] : undefined;
};

/** The rivals standing in the route's steps and the upgrade paths bought for its stations. */
export function stationMods(plant: Plant, route: readonly Station[]): StationMod[] {
  const out: StationMod[] = [];
  for (const st of route) {
    if (st.fx) out.push({ at: st.id, src: 'station', id: st.id, fx: st.fx });
    const r = rivalAt(plant, st.id);
    if (r) out.push({ at: st.id, src: 'rival', id: r.id, fx: r });
    const t = plant.tune?.[st.id];
    tuneFx(st, t).forEach((fx, i) => out.push({ at: st.id, src: 'tune', id: `${st.id}:${i + 1}${t![i]}`, fx }));
  }
  if (ownSilicon(route)) out.push({ at: FAB_FEEDS, src: 'station', id: 'OWN_SILICON', fx: OWN_SILICON });
  return out;
}

/** The whole wafer fab stands on this route: the plant makes its own chips. */
export function ownSilicon(route: readonly Station[]): boolean {
  const on = new Set(route.map((s) => s.id));
  return on.has(FAB_FEEDS) && FAB_CHAIN.every((id) => on.has(id));
}

/** The line-wide effects of the working parts and their combos, and of every robot that has some (once per robot owned). */
const moduleFx = (plant: Plant, route?: readonly Station[]): ModuleFx[] => {
  const r = route ?? routeFor(plant.product, plant.installed);
  const { working, combos, mods } = partsOn(plant, r);
  return [
    ...working.map((p) => p.fx),
    ...combos.map((c) => c.fx),
    ...mods.map((m) => m.fx),
    ...ROBOTS.flatMap((rb) => (rb.fx ? Array.from({ length: plant.robots?.[rb.id] ?? 0 }, () => rb.fx as ModuleFx) : [])),
  ];
};

export const CLASSIC_PLANT: Plant = { product: 'classic', levels: {}, installed: [] };

/** Something happening this week, and how many weeks it has left (this one included). */
export interface ActiveEvent {
  id: EventId;
  weeksLeft: number;
  material?: MaterialId;
  station?: StationId;
}

/** What changes week to week: the board material, the part options in use and the events going on. */
export interface Week {
  material: MaterialId;
  /** The option picked for each slot (missing = the standard one). */
  spec?: Spec;
  events: readonly ActiveEvent[];
}

export const NORMAL_WEEK: Week = { material: 'wood', events: [] };

export const mkOf = (plant: Plant, w: WorkshopId) => plant.mk?.[w] ?? 1;

/** A material the plant has qualified and has the machines for. */
export function canUse(plant: Plant, id: MaterialId): boolean {
  const owned = plant.materials ?? ['wood'];
  return owned.includes(id) && MATERIAL[id].needs.every((n) => mkOf(plant, n.workshop) >= n.mk);
}

/** A part option the plant has qualified and has the tools for. */
export function canUseOption(plant: Plant, id: OptionId): boolean {
  const o = OPTION[id];
  if (!o) return false;
  const owned = o.unlockCost === 0 || (plant.options ?? []).includes(id);
  return owned && o.needs.every((n) => mkOf(plant, n.workshop) >= n.mk);
}

/** Mk steps above I across the machines that stand on this route. */
export function mkSteps(route: readonly Station[], plant: Plant): number {
  const on = new Set(route.map((s) => s.id));
  return WORKSHOPS.reduce((s, w) => s + (on.has(w.id) ? mkOf(plant, w.id) - 1 : 0), 0);
}

/** Operators the route needs; automation (Mk tiers, a lights-out factory) cuts it. */
export function staffNeed(route: readonly Station[], plant: Plant): number {
  const raw = route.reduce((s, st) => s + (st.kind === 'process' ? STAFF.perProcess : st.kind === 'test' ? STAFF.perTest : STAFF.perAid), 0);
  const steps = mkSteps(route, plant);
  // Each cobot arm takes over one operator's station.
  const modules = moduleFx(plant, route).reduce((s, x) => s + (x.staff ?? 0), 0);
  return Math.max(1, Math.ceil(raw * Math.max(0.4, 1 - STAFF.mkSaving * steps) * gigaProd(plant, (g) => g.staffMult)) - (plant.robots?.cobot ?? 0) + modules);
}

/** One line of a set's cost: the board stock or the parts used at a station. */
export interface CostLine {
  station: StationId | null;
  name: string;
  cost: number;
  /** Its list price, before events, giga projects, parts and robots move it (costReasons names them). */
  list: number;
  /** The build-spec option it is, when it is one. */
  pick?: string;
}

/** The board stock's key in costReasons (it has no station). */
export const STOCK_KEY = 'STOCK';

/**
 * What moves each part of a set off its list price this week, by name: events, giga projects, the parts, rivals and
 * robots on the line. Keyed by the station that uses the part (STOCK_KEY for the board stock). Kept out of lineFor,
 * which the shop's searches call thousands of times: only the bill of materials asks for the names.
 */
export function costReasons(plant: Plant, week: Week = NORMAL_WEEK): Map<string, string[]> {
  const route = routeFor(plant.product, plant.installed, week.material);
  const { working, combos, mods } = partsOn(plant, route);
  const bots = plant.robots ?? {};
  const evs = week.events.map((e) => ({ ...e, def: EVENT[e.id] }));
  const gigas = gigasOf(plant);
  const moves = (mult: number | undefined) => mult !== undefined && Math.abs(mult - 1) > 1e-9;
  const all = evs.filter((e) => moves(e.def.allCostMult)).map((e) => e.def.name);
  const line = [
    ...working.filter((p) => moves(p.fx.partsMult)).map((p) => p.module.name),
    ...combos.filter((c) => moves(c.fx.partsMult)).map((c) => c.name),
    ...mods
      .filter((md) => moves(md.fx.partsMult))
      .map((md) => (md.id === 'OWN_SILICON' ? 'Own silicon (wafer fab)' : md.src === 'rival' ? (RIVAL[md.id as RivalId]?.name ?? md.id) : `${STATION[md.at]?.name ?? md.at} upgrade`)),
    ...ROBOTS.filter((rb) => moves(rb.fx?.partsMult) && (bots[rb.id] ?? 0) > 0).map((rb) => rb.name),
    ...((bots.mule ?? 0) > 0 ? ['Parts-delivery robots'] : []),
  ];
  // Parts and upgrade paths on a station that change its own parts bill.
  const local = new Set<string>();
  for (const p of [...working, ...mods]) if (p.at !== PLANT_ROW && moves(p.fx.partsCost)) local.add(p.at);
  const out = new Map<string, string[]>();
  out.set(STOCK_KEY, [
    ...all,
    ...evs.filter((e) => e.material === week.material && moves(e.def.costMult)).map((e) => e.def.name),
    ...gigas.filter((g) => g.stockCut?.material === week.material && moves(g.stockCut.mult)).map((g) => g.name),
  ]);
  for (const s of route) {
    out.set(s.id, [
      ...all,
      ...evs.filter((e) => e.def.target === 'part' && e.station === s.id && moves(e.def.costMult)).map((e) => e.def.name),
      ...gigas.filter((g) => g.partCut && (g.partCut.all || g.partCut.stations?.includes(s.id)) && moves(g.partCut.mult)).map((g) => g.name),
      ...line,
      ...(local.has(s.id) ? ['Parts on this station'] : []),
    ]);
  }
  return out;
}

/**
 * Throughput and quality factors from staffing: short-handed lines make fewer
 * sets and more defects; extra hands help, but less and less (log curve).
 */
export function staffEffect(workers: number, need: number): { throughput: number; defects: number } {
  const r = workers / need;
  if (r < 1) return { throughput: Math.max(0.2, r) ** 0.8, defects: 1 + 0.6 * (1 - r) };
  return { throughput: 1 + STAFF.extraGain * Math.log2(Math.min(STAFF.maxExtra, r)), defects: 1 };
}

/** The line's settings once upgrades and kaizens are applied. */
export interface Line {
  product: Product;
  /** The stations every set goes through, in order. */
  route: Station[];
  /** Multiplier on each route station's base defect (or false-fail) rate. */
  defectMult: Record<StationId, number>;
  /** Added to every test station's catch chance for the classes it covers. */
  detectBoost: number;
  classBoost: Partial<Record<DefectClass, number>>;
  reworkSuccess: number;
  packCheck: number;
  margin: number;
  returnCost: number;
  lotSize: number;
  shutdownPct: number;
  warnPct: number;
  ramp: number;
  material: Material;
  /** Parts and materials of each set started (tariffs, deals and giga projects included), dollars. */
  materialCost: number;
  /** The same, line by line, dearest first. */
  costs: CostLine[];
  /** Wages for the week. */
  wages: number;
  /** Operators: needed by the line, on the payroll, and in this week (flu keeps some at home). */
  staff: { need: number; workers: number; onSite: number };
  /** Wages of everyone, and robot upkeep, inside `wages`. */
  payroll: { operators: number; crew: number; robots: number; modules: number };
  /** The parts fitted (where, which work), the combos they make, their power and the brownout past the plant's supply. */
  modules: {
    fitted: { uid: string; id: ModuleId; trait: TraitId; at: string; active: boolean; why: string }[];
    combos: { id: string; name: string; icon: string; uids: string[] }[];
    power: { supply: number; draw: number; over: number };
  };
  /** Factor on how fast each station's defects climb (its parts' wear). */
  wear: Record<StationId, number>;
  /** Added to a test station's catch chance, every class it tests (its parts). */
  stationDetect: Record<StationId, number>;
  /** Added to a test station's catch chance for single classes, even ones it did not test (its metrology parts). */
  stationClass: Record<StationId, Partial<Record<DefectClass, number>>>;
  /** Beerbots: owned, pouring (HR allows one), the brew's tier, and next week's chance of a tipsy week or a hangover day. */
  beer: { bots: number; poured: number; brew: number; chance: number };
  /** Weeks of wear taken off a station by servicing it (see FactoryRun.service). */
  serviced?: Partial<Record<StationId, number>>;
  /** Where this week's sets per week come from, as factors on the base lot. */
  throughput: { base: number; material: number; automation: number; staffing: number; events: number; giga: number; modules: number };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function lineFor(plant: Plant, kaizens: readonly KaizenId[], week: Week = NORMAL_WEEK): Line {
  const lv = (id: keyof Levels) => plant.levels[id] ?? 0;
  const product = PRODUCT[plant.product];
  const route = routeFor(plant.product, plant.installed, week.material);
  // Upgrade cards and the working parts' line-wide effects act the same way on the line.
  const { placed, working, combos, mods } = partsOn(plant, route);
  const power = powerOf(plant, route);
  const lineFx = moduleFx(plant, route);
  const cards: Pick<ModuleFx, 'cut' | 'detect' | 'classDetect' | 'rework' | 'marginMult' | 'returnMult' | 'lotSize' | 'shutdown'>[] = [
    ...kaizens.map((k) => KAIZEN[k]),
    ...lineFx,
  ];
  const fxp = (f: (x: ModuleFx) => number | undefined) => lineFx.reduce((p, x) => p * (f(x) ?? 1), 1);
  // What the parts on each station do to it, and the combos' share.
  const localDefects: Record<string, number> = {};
  const localFalse: Record<string, number> = {};
  const stationDetect: Record<StationId, number> = {};
  const stationClass: Record<StationId, Partial<Record<DefectClass, number>>> = {};
  const wear: Record<StationId, number> = {};
  const localParts: Record<string, number> = {};
  const times = (rec: Record<string, number>, k: string, v: number | undefined) => {
    if (v !== undefined) rec[k] = (rec[k] ?? 1) * v;
  };
  // The rivals and upgrade paths (mods, above) act on their station the same way a part on it does.
  // Faster stations: the line gains TAKT_CAP sets a week from them at most (it runs at its slowest step's pace).
  const taktOver = Math.max(0, mods.reduce((n, md) => n + Math.max(0, md.fx.lotSize ?? 0), 0) - TAKT_CAP);
  const aidPow: Record<string, number> = {};
  for (const md of mods) times(aidPow, md.at, md.fx.aidMult);
  for (const p of [...working, ...mods.map((md) => ({ at: md.at as string, fx: md.fx }))]) {
    if (p.at === PLANT_ROW) continue;
    times(localDefects, p.at, p.fx.defects);
    times(localFalse, p.at, p.fx.falseFails);
    times(wear, p.at, p.fx.wear);
    times(localParts, p.at, p.fx.partsCost);
    if (p.fx.catch) stationDetect[p.at] = (stationDetect[p.at] ?? 0) + p.fx.catch;
    for (const c of p.fx.catchClasses?.classes ?? []) {
      const rec = (stationClass[p.at] ??= {});
      rec[c] = (rec[c] ?? 0) + p.fx.catchClasses!.add;
    }
  }
  for (const c of combos) {
    for (const l of c.local) {
      times(localDefects, l.station, l.defects);
      times(localFalse, l.station, l.falseFails);
      if (l.catch) stationDetect[l.station] = (stationDetect[l.station] ?? 0) + l.catch;
    }
  }
  const brownout = { lot: BROWNOUT.lot ** power.over, defects: BROWNOUT.defects ** power.over };
  const onRoute = new Set(route.map((s) => s.id));
  const material = MATERIAL[week.material];
  const evs = week.events.map((e) => ({ ...e, def: EVENT[e.id] }));
  // The option in use for each slot whose station is on the route.
  const picks: PartOption[] = SLOTS.filter((sl) => onRoute.has(sl.station)).map((sl) => OPTION[week.spec?.[sl.id] ?? STANDARD[sl.id]] ?? OPTION[STANDARD[sl.id]]);
  const pickAt = new Map(picks.map((o) => [SLOTS.find((sl) => sl.id === o.slot)!.station, o]));
  const need = staffNeed(route, plant);
  const workers = plant.workers ?? need;
  const onSite = Math.max(0, Math.round(workers * evs.reduce((p, e) => p * (e.def.workerMult ?? 1), 1)));
  const staff = staffEffect(onSite, need);
  const crew = plant.crew ?? {};
  const bots = plant.robots ?? {};
  const n = (x: number | undefined) => x ?? 0;
  // A manager with nobody to manage adds nothing.
  const managers = Math.min(n(crew.manager), Math.floor(onSite / CREW.managerSpan));
  const managerGain = 1 + CREW.managerGain * Math.log2(1 + managers);
  // Beerbots keep the crew on after the shift: overtime makes sets, and costs overtime pay.
  const beer = beerOf(plant, route);
  const botThroughput = (1 + 0.03 * n(bots.agv)) * (1 + beer.brew.overtime * beer.poured);
  const processCut = CREW.engineerDefects ** n(crew.engineer) * 0.97 ** n(bots.tender);
  const dustCut = 0.95 ** n(bots.roomba);

  const aidsOn = route.filter((a) => a.aids);
  const m: Record<StationId, number> = {};
  // The cards' and line effects' cuts, flat: most effects have none, and this loop runs for every station (F-045).
  const cuts = cards.flatMap((k) => k.cut ?? []);
  for (const s of route) {
    let x = 1;
    for (const u of UPGRADES) {
      if (u.cut && (u.cut.stations?.includes(s.id) || u.cut.areas?.includes(s.area))) x *= u.cut.mult ** lv(u.id);
    }
    if (s.kind === 'test') x *= 0.7 ** lv('firmware');
    for (const a of aidsOn) if (a.aids!.stations.includes(s.id)) x *= a.aids!.mult ** (aidPow[a.id] ?? 1);
    for (const c of cuts) {
      const hit = c.stations?.includes(s.id) || c.areas?.includes(s.area) || (c.all && s.kind === 'process') || (c.tests && s.kind === 'test');
      if (hit) x *= c.mult;
    }
    const ws = WORKSHOPS.find((w) => w.id === s.id);
    if (ws) x *= MK_DEFECTS ** (mkOf(plant, ws.id) - 1);
    if (s.area === 'WOOD' && s.kind === 'process' && !pickAt.has(s.id)) x *= material.boardDefects;
    x *= pickAt.get(s.id)?.defects ?? 1;
    if (s.kind === 'process') x *= staff.defects * processCut * brownout.defects * (localDefects[s.id] ?? 1);
    if (s.kind === 'test') x *= localFalse[s.id] ?? 1;
    if (s.id === 'SAND' || s.id === 'PAINT' || s.id === 'FINISH') x *= dustCut;
    for (const e of evs) {
      if (e.def.allDefects && s.kind === 'process') x *= e.def.allDefects;
      if (e.def.stationDefects && e.station === s.id) x *= e.def.stationDefects;
      if (e.def.areaDefects && s.kind === 'process' && (e.def.areaDefects.areas.includes(s.area) || e.def.areaDefects.stations?.includes(s.id))) x *= e.def.areaDefects.mult;
      if (e.def.testDefects && s.kind === 'test') x *= e.def.testDefects;
    }
    for (const g of gigasOf(plant)) {
      if (g.defectCut && s.kind === 'process' && (g.defectCut.stations?.includes(s.id) || g.defectCut.areas?.includes(s.area))) x *= g.defectCut.mult;
    }
    m[s.id] = x;
  }
  const evProd = (f: (d: (typeof evs)[number]['def']) => number | undefined) => evs.reduce((p, e) => p * (f(e.def) ?? 1), 1);
  const automation = 1 + MK_THROUGHPUT * mkSteps(route, plant);
  const specThroughput = picks.reduce((p, o) => p * o.throughput, 1);
  const specPrice = picks.reduce((sum, o) => sum + o.price, 0);

  // What each set costs to make: the board stock, then the parts used at each station.
  // A shut trade route (or a trade deal) moves the price of everything that is bought in.
  const allCost = evProd((d) => d.allCostMult);
  const stockMult =
    allCost *
    evs.reduce((p, e) => p * (e.material === week.material ? (e.def.costMult ?? 1) : 1), 1) *
    gigaProd(plant, (g) => (g.stockCut?.material === week.material ? g.stockCut.mult : undefined));
  const costs: CostLine[] = [{ station: null, name: `${material.name} stock`, cost: material.cost * stockMult, list: material.cost }];
  // The same for every station: worked out once, multiplied in the same order as before.
  const muleCut = 0.98 ** n(bots.mule);
  const linePartsMult = fxp((x) => x.partsMult);
  const partEvents = evs.filter((e) => e.def.target === 'part' && e.def.costMult !== undefined);
  const partGigas = gigasOf(plant).filter((g) => g.partCut);
  for (const s of route) {
    const pick = pickAt.get(s.id);
    const base = pick ? pick.cost : s.cost;
    if (!base) continue;
    const mult =
      allCost *
      partEvents.reduce((p, e) => p * (e.station === s.id ? e.def.costMult! : 1), 1) *
      partGigas.reduce((p, g) => p * (g.partCut!.all || g.partCut!.stations?.includes(s.id) ? g.partCut!.mult : 1), 1) *
      muleCut *
      linePartsMult *
      (localParts[s.id] ?? 1);
    costs.push({ station: s.id, name: pick ? `${pick.name} (${SLOTS.find((sl) => sl.id === pick.slot)!.name.toLowerCase()})` : (s.parts ?? s.name), cost: base * mult, list: base, ...(pick ? { pick: pick.id } : {}) });
  }
  costs.sort((a, b) => b.cost - a.cost);
  const wageScale = (1 + product.tier / 2) * gigaProd(plant, (g) => g.wageMult) * evProd((d) => d.wagesMult) * fxp((x) => x.wageMult) * (1 + beer.brew.wage * beer.poured);
  const payroll = {
    operators: Math.round(workers * STAFF.wage * wageScale),
    crew: Math.round(ROLES.reduce((sum, r) => sum + n(crew[r.id]) * r.wage, 0) * wageScale),
    robots: ROBOTS.reduce((sum, r) => sum + n(bots[r.id]) * r.upkeep, 0),
    // Every fitted part costs its upkeep, working or not (a part on the shelf costs nothing).
    modules: Math.round(placed.reduce((sum, p) => sum + (p.fx.upkeep ?? 0), 0) + mods.reduce((sum, md) => sum + (md.fx.upkeep ?? 0), 0)),
  };
  const perSet = costs.reduce((sum, c) => sum + c.cost, 0);

  const classBoost: Partial<Record<DefectClass, number>> = {};
  for (const k of cards) for (const c of k.classDetect?.classes ?? []) classBoost[c] = (classBoost[c] ?? 0) + k.classDetect!.add;
  const sum = (f: (k: (typeof cards)[number]) => number | undefined) => cards.reduce((s, k) => s + (f(k) ?? 0), 0);
  const prod = (f: (k: (typeof cards)[number]) => number | undefined) => cards.reduce((p, k) => p * (f(k) ?? 1), 1);

  return {
    product,
    route,
    defectMult: m,
    detectBoost:
      0.06 * lv('firmware') + sum((k) => k.detect) + gigasOf(plant).reduce((d, g) => d + (g.detect ?? 0), 0) +
      CREW.inspectorDetect * n(crew.inspector) + 0.01 * n(bots.drone),
    classBoost,
    reworkSuccess: clamp(BASE.reworkSuccess + 0.08 * lv('quality') + sum((k) => k.rework) + CREW.technicianRework * n(crew.technician), 0, 0.8),
    packCheck: onRoute.has('PACK') ? clamp(BASE.packCheck + 0.15 * lv('packaging'), 0, 0.9) : 0,
    // What a shipped set sells for (parts included: see basePrice).
    margin: Math.round(
      (basePrice(plant.product) + product.margin * 0.08 * lv('lean') + material.price + specPrice) *
        prod((k) => k.marginMult) * evProd((d) => d.marginMult) * gigaProd(plant, (g) => g.priceMult),
    ),
    returnCost: Math.round(product.returnCost * prod((k) => k.returnMult) * evProd((d) => d.returnMult) * gigaProd(plant, (g) => g.returnMult)),
    lotSize: Math.max(
      2,
      Math.round(
        (BASE.lotSize + lv('lean') + sum((k) => k.lotSize) - taktOver) * material.throughput * specThroughput * automation * staff.throughput *
          managerGain * botThroughput *
          evProd((d) => d.lotMult) * gigaProd(plant, (g) => g.lotMult) * fxp((x) => x.lotMult) * brownout.lot,
      ),
    ),
    shutdownPct: BASE.shutdownPct + sum((k) => k.shutdown),
    warnPct: BASE.warnPct,
    ramp: BASE.ramp * 0.96 ** lv('quality') * fxp((x) => x.rampMult),
    material,
    materialCost: Math.round(perSet * 100) / 100,
    costs,
    wages: payroll.operators + payroll.crew + payroll.robots + payroll.modules,
    staff: { need, workers, onSite },
    payroll,
    modules: {
      fitted: placed.map((p) => ({ uid: p.part.uid, id: p.module.id, trait: p.part.trait, at: p.at, active: p.active, why: p.why })),
      combos: combos.map((c) => ({ id: c.id, name: c.name, icon: c.icon, uids: c.uids })),
      power,
    },
    wear,
    stationDetect,
    stationClass,
    beer: { bots: beer.bots, poured: beer.poured, brew: beer.brew.tier, chance: beer.chance },
    throughput: {
      base: BASE.lotSize + lv('lean') + sum((k) => k.lotSize),
      material: material.throughput * specThroughput,
      automation,
      staffing: staff.throughput * managerGain * botThroughput,
      events: evProd((d) => d.lotMult),
      giga: gigaProd(plant, (g) => g.lotMult),
      modules: fxp((x) => x.lotMult) * brownout.lot,
    },
  };
}

/**
 * Demand and wear push every defect rate up by a fixed share each lot
 * (compounding), so even a fully upgraded factory eventually shuts down.
 */
export function pressure(line: Line, lotNo: number): number {
  return (1 + line.ramp) ** (lotNo - 1);
}

/** Chance a set picks up a defect at a station on a given lot (for a test station: chance of a false fail). */
export function defectRate(line: Line, station: StationId, lotNo: number): number {
  const mult = line.defectMult[station];
  if (mult === undefined) return 0;
  // A serviced station is as worn as it was that many weeks earlier.
  const worn = Math.max(1, lotNo - (line.serviced?.[station] ?? 0));
  // Its parts can make it wear faster or slower than the line.
  const climb = (1 + line.ramp * (line.wear?.[station] ?? 1)) ** (worn - 1);
  return Math.min(0.6, STATION[station].baseDefect * mult * climb);
}

/** Chance a test station catches a defect of this class (0 when it does not test for it). */
export function detectChance(line: Line, station: StationId, cls: DefectClass): number {
  const base = STATION[station].covers?.[cls];
  // A metrology part can teach a test a class it did not test before; only what the part adds counts then.
  const taught = line.stationClass?.[station]?.[cls] ?? 0;
  if (base === undefined) return taught > 0 ? clamp(taught, 0, BASE.maxDetect) : 0;
  return clamp(base + line.detectBoost + (line.classBoost[cls] ?? 0) + (line.stationDetect?.[station] ?? 0) + taught, 0, BASE.maxDetect);
}

/** Chance that a defect of this class is caught by some test station after `from` on the route. */
export function coverage(line: Line, cls: DefectClass, from = -1): number {
  let miss = 1;
  line.route.forEach((s, i) => {
    if (i > from && s.kind === 'test') miss *= 1 - detectChance(line, s.id, cls);
  });
  return 1 - miss;
}

export type Outcome = 'GOOD' | 'REWORKED' | 'SCRAPPED' | 'ESCAPED';

export interface SetResult {
  serial: string;
  /** Where the set picked up its defect (a test station = a false fail there), if it did. */
  defectAt: StationId | null;
  code: string | null;
  cls: DefectClass | null;
  /** Station that caught it: a test station, or PACK (its own label scan). */
  caughtAt: StationId | null;
  outcome: Outcome;
}

export interface LotResult {
  lotNo: number;
  sets: SetResult[];
  good: number;
  reworked: number;
  scrapped: number;
  escaped: number;
  /** Scrapped + escaped, as a share of this lot. */
  failurePct: number;
  /** The same over the last LOOKBACK_LOTS lots: what the shutdown rule watches. */
  rollingPct: number;
  /** Profit from this week: sales minus warranty, material and wages. */
  capital: number;
  money: { sales: number; warranty: number; materials: number; wages: number };
  /** Per set this week: what a shipped one sold for, what each one started cost in parts and materials, what a return costs. */
  price: number;
  unitCost: number;
  returnCost: number;
  material: MaterialId;
  /** Events that were going on this week. */
  events: ActiveEvent[];
  /** What starts next week, if anything. */
  news: ActiveEvent | null;
  /** What the servicers did after this week, day by day, ready for the next. */
  maintenance: { day: number; station: StationId; kind: 'repair' | 'service' }[];
  staff: Line['staff'];
  warning: boolean;
  shutdown: boolean;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function makeSet(line: Line, lotNo: number, serial: string, rng: Rng): SetResult {
  const roll = (p: number) => p > 0 && rng() < p;
  let defectAt: StationId | null = null;
  let code: string | null = null;
  let cls: DefectClass | null = null;
  let sealed = false;
  /** Build steps the set has been through since it picked up its defect. */
  let stepsSince = 0;

  const caught = (at: StationId, falseFail = false): SetResult => {
    let save = line.reworkSuccess;
    if (falseFail) save = Math.max(save, BASE.retestPass);
    else {
      // A long run wears the plant out: past a point, rework saves fewer sets every week, so no run lasts for ever.
      save *= BASE.fatigue ** Math.max(0, lotNo - BASE.fatigueFrom);
      if (stepsSince === 0) save = Math.min(0.85, save + BASE.earlyCatch);
      if (sealed && cls !== null && POTTED_CLASSES.includes(cls)) save *= BASE.pottedRework;
    }
    return { serial, defectAt, code, cls, caughtAt: at, outcome: roll(save) ? 'REWORKED' : 'SCRAPPED' };
  };

  for (const s of line.route) {
    if (s.kind === 'process') {
      if (defectAt) stepsSince++;
      else if (roll(defectRate(line, s.id, lotNo))) {
        const d = s.defects[Math.floor(rng() * s.defects.length)];
        defectAt = s.id;
        code = d.code;
        cls = d.cls ?? null;
        // The pack station scans its own labels: a caught packing fault is simply repacked.
        if (s.id === 'PACK' && roll(line.packCheck)) return { serial, defectAt, code, cls, caughtAt: 'PACK', outcome: 'REWORKED' };
      }
      if (s.seals) sealed = true;
    } else if (s.kind === 'test') {
      if (defectAt && cls) {
        if (roll(detectChance(line, s.id, cls))) return caught(s.id);
      } else if (!defectAt && roll(defectRate(line, s.id, lotNo))) {
        defectAt = s.id;
        code = s.defects[0].code;
        return caught(s.id, true);
      }
    }
  }
  return { serial, defectAt, code, cls, caughtAt: null, outcome: defectAt ? 'ESCAPED' : 'GOOD' };
}

/** Counts of each defect a lot picked up, by station and code (what the MES Pareto uses). */
export function defectCounts(sets: readonly SetResult[]): { station: StationId; code: string; count: number }[] {
  const m = new Map<string, { station: StationId; code: string; count: number }>();
  for (const s of sets) {
    if (!s.defectAt || !s.code) continue;
    const k = `${s.defectAt}|${s.code}`;
    const row = m.get(k) ?? { station: s.defectAt, code: s.code, count: 0 };
    row.count++;
    m.set(k, row);
  }
  return [...m.values()];
}

export type RunEndReason = 'QUALITY_HOLD' | 'STOPPED';

/**
 * One production run, from the first lot to the shutdown. Each method returns
 * the MES events it produced, so the caller decides how to report them
 * (HTTP from the browser, SECS/GEM from a headless line).
 */
export class FactoryRun {
  readonly runId: string;
  readonly seed: number;
  plant: Plant;
  private readonly rng: Rng;
  private readonly source: 'web' | 'tool';
  private readonly toolId: string | undefined;
  /** The player's leaderboard name, when they gave one. */
  private readonly player: string | undefined;
  private picked: KaizenId[] = [];
  private lots: LotResult[] = [];
  private ended: RunEndReason | null = null;
  private shippedTotal = 0;
  private capitalTotal = 0;
  private lineCache: Line | null = null;
  /** The route the MES was last told about. */
  private reportedRoute = '';
  /** The plant the MES was last told about. */
  private reportedPlant = '';
  private current: MaterialId;
  private spec: Spec = {};
  private going: ActiveEvent[] = [];

  constructor(opts: { runId: string; seed: number; plant: Plant; rng: Rng; source: 'web' | 'tool'; toolId?: string; material?: MaterialId; spec?: Spec; player?: string }) {
    this.runId = opts.runId;
    this.player = opts.player || undefined;
    this.seed = opts.seed;
    this.plant = copyPlant(opts.plant);
    this.rng = opts.rng;
    this.source = opts.source;
    this.toolId = opts.toolId;
    this.current = opts.material && canUse(this.plant, opts.material) ? opts.material : 'wood';
    for (const sl of SLOTS) {
      const id = opts.spec?.[sl.id];
      if (id && OPTION[id]?.slot === sl.id && canUseOption(this.plant, id)) this.spec[sl.id] = id;
    }
  }

  /** The option in use for a slot. */
  optionOf(slot: SlotId): OptionId {
    return this.spec[slot] ?? STANDARD[slot];
  }
  get buildSpec(): Spec {
    return { ...this.spec };
  }
  /** Picks a part option from next week on. */
  setOption(id: OptionId): void {
    if (!canUseOption(this.plant, id)) throw new Error(`cannot use ${id}`);
    this.spec[OPTION[id].slot] = id;
    this.lineCache = null;
  }
  /** What a week on this material and spec is worth: sets made times what each one clears. */
  private worth(material: MaterialId, spec: Spec): number {
    // The same question comes every week (best material, best options): building a line of 100+ stations with
    // its parts is the dear part of a run, so an answer is kept until the plant changes (F-045).
    // (An event's weeks left is not an input of lineFor, so it is not in the key.)
    const evs = this.going.map((e) => `${e.id}:${e.material ?? ''}:${e.station ?? ''}`).join();
    const key = `${material}|${JSON.stringify(spec)}|${evs}|${this.picked.length}`;
    const known = this.worthCache.get(key);
    if (known !== undefined) return known;
    const l = lineFor(this.plant, this.picked, { material, spec, events: this.going });
    const v = l.lotSize * (l.margin - l.materialCost);
    this.worthCache.set(key, v);
    return v;
  }
  private worthCache = new Map<string, number>();
  /** For each slot, the usable option that earns the most next week (each judged on its own). */
  bestSpec(): Spec {
    const spec: Spec = { ...this.spec };
    for (const sl of SLOTS) {
      let best = this.optionOf(sl.id);
      let bestValue = this.worth(this.current, { ...spec, [sl.id]: best });
      for (const o of OPTIONS) {
        if (o.slot !== sl.id || !canUseOption(this.plant, o.id)) continue;
        const v = this.worth(this.current, { ...spec, [sl.id]: o.id });
        if (v > bestValue) [best, bestValue] = [o.id, v];
      }
      spec[sl.id] = best;
    }
    return spec;
  }

  /**
   * Swaps in what the plant owns now (bought mid-run): levels, stations, Mk,
   * staff, materials. The product stays: a run builds one product. Takes
   * effect from the next week.
   */
  refit(plant: Plant): void {
    // A product switched mid-run is on the line from the next week (F-052); giga projects stay as the run began.
    this.plant = { ...copyPlant(plant), giga: this.plant.giga };
    this.worthCache.clear();
    if (!canUse(this.plant, this.current)) this.current = this.bestMaterial();
    for (const sl of SLOTS) if (!canUseOption(this.plant, this.optionOf(sl.id))) delete this.spec[sl.id];
    this.lineCache = null;
  }

  /** The material this week uses. */
  get material(): MaterialId {
    return this.current;
  }
  /** Events going on in the coming week. */
  get events(): readonly ActiveEvent[] {
    return this.going;
  }
  get week(): Week {
    return { material: this.current, spec: this.spec, events: this.going };
  }
  /** Whether a material can be picked for the coming week (owned, machines there, supplier up). */
  materialOk(id: MaterialId): boolean {
    return canUse(this.plant, id) && !this.going.some((e) => EVENT[e.id].blocksMaterial && e.material === id);
  }
  setMaterial(id: MaterialId): void {
    if (!this.materialOk(id)) throw new Error(`cannot use ${id} this week`);
    this.current = id;
    this.lineCache = null;
  }
  /** The usable material that would earn the most next week (by sets a week times profit per set). */
  bestMaterial(): MaterialId {
    let best: MaterialId = this.current;
    let bestValue = -Infinity;
    for (const m of MATERIALS) {
      if (!this.materialOk(m.id)) continue;
      const v = this.worth(m.id, this.spec);
      if (v > bestValue) [best, bestValue] = [m.id, v];
    }
    return best;
  }

  get levels(): Levels {
    return this.plant.levels;
  }
  get kaizens(): readonly KaizenId[] {
    return this.picked;
  }
  get lotsDone(): number {
    return this.lots.length;
  }
  get history(): readonly LotResult[] {
    return this.lots;
  }
  get shipped(): number {
    return this.shippedTotal;
  }
  /** Capital earned this run; never below zero. */
  get capital(): number {
    return Math.max(0, this.capitalTotal);
  }
  get over(): RunEndReason | null {
    return this.ended;
  }
  get line(): Line {
    return (this.lineCache ??= { ...lineFor(this.plant, this.picked, this.week), serviced: this.servicedWeeks });
  }

  // ---- maintenance: what the plant manager can do about a station in trouble ----

  private servicedWeeks: Partial<Record<StationId, number>> = {};

  /** Weeks of wear a station carries into the coming week. */
  wearOf(station: StationId): number {
    return Math.max(0, this.lots.length - (this.servicedWeeks[station] ?? 0));
  }
  /**
   * Weeks of wear a service would take off a station now: half its wear, but never below SERVICE.floor of the
   * weeks the run has lasted (a serviced machine is not a new one).
   */
  serviceGain(station: StationId): number {
    const wear = this.wearOf(station);
    return Math.max(0, Math.min(Math.ceil(wear / 2), wear - Math.ceil(SERVICE.floor * this.lots.length)));
  }
  /** What a service of the station costs now: more the more worn it is, and more for dearer equipment. Null when a service would gain nothing. */
  serviceCost(station: StationId): number | null {
    const st = STATION[station];
    const wear = this.wearOf(station);
    if (!st || st.kind === 'aid' || wear < 2 || this.serviceGain(station) < 1 || !this.line.route.some((s) => s.id === station)) return null;
    return Math.round((SERVICE.perWeek * TIER_PRICE[st.tier] * wear) / 10) * 10;
  }
  private applyService(station: StationId): void {
    this.servicedWeeks = { ...this.servicedWeeks, [station]: (this.servicedWeeks[station] ?? 0) + this.serviceGain(station) };
    // Wear is not an input of lineFor: the line stays, with the new service record (F-045: the servicers' round
    // rebuilt the whole line after each service, up to five times a servicer a week).
    if (this.lineCache) this.lineCache = { ...this.lineCache, serviced: this.servicedWeeks };
  }
  /** Services a station: up to half its wear is gone from next week. Returns what it cost, or null. */
  service(station: StationId): number | null {
    const cost = this.serviceCost(station);
    if (cost === null) return null;
    this.applyService(station);
    return cost;
  }
  /**
   * The servicers' week: each looks after one machine a day. A broken-down machine comes first (repaired, so the
   * breakdown is over before it costs anything); otherwise the machine with the highest defect rate that has at
   * least two weeks of wear is serviced. No dice are rolled, so a run still replays from its seed.
   */
  private servicersRound(): LotResult['maintenance'] {
    const servicers = this.plant.crew?.servicer ?? 0;
    const done: LotResult['maintenance'] = [];
    for (let day = 0; day < WORK_DAYS; day++) {
      for (let s = 0; s < servicers; s++) {
        const broken = this.going.find((e) => e.id === 'breakdown' && e.station);
        if (broken?.station) {
          this.going = this.going.filter((e) => e !== broken);
          this.lineCache = null;
          done.push({ day, station: broken.station, kind: 'repair' });
          continue;
        }
        const line = this.line;
        const week = this.lots.length + 1;
        let worst: StationId | null = null;
        let worstRate = 0;
        for (const st of line.route) {
          if (st.kind === 'aid' || this.wearOf(st.id) < 2 || this.serviceGain(st.id) < 1) continue;
          const rate = defectRate(line, st.id, week);
          if (rate > worstRate) [worst, worstRate] = [st.id, rate];
        }
        if (!worst) continue;
        this.applyService(worst);
        done.push({ day, station: worst, kind: 'service' });
      }
    }
    return done;
  }

  /** The breakdown at a station, if one is on. */
  breakdownAt(station: StationId): ActiveEvent | undefined {
    return this.going.find((e) => e.id === 'breakdown' && e.station === station);
  }
  repairCost(station: StationId): number | null {
    return this.breakdownAt(station) ? SERVICE.repair * TIER_PRICE[STATION[station].tier] : null;
  }
  /** Calls the repair crew in: the breakdown at the station is over. Returns what it cost, or null. */
  repair(station: StationId): number | null {
    const cost = this.repairCost(station);
    if (cost === null) return null;
    this.going = this.going.filter((e) => !(e.id === 'breakdown' && e.station === station));
    this.lineCache = null;
    return cost;
  }

  start(at: number): RunEvent {
    const upgradeLevels = Object.values(this.plant.levels).reduce((s, n) => s + (n ?? 0), 0);
    const route = this.line.route.map((s) => s.id);
    this.reportedRoute = route.join();
    return {
      type: 'RUN_STARTED', runId: this.runId, seed: this.seed, source: this.source, toolId: this.toolId, upgradeLevels,
      product: this.plant.product, route, ...(this.player ? { player: this.player } : {}), at,
    };
  }

  /** Builds the next lot. Ends the run (and says so in the events) when quality is too poor. */
  nextLot(at: number, cycleMs = 0): { lot: LotResult; events: RunEvent[] } {
    if (this.ended) throw new Error('run is over');
    // A supplier went down on the material in use and nobody picked another: take the best one left.
    if (!this.materialOk(this.current)) this.setMaterial(this.bestMaterial());
    const line = this.line;
    const lotNo = this.lots.length + 1;
    // How each station went into the week, before the week's servicing changes it.
    const stationsWeek = line.route.map((s) => ({ id: s.id, wear: this.wearOf(s.id), ratePpm: Math.round(defectRate(line, s.id, lotNo) * 1e6), mk: mkOf(this.plant, s.id) }));
    const specWeek = { ...this.spec };
    const sets: SetResult[] = [];
    for (let i = 1; i <= line.lotSize; i++) {
      sets.push(makeSet(line, lotNo, `L${String(lotNo).padStart(3, '0')}-${String(i).padStart(2, '0')}`, this.rng));
    }
    const count = (o: Outcome) => sets.filter((s) => s.outcome === o).length;
    const good = count('GOOD');
    const reworked = count('REWORKED');
    const scrapped = count('SCRAPPED');
    const escaped = count('ESCAPED');

    const recent = [...this.lots.slice(-(LOOKBACK_LOTS - 1)), { sets, scrapped, escaped }];
    const recentSets = recent.reduce((s, l) => s + l.sets.length, 0);
    const recentFails = recent.reduce((s, l) => s + l.scrapped + l.escaped, 0);
    const rollingPct = round1((100 * recentFails) / recentSets);
    const money = {
      sales: (good + reworked) * line.margin,
      warranty: escaped * line.returnCost,
      materials: Math.round(sets.length * line.materialCost),
      wages: line.wages,
    };
    const capital = money.sales - money.warranty - money.materials - money.wages;

    const lot: LotResult = {
      lotNo, sets, good, reworked, scrapped, escaped,
      failurePct: round1((100 * (scrapped + escaped)) / sets.length),
      rollingPct,
      capital,
      money,
      price: line.margin,
      unitCost: line.materialCost,
      returnCost: line.returnCost,
      material: this.current,
      events: this.going.map((e) => ({ ...e })),
      news: null,
      maintenance: [],
      staff: line.staff,
      warning: rollingPct >= line.warnPct,
      // Judged only on a full window: one unlucky first lot is not a trend.
      shutdown: lotNo >= LOOKBACK_LOTS && rollingPct >= line.shutdownPct,
    };
    this.lots.push(lot);
    this.shippedTotal += good + reworked;
    this.capitalTotal += capital;
    if (!lot.shutdown) {
      lot.news = this.nextWeek(line.route);
      lot.maintenance = this.servicersRound();
    }

    // A new material or a station bought mid-run changes the route: tell the MES which stations this lot saw.
    const route = line.route.map((s) => s.id);
    const changed = route.join() !== this.reportedRoute;
    this.reportedRoute = route.join();
    const events: RunEvent[] = [
      {
        type: 'LOT_COMPLETED', runId: this.runId, lotNo, sets: sets.length, good, reworked, scrapped, escaped,
        capital, defects: defectCounts(sets), cycleMs, at, ...(changed ? { route } : {}),
      },
    ];
    // The detail of the week, and what the plant was made of when that changed (the first week, or something bought mid-run).
    const plantKey = JSON.stringify(plantItems(this));
    if (plantKey !== this.reportedPlant) {
      this.reportedPlant = plantKey;
      events.push(plantReported(this, lotNo - 1, at));
    }
    events.push(lotDetail({ runId: this.runId, product: this.plant.product, line, lot, stations: stationsWeek, spec: specOf(specWeek), at }));
    if (lot.shutdown) events.push(this.end('QUALITY_HOLD', at));
    return { lot, events };
  }

  /** Ages this week's events and maybe starts a new one for next week. */
  private nextWeek(route: readonly Station[]): ActiveEvent | null {
    this.going = this.going.map((e) => ({ ...e, weeksLeft: e.weeksLeft - 1 })).filter((e) => e.weeksLeft > 0);
    this.lineCache = null;
    // The beerbots' own roll, before the usual one (and only with more of them than is safe: no roll, no change to a run).
    const beer = beerOf(this.plant, route);
    if (beer.chance > 0 && !this.going.some((e) => EVENT[e.id].beer)) {
      if (this.rng() < beer.chance) {
        const e: ActiveEvent = { id: this.rng() < 0.5 ? 'tipsy_line' : 'hangover', weeksLeft: 1 };
        // A part that shields the line from it (a breathalyser turnstile) turns it away at the door.
        if (!moduleFx(this.plant, route).some((x) => x.shield?.includes(e.id))) {
          this.going.push(e);
          return e;
        }
      }
    }
    if (this.rng() >= EVENT_CHANCE) return null;
    const usable = MATERIALS.filter((m) => canUse(this.plant, m.id)).map((m) => m.id);
    const process = route.filter((s) => s.kind === 'process');
    const parts = route.filter((s) => (s.cost ?? 0) > 0);
    const electronics = process.filter((s) => ELECTRONICS_AREAS.includes(s.area));
    // Some line modules keep an event from starting at all (a firewall, a UPS...).
    const shielded = new Set(moduleFx(this.plant, route).flatMap((x) => x.shield ?? []));
    const choices = EVENTS.filter((d) => {
      if (d.beer || this.going.some((e) => e.id === d.id)) return false;
      if (shielded.has(d.id)) return false;
      // A supplier only goes down when there is something to switch to.
      if (d.blocksMaterial) return usable.length >= 2;
      // Static and firmware need electronics to bite; a test gremlin needs a test station.
      if (d.needs === 'electronics' && electronics.length === 0) return false;
      if (d.needs === 'tests' && !route.some((s) => s.kind === 'test')) return false;
      if (d.target === 'part') return parts.length > 0;
      return d.target !== 'station' || process.length > 0;
    });
    // An automated warehouse keeps buffer stock: shortages are rarer.
    const weight = (d: (typeof choices)[number]) => d.weight * (d.id === 'part_shortage' ? gigaProd(this.plant, (g) => g.shortageMult) : 1);
    const total = choices.reduce((s, d) => s + weight(d), 0);
    let r = this.rng() * total;
    const def = choices.find((d) => (r -= weight(d)) < 0) ?? choices[choices.length - 1];
    if (!def) return null;
    const e: ActiveEvent = { id: def.id, weeksLeft: def.weeks };
    if (def.target === 'material') {
      // Bad news hits the material in use; a deal can be on any of them.
      e.material = def.good ? usable[Math.floor(this.rng() * usable.length)] : this.current;
    }
    if (def.target === 'station') {
      const pool = def.needs === 'electronics' ? electronics : process;
      e.station = pool[Math.floor(this.rng() * pool.length)].id;
    }
    if (def.target === 'part') e.station = parts[Math.floor(this.rng() * parts.length)].id;
    this.going.push(e);
    return e;
  }

  /** A kaizen card is offered after every KAIZEN_EVERY lots while the factory runs. */
  kaizenDue(): boolean {
    return !this.ended && this.lots.length > 0 && this.lots.length % KAIZEN_EVERY === 0 && this.offerable().length > 0;
  }

  /** Cards this run does not have yet that suit its product. */
  private offerable(): KaizenId[] {
    const tier = PRODUCT[this.plant.product].tier;
    return KAIZENS.filter((k) => (k.tier ?? 0) <= tier && !this.picked.includes(k.id)).map((k) => k.id);
  }

  /** Three cards the run does not have yet, in random order. */
  offer(): KaizenId[] {
    return pick(this.offerable(), 3, this.rng);
  }

  pickKaizen(id: KaizenId, at: number): RunEvent {
    if (this.picked.includes(id)) throw new Error(`already have ${id}`);
    this.picked.push(id);
    this.lineCache = null;
    this.lineCache = null;
    return { type: 'KAIZEN_PICKED', runId: this.runId, lotNo: this.lots.length, kaizen: id, at };
  }

  /** The player (or a host STOP) ends the run early. */
  stop(at: number): RunEvent | null {
    return this.ended ? null : this.end('STOPPED', at);
  }

  private end(reason: RunEndReason, at: number): RunEvent {
    this.ended = reason;
    return {
      type: 'RUN_ENDED', runId: this.runId, reason, lots: this.lots.length, shipped: this.shippedTotal,
      capital: this.capital, kaizens: [...this.picked], at,
    };
  }
}

/** Plays a whole run with no one watching (headless lines, tests): random kaizen picks, the best material each week. */
export function simulateRun(
  run: FactoryRun,
  emit: (e: RunEvent) => void,
  clock: () => number,
  maxLots = 200,
): void {
  emit(run.start(clock()));
  while (!run.over) {
    run.setMaterial(run.bestMaterial());
    // The part options are settled once, before the first week.
    if (run.lotsDone === 0) for (const id of Object.values(run.bestSpec())) run.setOption(id);
    if (run.lotsDone >= maxLots) {
      const e = run.stop(clock());
      if (e) emit(e);
      break;
    }
    for (const e of run.nextLot(clock()).events) emit(e);
    if (run.kaizenDue()) {
      const cards = run.offer();
      emit(run.pickKaizen(cards[0], clock()));
    }
  }
}

export interface StationHealth {
  level: 'ok' | 'warn' | 'bad';
  /** One line for the label, when something is wrong. */
  issue: string | null;
  /** Chance of a defect (or a false fail) per set next week, and how many times its week-1 rate that is. */
  rate: number;
  timesNew: number;
  wearWeeks: number;
  /** Defects it caused (or good sets it failed) last week and over the run. */
  lastWeek: number;
  thisRun: number;
  /** Its most common fault this run. */
  topFault: { code: string; count: number } | null;
  breakdown: boolean;
  repairCost: number | null;
  serviceCost: number | null;
}

/** How every station on the line is doing going into the coming week, and what can be done about it (one pass over the run). */
export function plantHealth(run: FactoryRun): Map<StationId, StationHealth> {
  const line = run.line;
  const week = run.lotsDone + 1;
  const tally = new Map<StationId, { thisRun: number; lastWeek: number; faults: Map<string, number> }>();
  run.history.forEach((lot, i) => {
    for (const s of lot.sets) {
      if (!s.defectAt || !s.code) continue;
      const t = tally.get(s.defectAt) ?? { thisRun: 0, lastWeek: 0, faults: new Map<string, number>() };
      t.thisRun++;
      if (i === run.history.length - 1) t.lastWeek++;
      t.faults.set(s.code, (t.faults.get(s.code) ?? 0) + 1);
      tally.set(s.defectAt, t);
    }
  });
  const lastSets = run.history[run.history.length - 1]?.sets.length ?? 0;
  const fresh = { ...line, serviced: undefined };
  const out = new Map<StationId, StationHealth>();
  for (const st of line.route) {
    const rate = defectRate(line, st.id, week);
    const base = defectRate(fresh, st.id, 1);
    const timesNew = base > 0 ? rate / base : 1;
    const t = tally.get(st.id);
    const lastWeek = t?.lastWeek ?? 0;
    const top = t ? [...t.faults].sort((a, b) => b[1] - a[1])[0] : undefined;
    const breakdown = !!run.breakdownAt(st.id);
    const hot = lastSets > 0 && lastWeek >= 2 && lastWeek / lastSets >= 0.15;
    let level: StationHealth['level'] = 'ok';
    let issue: string | null = null;
    if (breakdown) [level, issue] = ['bad', 'Broken down: three times its usual defects until it is repaired'];
    else if (rate >= 0.1) [level, issue] = ['bad', `Failing: ${Math.round(rate * 100)}% of sets ${st.kind === 'test' ? 'are wrongly failed' : 'pick up a defect'} here`];
    else if (hot) [level, issue] = ['warn', `Trouble last week: ${lastWeek} of ${lastSets} sets`];
    else if (timesNew >= 3 && rate >= 0.03) [level, issue] = ['warn', `Worn: ${timesNew.toFixed(1)}× its week-1 rate`];
    out.set(st.id, {
      level, issue, rate, timesNew, wearWeeks: run.wearOf(st.id), lastWeek, thisRun: t?.thisRun ?? 0,
      topFault: top ? { code: top[0], count: top[1] } : null,
      breakdown, repairCost: run.repairCost(st.id), serviceCost: run.serviceCost(st.id),
    });
  }
  return out;
}

export const stationHealth = (run: FactoryRun, station: StationId): StationHealth | undefined => plantHealth(run).get(station);
