// Production lines for the demo build. The real ones (tools/line.ts) are separate
// processes that report over HSMS; these run the same simulation in the page and
// hand their events straight to the MES in the page, so the dashboard has a plant
// to show the moment it opens. Like the real lines they spend what they earn
// between runs (progress.ts nextPurchase), so they get better and move up to
// smarter products.

import { FactoryRun } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import { applyPurchase, carryOver, NEW_FACTORY, nextPurchase, type Owned } from '../factory/progress.ts';
import { reviewRun } from '../factory/review.ts';
import { runReviewed } from '../telemetry/detail.ts';
import type { RunEvent } from '../telemetry/events.ts';

/** What a line hands its events and its state to: the MES store, or anything shaped like it. */
export interface LineHost {
  record(e: RunEvent): Promise<void>;
  toolOnline(toolId: string, mdln: string, softrev: string, at: number): Promise<void>;
  alarm(toolId: string, alid: number, text: string, set: boolean, at: number): Promise<void>;
}

export const MDLN = 'GG-LINE';
export const SOFTREV = '0.5.0 (in page)';
/** A week on a virtual line, on the dashboard's clock. */
export const WEEK_MS = 20_000;
/** No run is played past this many weeks (a well-equipped line would go on for a long time). */
const MAX_WEEKS = 60;

/** One line: its plant, its bank, and the run it is on. Everything follows from the seed. */
export class VirtualLine {
  readonly toolId: string;
  private owned: Owned = NEW_FACTORY;
  private bank = 0;
  private runs = 0;
  private run: FactoryRun | null = null;
  private readonly seed: number;

  constructor(toolId: string, seed: number) {
    this.toolId = toolId;
    this.seed = seed;
  }

  /** Plays one step at this time: starts a run if none is on, else builds its next week. Returns what it reported. */
  step(at: number): { events: RunEvent[]; hold: boolean | null } {
    const events: RunEvent[] = [];
    if (!this.run) {
      const seed = (this.seed * 1000 + this.runs) >>> 0;
      this.run = new FactoryRun({ runId: `demo-${this.toolId.toLowerCase()}-${this.runs + 1}-${seed.toString(36)}`, seed, plant: this.owned.plant, rng: makeRng(seed), source: 'tool', toolId: this.toolId });
      this.runs++;
      events.push(this.run.start(at));
      // A new run clears the quality hold of the last one.
      return { events, hold: false };
    }
    const run = this.run;
    run.setMaterial(run.bestMaterial());
    if (run.lotsDone === 0) for (const id of Object.values(run.bestSpec())) run.setOption(id);
    events.push(...run.nextLot(at, WEEK_MS).events);
    if (!run.over && run.kaizenDue()) events.push(run.pickKaizen(run.offer()[0], at));
    if (!run.over && run.lotsDone >= MAX_WEEKS) events.push(run.stop(at)!);
    if (!run.over) return { events, hold: null };

    // The run is over: its review, then the shop, as tools/line.ts does.
    const review = reviewRun(run);
    events.push(runReviewed(run.runId, review, at));
    this.bank += run.capital + review.payout;
    this.owned = carryOver(this.owned);
    for (let n = 0; n < 200; n++) {
      const p = nextPurchase(this.owned, this.bank);
      if (!p) break;
      this.owned = applyPurchase(this.owned, p);
      this.bank -= p.cost;
      // Each purchase a millisecond after the last: a purchase is known by its run, time, kind and item.
      events.push({ type: 'PURCHASE', runId: run.runId, lotNo: run.lotsDone, kind: p.kind, id: p.id, cost: p.cost, bank: Math.max(0, Math.round(this.bank)), midRun: false, at: at + 1 + n });
    }
    this.run = null;
    return { events, hold: run.over === 'QUALITY_HOLD' };
  }
}

const HOLD = { alid: 2, text: 'Quality hold: line shut down' };

async function report(host: LineHost, line: VirtualLine, at: number): Promise<number> {
  const { events, hold } = line.step(at);
  for (const e of events) await host.record(e);
  if (hold !== null) await host.alarm(line.toolId, HOLD.alid, HOLD.text, hold, at);
  return events.length;
}

export const lineId = (n: number) => `LINE-${String(n).padStart(2, '0')}`;

/**
 * The plant's past: `lines` lines that have each been running for `steps` steps, the last of them just before
 * `now`. The same every time for the same numbers, apart from the times, which count back from `now`.
 */
export async function seedPlant(host: LineHost, now: number, lines = 3, steps = 90): Promise<VirtualLine[]> {
  const out: VirtualLine[] = [];
  for (let i = 0; i < lines; i++) {
    const line = new VirtualLine(lineId(i + 1), 7001 + i * 97);
    const start = now - steps * WEEK_MS - i * 1500;
    await host.toolOnline(line.toolId, MDLN, SOFTREV, start);
    for (let s = 0; s < steps; s++) await report(host, line, start + s * WEEK_MS);
    out.push(line);
  }
  return out;
}

/** Keeps the lines running: one of them, in turn, takes a step every `everyMs`. Returns the function that stops them. */
export function keepRunning(host: LineHost, lines: readonly VirtualLine[], everyMs = 4000, clock: () => number = Date.now): () => void {
  let turn = 0;
  const timer = setInterval(() => {
    // A tab nobody is looking at does not need a plant running in it.
    if (typeof document !== 'undefined' && document.hidden) return;
    const line = lines[turn++ % lines.length];
    if (line) void report(host, line, clock());
  }, everyMs);
  return () => clearInterval(timer);
}
