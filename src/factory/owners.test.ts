// The HR manager, the shareholders and the boss: who can take them on, what they do, and what a shutdown does to them.

import { describe, expect, it } from 'vitest';
import { FactoryRun } from './sim.ts';
import { makeRng } from './rng.ts';
import { reviewRun } from './review.ts';
import { applyPurchase, autoRestarter, carryOver, listPrice, NEW_FACTORY, nextPurchase, type Owned } from './progress.ts';
import { BOSS_LEVELS, HOLIDAY_CASH, ROLE, SHAREHOLDER_BONUS } from './content.ts';
import { plantItems } from '../telemetry/detail.ts';
import { parseEvent } from '../telemetry/events.ts';

const endgame: Owned = {
  ...NEW_FACTORY,
  products: ['classic', 'smart', 'tracker', 'milspec', 'autonomous'],
  plant: { ...NEW_FACTORY.plant, product: 'autonomous' },
};

describe('HR and shareholders', () => {
  it('HR can be taken on by any plant, once; shareholders from the tracked travel set on, for $250,000', () => {
    expect(listPrice(NEW_FACTORY, 'crew', 'hr')).toBeGreaterThan(0);
    expect(listPrice({ ...NEW_FACTORY, plant: { ...NEW_FACTORY.plant, crew: { hr: 1 } } }, 'crew', 'hr')).toBeNull();
    expect(listPrice(NEW_FACTORY, 'crew', 'shareholder')).toBeNull();
    expect(listPrice({ ...NEW_FACTORY, products: ['classic', 'smart'] }, 'crew', 'shareholder')).toBeNull();
    expect(listPrice({ ...NEW_FACTORY, products: ['classic', 'smart', 'tracker'] }, 'crew', 'shareholder')).toBe(250_000);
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

describe('the boss', () => {
  const tiers = (n: number): Owned => ({ ...NEW_FACTORY, products: (['classic', 'smart', 'tracker', 'milspec', 'autonomous'] as const).slice(0, n + 1) as Owned['products'] });
  const withBoss = (o: Owned, level: number, runs: number): Owned => ({ ...o, plant: { ...o.plant, boss: { level, runs } } });

  it('has five levels restarting 10, 25, 100, 500 and 1000 runs, each opening with a product tier (the first on the classic line)', () => {
    expect(BOSS_LEVELS.map((b) => b.runs)).toEqual([10, 25, 100, 500, 1000]);
    expect(BOSS_LEVELS.map((b) => b.tier)).toEqual([0, 1, 2, 3, 4]);
    expect(listPrice(NEW_FACTORY, 'boss', '1')).toBe(BOSS_LEVELS[0].price);
    expect(listPrice(NEW_FACTORY, 'boss', '2')).toBeNull();
    expect(listPrice(tiers(4), 'boss', '5')).toBe(BOSS_LEVELS[4].price);
    // Earlier and cheaper than a shareholder, which restarts for ever.
    expect(BOSS_LEVELS[0].price).toBeLessThan(ROLE.shareholder.hireBase);
    for (let i = 1; i < BOSS_LEVELS.length; i++) expect(BOSS_LEVELS[i].price).toBeGreaterThan(BOSS_LEVELS[i - 1].price);
  });

  it('a hired boss restarts runs until its runs are used up, then retires and can be hired again', () => {
    let o = applyPurchase(NEW_FACTORY, { kind: 'boss', id: '1', cost: BOSS_LEVELS[0].price });
    expect(o.plant.boss).toEqual({ level: 1, runs: 10 });
    for (let i = 9; i >= 0; i--) {
      const r = autoRestarter(o.plant)!;
      expect(r.by).toBe('boss');
      expect(r.boss).toEqual({ level: 1, runs: i });
      o = { ...o, plant: { ...o.plant, boss: r.boss } };
    }
    expect(autoRestarter(o.plant)).toBeNull();
    // Retired: the same level can be hired again.
    expect(listPrice(o, 'boss', '1')).toBe(BOSS_LEVELS[0].price);
  });

  it('a boss with runs left can only be replaced by a higher level; a shareholder restarts without using the boss up', () => {
    const o = withBoss(tiers(2), 2, 20);
    expect(listPrice(o, 'boss', '1')).toBeNull();
    expect(listPrice(o, 'boss', '2')).toBeNull();
    expect(listPrice(o, 'boss', '3')).toBe(BOSS_LEVELS[2].price);
    expect(applyPurchase(o, { kind: 'boss', id: '3', cost: 0 }).plant.boss).toEqual({ level: 3, runs: 100 });
    expect(autoRestarter({ ...o.plant, crew: { shareholder: 1 } })).toEqual({ by: 'shareholder' });
  });

  it('stays when the plant shuts down, and the headless lines never hire one', () => {
    expect(carryOver(withBoss(NEW_FACTORY, 1, 4)).plant.boss).toEqual({ level: 1, runs: 4 });
    let o = tiers(4);
    for (let i = 0; i < 300; i++) {
      const p = nextPurchase(o, 10_000_000);
      if (!p) break;
      expect(p.kind, `${p.kind} ${p.id}`).not.toBe('boss');
      o = applyPurchase(o, p);
    }
  }, 30_000);

  it('is reported to the MES: its level, and the runs it has left (a retired boss is not)', () => {
    const items = plantItems({ plant: { ...NEW_FACTORY.plant, boss: { level: 3, runs: 42 } } } as never);
    expect(items.filter((i) => i.kind === 'boss')).toEqual([{ kind: 'boss', id: '3', qty: 42 }]);
    expect(plantItems({ plant: { ...NEW_FACTORY.plant, boss: { level: 3, runs: 0 } } } as never).some((i) => i.kind === 'boss')).toBe(false);
    const ev = { type: 'PURCHASE', runId: 'b-1', lotNo: 0, kind: 'boss', id: '3', cost: 60_000, bank: 1000, midRun: false, at: 1 };
    expect(parseEvent(ev)).not.toBeNull();
    expect(parseEvent({ ...ev, id: '9' })).toBeNull();
  });
});
