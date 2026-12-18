// The MES record: runs, lots, defects, kaizen picks, equipment (production
// lines) and alarms. Two implementations: in memory (dev, tests) and MariaDB
// (production). Both answer the same dashboard query so the UI never knows
// which one it has.

import type { RunEvent } from '../../src/telemetry/events.ts';
import { STATION_IDS } from '../../src/factory/content.ts';

export interface StationYield {
  station: string;
  /** Sets that went through the station. */
  sets: number;
  /** Defects the station caused. */
  defects: number;
  yieldPct: number;
}

export interface ParetoBar {
  code: string;
  count: number;
  cumulativePct: number;
}

export interface ControlChart {
  /** Failure rate (%) of each recent lot, oldest first. */
  points: { value: number; label: string }[];
  mean: number;
  ucl: number;
  lcl: number;
}

export interface KaizenStat {
  kaizen: string;
  runs: number;
  /** Average lots a run lasted when it had this card. */
  avgLots: number;
}

export interface Tool {
  toolId: string;
  mdln: string;
  softrev: string;
  state: 'ONLINE' | 'OFFLINE';
  lastSeen: number;
  runs: number;
  activeAlarms: string[];
}

export interface RunRow {
  runId: string;
  source: 'web' | 'tool';
  toolId: string | null;
  status: 'RUNNING' | 'QUALITY_HOLD' | 'STOPPED';
  /** What the run built. */
  product: string;
  upgradeLevels: number;
  lots: number;
  shipped: number;
  capital: number;
  startedAt: number;
}

export interface ProductOutput {
  product: string;
  runs: number;
  setsShipped: number;
  capital: number;
}

export interface Dashboard {
  kpis: {
    runsStarted: number;
    runsActive: number;
    lotsCompleted: number;
    setsStarted: number;
    setsShipped: number;
    /** Sets that passed every station with no defect and no rework / sets started. */
    firstPassYieldPct: number;
    /** Sets shipped without a defect (first pass + reworked) / sets started. */
    lineYieldPct: number;
    /** Rolled throughput yield: the product of every station's yield. */
    rtyPct: number;
    /** Escapes (customer returns) / sets started. */
    escapePct: number;
    avgLotsPerRun: number;
  };
  /** Only stations some run went through, in process order. */
  stationYield: StationYield[];
  products: ProductOutput[];
  defectPareto: ParetoBar[];
  spc: ControlChart;
  kaizens: KaizenStat[];
  equipment: Tool[];
  recentRuns: RunRow[];
  highScores: RunRow[];
}

export interface Store {
  record(e: RunEvent): Promise<void>;
  toolOnline(toolId: string, mdln: string, softrev: string, at: number): Promise<void>;
  toolOffline(toolId: string, at: number): Promise<void>;
  alarm(toolId: string, alid: number, text: string, set: boolean, at: number): Promise<void>;
  dashboard(): Promise<Dashboard>;
  close(): Promise<void>;
}

export const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10);

/** Rolled throughput yield from per-station yields (in %). */
export function rty(stations: readonly StationYield[]): number {
  if (stations.length === 0) return 0;
  return Math.round(stations.reduce((p, s) => p * (s.yieldPct / 100), 1) * 1000) / 10;
}

/** Sorts defect counts high to low and adds the running percentage. */
export function pareto(counts: Map<string, number>): ParetoBar[] {
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = rows.reduce((s, [, n]) => s + n, 0);
  let run = 0;
  return rows.map(([code, count]) => {
    run += count;
    return { code, count, cumulativePct: pct(run, total) };
  });
}

/**
 * Individuals control chart (I-MR): sigma is estimated from the average
 * moving range divided by d2 = 1.128, the usual SPC constant for n = 2.
 */
export function controlChart(points: ControlChart['points']): ControlChart {
  if (points.length === 0) return { points, mean: 0, ucl: 0, lcl: 0 };
  const xs = points.map((p) => p.value);
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  let mr = 0;
  for (let i = 1; i < xs.length; i++) mr += Math.abs(xs[i] - xs[i - 1]);
  const sigma = xs.length > 1 ? mr / (xs.length - 1) / 1.128 : 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  return { points, mean: round(mean), ucl: round(mean + 3 * sigma), lcl: round(Math.max(0, mean - 3 * sigma)) };
}

/** Process order, so the dashboard always lists stations the same way. */
export const STATION_ORDER: readonly string[] = STATION_IDS;

/**
 * Station yields in process order from the sets each station saw (the lots of
 * runs whose route had it) and the defects it caused. A run the MES never saw
 * start has no route, so its defects can outnumber the sets; yield stops at 0.
 */
export function stationYields(seen: Map<string, number>, defects: Map<string, number>): StationYield[] {
  const order = new Map(STATION_ORDER.map((id, i) => [id, i]));
  return [...seen]
    .filter(([, sets]) => sets > 0)
    .sort((a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999))
    .map(([station, sets]) => {
      const d = defects.get(station) ?? 0;
      return { station, sets, defects: d, yieldPct: pct(Math.max(0, sets - d), sets) };
    });
}

/** How many recent lots the control chart shows. */
export const SPC_WINDOW = 60;
export const RECENT_RUNS = 12;
export const HIGH_SCORES = 10;
