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

describe('stage size in a small window', () => {
  it('F-022: an ordinary desktop window is never scaled, however tall the page is', async () => {
    const { zoomFor } = await import('./fit.ts');
    // The run screen is about 1,900 px tall. In a 1440 x 1000 window the whole game was drawn at 70%,
    // and the scale changed each time a panel opened or closed: "the UI jumps around".
    expect(zoomFor(1440, 1000, 1900)).toBe(1);
    expect(zoomFor(1920, 1080, 2600)).toBe(1);
    expect(zoomFor(1440, 1000, 900)).toBe(1);
  });

  it('a small window (a side panel, a split screen) is scaled to fit, but never below 70% and never up', async () => {
    const { zoomFor } = await import('./fit.ts');
    expect(zoomFor(600, 800, 1000)).toBe(0.8);
    expect(zoomFor(1300, 700, 1000)).toBe(0.7);
    expect(zoomFor(600, 800, 4000)).toBe(0.7);
    expect(zoomFor(600, 800, 500)).toBe(1);
  });
});
