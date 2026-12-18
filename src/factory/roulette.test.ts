import { describe, expect, it } from 'vitest';
import { colourOf, settle, spinWheel, wins, type Bet } from './roulette.ts';
import { makeRng } from './rng.ts';

const all = Array.from({ length: 37 }, (_, n) => n);

describe('roulette', () => {
  it('has 18 red, 18 black and one green pocket', () => {
    const count = (c: string) => all.filter((n) => colourOf(n) === c).length;
    expect([count('red'), count('black'), count('green')]).toEqual([18, 18, 1]);
  });

  it('pays 1:1 on the even chances, 2:1 on a dozen, 35:1 on a number, and zero beats the outside bets', () => {
    expect(settle({ kind: 'red' }, 100, 3)).toBe(100);
    expect(settle({ kind: 'red' }, 100, 4)).toBe(-100);
    expect(settle({ kind: 'dozen', dozen: 2 }, 100, 24)).toBe(200);
    expect(settle({ kind: 'dozen', dozen: 2 }, 100, 25)).toBe(-100);
    expect(settle({ kind: 'number', n: 17 }, 100, 17)).toBe(3500);
    for (const kind of ['red', 'black', 'odd', 'even', 'low', 'high'] as const) expect(wins({ kind }, 0)).toBe(false);
    expect(wins({ kind: 'number', n: 0 }, 0)).toBe(true);
  });

  it('every bet loses 1/37 of the stake on average: the house always has the edge', () => {
    const bets: Bet[] = [{ kind: 'red' }, { kind: 'odd' }, { kind: 'high' }, { kind: 'dozen', dozen: 1 }, { kind: 'number', n: 8 }];
    for (const bet of bets) {
      const total = all.reduce((sum, n) => sum + settle(bet, 37, n), 0);
      expect(total / 37).toBe(-1);
    }
  });

  it('the wheel lands on every pocket and nowhere else', () => {
    const rng = makeRng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) seen.add(spinWheel(rng));
    expect([...seen].sort((a, b) => a - b)).toEqual(all);
    expect(spinWheel(() => 0.999999999)).toBe(36);
  });
});
