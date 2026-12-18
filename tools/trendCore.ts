// Turns running-log entries (logs/game-*.jsonl) into the figures of the soak
// dashboard (docs/soak/*, the "Gammon Gauntlet soak run" artifact): lots per
// minute by source, the steady rate and its 24 h projection, how many browser
// runs reached the MES, runs left open, harness faults, and every finding.
// Pure; tools/trend.ts reads the files and writes the results.

import type { LogEntry } from '../src/telemetry/runLog.ts';

export interface MinuteRow { minute: string; source: 'tool' | 'web'; lots: number; sets: number; shipped: number; scrapped: number; escapes: number }
export interface RunRow { t: string; source: string; toolId: string; runId: string; product: string; upgradeLevels: number; stations: number; reason: string; lots: number; shipped: number; capital: number; durationMs: number }
export interface FindingRow { t: string; src: string; id: string; msg: string }

export interface Trend {
  from: string | null;
  to: string | null;
  hours: number;
  steadyLotsPerMin: number;
  lotsPerDay: number;
  linesOnline: number;
  webRunsPlayed: number;
  webRunsRecorded: number;
  webCapturePct: number | null;
  openRuns: { tool: number; web: number };
  orphanedRuns: number;
  unknownLots: number;
  harnessFaults: Record<string, number>;
  harnessFaultsPerHour: number;
  findings: { id: string; count: number; first: string; last: string; lastMsg: string }[];
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function summarize(entries: readonly LogEntry[]): { trend: Trend; minutes: MinuteRow[]; runs: RunRow[]; findings: FindingRow[] } {
  const sorted = [...entries].sort((a, b) => a.t.localeCompare(b.t));
  const mesTrend = sorted.filter((e) => e.src === 'mes' && e.kind === 'trend');
  const minutes: MinuteRow[] = [];
  for (const e of mesTrend) {
    for (const source of ['tool', 'web'] as const) {
      const c = (e[source] ?? {}) as Record<string, unknown>;
      minutes.push({
        minute: String(e.minute ?? e.t), source,
        lots: num(c.lots), sets: num(c.sets), shipped: num(c.shipped), scrapped: num(c.scrapped), escapes: num(c.escapes),
      });
    }
  }

  // Steady rate: median of the lines' full minutes, leaving out the first and last five.
  const full = mesTrend.filter((e) => num(e.seconds) >= 55).map((e) => num((e.tool as Record<string, unknown> | undefined)?.lots));
  const inner = full.length > 12 ? full.slice(5, -5) : full;
  const sortedRates = [...inner].sort((a, b) => a - b);
  const steady = sortedRates.length ? sortedRates[Math.floor(sortedRates.length / 2)] : 0;

  // Browser capture (F-001): of the runs browsers finished (their own log), how many the MES also has as finished.
  const mesRunIds = new Set(sorted.filter((e) => e.src === 'mes' && e.kind === 'run').map((e) => String(e.runId)));
  const played = new Set(sorted.filter((e) => e.src === 'web' && e.kind === 'run').map((e) => String(e.runId)));
  const webRunsPlayed = played.size;
  const webRunsRecorded = [...played].filter((id) => mesRunIds.has(id)).length;
  const last = mesTrend[mesTrend.length - 1];

  const runs: RunRow[] = sorted
    .filter((e) => e.src === 'mes' && e.kind === 'run')
    .map((e) => ({
      t: e.t, source: String(e.source), toolId: String(e.toolId ?? ''), runId: String(e.runId), product: String(e.product),
      upgradeLevels: num(e.upgradeLevels), stations: num(e.stations), reason: String(e.reason), lots: num(e.lots),
      shipped: num(e.shipped), capital: num(e.capital), durationMs: num(e.durationMs),
    }));

  const findingRows: FindingRow[] = sorted.filter((e) => e.kind === 'finding').map((e) => ({ t: e.t, src: e.src, id: String(e.id), msg: String(e.msg) }));
  const byId = new Map<string, Trend['findings'][number]>();
  for (const f of findingRows) {
    const g = byId.get(f.id);
    if (g) Object.assign(g, { count: g.count + 1, last: f.t, lastMsg: f.msg });
    else byId.set(f.id, { id: f.id, count: 1, first: f.t, last: f.t, lastMsg: f.msg });
  }

  const harness = sorted.filter((e) => e.src === 'harness' && e.kind === 'harness' && e.event !== 'info');
  const faults: Record<string, number> = {};
  for (const h of harness) faults[String(h.event)] = (faults[String(h.event)] ?? 0) + 1;
  const harnessAll = sorted.filter((e) => e.src === 'harness');
  const harnessHours = harnessAll.length > 1 ? (Date.parse(harnessAll[harnessAll.length - 1].t) - Date.parse(harnessAll[0].t)) / 3.6e6 : 0;

  const from = sorted[0]?.t ?? null;
  const to = sorted[sorted.length - 1]?.t ?? null;
  const trend: Trend = {
    from,
    to,
    hours: from && to ? Math.round(((Date.parse(to) - Date.parse(from)) / 3.6e6) * 10) / 10 : 0,
    steadyLotsPerMin: steady,
    lotsPerDay: steady * 1440,
    linesOnline: num(last?.toolsOnline),
    webRunsPlayed,
    webRunsRecorded,
    webCapturePct: webRunsPlayed ? Math.round((1000 * webRunsRecorded) / webRunsPlayed) / 10 : null,
    openRuns: (last?.open as Trend['openRuns'] | undefined) ?? { tool: 0, web: 0 },
    orphanedRuns: num(last?.orphaned),
    unknownLots: num(last?.unknownLots),
    harnessFaults: faults,
    harnessFaultsPerHour: harnessHours > 0 ? Math.round((harness.length / harnessHours) * 100) / 100 : 0,
    findings: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
  return { trend, minutes, runs, findings: findingRows };
}

/** Rows to CSV with a header line; quotes cells that need it. */
export function toCsv<T extends object>(rows: readonly T[], columns: readonly (keyof T & string)[]): string {
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}

/** Parses JSON lines, skipping any line that is not a log entry. */
export function parseJsonl(text: string): LogEntry[] {
  const out: LogEntry[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as LogEntry;
      if (typeof e.t === 'string' && typeof e.kind === 'string') out.push(e);
    } catch {
      // A line cut short by a crash: skip it.
    }
  }
  return out;
}
