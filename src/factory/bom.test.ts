import { describe, expect, it } from 'vitest';
import { billOfMaterials, SOURCE_LABEL, tallyRun } from './bom.ts';
import { FAB_CHAIN, FAB_FEEDS, MATERIAL } from './content.ts';
import { NEW_FACTORY } from './progress.ts';
import { makeRng } from './rng.ts';
import { costReasons, FactoryRun, lineFor, type Plant, type Week } from './sim.ts';

const plant = (p: Partial<Plant> = {}): Plant => ({ ...NEW_FACTORY.plant, workers: 40, ...p });
const CALM: Week = { material: 'wood', events: [] };
/** The bill of a plant's week, as Build spec asks for it. */
const bill = (p: Plant, week: Week = CALM) => billOfMaterials(lineFor(p, [], week), costReasons(p, week));

describe('the bill of materials in Build spec', () => {
  it('lists every part of a set once, the board stock first among equals, and adds up to the cost of a set', () => {
    const line = lineFor(plant(), []);
    const bom = billOfMaterials(line);
    expect(bom.rows).toHaveLength(line.costs.length);
    expect(bom.rows.filter((r) => r.source === 'stock')).toHaveLength(1);
    expect(bom.rows.find((r) => r.source === 'stock')!.list).toBe(MATERIAL.wood.cost);
    expect(bom.perSet).toBeCloseTo(line.materialCost, 6);
    expect(bom.rows.reduce((n, r) => n + r.share, 0)).toBeCloseTo(100, 6);
    expect(bom.perWeek).toBeCloseTo(line.materialCost * line.lotSize, 6);
    // Nothing is moving the prices on a calm week.
    expect(bom.rows.every((r) => r.why.length === 0 && Math.abs(r.vsList) < 1e-9)).toBe(true);
    for (const r of bom.rows) expect(SOURCE_LABEL[r.source]).toBeTruthy();
  });

  it('says what moved a price: a shut trade route makes every part 40% dearer, by name', () => {
    const bom = bill(plant(), { material: 'wood', events: [{ id: 'trade_route', weeksLeft: 2 }] });
    for (const r of bom.rows) expect(r.vsList, r.part).toBeCloseTo(40, 6);
    // Said once for the whole bill, not on every row.
    expect(bom.common).toEqual(['Trade route shut']);
    expect(bom.rows.every((r) => !r.why.includes('Trade route shut'))).toBe(true);
    expect(bom.perSet).toBeCloseTo(bom.listPerSet * 1.4, 6);
  });

  it('marks a build-spec pick, and the chips from your own wafer fab', () => {
    const picked = bill(plant({ options: ['ch_wood'] }), { material: 'wood', spec: { checkers: 'ch_wood' }, events: [] });
    expect(picked.rows.find((r) => r.part.startsWith('Turned boxwood'))!.source).toBe('spec');

    const fab = plant({ product: 'smart', installed: [...FAB_CHAIN] });
    const own = bill(fab);
    expect(own.ownSilicon).toBe(true);
    const chips = own.rows.find((r) => r.station === FAB_FEEDS)!;
    expect(chips.source).toBe('own');
    expect([...own.common, ...own.commonParts, ...chips.why]).toContain('Own silicon (wafer fab)');
    expect(own.rows.filter((r) => r.source === 'fab').length).toBeGreaterThan(5);
    // Without the whole fab the chips are bought in.
    expect(billOfMaterials(lineFor(plant({ product: 'smart' }), [])).rows.find((r) => r.station === FAB_FEEDS)?.source).toBe('bought');
  });

  it('tracks the run: what parts cost so far, a set week by week, and the defects made at each part\'s station', () => {
    const run = new FactoryRun({ runId: 'bom-1', seed: 5, plant: plant(), rng: makeRng(5), source: 'tool', toolId: 'LINE-01' });
    run.start(0);
    for (let w = 1; w <= 4; w++) run.nextLot(w);
    const bom = billOfMaterials(run.line, costReasons(run.plant, run.week), tallyRun(run.history));
    expect(bom.trend).toHaveLength(4);
    expect(bom.started).toBe(run.history.reduce((n, l) => n + l.sets.length, 0));
    expect(bom.spent).toBe(run.history.reduce((n, l) => n + l.money.materials, 0));
    const made = run.history.flatMap((l) => l.sets).filter((s) => s.defectAt);
    for (const r of bom.rows.filter((x) => x.station)) expect(r.defects, r.part).toBe(made.filter((s) => s.defectAt === r.station).length);
  });
});
