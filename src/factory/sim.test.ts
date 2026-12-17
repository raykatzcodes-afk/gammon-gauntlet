import { describe, expect, it } from 'vitest';
import { FactoryRun, lineFor, defectRate, simulateRun, pressure } from './sim.ts';
import { makeRng } from './rng.ts';
import { BASE, KAIZEN_EVERY, LOOKBACK_LOTS, MAX_LEVEL, UPGRADES, upgradeCost, type Levels } from './content.ts';
import { buy, buyCheapest, nextCost } from './progress.ts';
import { parseEvent, type RunEvent } from '../telemetry/events.ts';

function play(seed: number, levels: Levels = {}) {
  const run = new FactoryRun({ runId: `run-${seed}`, seed, levels, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });
  const events: RunEvent[] = [];
  let t = 0;
  simulateRun(run, (e) => events.push(e), () => t++);
  return { run, events };
}

const maxed: Levels = Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL]));
const avgLots = (levels: Levels) => {
  let sum = 0;
  for (let s = 1; s <= 200; s++) sum += play(s, levels).run.lotsDone;
  return sum / 200;
};

describe('factory run', () => {
  it('replays exactly from its seed', () => {
    expect(play(42).events).toEqual(play(42).events);
    expect(play(42).events).not.toEqual(play(43).events);
  });

  it('reports events the MES accepts, in a valid order', () => {
    const { events, run } = play(7);
    expect(events[0].type).toBe('RUN_STARTED');
    expect(events.at(-1)).toMatchObject({ type: 'RUN_ENDED', reason: 'QUALITY_HOLD', lots: run.lotsDone, shipped: run.shipped });
    for (const e of events) expect(parseEvent(JSON.parse(JSON.stringify(e)))).not.toBeNull();
    const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
    expect(lots.map((l) => l.lotNo)).toEqual(lots.map((_, i) => i + 1));
  });

  it('accounts for every set and counts each defect once', () => {
    const run = new FactoryRun({ runId: 'r', seed: 3, levels: {}, rng: makeRng(3), source: 'web' });
    for (let i = 0; i < 5 && !run.over; i++) {
      const { lot, events } = run.nextLot(i);
      expect(lot.good + lot.reworked + lot.scrapped + lot.escaped).toBe(lot.sets.length);
      const lc = events[0];
      if (lc.type !== 'LOT_COMPLETED') throw new Error('expected a lot');
      const defective = lot.sets.filter((s) => s.defectAt).length;
      expect(lc.defects.reduce((s, d) => s + d.count, 0)).toBe(defective);
      // Only defective sets can be reworked, scrapped or escape.
      expect(lot.sets.filter((s) => s.outcome !== 'GOOD' && !s.defectAt)).toEqual([]);
    }
  });

  it('only shuts down on a full window of lots, and stops making lots after', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { run } = play(seed);
      expect(run.lotsDone).toBeGreaterThanOrEqual(LOOKBACK_LOTS);
      const last = run.history.at(-1)!;
      expect(last.shutdown).toBe(true);
      expect(last.rollingPct).toBeGreaterThanOrEqual(BASE.shutdownPct);
      expect(() => run.nextLot(0)).toThrow(/over/);
    }
  });

  it('gets harder every lot', () => {
    const line = lineFor({}, []);
    expect(pressure(line, 1)).toBe(1);
    expect(defectRate(line, 'CNC', 10)).toBeGreaterThan(defectRate(line, 'CNC', 2));
  });

  it('offers kaizen cards every few lots and never the same card twice', () => {
    const { events } = play(11, { quality: 2, firmware: 2 });
    const picks = events.filter((e) => e.type === 'KAIZEN_PICKED');
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) expect(p.lotNo % KAIZEN_EVERY).toBe(0);
    expect(new Set(picks.map((p) => p.kaizen)).size).toBe(picks.length);
  });

  it('kaizens change the line the way their cards say', () => {
    const base = lineFor({}, []);
    expect(lineFor({}, ['fresh_end_mills']).defectMult.CNC).toBeCloseTo(base.defectMult.CNC * 0.5);
    expect(lineFor({}, ['overtime']).lotSize).toBe(base.lotSize + 3);
    expect(lineFor({}, ['andon_cord']).shutdownPct).toBe(base.shutdownPct + 3);
  });

  it('upgrades make runs last longer, but a maxed factory still shuts down', () => {
    const none = avgLots({});
    const some = avgLots(Object.fromEntries(UPGRADES.map((u) => [u.id, 2])));
    const all = avgLots(maxed);
    expect(some).toBeGreaterThan(none * 2);
    expect(all).toBeGreaterThan(some);
    expect(all).toBeLessThan(150);
  });
});

describe('upgrade shop', () => {
  it('charges more for each level and stops at the max', () => {
    expect(upgradeCost('cnc', 1)).toBeGreaterThan(upgradeCost('cnc', 0));
    expect(nextCost({ cnc: MAX_LEVEL }, 'cnc')).toBeNull();
    expect(buy({}, 'cnc', 0)).toBeNull();
    expect(buy({}, 'cnc', 10_000)).toEqual({ levels: { cnc: 1 }, cost: upgradeCost('cnc', 0) });
  });

  it('buys the cheapest affordable level', () => {
    const b = buyCheapest({}, 10_000);
    expect(b?.cost).toBe(Math.min(...UPGRADES.map((u) => u.baseCost)));
    expect(buyCheapest(maxed, 1e9)).toBeNull();
  });
});
