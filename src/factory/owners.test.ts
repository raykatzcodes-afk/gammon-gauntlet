// The HR manager and the shareholders: who can take them on, what they do, and what a shutdown does to them.

import { describe, expect, it } from 'vitest';
import { FactoryRun } from './sim.ts';
import { makeRng } from './rng.ts';
import { reviewRun } from './review.ts';
import { applyPurchase, carryOver, listPrice, NEW_FACTORY, nextPurchase, type Owned } from './progress.ts';
import { HOLIDAY_CASH, ROLE, SHAREHOLDER_BONUS } from './content.ts';

const endgame: Owned = {
  ...NEW_FACTORY,
  products: ['classic', 'smart', 'tracker', 'milspec', 'autonomous'],
  plant: { ...NEW_FACTORY.plant, product: 'autonomous' },
};

describe('HR and shareholders', () => {
  it('HR can be taken on by any plant, once; shareholders only by a plant tooled for the autonomous set', () => {
    expect(listPrice(NEW_FACTORY, 'crew', 'hr')).toBeGreaterThan(0);
    expect(listPrice({ ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, crew: { hr: 1 } } }, 'crew', 'hr')).toBeNull();
    expect(listPrice(NEW_FACTORY, 'crew', 'shareholder')).toBeNull();
    expect(listPrice(endgame, 'crew', 'shareholder')).toBe(ROLE.shareholder.hireBase);
    // Each one costs more than the one before.
    const one = { ...endgame, plant: { ...endgame.plant, crew: { shareholder: 1 } } };
    expect(listPrice(one, 'crew', 'shareholder')!).toBeGreaterThan(ROLE.shareholder.hireBase);
    expect(ROLE.shareholder.wage).toBe(0);
    expect(HOLIDAY_CASH).toBe(50);
  });

  it('a shutdown sends the staff home, HR with them, but the shareholders stay', () => {
    const after = carryOver({ ...endgame, plant: { ...endgame.plant, crew: { shareholder: 3, hr: 1, engineer: 2 } } });
    expect(after.plant.crew).toEqual({ shareholder: 3 });
  });

  it('each shareholder adds 5% to the run review\u2019s bonus', () => {
    const play = (shareholder: number) => {
      const run = new FactoryRun({ runId: 'sh', seed: 9, plant: { product: 'classic', levels: {}, installed: [], crew: { shareholder } }, rng: makeRng(9), source: 'web' });
      run.start(0);
      for (let i = 0; i < 6 && !run.over; i++) run.nextLot(i);
      run.stop(9);
      return reviewRun(run).payout;
    };
    const none = play(0);
    expect(play(4)).toBe(Math.round((none * (1 + 4 * SHAREHOLDER_BONUS)) / 10) * 10);
    expect(play(4)).toBeGreaterThan(none);
  });

  it('the headless lines never take on HR or shareholders: those are the player\u2019s calls', () => {
    // Buy everything a headless line would, in its order, with a bank that never runs out.
    let owned = endgame;
    let bank = 1e13;
    let bought = 0;
    for (let i = 0; i < 600; i++) {
      const p = nextPurchase(owned, bank);
      if (!p) break;
      expect(p.kind === 'crew' && (p.id === 'hr' || p.id === 'shareholder'), `${p.kind} ${p.id}`).toBe(false);
      owned = applyPurchase(owned, p);
      bank -= p.cost;
      bought++;
    }
    expect(bought).toBeGreaterThan(50);
    // Up to 600 buys on a plant with every station (145 of them since the station rework): slow by design.
  }, 30_000);
});
