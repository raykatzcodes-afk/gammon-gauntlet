// The floor terminal's words (the run banner, the weekly digest, the status line), the excuses it answers typed
// commands with, and the hover card's grace period (F-053).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEW_FACTORY } from '../factory/progress.ts';
import { makeRng } from '../factory/rng.ts';
import { FactoryRun, type Plant } from '../factory/sim.ts';
import { EXCUSES, excuseFor } from './excuses.ts';
import { CARD_GRACE_MS, hoverGrace } from './hoverGrace.ts';
import { runBanner, termStatus, weekDigest } from './termText.ts';

const plant = (p: Partial<Plant> = {}): Plant => ({ ...NEW_FACTORY.plant, workers: 20, ...p });
const runOf = (p: Plant, seed = 7) => {
  const run = new FactoryRun({ runId: `term-${seed}`, seed, plant: p, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });
  run.start(0);
  return run;
};

describe('the terminal: a run and its weeks, as the line reports them', () => {
  it('opens a run the way a host does: link up, communications, START, then the route', () => {
    const run = runOf(plant());
    const lines = runBanner(run.line, 3);
    expect(lines.map((l) => l.tag)).toEqual(['HSMS', 'S1F13', 'S2F41', 'ROUTE']);
    expect(lines[2].text).toContain('RCMD=START run=3 product=classic');
    expect(lines[3].text).toContain(`${run.line.route.length} stations`);
    // A short-handed line is flagged from the start.
    expect(runBanner(runOf(plant({ workers: 1 })).line, 1)[3].level).toBe('warn');
  });

  it('digests a week: the lot report with its counts, quality against the limits, costs', () => {
    const run = runOf(plant());
    const { lot } = run.nextLot(1);
    const d = weekDigest(lot, run.line);
    const s6 = d.find((l) => l.tag === 'S6F11')!;
    expect(s6.text).toBe(`CEID=LOT_COMPLETE lot=W001 sets=${lot.sets.length} good=${lot.good} rework=${lot.reworked} scrap=${lot.scrapped} returned=${lot.escaped} → S6F12 ACKC6=0`);
    expect(d.find((l) => l.tag === 'QUAL')!.text).toContain(`hold ${run.line.shutdownPct}%`);
    expect(d.find((l) => l.tag === 'COST')!.text).toContain(`$${lot.unitCost.toFixed(2)} in parts`);
    // Every week has its report, its quality line and its costs.
    expect(d.map((l) => l.tag)).toEqual(expect.arrayContaining(['S6F11', 'QUAL', 'COST']));
  });

  it('names the week\u2019s worst station when sets picked up defects, and raises alarms for bad events', () => {
    let seen = { pareto: false, alarm: false, next: false };
    for (let seed = 1; seed <= 12 && !(seen.pareto && seen.alarm && seen.next); seed++) {
      const run = runOf(plant(), seed);
      for (let w = 1; w <= 12 && !run.over; w++) {
        const { lot } = run.nextLot(w);
        const d = weekDigest(lot, run.line);
        const made = lot.sets.filter((s) => s.defectAt).length;
        expect(d.some((l) => l.tag === 'PARETO')).toBe(made > 0);
        seen = { pareto: seen.pareto || made > 0, alarm: seen.alarm || d.some((l) => l.tag === 'S5F1' && l.text.startsWith('ALARM')), next: seen.next || d.some((l) => l.tag === 'NEXT') };
      }
    }
    expect(seen).toEqual({ pareto: true, alarm: true, next: true });
  });

  it('reports the beerbots and their odds', () => {
    const run = runOf(plant({ robots: { beerbot: 6 } }));
    const { lot } = run.nextLot(1);
    expect(weekDigest(lot, run.line).find((l) => l.tag === 'BEER')!.text).toContain('6 beerbots pouring Questionable lager · 24% odds');
    expect(weekDigest(lot, runOf(plant()).line).some((l) => l.tag === 'BEER')).toBe(false);
  });

  it('keeps a one-line status for the title bar', () => {
    const run = runOf(plant());
    expect(termStatus(null, null, 1200)).toBe('bank $1,200');
    expect(termStatus(null, run.line, 1200)).toContain('week 1');
    const { lot } = run.nextLot(1);
    expect(termStatus(lot, run.line, 1200)).toMatch(/^week 1 · \d+ sets · yield \d+% · fail [\d.]+%\/20% · bank \$1,200$/);
  });
});

describe('typed commands: never run, always excused', () => {
  it('answers anything with an excuse, the same one for the same command at the same turn', () => {
    expect(EXCUSES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(EXCUSES).size).toBe(EXCUSES.length);
    expect(EXCUSES).toContain(excuseFor('reticulate splines'));
    expect(excuseFor('reticulate splines', 2)).toBe(excuseFor('reticulate splines', 2));
    // The same command again gets the next excuse, not the same one.
    expect(excuseFor('reticulate splines', 1)).not.toBe(excuseFor('reticulate splines', 0));
    expect(excuseFor('   ')).toContain('You typed nothing');
  });

  it('knows the classics: help, sudo, rm -rf, git, make, exit, a raw SECS message', () => {
    expect(excuseFor('help')).toMatch(/Available commands: none that work|no manual entry/);
    expect(excuseFor('sudo make me a sandwich')).toMatch(/sudo/);
    expect(excuseFor('rm -rf /')).toMatch(/^rm/);
    expect(excuseFor('git push --force')).toMatch(/git/);
    expect(excuseFor('npm install')).toMatch(/dependencies|make:|Build failed successfully/);
    expect(excuseFor('exit')).toMatch(/exit|check out|vim/);
    expect(excuseFor('S2F41 START')).toMatch(/T3 expired|S9F7/);
    // None of them is from the general pile.
    for (const c of ['help', 'sudo ls', 'rm -rf /', 'git status', 'make', 'exit']) expect(EXCUSES).not.toContain(excuseFor(c));
  });
});

describe('F-053: a station card on the bottom row can be reached', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('F-053: leaving the tile does not close the card at once; reaching the card in time keeps it open', () => {
    const close = vi.fn();
    const g = hoverGrace(close);
    g.leave();
    // The pointer is crossing the gap between the tile and the card.
    vi.advanceTimersByTime(CARD_GRACE_MS - 50);
    expect(close).not.toHaveBeenCalled();
    g.stay();
    vi.advanceTimersByTime(CARD_GRACE_MS * 3);
    expect(close).not.toHaveBeenCalled();
  });

  it('F-053: a pointer that really leaves closes it after the grace period, once', () => {
    const close = vi.fn();
    const g = hoverGrace(close);
    g.leave();
    g.leave();
    vi.advanceTimersByTime(CARD_GRACE_MS + 1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(CARD_GRACE_MS).toBeGreaterThanOrEqual(200);
  });
});
