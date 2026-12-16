import { describe, expect, it } from 'vitest';
import { CHECKERS, initialBoard } from '../engine/board.ts';
import { position } from '../engine/position.ts';
import { choosePlay, evaluate, PERSONALITIES } from '../engine/ai.ts';
import { FLOORS, START_HP } from './content.ts';
import { result, roll, startingBoard, startMatch, YOU } from './match.ts';
import { makeRng } from './rng.ts';
import { buy, canBuy, chooseReward, lossDamage, newRun, settleMatch, winChips } from './run.ts';
import { playMatch, simulateRun } from './sim.ts';
import type { RunEvent } from '../telemetry/events.ts';

const pilot = { personality: 'balanced' as const, jitter: 0 };
const total = (b: ReturnType<typeof initialBoard>, white: boolean) =>
  b.points.reduce((s, v) => s + (white ? Math.max(v, 0) : Math.max(-v, 0)), 0) +
  (white ? b.bar.white + b.off.white : b.bar.black + b.off.black);

describe('starting boards', () => {
  it('keeps 15 checkers a side with every modifier', () => {
    const b = startingBoard(FLOORS[5], ['runningStart', 'ambush']);
    expect(total(b, true)).toBe(CHECKERS);
    expect(total(b, false)).toBe(CHECKERS);
    expect(b.points[20]).toBe(2); // Running Start: white on its 21-point
    expect(b.bar.black).toBe(1); // Ambush
    expect(b.points[17]).toBe(-2); // Prime Minister's bar point
  });
});

describe('dice', () => {
  it('gives five moves on doubles with Double Vision', () => {
    // Find a seed whose first roll for white is a double.
    for (let seed = 1; seed < 500; seed++) {
      const rng = makeRng(seed);
      const m = startMatch(FLOORS[0], ['doubleVision'], rng);
      const ready = { ...m, game: { ...m.game, phase: 'rolling' as const, turn: YOU } };
      const rolled = roll(ready, rng);
      if (rolled.game.roll![0] === rolled.game.roll![1]) {
        expect(rolled.game.dice).toHaveLength(5);
        return;
      }
    }
    throw new Error('no double found');
  });
});

describe('AI', () => {
  it('prefers hitting a blot to leaving its own', () => {
    // Black (moving up the indexes) can hit white's blot on the 5-point with a 4.
    const b = position({ 5: 1, 6: 5, 13: 5, 8: 4 }, { 1: 2, 12: 5, 17: 3, 19: 5 });
    const moves = choosePlay(b, 'black', [4, 2], PERSONALITIES.blitzer);
    expect(moves.some((m) => m.hit)).toBe(true);
  });

  it('scores a race lead positively', () => {
    const b = initialBoard();
    const ahead = { ...b, off: { white: 3, black: 0 } };
    expect(evaluate(ahead, 'white', PERSONALITIES.runner)).toBeGreaterThan(evaluate(b, 'white', PERSONALITIES.runner));
  });
});

describe('a match', () => {
  it('always finishes and reports a consistent result', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const rng = makeRng(seed);
      const done = playMatch(startMatch(FLOORS[seed % 9], [], rng), rng, pilot);
      const r = result(done);
      expect(r.points).toBeGreaterThan(0);
      expect(r.won ? r.winKind : r.lossCode).not.toBeNull();
    }
  });
});

describe('a run', () => {
  it('scores wins and losses', () => {
    expect(winChips(1, 1, [])).toBe(14);
    expect(winChips(2, 2, ['gammonHunter'])).toBe(30);
    expect(lossDamage(1, ['thickSkin'])).toBe(1);
    expect(lossDamage(2, [])).toBe(4);
  });

  it('replays the same way from the same seed', () => {
    const a: RunEvent[] = [];
    const b: RunEvent[] = [];
    simulateRun('r1', 42, makeRng(42), pilot, (e) => a.push(e), 'T1', 0);
    simulateRun('r1', 42, makeRng(42), pilot, (e) => b.push(e), 'T1', 0);
    expect(a).toEqual(b);
  });

  it('ends cleared or scrapped, with one RUN_ENDED last', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const events: RunEvent[] = [];
      const run = simulateRun(`r${seed}`, seed, makeRng(seed), pilot, (e) => events.push(e));
      expect(['cleared', 'dead']).toContain(run.phase);
      expect(events[0].type).toBe('RUN_STARTED');
      expect(events.at(-1)!.type).toBe('RUN_ENDED');
      expect(events.filter((e) => e.type === 'RUN_ENDED')).toHaveLength(1);
      const passes = events.filter((e) => e.type === 'MATCH_ENDED' && e.result === 'PASS').length;
      expect(passes).toBe(run.phase === 'cleared' ? 9 : run.floor - 1);
    }
  });

  it('runs the reward and shop screens', () => {
    const rng = makeRng(7);
    let { run } = newRun('r', 7, rng);
    // Pretend we just beat floor 2.
    run = { ...run, floor: 2, chips: 100, hp: 5, phase: 'reward', match: null, offer: ['leech', 'ambush', 'pipSiphon'] };
    run = chooseReward(run, 'leech', rng).run;
    expect(run.phase).toBe('shop');
    expect(run.relics).toEqual(['leech']);
    expect(canBuy(run, 'heal')).toBe(true);
    run = buy(run, 'heal').run;
    expect(run.hp).toBe(8);
    expect(run.chips).toBe(88);
    expect(START_HP).toBe(10);
  });

  it('settles a loss as rework on the same floor', () => {
    const rng = makeRng(3);
    let { run } = newRun('r', 3, rng);
    for (let seed = 1; ; seed++) {
      const done = playMatch(run.match!, rng, { personality: 'rookie', jitter: 1 });
      if (!result(done).won) {
        const s = settleMatch({ ...run, match: done }, rng);
        expect(s.run.floor).toBe(1);
        expect(s.run.hp).toBeLessThan(START_HP);
        expect(s.run.phase === 'match' || s.run.phase === 'dead').toBe(true);
        return;
      }
      if (seed > 30) throw new Error('never lost');
      run = newRun('r', seed, rng).run;
    }
  });
});
