// The browser's half of the running log (see runLog.ts). It records each run,
// a sample a minute (runs, lots, how the MES posts are going) and the known
// failures as they happen, keeps the newest entries in localStorage, and sends
// them to the MES (POST /api/log), which writes them to its log file.
//
// In the browser console: gammonLog.entries(), gammonLog.download() (see src/ui/startGameLog.ts).

import { telemetryStats, type TelemetryStats } from './client.ts';
import type { RunEvent } from './events.ts';
import { entry, RunWatch, type Finding, type LogEntry } from './runLog.ts';

/** A post to /api/events pending this long means the tab has stopped reporting (F-001). */
export const STALL_MS = 15_000;
const MAX_ENTRIES = 2000;
const MAX_POST = 200;
const STORAGE_KEY = 'gg.gamelog';

export interface GameLogOptions {
  client: string;
  now?: () => number;
  stats?: () => TelemetryStats;
  /** Sends entries to the MES; resolves true when they were taken. */
  post?: (entries: LogEntry[]) => Promise<boolean>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export class GameLog {
  private list: LogEntry[] = [];
  private unsent = 0;
  private shipping = false;
  private watch = new RunWatch({ plateauWeb: true });
  private minute = { runsStarted: 0, runsEnded: 0, lots: 0, shipped: 0 };
  private stallFlagged: number | null = null;
  private readonly now: () => number;
  private readonly stats: () => TelemetryStats;
  private readonly o: GameLogOptions;

  constructor(o: GameLogOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.stats = o.stats ?? telemetryStats;
    try {
      const saved = o.storage?.getItem(STORAGE_KEY);
      if (saved) this.list = JSON.parse(saved) as LogEntry[];
    } catch {
      this.list = [];
    }
    this.add('session', { client: o.client, agent: typeof navigator === 'undefined' ? '' : navigator.userAgent });
  }

  entries(): readonly LogEntry[] {
    return this.list;
  }

  /** What report() was given and what a full queue dropped. */
  onReport(events: RunEvent[], dropped: RunEvent[]) {
    const now = this.now();
    for (const e of events) {
      if (e.type === 'RUN_STARTED') this.minute.runsStarted++;
      if (e.type === 'LOT_COMPLETED') {
        this.minute.lots++;
        this.minute.shipped += e.good + e.reworked;
      }
      if (e.type === 'RUN_ENDED') this.minute.runsEnded++;
      const { run, findings } = this.watch.onEvent(e, now);
      if (run) this.add('run', { ...run });
      for (const f of findings) this.finding(f);
    }
    const lostStarts = dropped.filter((d) => d.type === 'RUN_STARTED');
    if (dropped.length > 0) {
      this.finding({
        id: 'F-001',
        msg: `the MES queue was full and dropped ${dropped.length} event(s)` +
          (lostStarts.length ? `, including the start of run(s) ${lostStarts.map((d) => d.runId.slice(0, 8)).join(', ')}: their lots will reach the MES without a run` : ''),
        data: { dropped: dropped.length, runStarts: lostStarts.map((d) => d.runId) },
      });
    }
  }

  /** Every few seconds: is a post to the MES stuck? (F-001) */
  check() {
    const s = this.stats();
    if (s.pendingSince === null || this.now() - s.pendingSince < STALL_MS || this.stallFlagged === s.pendingSince) return;
    this.stallFlagged = s.pendingSince;
    this.finding({
      id: 'F-001',
      msg: `a post to the MES has been pending for ${Math.round((this.now() - s.pendingSince) / 1000)} s; this tab sends nothing more until it settles (${s.queued} events waiting)`,
      data: { pendingMs: this.now() - s.pendingSince, queued: s.queued },
    });
  }

  /** Once a minute: the trend sample, and runs that went quiet. */
  sample() {
    const s = this.stats();
    for (const f of this.watch.sweep(this.now())) this.finding(f);
    this.add('trend', {
      client: this.o.client,
      ...this.minute,
      open: this.watch.openCounts().web,
      queued: s.queued,
      postsOk: s.postsOk,
      postsFailed: s.postsFailed,
      postsRejected: s.postsRejected,
      dropped: s.dropped,
      pendingMs: s.pendingSince === null ? 0 : this.now() - s.pendingSince,
    });
    this.minute = { runsStarted: 0, runsEnded: 0, lots: 0, shipped: 0 };
  }

  /** Sends what the MES has not had yet. */
  async ship(): Promise<void> {
    if (this.shipping || this.unsent === 0 || !this.o.post) return;
    this.shipping = true;
    const batch = this.list.slice(this.list.length - this.unsent).slice(0, MAX_POST);
    try {
      if (await this.o.post(batch)) this.unsent = Math.max(0, this.unsent - batch.length);
    } catch {
      // Kept for the next try.
    } finally {
      this.shipping = false;
    }
  }

  /** The log as JSON lines, the same format as the MES's file. */
  jsonl(): string {
    return this.list.map((e) => JSON.stringify(e)).join('\n') + '\n';
  }

  private finding(f: Finding) {
    this.add('finding', { client: this.o.client, ...f });
  }

  private add(kind: LogEntry['kind'], fields: Record<string, unknown>) {
    this.list.push(entry('web', kind, fields, this.now()));
    this.unsent = Math.min(this.unsent + 1, MAX_ENTRIES);
    if (this.list.length > MAX_ENTRIES) this.list = this.list.slice(-MAX_ENTRIES);
    try {
      this.o.storage?.setItem(STORAGE_KEY, JSON.stringify(this.list));
    } catch {
      // Storage full or off: the log still lives in memory and goes to the MES.
    }
  }
}
