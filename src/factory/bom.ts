/**
 * The bill of materials of a set: every part it is made of, where it is used, where it comes from, what it costs
 * against its list price and why, its share of the set's cost, and how the run has gone at the station that uses it.
 * Build spec shows it; the MES gets the same rows every week (LOT_DETAIL `bom`, table lot_bom).
 */
import { FAB_CHAIN, FAB_FEEDS, STATION, type StationId } from './content.ts';
import { ownSilicon, STOCK_KEY, type Line, type LotResult } from './sim.ts';

export type BomSource = 'stock' | 'spec' | 'own' | 'fab' | 'bought';

export const SOURCE_LABEL: Record<BomSource, string> = {
  stock: 'Board stock, bought in',
  spec: 'Bought in, your build-spec pick',
  own: 'Made in your own wafer fab',
  fab: 'Fab consumables, bought in',
  bought: 'Bought in',
};

export interface BomRow {
  station: StationId | null;
  part: string;
  /** Where it is used: the station's name, or "Board" for the stock. */
  usedAt: string;
  source: BomSource;
  /** List price and this week's price, one a set. */
  list: number;
  cost: number;
  /** This week's price against the list price, percent (+ dearer, − cheaper). */
  vsList: number;
  /** Share of a set's parts and materials, percent. */
  share: number;
  /** Spend on it for a week at the coming week's lot size. */
  perWeek: number;
  /** What moves the price, by name. */
  why: string[];
  /** Run so far at the station that uses it: sets that picked up a defect there, and their share of the sets started. */
  defects: number;
  defectPct: number;
}

export interface Bom {
  rows: BomRow[];
  /** A set's parts and materials: this week and at list prices. */
  perSet: number;
  listPerSet: number;
  /** For a week at the coming lot size. */
  perWeek: number;
  /** Run so far: what parts and materials cost, the sets started, and a set's cost week by week. */
  spent: number;
  started: number;
  trend: number[];
  /** The whole wafer fab is on the line: the chips are the plant's own. */
  ownSilicon: boolean;
  /** What moves the price of every part this week (a shut trade route, the parts on the line): said once, not on each row. */
  common: string[];
  /** What moves the price of every part but the board stock (the parts, rivals and robots on the line). */
  commonParts: string[];
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

/** The run so far, as the bill needs it: worked out once a week, not once a frame. */
export interface RunTally {
  started: number;
  /** Sets that picked up a defect, by the station that made it. */
  madeAt: ReadonlyMap<StationId, number>;
  spent: number;
  trend: number[];
}

export function tallyRun(history: readonly LotResult[]): RunTally {
  const madeAt = new Map<StationId, number>();
  let started = 0;
  let spent = 0;
  for (const l of history) {
    started += l.sets.length;
    spent += l.money.materials;
    for (const s of l.sets) if (s.defectAt) madeAt.set(s.defectAt, (madeAt.get(s.defectAt) ?? 0) + 1);
  }
  return { started, madeAt, spent, trend: history.map((l) => l.unitCost) };
}

const FAB = new Set<string>(FAB_CHAIN);
const NO_RUN: RunTally = { started: 0, madeAt: new Map(), spent: 0, trend: [] };

/**
 * The bill for the coming week's line. `reasons`: what moves each price (sim.ts costReasons); `run`: the run so far
 * (tallyRun), nothing before a run.
 */
export function billOfMaterials(line: Line, reasons: ReadonlyMap<string, string[]> = new Map(), run: RunTally = NO_RUN): Bom {
  const own = ownSilicon(line.route);
  const fab = FAB;
  const { started, madeAt } = run;
  const perSet = line.costs.reduce((n, c) => n + c.cost, 0);
  const listPerSet = line.costs.reduce((n, c) => n + c.list, 0);
  const rows = line.costs.map((c): BomRow => {
    const st = c.station ? STATION[c.station] : null;
    const source: BomSource = !c.station
      ? 'stock'
      : own && c.station === FAB_FEEDS
        ? 'own'
        : fab.has(c.station)
          ? 'fab'
          : c.pick
            ? 'spec'
            : 'bought';
    const defects = c.station ? (madeAt.get(c.station) ?? 0) : 0;
    return {
      station: c.station,
      part: c.name,
      usedAt: st ? `${st.icon} ${st.name}` : 'Board',
      source,
      list: c.list,
      cost: c.cost,
      vsList: c.list > 0 ? pct(c.cost - c.list, c.list) : 0,
      share: pct(c.cost, perSet),
      perWeek: c.cost * line.lotSize,
      why: reasons.get(c.station ?? STOCK_KEY) ?? [],
      defects,
      defectPct: pct(defects, started),
    };
  });
  // A reason on every row is the line's, not the part's: lift it out so each row says only its own.
  const shared = (list: BomRow[]) => (list.length > 1 ? list[0].why.filter((w) => list.every((r) => r.why.includes(w))) : []);
  const common = shared(rows);
  const parts = rows.filter((r) => r.station);
  const commonParts = shared(parts).filter((w) => !common.includes(w));
  for (const r of rows) r.why = r.why.filter((w) => !common.includes(w) && !(r.station && commonParts.includes(w)));
  return {
    common,
    commonParts,
    rows,
    perSet,
    listPerSet,
    perWeek: perSet * line.lotSize,
    spent: run.spent,
    started,
    trend: run.trend,
    ownSilicon: own,
  };
}
