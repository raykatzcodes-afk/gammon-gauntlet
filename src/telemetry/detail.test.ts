// The detail a run reports on top of its four book-keeping events: what is in it,
// that it survives the wire check, and that it adds up with the books.

import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import { reviewRun } from '../factory/review.ts';
import { parseEvent, type LotCompleted, type RunEvent } from './events.ts';
import { flowOf, parseDetail, plantItems, runReviewed, type LotDetail, type PlantReported } from './detail.ts';

function play(seed: number, plant: ConstructorParameters<typeof FactoryRun>[0]['plant'] = { product: 'classic', levels: {}, installed: [] }) {
  const run = new FactoryRun({ runId: `detail-${seed}`, seed, plant, rng: makeRng(seed), source: 'web' });
  const events: RunEvent[] = [];
  let t = 1_700_000_000_000;
  simulateRun(run, (e) => events.push(e), () => (t += 1000));
  return { run, events };
}
const of = <T extends RunEvent['type']>(events: RunEvent[], type: T) => events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);

describe('the detail of a run', () => {
  it('every week sends its detail, and the detail adds up with the week the books got', () => {
    const { events } = play(7);
    const lots = of(events, 'LOT_COMPLETED');
    const details = of(events, 'LOT_DETAIL');
    expect(lots.length).toBeGreaterThan(2);
    expect(details.map((d) => d.lotNo)).toEqual(lots.map((l) => l.lotNo));
    for (const d of details) {
      const l = lots.find((x) => x.lotNo === d.lotNo) as LotCompleted;
      const by = (o: string) => d.flow.filter((f) => f.outcome === o).reduce((s, f) => s + f.count, 0);
      expect(d.sets).toBe(l.sets);
      expect(by('REWORKED')).toBe(l.reworked);
      expect(by('SCRAPPED')).toBe(l.scrapped);
      expect(by('ESCAPED')).toBe(l.escaped);
      expect(d.money.sales - d.money.warranty - d.money.materials - d.money.wages).toBe(l.capital);
      // Every station of the week's line is in it, with a wear and a rate.
      expect(d.stations.length).toBeGreaterThan(5);
      expect(d.stations.every((s) => Number.isInteger(s.wear) && Number.isInteger(s.ratePpm) && s.mk >= 1)).toBe(true);
      expect(d.spec).toHaveLength(6);
    }
    // Wear grows with the weeks on a plant with nobody to service it.
    expect(details.at(-1)!.stations[0].wear).toBeGreaterThan(details[0].stations[0].wear);
  });

  it('the plant is reported with the first week, and again only when it changes', () => {
    const plant = { product: 'smart' as const, levels: { cnc: 2 }, installed: ['SPI'], mk: { CNC: 2 }, crew: { inspector: 1 }, robots: { roomba: 2 }, workers: 6 };
    const { run, events } = play(11, plant as never);
    const reports = of(events, 'PLANT_REPORTED');
    expect(reports).toHaveLength(1);
    expect(reports[0].lotNo).toBe(0);
    expect(reports[0].items).toEqual(plantItems(run));
    expect(reports[0].items).toEqual(expect.arrayContaining([
      { kind: 'level', id: 'cnc', qty: 2 }, { kind: 'station', id: 'SPI', qty: 1 }, { kind: 'mk', id: 'CNC', qty: 2 },
      { kind: 'crew', id: 'inspector', qty: 1 }, { kind: 'robot', id: 'roomba', qty: 2 }, { kind: 'workers', id: 'operator', qty: 6 },
    ]));
    // Bought mid-run: the next week reports the new plant.
    const again = new FactoryRun({ runId: 'refit', seed: 3, plant: { product: 'classic', levels: {}, installed: [] }, rng: makeRng(3), source: 'web' });
    const first = again.nextLot(1).events;
    again.refit({ product: 'classic', levels: {}, installed: ['MOIST'] });
    const second = again.nextLot(2).events;
    expect(of(first, 'PLANT_REPORTED')).toHaveLength(1);
    expect(of(second, 'PLANT_REPORTED').map((p: PlantReported) => [p.lotNo, p.items])).toEqual([[1, [{ kind: 'station', id: 'MOIST', qty: 1 }]]]);
  });

  it('everything a run sends passes the check the MES puts on it, for every product', () => {
    for (const [seed, plant] of [
      [1, { product: 'classic', levels: {}, installed: [] }],
      [2, { product: 'smart', levels: { cnc: 3, quality: 2 }, installed: ['SPI', 'AOI'], crew: { servicer: 2, engineer: 1 } }],
      [3, { product: 'autonomous', levels: {}, installed: [], materials: ['wood', 'carbon'], giga: [] }],
    ] as const) {
      const { run, events } = play(seed, plant as never);
      for (const e of events) expect(parseEvent(JSON.parse(JSON.stringify(e))), `${e.type} of seed ${seed}`).not.toBeNull();
      const review = runReviewed(run.runId, reviewRun(run), 5);
      expect(parseEvent(JSON.parse(JSON.stringify(review)))).toEqual(review);
    }
  });

  it('the wire check turns down what cannot be true', () => {
    const { events } = play(7);
    const d = of(events, 'LOT_DETAIL')[0];
    const bad = (change: (x: LotDetail) => void) => {
      const copy = JSON.parse(JSON.stringify(d)) as LotDetail;
      change(copy);
      return parseDetail(copy);
    };
    expect(parseDetail(JSON.parse(JSON.stringify(d)))).not.toBeNull();
    expect(bad((x) => (x.material = 'unobtainium' as never))).toBeNull();
    expect(bad((x) => (x.money.sales = 1.5))).toBeNull();
    expect(bad((x) => x.stations.push({ id: 'NOPE', wear: 0, ratePpm: 0, mk: 1 }))).toBeNull();
    // More faults than sets.
    expect(bad((x) => x.flow.push({ madeAt: 'CNC', code: 'TOOL_CHATTER', cls: 'DIM', caughtAt: '', outcome: 'ESCAPED', count: 999 }))).toBeNull();
    // Something caught it, yet it escaped.
    expect(bad((x) => (x.flow = [{ madeAt: 'CNC', code: 'TOOL_CHATTER', cls: 'DIM', caughtAt: 'TEST', outcome: 'ESCAPED', count: 1 }]))).toBeNull();
    expect(parseDetail({ type: 'PURCHASE', runId: 'r', lotNo: 0, kind: 'robot', id: 'CNC', cost: 5, bank: 0, midRun: false, at: 1 })).toBeNull();
    expect(parseDetail({ type: 'PURCHASE', runId: 'r', lotNo: 0, kind: 'robot', id: 'roomba', cost: 5, bank: 0, midRun: false, at: 1 })).not.toBeNull();
    expect(parseDetail({ type: 'MAINTENANCE', runId: 'r', lotNo: 2, station: 'CNC', kind: 'polish', cost: 5, at: 1 })).toBeNull();
  });

  it('the same faults are counted together', () => {
    const set = (defectAt: string, caughtAt: string | null, outcome: 'REWORKED' | 'SCRAPPED' | 'ESCAPED' | 'GOOD') => ({ serial: 's', defectAt: outcome === 'GOOD' ? null : defectAt, code: outcome === 'GOOD' ? null : 'TOOL_CHATTER', cls: 'DIM' as const, caughtAt, outcome });
    expect(flowOf([set('CNC', 'TEST', 'REWORKED'), set('CNC', 'TEST', 'REWORKED'), set('CNC', null, 'ESCAPED'), set('CNC', null, 'GOOD')])).toEqual([
      { madeAt: 'CNC', code: 'TOOL_CHATTER', cls: 'DIM', caughtAt: 'TEST', outcome: 'REWORKED', count: 2 },
      { madeAt: 'CNC', code: 'TOOL_CHATTER', cls: 'DIM', caughtAt: '', outcome: 'ESCAPED', count: 1 },
    ]);
  });
});

describe('company holidays and the casino on the wire', () => {
  const base = { runId: 'h-1', lotNo: 4, at: 1 };
  it('a holiday\u2019s answer and a spin pass the check; what cannot be true does not', () => {
    expect(parseDetail({ ...base, type: 'HOLIDAY', choice: 'cash', cash: 50 })).not.toBeNull();
    expect(parseDetail({ ...base, type: 'HOLIDAY', choice: 'hr', cash: 50 })).not.toBeNull();
    expect(parseDetail({ ...base, type: 'HOLIDAY', choice: 'casino', cash: 0 })).not.toBeNull();
    expect(parseDetail({ ...base, type: 'HOLIDAY', choice: 'casino', cash: 50 })).toBeNull(); // the casino pays no prize
    expect(parseDetail({ ...base, type: 'HOLIDAY', choice: 'lottery', cash: 0 })).toBeNull();
    expect(parseDetail({ ...base, type: 'SPIN', bet: 'number-17', stake: 100, landed: 17, delta: 3500 })).not.toBeNull();
    expect(parseDetail({ ...base, type: 'SPIN', bet: 'red', stake: 100, landed: 37, delta: 100 })).toBeNull(); // no 37 on the wheel
    expect(parseDetail({ ...base, type: 'SPIN', bet: 'red', stake: 100, landed: 2, delta: -200 })).toBeNull(); // cannot lose more than the stake
    expect(parseDetail({ ...base, type: 'SPIN', bet: '<b>red</b>', stake: 100, landed: 2, delta: 100 })).toBeNull();
  });
});
