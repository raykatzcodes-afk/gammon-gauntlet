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

import {
  BASE, KAIZEN, KAIZEN_EVERY, KAIZENS, LOOKBACK_LOTS, POTTED_CLASSES, PRODUCT, STATION, UPGRADES, routeFor,
  type DefectClass, type KaizenId, type Levels, type Product, type ProductId, type Station, type StationId,
} from './content.ts';
import { pick, type Rng } from './rng.ts';
import type { RunEvent } from '../telemetry/events.ts';

/** What the plant owns going into a run: the product it builds, upgrade levels and stations bought. */
export interface Plant {
  product: ProductId;
  levels: Levels;
  installed: readonly StationId[];
}

export const CLASSIC_PLANT: Plant = { product: 'classic', levels: {}, installed: [] };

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
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function lineFor(plant: Plant, kaizens: readonly KaizenId[]): Line {
  const lv = (id: keyof Levels) => plant.levels[id] ?? 0;
  const product = PRODUCT[plant.product];
  const route = routeFor(plant.product, plant.installed);
  const cards = kaizens.map((k) => KAIZEN[k]);
  const onRoute = new Set(route.map((s) => s.id));

  const m: Record<StationId, number> = {};
  for (const s of route) {
    let x = 1;
    for (const u of UPGRADES) {
      if (u.cut && (u.cut.stations?.includes(s.id) || u.cut.areas?.includes(s.area))) x *= u.cut.mult ** lv(u.id);
    }
    if (s.kind === 'test') x *= 0.7 ** lv('firmware');
    for (const a of route) if (a.aids?.stations.includes(s.id)) x *= a.aids.mult;
    for (const k of cards) {
      for (const c of k.cut ?? []) {
        const hit = c.stations?.includes(s.id) || c.areas?.includes(s.area) || (c.all && s.kind === 'process') || (c.tests && s.kind === 'test');
        if (hit) x *= c.mult;
      }
    }
    m[s.id] = x;
  }

  const classBoost: Partial<Record<DefectClass, number>> = {};
  for (const k of cards) for (const c of k.classDetect?.classes ?? []) classBoost[c] = (classBoost[c] ?? 0) + k.classDetect!.add;
  const sum = (f: (k: (typeof cards)[number]) => number | undefined) => cards.reduce((s, k) => s + (f(k) ?? 0), 0);
  const prod = (f: (k: (typeof cards)[number]) => number | undefined) => cards.reduce((p, k) => p * (f(k) ?? 1), 1);

  return {
    product,
    route,
    defectMult: m,
    detectBoost: 0.06 * lv('firmware') + sum((k) => k.detect),
    classBoost,
    reworkSuccess: clamp(BASE.reworkSuccess + 0.08 * lv('quality') + sum((k) => k.rework), 0, 0.8),
    packCheck: onRoute.has('PACK') ? clamp(BASE.packCheck + 0.15 * lv('packaging'), 0, 0.9) : 0,
    margin: Math.round(product.margin * (1 + 0.08 * lv('lean')) * prod((k) => k.marginMult)),
    returnCost: Math.round(product.returnCost * prod((k) => k.returnMult)),
    lotSize: BASE.lotSize + lv('lean') + sum((k) => k.lotSize),
    shutdownPct: BASE.shutdownPct + sum((k) => k.shutdown),
    warnPct: BASE.warnPct,
    ramp: BASE.ramp * 0.96 ** lv('quality'),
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
  return Math.min(0.6, STATION[station].baseDefect * mult * pressure(line, lotNo));
}

/** Chance a test station catches a defect of this class (0 when it does not test for it). */
export function detectChance(line: Line, station: StationId, cls: DefectClass): number {
  const base = STATION[station].covers?.[cls];
  if (base === undefined) return 0;
  return clamp(base + line.detectBoost + (line.classBoost[cls] ?? 0), 0, BASE.maxDetect);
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
  /** Profit from this lot: margin on shipped sets minus warranty cost of escapes. */
  capital: number;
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
  readonly plant: Plant;
  private readonly rng: Rng;
  private readonly source: 'web' | 'tool';
  private readonly toolId: string | undefined;
  private picked: KaizenId[] = [];
  private lots: LotResult[] = [];
  private ended: RunEndReason | null = null;
  private shippedTotal = 0;
  private capitalTotal = 0;
  private lineCache: Line | null = null;

  constructor(opts: { runId: string; seed: number; plant: Plant; rng: Rng; source: 'web' | 'tool'; toolId?: string }) {
    this.runId = opts.runId;
    this.seed = opts.seed;
    this.plant = { product: opts.plant.product, levels: { ...opts.plant.levels }, installed: [...opts.plant.installed] };
    this.rng = opts.rng;
    this.source = opts.source;
    this.toolId = opts.toolId;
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
    return (this.lineCache ??= lineFor(this.plant, this.picked));
  }

  start(at: number): RunEvent {
    const upgradeLevels = Object.values(this.plant.levels).reduce((s, n) => s + (n ?? 0), 0);
    return {
      type: 'RUN_STARTED', runId: this.runId, seed: this.seed, source: this.source, toolId: this.toolId, upgradeLevels,
      product: this.plant.product, route: this.line.route.map((s) => s.id), at,
    };
  }

  /** Builds the next lot. Ends the run (and says so in the events) when quality is too poor. */
  nextLot(at: number, cycleMs = 0): { lot: LotResult; events: RunEvent[] } {
    if (this.ended) throw new Error('run is over');
    const line = this.line;
    const lotNo = this.lots.length + 1;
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
    const capital = (good + reworked) * line.margin - escaped * line.returnCost;

    const lot: LotResult = {
      lotNo, sets, good, reworked, scrapped, escaped,
      failurePct: round1((100 * (scrapped + escaped)) / sets.length),
      rollingPct,
      capital,
      warning: rollingPct >= line.warnPct,
      // Judged only on a full window: one unlucky first lot is not a trend.
      shutdown: lotNo >= LOOKBACK_LOTS && rollingPct >= line.shutdownPct,
    };
    this.lots.push(lot);
    this.shippedTotal += good + reworked;
    this.capitalTotal += capital;

    const events: RunEvent[] = [
      {
        type: 'LOT_COMPLETED', runId: this.runId, lotNo, sets: sets.length, good, reworked, scrapped, escaped,
        capital, defects: defectCounts(sets), cycleMs, at,
      },
    ];
    if (lot.shutdown) events.push(this.end('QUALITY_HOLD', at));
    return { lot, events };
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

/** Plays a whole run with no one watching (headless lines, tests): random kaizen picks. */
export function simulateRun(
  run: FactoryRun,
  emit: (e: RunEvent) => void,
  clock: () => number,
  maxLots = 200,
): void {
  emit(run.start(clock()));
  while (!run.over) {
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
