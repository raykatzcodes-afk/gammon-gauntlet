import { describe, expect, it } from 'vitest';
import { BEER_CAP, BEER_MAX, BEER_RISK, BEER_SAFE, BREWS, EVENT, EVENTS } from './content.ts';
import { beerCap, listPrice, NEW_FACTORY, nextPurchase, purchase, type Owned } from './progress.ts';
import { makeRng } from './rng.ts';
import { beerOf, FactoryRun, lineFor, type Plant } from './sim.ts';

const plant = (beer: number, p: Partial<Plant> = {}): Plant => ({ ...NEW_FACTORY.plant, workers: 20, robots: beer ? { beerbot: beer } : {}, ...p });
const owned = (p: Plant): Owned => ({ plant: p, products: ['classic'], runs: 0 });

/** The beer events a plant has over many runs of 30 weeks. */
function beerWeeks(p: Plant, seeds = 30) {
  const seen: Record<string, number> = {};
  let weeks = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const run = new FactoryRun({ runId: `beer-${seed}`, seed, plant: p, rng: makeRng(seed), source: 'tool', toolId: 'LINE-01' });
    run.start(0);
    for (let w = 1; w <= 30 && !run.over; w++) {
      const { lot } = run.nextLot(w);
      weeks++;
      for (const e of lot.events) if (EVENT[e.id].beer) seen[e.id] = (seen[e.id] ?? 0) + 1;
    }
  }
  return { seen, weeks };
}

describe('beerbots: overtime on tap, hangovers on the side', () => {
  it('sells up to ten; with an HR manager one, and only one pours', () => {
    expect(BEER_MAX).toBe(10);
    expect(beerCap(plant(0), 'beerbot')).toBe(10);
    expect(listPrice(owned(plant(9)), 'robot', 'beerbot')).not.toBeNull();
    expect(listPrice(owned(plant(10)), 'robot', 'beerbot')).toBeNull();
    const hr = { crew: { hr: 1 } };
    expect(listPrice(owned(plant(0, hr)), 'robot', 'beerbot')).not.toBeNull();
    expect(listPrice(owned(plant(1, hr)), 'robot', 'beerbot')).toBeNull();
    // Hiring HR with six on the floor: five go to the store room.
    expect(beerOf(plant(6, hr))).toMatchObject({ bots: 6, poured: 1, chance: 0 });
    expect(lineFor(plant(6, hr), []).lotSize).toBe(lineFor(plant(1), []).lotSize);
  });

  it('keeps the crew on after the shift: more sets a week with every beerbot, and overtime pay', () => {
    const sizes = [0, 2, 5, 10].map((n) => lineFor(plant(n), []));
    for (let i = 1; i < sizes.length; i++) {
      // (A week's sets are whole numbers: two beerbots on a small line can round to the same week.)
      expect(sizes[i].throughput.staffing).toBeGreaterThan(sizes[i - 1].throughput.staffing);
      expect(sizes[i].lotSize).toBeGreaterThanOrEqual(sizes[i - 1].lotSize);
      expect(sizes[i].payroll.operators).toBeGreaterThan(sizes[i - 1].payroll.operators);
    }
    expect(sizes[3].lotSize).toBeGreaterThan(sizes[0].lotSize * 1.2);
    expect(sizes[3].beer).toMatchObject({ bots: 10, poured: 10, brew: 1 });
  });

  it('is safe up to two; past that the odds of a tipsy week or a hangover day climb, up to a cap', () => {
    expect(beerOf(plant(BEER_SAFE)).chance).toBe(0);
    expect(beerOf(plant(BEER_SAFE + 1)).chance).toBeCloseTo(BEER_RISK);
    expect(beerOf(plant(10)).chance).toBeCloseTo(8 * BEER_RISK);
    expect(beerOf(plant(10, { brew: 3 })).chance).toBe(BEER_CAP);
  });

  it('rolls the dice each week: a crowd of beerbots brings both kinds, two never do, and the usual draw never does', () => {
    const merry = beerWeeks(plant(10));
    expect(merry.seen.tipsy_line).toBeGreaterThan(10);
    expect(merry.seen.hangover).toBeGreaterThan(10);
    // Near the odds of the brew (an event lasts its week and is not rolled again while it lasts).
    const share = ((merry.seen.tipsy_line ?? 0) + (merry.seen.hangover ?? 0)) / merry.weeks;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.5);
    expect(beerWeeks(plant(BEER_SAFE)).seen).toEqual({});
    expect(beerWeeks(plant(0)).seen).toEqual({});
    expect(EVENTS.filter((e) => e.beer).map((e) => e.weight)).toEqual([0, 0]);
  });

  it('a tipsy week makes more defects; a hangover day loses sets', () => {
    const calm = lineFor(plant(5), [], { material: 'wood', events: [] });
    const tipsy = lineFor(plant(5), [], { material: 'wood', events: [{ id: 'tipsy_line', weeksLeft: 1 }] });
    const hangover = lineFor(plant(5), [], { material: 'wood', events: [{ id: 'hangover', weeksLeft: 1 }] });
    expect(tipsy.defectMult.CNC).toBeCloseTo(calm.defectMult.CNC * 1.5);
    expect(hangover.lotSize).toBeLessThan(calm.lotSize * 0.85);
  });

  it('parts change the odds: hydration halves them, nanobots cut them, a pub quiz raises them, a breathalyser keeps hangovers out', () => {
    const base = beerOf(plant(8)).chance;
    const fit = (id: string) => plant(8, { parts: [{ uid: `${id}#1`, id, trait: 'standard', at: 'PLANT' }], slots: 5 });
    expect(beerOf(fit('hydration_station')).chance).toBeCloseTo(base * 0.5);
    expect(beerOf(fit('hangover_nanobots')).chance).toBeCloseTo(base * 0.2);
    expect(beerOf(fit('pub_quiz')).chance).toBeCloseTo(base * 1.5);
    const gate = beerWeeks(fit('breathalyser'));
    expect(gate.seen.hangover ?? 0).toBe(0);
    expect(gate.seen.tipsy_line).toBeGreaterThan(5);
  });

  it('upgrades a tier at a time, once there is a beerbot: the brews trade overtime against risk', () => {
    expect(listPrice(owned(plant(0)), 'brew', '2')).toBeNull();
    expect(listPrice(owned(plant(3)), 'brew', '3')).toBeNull();
    const two = purchase(owned(plant(3)), 'brew', '2', 1e6)!;
    expect(two.cost).toBe(BREWS[1].price);
    expect(two.owned.plant.brew).toBe(2);
    expect(listPrice(two.owned, 'brew', '2')).toBeNull();
    expect(listPrice(two.owned, 'brew', '3')).toBe(BREWS[2].price);
    // Stronger brews pour more overtime and more risk; the top one pours a lot with little risk, at a price.
    expect(BREWS[1].overtime).toBeGreaterThan(BREWS[0].overtime);
    expect(BREWS[2].overtime).toBeGreaterThan(BREWS[1].overtime);
    expect(BREWS[3].overtime).toBeGreaterThan(BREWS[1].overtime);
    expect(BREWS[2].risk).toBeGreaterThan(BREWS[1].risk);
    expect(BREWS[3].risk).toBeLessThan(BREWS[0].risk);
    expect(lineFor({ ...plant(5), brew: 3 }, []).lotSize).toBeGreaterThan(lineFor(plant(5), []).lotSize);
  });

  it('is never bought by a headless line (the hangovers are a gamble it does not take)', () => {
    let o = owned(plant(0));
    for (let i = 0; i < 40; i++) {
      const p = nextPurchase(o, 5000);
      if (!p) break;
      expect(p.kind === 'brew' || (p.kind === 'robot' && p.id === 'beerbot'), `${p.kind} ${p.id}`).toBe(false);
      o = purchase(o, p.kind, p.id, 1e9)?.owned ?? o;
    }
  });
});
