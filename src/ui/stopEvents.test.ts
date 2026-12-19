// A run stopped by hand: the MES is told about every week the run's end counts.

import { describe, expect, it } from 'vitest';
import { FactoryRun } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { stopEvents } from './stopEvents.ts';

const newRun = () => new FactoryRun({ runId: 'stop-1', seed: 21, plant: { product: 'classic', levels: {}, installed: [] }, rng: makeRng(21), source: 'web' });
const count = (events: RunEvent[], type: RunEvent['type']) => events.filter((e) => e.type === type).length;

describe('stopping a run', () => {
  it('F-030: a week on the line when Stop is pressed is reported before the run ends, so the weeks add up', () => {
    // 2026-12-19, a playtest with two named players: each stopped a run during its second week. The leaderboard said
    // 2 weeks for each run (from RUN_ENDED), the counter 2 weeks in all (from the weeks reported): the week on the
    // line had been built and counted in the run's end, but its own report was dropped.
    const run = newRun();
    const sent: RunEvent[] = [run.start(0)];
    sent.push(...run.nextLot(1).events); // week 1 played to its end and reported
    const onTheLine = run.nextLot(2).events; // week 2 built, still moving down the line
    const out = stopEvents(onTheLine, run.stop(3), 3);
    sent.push(...out);
    const end = out.at(-1) as Extract<RunEvent, { type: 'RUN_ENDED' }>;
    expect(end.type).toBe('RUN_ENDED');
    expect(count(sent, 'LOT_COMPLETED')).toBe(end.lots);
    const lots = sent.filter((e): e is Extract<RunEvent, { type: 'LOT_COMPLETED' }> => e.type === 'LOT_COMPLETED');
    expect(lots.reduce((s, l) => s + l.good + l.reworked, 0)).toBe(end.shipped);
    // Stamped when it was sent, and before the end.
    expect(out.slice(0, -1).every((e) => e.at === 3)).toBe(true);
  });

  it('between weeks there is nothing on the line: only the end is sent; a run that already ended sends nothing', () => {
    const run = newRun();
    run.start(0);
    run.nextLot(1);
    const end = run.stop(2);
    expect(stopEvents(null, end, 2)).toEqual([end]);
    expect(stopEvents([], null, 3)).toEqual([]);
  });
});
