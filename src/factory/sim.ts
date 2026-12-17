// The factory rules. A run makes lots of backgammon sets until quality gets so
// bad the factory shuts down (a quality hold). Everything random comes from a
// seeded RNG, so a run replays exactly from its seed: the tests, the browser
// and the headless lines (tools/line.ts) all use this same code.
//
// How one set goes down the line:
//   SOURCE..ASSY  each station may give it a defect (at most one per set)
//   TEST          the fixture catches a defect with chance `detection`; caught
//                 sets go to rework, which saves them or scraps them. The
//                 fixture can also false-fail a good set (same path).
//                 Defects it misses ESCAPE to a customer and come back as returns.
//   PACK          a good set can still get a packing defect; the label scan
//                 catches `packCheck` of those (repacked), the rest escape.
// Failures = scrapped + escaped. When the failure rate over the last three lots
// reaches the shutdown limit, the run is over.

import { BASE, KAIZEN_EVERY, KAIZENS, LOOKBACK_LOTS, STATION, STATIONS, type KaizenId, type Levels, type StationId } from './content.ts';
import { pick, type Rng } from './rng.ts';
import type { RunEvent } from '../telemetry/events.ts';

/** The line's settings once upgrades and kaizens are applied. */
export interface Line {
  /** Multiplier on each station's base defect rate. */
  defectMult: Record<StationId, number>;
  detection: number;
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

export function lineFor(levels: Levels, kaizens: readonly KaizenId[]): Line {
  const lv = (id: keyof Levels) => levels[id] ?? 0;
  const has = (id: KaizenId) => kaizens.includes(id);
  const m: Record<StationId, number> = {
    SOURCE: 0.85 ** lv('sourcing'),
    CNC: 0.82 ** lv('cnc'),
    CARVE: 0.82 ** lv('carving'),
    FINISH: 0.82 ** lv('finishing'),
    ASSY: 0.82 ** lv('assembly'),
    TEST: 0.7 ** lv('firmware'),
    PACK: 0.8 ** lv('packaging'),
  };
  if (has('supplier_audit')) m.SOURCE *= 0.5;
  if (has('fresh_end_mills')) m.CNC *= 0.5;
  if (has('inlay_gauge')) m.CARVE *= 0.5;
  if (has('humidity_control')) m.FINISH *= 0.5;
  if (has('checker_scale')) m.ASSY *= 0.4;
  if (has('firmware_hotfix')) m.TEST *= 0.5;
  if (has('label_lock')) m.PACK *= 0.4;
  if (has('premium_walnut')) m.SOURCE *= 1.2;
  const all = (has('gemba_walk') ? 0.9 : 1) * (has('overtime') ? 1.1 : 1);
  for (const s of STATIONS) m[s.id] *= all;

  return {
    defectMult: m,
    detection: clamp(BASE.detection + 0.06 * lv('firmware') + (has('firmware_hotfix') ? 0.1 : 0), 0, 0.85),
    reworkSuccess: clamp(BASE.reworkSuccess + 0.08 * lv('quality') + (has('rework_cell') ? 0.15 : 0), 0, 0.8),
    packCheck: clamp(BASE.packCheck + 0.15 * lv('packaging'), 0, 0.9),
    margin: BASE.margin + 2 * lv('lean') + (has('premium_walnut') ? 8 : 0),
    returnCost: BASE.returnCost,
    lotSize: BASE.lotSize + lv('lean') + (has('overtime') ? 3 : 0),
    shutdownPct: BASE.shutdownPct + (has('andon_cord') ? 3 : 0),
    warnPct: BASE.warnPct,
    ramp: BASE.ramp * 0.93 ** lv('quality'),
  };
}

/**
 * Demand and wear push every defect rate up by a fixed share each lot
 * (compounding), so even a fully upgraded factory eventually shuts down.
 */
export function pressure(line: Line, lotNo: number): number {
  return (1 + line.ramp) ** (lotNo - 1);
}

/** Chance a set picks up a defect at a station on a given lot (for TEST: chance of a false fail). */
export function defectRate(line: Line, station: StationId, lotNo: number): number {
  return Math.min(0.6, STATION[station].baseDefect * line.defectMult[station] * pressure(line, lotNo));
}

export type Outcome = 'GOOD' | 'REWORKED' | 'SCRAPPED' | 'ESCAPED';

export interface SetResult {
  serial: string;
  /** Where the set picked up its defect (TEST = a fixture false fail), if it did. */
  defectAt: StationId | null;
  code: string | null;
  /** Station that caught it: TEST (fixture) or PACK (label scan). */
  caughtAt: 'TEST' | 'PACK' | null;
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
  const roll = (p: number) => rng() < p;
  const codeAt = (s: StationId) => {
    const d = STATION[s].defects;
    return d[Math.floor(rng() * d.length)].code;
  };
  let defectAt: StationId | null = null;
  let code: string | null = null;
  for (const s of ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY'] as const) {
    if (roll(defectRate(line, s, lotNo))) {
      defectAt = s;
      code = codeAt(s);
      break;
    }
  }
  // Test fixture: catches real defects, and now and then fails a good set.
  if (defectAt ? roll(line.detection) : roll(defectRate(line, 'TEST', lotNo))) {
    if (!defectAt) {
      defectAt = 'TEST';
      code = 'FIXTURE_FALSE_FAIL';
    }
    return { serial, defectAt, code, caughtAt: 'TEST', outcome: roll(line.reworkSuccess) ? 'REWORKED' : 'SCRAPPED' };
  }
  if (defectAt) return { serial, defectAt, code, caughtAt: null, outcome: 'ESCAPED' };
  // Pack & label.
  if (roll(defectRate(line, 'PACK', lotNo))) {
    const caught = roll(line.packCheck);
    return { serial, defectAt: 'PACK', code: codeAt('PACK'), caughtAt: caught ? 'PACK' : null, outcome: caught ? 'REWORKED' : 'ESCAPED' };
  }
  return { serial, defectAt: null, code: null, caughtAt: null, outcome: 'GOOD' };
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
  readonly levels: Levels;
  private readonly rng: Rng;
  private readonly source: 'web' | 'tool';
  private readonly toolId: string | undefined;
  private picked: KaizenId[] = [];
  private lots: LotResult[] = [];
  private ended: RunEndReason | null = null;
  private shippedTotal = 0;
  private capitalTotal = 0;

  constructor(opts: { runId: string; seed: number; levels: Levels; rng: Rng; source: 'web' | 'tool'; toolId?: string }) {
    this.runId = opts.runId;
    this.seed = opts.seed;
    this.levels = { ...opts.levels };
    this.rng = opts.rng;
    this.source = opts.source;
    this.toolId = opts.toolId;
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
    return lineFor(this.levels, this.picked);
  }

  start(at: number): RunEvent {
    const upgradeLevels = Object.values(this.levels).reduce((s, n) => s + (n ?? 0), 0);
    return { type: 'RUN_STARTED', runId: this.runId, seed: this.seed, source: this.source, toolId: this.toolId, upgradeLevels, at };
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

  private offerable(): KaizenId[] {
    return KAIZENS.map((k) => k.id).filter((id) => !this.picked.includes(id));
  }

  /** Three cards the run does not have yet, in random order. */
  offer(): KaizenId[] {
    return pick(this.offerable(), 3, this.rng);
  }

  pickKaizen(id: KaizenId, at: number): RunEvent {
    if (this.picked.includes(id)) throw new Error(`already have ${id}`);
    this.picked.push(id);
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
