// The MES record: lots (runs), step results (matches), relics, equipment and
// alarms. Two implementations: in memory (dev, tests) and MariaDB (production).
// Both answer the same dashboard query so the UI never knows which it has.

import type { RunEvent } from '../../src/telemetry/events.ts';

export interface StepYield {
  floor: number;
  opponent: string;
  attempts: number;
  passes: number;
  yieldPct: number;
}

export interface ParetoBar {
  code: string;
  count: number;
  cumulativePct: number;
}

export interface ControlChart {
  /** Turns per match, oldest first. */
  points: { turns: number; result: 'PASS' | 'FAIL' }[];
  mean: number;
  ucl: number;
  lcl: number;
}

export interface RelicRate {
  relic: string;
  lots: number;
  cleared: number;
  clearRatePct: number;
}

export interface Tool {
  toolId: string;
  mdln: string;
  softrev: string;
  state: 'ONLINE' | 'OFFLINE';
  lastSeen: number;
  lots: number;
  activeAlarms: string[];
}

export interface LotRow {
  runId: string;
  source: 'web' | 'tool';
  toolId: string | null;
  status: 'ACTIVE' | 'CLEARED' | 'SCRAPPED';
  floor: number;
  chips: number;
  startedAt: number;
}

export interface Dashboard {
  kpis: {
    lotsStarted: number;
    lotsActive: number;
    lotsCleared: number;
    lotsScrapped: number;
    /** Cleared / finished lots. */
    lineYieldPct: number;
    /** Steps passed on the first attempt / steps attempted at least once. */
    firstPassYieldPct: number;
    avgFloorReached: number;
    matches: number;
  };
  stepYield: StepYield[];
  lossPareto: ParetoBar[];
  spc: ControlChart;
  relics: RelicRate[];
  equipment: Tool[];
  recentLots: LotRow[];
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

/** Sorts loss counts high to low and adds the running percentage. */
export function pareto(counts: Map<string, number>): ParetoBar[] {
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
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
  const xs = points.map((p) => p.turns);
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  let mr = 0;
  for (let i = 1; i < xs.length; i++) mr += Math.abs(xs[i] - xs[i - 1]);
  const sigma = xs.length > 1 ? mr / (xs.length - 1) / 1.128 : 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  return { points, mean: round(mean), ucl: round(mean + 3 * sigma), lcl: round(Math.max(0, mean - 3 * sigma)) };
}

/** How many recent matches the control chart shows. */
export const SPC_WINDOW = 60;
export const RECENT_LOTS = 12;
