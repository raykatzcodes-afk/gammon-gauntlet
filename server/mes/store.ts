// The MES record: runs, lots, defects, kaizen picks, equipment (production
// lines) and alarms. Two implementations: in memory (dev, tests) and MariaDB
// (production). Both answer the same dashboard query so the UI never knows
// which one it has.

import type { RunEvent } from '../../src/telemetry/events.ts';
import type { Analytics } from './detailTables.ts';

export type { Analytics };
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
  insights: Insights;
  history: History;
}

/** The plant's record over time: everything the MES has ever been told, in buckets and run by run. */
export interface History {
  /** Length of a timeline bucket in ms: the smallest of BUCKETS that fits the whole record into MAX_BUCKETS. */
  bucketMs: number;
  /** One entry per bucket that had production, oldest first. `at` is the bucket's start, epoch ms. */
  timeline: { at: number; lots: number; sets: number; shipped: number; scrapped: number; escaped: number; capital: number }[];
  /** The last RUN_HISTORY finished runs, oldest first. `started` is the sets they started. */
  runs: { runId: string; source: 'web' | 'tool'; product: string; startedAt: number; lots: number; started: number; shipped: number; capital: number; upgradeLevels: number }[];
  records: {
    mostShipped: RunRow | null;
    longest: RunRow | null;
    mostProfit: RunRow | null;
    /** The single lot (week) that earned the most. */
    bestWeek: { runId: string; lotNo: number; capital: number } | null;
  };
  /** The stations that caused the most defects, with their defects in each timeline bucket. */
  defectTrend: { station: string; total: number; perBucket: number[] }[];
  /** Every product ever built: how its runs went. */
  products: { product: string; runs: number; avgLots: number; avgShipped: number; yieldPct: number; capital: number }[];
}

export const RUN_HISTORY = 60;
export const MAX_BUCKETS = 48;
export const STATION_TREND = 4;
const MIN = 60_000;
/** Timeline bucket lengths to choose from: ten seconds (a short session still shows a curve) up to a week. */
export const BUCKETS = [MIN / 6, MIN, 5 * MIN, 15 * MIN, 60 * MIN, 6 * 60 * MIN, 24 * 60 * MIN, 7 * 24 * 60 * MIN];
/** The bucket length for a record that spans this long. */
export const bucketFor = (spanMs: number) => BUCKETS.find((b) => spanMs / b < MAX_BUCKETS) ?? BUCKETS[BUCKETS.length - 1];

/** The plant's books and habits: where the sets went, how fast, how long runs last, and whether investment pays. */
export interface Insights {
  outcomes: { good: number; reworked: number; scrapped: number; escaped: number };
  /** Profit of every lot added up (a run's own total never goes below zero; this can). */
  capital: number;
  /** Sets per minute over the last THROUGHPUT_MINUTES minutes that had lots, oldest first. `minute` is the minute's start, epoch ms. */
  throughput: { minute: number; sets: number; shipped: number }[];
  /** Finished runs by how many lots they lasted, in bands of RUN_BAND lots. */
  runLengths: { from: number; to: number; runs: number }[];
  endReasons: { reason: 'QUALITY_HOLD' | 'STOPPED'; runs: number }[];
  /** Finished runs by upgrade levels owned at the start, in bands of LEVEL_BAND. */
  investment: { from: number; to: number; runs: number; avgShipped: number; avgLots: number }[];
  /** Output by production line (headless lines only). */
  lines: { toolId: string; runs: number; shipped: number; capital: number }[];
}

export const THROUGHPUT_MINUTES = 30;
export const RUN_BAND = 5;
export const LEVEL_BAND = 10;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Finished runs in bands of how many lots they lasted. */
export function runLengthBands(lots: readonly number[]): Insights['runLengths'] {
  const m = new Map<number, number>();
  for (const n of lots) {
    const from = Math.floor(Math.max(0, n - 1) / RUN_BAND) * RUN_BAND + 1;
    m.set(from, (m.get(from) ?? 0) + 1);
  }
  return [...m].sort((a, b) => a[0] - b[0]).map(([from, runs]) => ({ from, to: from + RUN_BAND - 1, runs }));
}

/** Finished runs in bands of upgrade levels, with what a run in each band shipped and how long it lasted. */
export function investmentBands(runs: readonly { upgradeLevels: number; shipped: number; lots: number }[]): Insights['investment'] {
  const m = new Map<number, { runs: number; shipped: number; lots: number }>();
  for (const r of runs) {
    const from = Math.floor(r.upgradeLevels / LEVEL_BAND) * LEVEL_BAND;
    const b = m.get(from) ?? { runs: 0, shipped: 0, lots: 0 };
    b.runs++;
    b.shipped += r.shipped;
    b.lots += r.lots;
    m.set(from, b);
  }
  return [...m]
    .sort((a, b) => a[0] - b[0])
    .map(([from, b]) => ({ from, to: from + LEVEL_BAND - 1, runs: b.runs, avgShipped: Math.round(b.shipped / b.runs), avgLots: round1(b.lots / b.runs) }));
}

/** One finished run on the leaderboard. */
export interface LeaderRow {
  rank: number;
  runId: string;
  /** The name the player gave; '' when they gave none. A line's runs carry its tool id instead. */
  player: string;
  source: 'web' | 'tool';
  toolId: string | null;
  product: string;
  shipped: number;
  lots: number;
  capital: number;
  endedAt: number;
}

/** How much everyone has played, and the best runs: what GET /api/leaderboard answers. */
export interface Leaderboard {
  /** Whose record this is: a server everyone reports to, or one browser's own (the demo build). */
  scope: 'server' | 'browser';
  /** Weeks people have played: every week of every browser run. */
  weeksPlayed: number;
  /** Weeks the production lines have run on top of that. */
  weeksByLines: number;
  /** Browser runs started. */
  runsPlayed: number;
  /** Different names on record. */
  players: number;
  /** Sets shipped by browser runs. */
  setsShipped: number;
  /** Finished runs by sets shipped, best first; the earlier run wins a tie. */
  top: LeaderRow[];
}

export const LEADERBOARD_SIZE = 20;

export interface Store {
  record(e: RunEvent): Promise<void>;
  toolOnline(toolId: string, mdln: string, softrev: string, at: number): Promise<void>;
  toolOffline(toolId: string, at: number): Promise<void>;
  alarm(toolId: string, alid: number, text: string, set: boolean, at: number): Promise<void>;
  dashboard(): Promise<Dashboard>;
  leaderboard(): Promise<Leaderboard>;
  /** The analytics over the detail tables (detailTables.ts). */
  analytics(): Promise<Analytics>;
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
