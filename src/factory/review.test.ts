import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun, type Plant } from './sim.ts';
import { makeRng } from './rng.ts';
import { MAX_LEVEL, SHOP_STATIONS, STAFF, UPGRADES } from './content.ts';
import { PAYOUT, recommend, reviewRun } from './review.ts';
import { carryOver, listPrice, purchase, staffNeeded, type Owned } from './progress.ts';

const play = (plant: Plant, seed: number) => {
  const run = new FactoryRun({ runId: `r${seed}`, seed, plant, rng: makeRng(seed), source: 'tool' });
  simulateRun(run, () => {}, () => 0);
  return run;
};
const bare: Plant = { product: 'classic', levels: {}, installed: [] };
const strong: Plant = {
  product: 'classic', levels: Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL])),
  installed: SHOP_STATIONS.filter((s) => s.tier === 0).map((s) => s.id),
};

describe('run review', () => {
  it('adds up to the run: sets, money and the weeks that tripped the shutdown', () => {
    const run = play(bare, 4);
    const r = reviewRun(run);
    expect(r.weeks).toBe(run.lotsDone);
    expect(r.shipped).toBe(run.shipped);
    expect(r.good + r.reworked + r.scrapped + r.returned).toBe(r.started);
    expect(r.money.profit).toBe(r.money.sales - r.money.materials - r.money.wages - r.money.warranty);
    expect(r.shutdown?.weeks).toEqual([r.weeks - 2, r.weeks - 1, r.weeks]);
    expect(r.shutdown!.failurePct).toBeGreaterThanOrEqual(r.shutdown!.limit);
    expect(r.shutdown!.causes.length).toBeGreaterThan(0);
  });

  it('names each cost with a reason and a fix; a fault that reaches customers points at a test to buy', () => {
    let pointed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = reviewRun(play(bare, seed));
      for (const c of r.causes) {
        expect(c.why.length, c.name).toBeGreaterThan(10);
        expect(c.fix.length, c.name).toBeGreaterThan(10);
        expect(c.reworked + c.scrapped + c.returned).toBe(c.count);
        if (c.returned > 0 && c.returned >= c.scrapped && /^Buy the /.test(c.fix)) pointed++;
      }
      // Worst first.
      expect(r.causes.map((c) => c.lost)).toEqual([...r.causes.map((c) => c.lost)].sort((a, b) => b - a));
    }
    expect(pointed).toBeGreaterThan(5);
  }, 60_000);

  it('a better-run plant scores and pays more', () => {
    const avg = (plant: Plant) => {
      let score = 0, payout = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const r = reviewRun(play(plant, seed));
        score += r.score;
        payout += r.payout;
        expect(r.parts.reduce((s, p) => s + p.points, 0)).toBe(r.score);
        expect(r.payout).toBeGreaterThanOrEqual(100);
        if (r.money.profit > 1000) expect(r.payout).toBe(Math.max(100, Math.round((r.money.profit * PAYOUT[r.grade]) / 10) * 10));
      }
      return { score: score / 30, payout: payout / 30 };
    };
    const weak = avg(bare);
    const good = avg(strong);
    expect(good.score).toBeGreaterThan(weak.score + 20);
    expect(good.payout).toBeGreaterThan(weak.payout * 5);
  }, 60_000);
});

describe('what to buy next', () => {
  const owned = (plant: Plant): Owned => carryOver({ plant, products: ['classic'] });

  it('starts with the crew the line needs, then fixes for what failed, and ends with where the rest could go', () => {
    const review = reviewRun(play(bare, 4));
    const list = recommend(review, owned({ ...bare, workers: 9 }), 1e9);
    expect(list.length).toBeGreaterThanOrEqual(4);
    // After a shutdown the plant is back to its starting crew: hiring comes first when the line needs more.
    const need = staffNeeded(owned(bare).plant);
    if (need > STAFF.start) expect(list[0]).toMatchObject({ kind: 'hire' });
    expect(list.some((a) => a.kind === 'station')).toBe(true);
    expect(list.some((a) => a.kind === 'giga')).toBe(true);
    for (const a of list) {
      expect(a.why.length).toBeGreaterThan(10);
      expect(a.cost).toBe(listPrice(owned(bare), a.kind, a.id));
    }
    // No item twice.
    expect(new Set(list.map((a) => `${a.kind}|${a.id}`)).size).toBe(list.length);
  });

  it('marks what the bank covers, buying down the list', () => {
    const review = reviewRun(play(bare, 4));
    const list = recommend(review, owned(bare), 900);
    let left = 900;
    for (const a of list) {
      expect(a.fits).toBe(a.cost <= left);
      if (a.fits) left -= a.cost;
    }
    expect(recommend(review, owned(bare), 0).every((a) => !a.fits)).toBe(true);
  });

  it('an item drops off once it is bought, and stock used up is offered back at the restock price', () => {
    const review = reviewRun(play(bare, 4));
    const before = recommend(review, owned(bare), 1e9);
    const first = before.find((a) => a.kind === 'station')!;
    const bought = purchase(owned(bare), first.kind, first.id, 1e9)!.owned;
    expect(recommend(review, bought, 1e9).some((a) => a.kind === first.kind && a.id === first.id)).toBe(false);
    const hadPolymer = owned({ ...bare, materials: ['wood', 'plastic'], mk: { MOULD: 2 } });
    const restock = recommend(review, hadPolymer, 1e9).find((a) => a.kind === 'material' && a.id === 'plastic');
    expect(restock?.cost).toBe(1500);
    // However much there is to fix and restock, the giga project keeps its place on the list.
    const busy = carryOver({ plant: { ...bare, materials: ['wood', 'plastic', 'bamboo'], options: ['ch_urea', 'fin_oil', 'ln_cork', 'hw_steel'] }, products: ['classic'] });
    expect(recommend(review, busy, 1e9).some((x) => x.kind === 'giga')).toBe(true);
  });
});
