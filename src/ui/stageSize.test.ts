import { describe, expect, it } from 'vitest';
import { MATERIALS, PRODUCTS, SHOP_STATIONS, routeFor } from '../factory/content.ts';
import { gridFor, SET_STAGES, stageHeight, stagesAlong } from './stageSize.ts';

describe('the set taking shape along the line', () => {
  it('a walnut classic set goes through every stage, raw stock to boxed, in order', () => {
    const route = routeFor('classic', []).map((s) => s.id);
    const stages = stagesAlong(route);
    expect(stages[0]).toBe(0);
    expect(stages.at(-1)).toBe(SET_STAGES.length - 1);
    expect([...new Set(stages)]).toEqual(SET_STAGES.map((_, i) => i));
    // Ten changes of shape on the way.
    expect(new Set(stages).size - 1).toBe(10);
    expect(Object.fromEntries(route.map((id, i) => [id, SET_STAGES[stages[i]]]))).toMatchObject({
      SOURCE: 'Raw stock', KILN: 'Blank', CNC: 'Routed', CARVE: 'Carved', SAND: 'Carved', PAINT: 'Points painted', FINISH: 'Lacquered',
      CHECKERS: 'Pieces added', FASTEN: 'Hardware fitted', FELT: 'Lined', ASSY: 'Closed case', TEST: 'Closed case', PACK: 'Boxed',
    });
  });

  it('every product in every material starts raw, ends boxed, never goes back, and bought stations change nothing', () => {
    const all = SHOP_STATIONS.map((s) => s.id);
    for (const p of PRODUCTS) {
      for (const m of MATERIALS) {
        for (const installed of [[], all]) {
          const stages = stagesAlong(routeFor(p.id, installed, m.id).map((s) => s.id));
          expect(stages[0], `${p.id} ${m.id}`).toBe(0);
          expect(stages.at(-1), `${p.id} ${m.id}`).toBe(SET_STAGES.length - 1);
          expect(stages, `${p.id} ${m.id}`).toEqual([...stages].sort((a, b) => a - b));
          expect(new Set(stages).size, `${p.id} ${m.id}`).toBe(SET_STAGES.length);
        }
      }
    }
  });

  it('polymer is still raw while it is being compounded, and a blank once it is moulded', () => {
    const route = routeFor('classic', [], 'plastic').map((s) => s.id);
    const stages = stagesAlong(route);
    expect(stages[route.indexOf('RESIN')]).toBe(0);
    expect(stages[route.indexOf('MOULD')]).toBe(1);
  });
});

describe('stage size', () => {
  it('one row while the line fits, then a snake; the height only changes with the rows', () => {
    expect(gridFor(15)).toEqual({ cols: 15, rows: 1 });
    expect(gridFor(16).rows).toBe(1);
    expect(gridFor(54).rows).toBeGreaterThan(1);
    expect(stageHeight(15)).toBe(stageHeight(16));
    expect(stageHeight(100)).toBeLessThanOrEqual(620);
  });
});
