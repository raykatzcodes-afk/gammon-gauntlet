// The game's running log: one JSON object per line, written by the MES to
// logs/game-YYYY-MM-DD.jsonl and kept by each browser in localStorage. It holds
// what happened (runs), how it is trending (a sample per minute) and the known
// failures from docs/FINDINGS.md the moment they show up ("finding" entries).
//
// RunWatch is the part both sides share: it follows runs as their events
// arrive and flags the failures it can see. Pure; the caller supplies the time.

import type { RunEvent, RunStarted } from './events.ts';

export type LogSource = 'mes' | 'web' | 'harness';
export type LogKind = 'session' | 'run' | 'trend' | 'finding' | 'harness' | 'telemetry';

export interface LogEntry {
  /** ISO time the entry was made. */
  t: string;
  src: LogSource;
  kind: LogKind;
  [field: string]: unknown;
}

export interface Finding {
  /** The id in docs/FINDINGS.md, e.g. F-002. */
  id: string;
  msg: string;
  data?: Record<string, unknown>;
}

/** A finished run, as the log records it. */
export interface RunSummary {
  runId: string;
  source: 'web' | 'tool';
  toolId?: string;
  product: string;
  upgradeLevels: number;
  stations: number;
  lots: number;
  shipped: number;
  capital: number;
  reason: string;
  durationMs: number;
}

interface OpenRun {
  source: 'web' | 'tool';
  toolId?: string;
  product: string;
  upgradeLevels: number;
  stations: number;
  startedAt: number;
  lastAt: number;
  /** Weeks in a row each fitted part (by slot and id) has done nothing, and whether F-040 was flagged this run. */
  idle?: Map<string, number>;
  idleFlagged?: boolean;
}

/** Weeks in a row a fitted part may sit idle before F-040 is flagged. */
export const IDLE_PART_WEEKS = 3;

export interface RunWatchOptions {
  /** Runs in a row with nothing new bought before F-003 is flagged. Default 20. */
  plateauRuns?: number;
  /** A web run with no events for this long counts as abandoned (F-002). Default 10 min. */
  silentMs?: number;
  /** Also watch web runs for a plateau (true in the browser, where all runs are one player's). */
  plateauWeb?: boolean;
}

const KEEP_ENDED = 5000;

export class RunWatch {
  private open = new Map<string, OpenRun>();
  private ended = new Set<string>();
  private progress = new Map<string, { sig: string; same: number }>();
  private flaggedUnknown = new Set<string>();
  /** Runs given up on as abandoned (F-002) since the watch started. */
  orphaned = 0;
  /** Lots seen for runs that never started here (F-001 when it comes from a browser). */
  unknownLots = 0;
  private readonly plateauRuns: number;
  private readonly silentMs: number;
  private readonly plateauWeb: boolean;

  constructor(o: RunWatchOptions = {}) {
    this.plateauRuns = o.plateauRuns ?? 20;
    this.silentMs = o.silentMs ?? 10 * 60_000;
    this.plateauWeb = o.plateauWeb ?? false;
  }

  onEvent(e: RunEvent, now: number): { run?: RunSummary; findings: Finding[] } {
    const findings: Finding[] = [];
    if (e.type === 'RUN_STARTED') {
      const r = openRun(e, now);
      this.open.set(e.runId, r);
      const f = this.checkPlateau(e.runId, r);
      if (f) findings.push(f);
      return { findings };
    }
    const r = this.open.get(e.runId);
    if (e.type === 'RUN_ENDED') {
      if (!r) return { findings };
      this.open.delete(e.runId);
      this.remember(e.runId);
      const run: RunSummary = {
        runId: e.runId, source: r.source, toolId: r.toolId, product: r.product, upgradeLevels: r.upgradeLevels, stations: r.stations,
        lots: e.lots, shipped: e.shipped, capital: e.capital, reason: e.reason, durationMs: Math.max(0, e.at - r.startedAt),
      };
      return { run, findings };
    }
    if (r) {
      r.lastAt = now;
      if (e.type === 'LOT_DETAIL' && e.modules) {
        const f = this.checkIdleParts(e.runId, e.lotNo, r, e.modules);
        if (f) findings.push(f);
      }
      return { findings };
    }
    if (e.type === 'LOT_COMPLETED' && !this.ended.has(e.runId)) {
      this.unknownLots++;
      if (!this.flaggedUnknown.has(e.runId)) {
        this.flaggedUnknown.add(e.runId);
        if (this.flaggedUnknown.size > KEEP_ENDED) this.flaggedUnknown.clear();
        findings.push({
          id: 'F-001',
          msg: `lot ${e.lotNo} arrived for run ${e.runId.slice(0, 8)}, which never started here (its RUN_STARTED was lost, or the MES restarted mid-run)`,
          data: { runId: e.runId, lotNo: e.lotNo },
        });
      }
    }
    return { findings };
  }

  /** A line went offline: its open run will never end (F-002). */
  onToolOffline(toolId: string, now: number): Finding[] {
    const out: Finding[] = [];
    for (const [runId, r] of this.open) {
      if (r.toolId !== toolId) continue;
      this.open.delete(runId);
      this.remember(runId);
      this.orphaned++;
      out.push({
        id: 'F-002',
        msg: `${toolId} went offline in the middle of run ${runId.slice(0, 8)}; the MES keeps it RUNNING forever`,
        data: { runId, toolId, lotsAgoMs: now - r.lastAt },
      });
    }
    return out;
  }

  /** Gives up on web runs that went quiet (F-002). Call about once a minute. */
  sweep(now: number): Finding[] {
    const out: Finding[] = [];
    for (const [runId, r] of this.open) {
      if (r.source !== 'web' || now - r.lastAt < this.silentMs) continue;
      this.open.delete(runId);
      this.remember(runId);
      this.orphaned++;
      out.push({
        id: 'F-002',
        msg: `web run ${runId.slice(0, 8)} has sent nothing for ${Math.round((now - r.lastAt) / 60_000)} min; the MES keeps it RUNNING forever`,
        data: { runId, silentMs: now - r.lastAt },
      });
    }
    return out;
  }

  openCounts(): { tool: number; web: number } {
    let tool = 0;
    let web = 0;
    for (const r of this.open.values()) {
      if (r.source === 'tool') tool++;
      else web++;
    }
    return { tool, web };
  }

  private checkPlateau(runId: string, r: OpenRun): Finding | null {
    if (r.source === 'web' && !this.plateauWeb) return null;
    const key = r.toolId ?? r.source;
    const sig = `${r.product}/${r.upgradeLevels}/${r.stations}`;
    const p = this.progress.get(key);
    if (!p || p.sig !== sig) {
      this.progress.set(key, { sig, same: 1 });
      return null;
    }
    p.same++;
    if (p.same !== this.plateauRuns) return null;
    return {
      id: 'F-003',
      msg: `${key} has started ${p.same} runs in a row with nothing new bought (${r.product}, ${r.upgradeLevels} upgrade levels, ${r.stations} stations): the shop may have run out`,
      data: { key, runs: p.same, product: r.product, upgradeLevels: r.upgradeLevels, stations: r.stations, runId },
    };
  }

  /**
   * F-040: a part fitted where it does nothing (its station off the line, or the layer of the software stack it
   * needs missing) for IDLE_PART_WEEKS weeks in a row: the parts and the line have drifted apart. Once per run.
   */
  private checkIdleParts(runId: string, lotNo: number, r: OpenRun, modules: readonly { id: string; at?: string; active: boolean }[]): Finding | null {
    if (r.idleFlagged) return null;
    const before = r.idle ?? new Map<string, number>();
    const now = new Map<string, number>();
    for (const m of modules) {
      if (m.active) continue;
      const key = `${m.id}@${m.at ?? ''}`;
      now.set(key, (before.get(key) ?? 0) + 1);
    }
    r.idle = now;
    const long = [...now].filter(([, n]) => n >= IDLE_PART_WEEKS).map(([k]) => k);
    if (!long.length) return null;
    r.idleFlagged = true;
    return {
      id: 'F-040',
      msg: `run ${runId.slice(0, 8)} has had ${long.length === 1 ? 'a part' : `${long.length} parts`} fitted and doing nothing for ${IDLE_PART_WEEKS} weeks (${long.join(', ')}): its station is off the line, or the layer it needs is missing`,
      data: { runId, lotNo, parts: long },
    };
  }

  private remember(runId: string) {
    this.ended.add(runId);
    if (this.ended.size > KEEP_ENDED) this.ended.delete(this.ended.values().next().value!);
  }
}

function openRun(e: RunStarted, now: number): OpenRun {
  return {
    source: e.source, toolId: e.toolId, product: e.product ?? 'classic', upgradeLevels: e.upgradeLevels,
    stations: e.route?.length ?? 0, startedAt: e.at, lastAt: now,
  };
}

/** Makes a log entry stamped with the time now. */
export const entry = (src: LogSource, kind: LogKind, fields: Record<string, unknown>, now: number): LogEntry => ({
  t: new Date(now).toISOString(), src, kind, ...fields,
});

/** UTC day of an entry, for the log file name. */
export const logDay = (iso: string) => iso.slice(0, 10);
