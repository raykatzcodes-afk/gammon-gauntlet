// The MES's running log: logs/game-YYYY-MM-DD.jsonl (UTC day), one JSON object
// per line. The MES writes every finished run, a trend sample each minute (the
// figures the soak dashboard is built from) and the known failures from
// docs/FINDINGS.md as it sees them; browsers and the soak harness add theirs
// through POST /api/log. `npm run trend` turns a log into the dashboard's data.

import { DETAIL_TYPES, type DetailEvent } from '../src/telemetry/detail.ts';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RunEvent } from '../src/telemetry/events.ts';
import { entry, logDay, RunWatch, type Finding, type LogEntry, type LogKind, type LogSource } from '../src/telemetry/runLog.ts';
import type { Store } from './mes/store.ts';

export interface RunLogOptions {
  /** Folder for the log files. */
  dir: string;
  now?: () => number;
  /** Appends one line to a file; defaults to the file system. */
  append?: (file: string, line: string) => void;
  /** Also print findings here, e.g. console.log. */
  echo?: (s: string) => void;
}

export class RunLog {
  readonly dir: string;
  readonly now: () => number;
  private append: (file: string, line: string) => void;
  private echo?: (s: string) => void;

  constructor(o: RunLogOptions) {
    this.dir = o.dir;
    this.now = o.now ?? Date.now;
    this.echo = o.echo;
    this.append = o.append ?? ((file, line) => {
      mkdirSync(this.dir, { recursive: true });
      appendFileSync(file, line);
    });
  }

  fileFor(iso: string): string {
    return join(this.dir, `game-${logDay(iso)}.jsonl`);
  }

  write(e: LogEntry) {
    try {
      this.append(this.fileFor(e.t), JSON.stringify(e) + '\n');
    } catch (err) {
      // A full disk must not take the MES down with it.
      this.echo?.(`run log write failed: ${(err as Error).message}`);
    }
  }

  add(src: LogSource, kind: LogKind, fields: Record<string, unknown>) {
    this.write(entry(src, kind, fields, this.now()));
  }

  finding(src: LogSource, f: Finding) {
    this.add(src, 'finding', { ...f });
    this.echo?.(`FINDING ${f.id}: ${f.msg}`);
  }
}

type Counts = { lots: number; sets: number; shipped: number; scrapped: number; escapes: number; runsStarted: number; runsEnded: number };
const zero = (): Counts => ({ lots: 0, sets: 0, shipped: 0, scrapped: 0, escapes: 0, runsStarted: 0, runsEnded: 0 });

const isDetail = (e: RunEvent): e is DetailEvent => (DETAIL_TYPES as readonly string[]).includes(e.type);

export interface LoggedStore extends Store {
  /** Writes the trend sample for the minute just gone and sweeps abandoned runs. Call once a minute. */
  tick(): void;
}

/**
 * The store, with everything that goes through it also written to the run log.
 * Web events are told apart from line events by the run they belong to.
 */
export function withRunLog(store: Store, log: RunLog): LoggedStore {
  const watch = new RunWatch();
  const runSource = new Map<string, 'web' | 'tool'>();
  const online = new Set<string>();
  let counts = { tool: zero(), web: zero() };
  let alarms = 0;
  let minuteStart = log.now();

  const sourceOf = (e: RunEvent): 'web' | 'tool' => (e.type === 'RUN_STARTED' ? e.source : runSource.get(e.runId) ?? 'web');

  return {
    async record(e) {
      await store.record(e);
      // The detail of a run is kept by the store; the log and its findings are about the four book-keeping events.
      if (isDetail(e)) return;
      const src = sourceOf(e);
      const c = counts[src];
      if (e.type === 'RUN_STARTED') {
        runSource.set(e.runId, e.source);
        c.runsStarted++;
      } else if (e.type === 'LOT_COMPLETED') {
        c.lots++;
        c.sets += e.sets;
        c.shipped += e.good + e.reworked;
        c.scrapped += e.scrapped;
        c.escapes += e.escaped;
      } else if (e.type === 'RUN_ENDED') {
        c.runsEnded++;
        runSource.delete(e.runId);
      }
      const { run, findings } = watch.onEvent(e, log.now());
      if (run) log.add('mes', 'run', { ...run });
      for (const f of findings) log.finding('mes', f);
    },
    async toolOnline(toolId, mdln, softrev, at) {
      await store.toolOnline(toolId, mdln, softrev, at);
      online.add(toolId);
    },
    async toolOffline(toolId, at) {
      await store.toolOffline(toolId, at);
      online.delete(toolId);
      for (const f of watch.onToolOffline(toolId, log.now())) log.finding('mes', f);
    },
    async alarm(toolId, alid, text, set, at) {
      await store.alarm(toolId, alid, text, set, at);
      if (set) alarms++;
    },
    dashboard: () => store.dashboard(),
    analytics: () => store.analytics(),
    leaderboard: () => store.leaderboard(),
    close: () => store.close(),
    tick() {
      const now = log.now();
      for (const f of watch.sweep(now)) log.finding('mes', f);
      log.add('mes', 'trend', {
        minute: new Date(minuteStart).toISOString(),
        seconds: Math.round((now - minuteStart) / 1000),
        tool: counts.tool,
        web: counts.web,
        open: watch.openCounts(),
        orphaned: watch.orphaned,
        unknownLots: watch.unknownLots,
        toolsOnline: online.size,
        alarms,
      });
      counts = { tool: zero(), web: zero() };
      alarms = 0;
      minuteStart = now;
    },
  };
}

const KINDS: readonly LogKind[] = ['session', 'run', 'trend', 'finding', 'harness', 'telemetry'];
const MAX_ENTRY = 4096;

/** Checks entries a browser or the harness posted; null if any is not a log entry. */
export function parseLogPost(raw: unknown, now: number): LogEntry[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const out: LogEntry[] = [];
  for (const r of raw) {
    if (typeof r !== 'object' || r === null || Array.isArray(r)) return null;
    const o = r as Record<string, unknown>;
    if (!KINDS.includes(o.kind as LogKind) || JSON.stringify(o).length > MAX_ENTRY) return null;
    const src: LogSource = o.src === 'harness' ? 'harness' : 'web';
    // The MES's clock decides the time (and so the file); the sender's own time is kept beside it.
    const clientT = typeof o.t === 'string' && !Number.isNaN(Date.parse(o.t)) ? o.t : undefined;
    out.push({ ...o, t: new Date(now).toISOString(), clientT, src, kind: o.kind as LogKind });
  }
  return out;
}
