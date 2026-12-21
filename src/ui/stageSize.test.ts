import { describe, expect, it } from 'vitest';
import { FAB_CHAIN, FAB_FEEDS, MATERIALS, PRODUCTS, SHOP_STATIONS, routeFor } from '../factory/content.ts';
import src from './Set3D.tsx?raw';
import { gridFor, phoneCols, treeLayout, SET_STAGES, setCanvasSize, shownRoute, slotsAlong, stageHeight, stagesAlong, terminalStartsOpen, columnStage, gridFor as gridForCol } from './stageSize.ts';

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

describe('the rendered set', () => {
  it('F-025: the set is rendered at the size it is given, not at the size of a canvas in a tab that is not showing', () => {
    // 2026-12-18: the build spec moved into a workbench tab (F-022). The set there starts in a hidden tab, where
    // the canvas measures 0 x 0, so it was rendered 1 x 1 and stretched over 330 x 218: one colour that changed
    // as the turntable swayed. Nothing ever measured it again.
    expect(setCanvasSize(330)).toEqual({ w: 330, h: 218 });
    expect(setCanvasSize(190)).toEqual({ w: 190, h: 125 });
    expect(src).toMatch(/setCanvasSize\(/);
    expect(src).not.toMatch(/clientWidth|clientHeight/);
  });
});

describe('the line builder while a run is going', () => {
  it('F-026: the floor terminal starts shut, so it does not lie over the parts bin', () => {
    // 2026-12-18, window 1500 x 1000: the open terminal (sticky at the bottom, 150 px) covered the whole first row of
    // the parts bin. Pressing on a card there pressed the terminal: no drag, and the page's text was selected instead.
    expect(terminalStartsOpen(null)).toBe(false);
    expect(terminalStartsOpen('open')).toBe(true);
    expect(terminalStartsOpen('shut')).toBe(false);
  });

  it('F-027: a station put on the line mid-week stands on the drawn line at once, and the week on it keeps its places', () => {
    // 2026-12-18: a Checkweigher bought on Wednesday showed in the builder but not on the 3D line until the next week.
    const week = routeFor('classic', []);
    const now = routeFor('classic', ['WEIGH', 'MOIST']);
    const shown = shownRoute(week, now);
    expect(shown.map((s) => s.id)).toEqual(now.map((s) => s.id));
    // The week's sets still stop at their own stations, in order, and hop over the new ones.
    const slots = slotsAlong(week, shown);
    expect(slots.map((i) => shown[i].id)).toEqual(week.map((s) => s.id));
    expect(slots).toEqual([...slots].sort((a, b) => a - b));
    expect(new Set(slots).size).toBe(week.length);
    // Taken off mid-week: it stays where the week's sets still go through it.
    const less = shownRoute(now, week);
    expect(less.map((s) => s.id)).toEqual(now.map((s) => s.id));
    // Nothing changed: the same line.
    expect(shownRoute(week, week).map((s) => s.id)).toEqual(week.map((s) => s.id));
  });
});

describe('the game on a phone', () => {
  it('F-031: a touch screen is never scaled down, however tall the page is', async () => {
    // 2026-12-19, the demo on an iPhone 13 (390 x 664): the whole game was drawn at zoom 0.7, the floor for a small
    // window, so text and buttons were 70% of their size on the one kind of screen that needs them full size.
    const { zoomFor } = await import('./fit.ts');
    expect(zoomFor(390, 664, 2900, 0.7, true)).toBe(1);
    expect(zoomFor(820, 1180, 2900, 0.7, true)).toBe(1);
    // A small window with a mouse (the Claude app's side panel) is still fitted as before.
    expect(zoomFor(600, 800, 1000, 0.7, false)).toBe(0.8);
  });

  it('on a phone the 3D line snakes in rows sized to the screen, and the stage is as tall as the line it holds', () => {
    // 4 stations a row on the smallest phones, 6 on an iPhone, 12 held sideways.
    expect([320, 390, 430, 844].map(phoneCols)).toEqual([4, 6, 6, 12]);
    // Even rows: 15 stations are 5-5-5 on an iPhone, 8 and 7 held sideways, never a long row and a stub.
    expect(gridFor(15, phoneCols(390))).toEqual({ cols: 5, rows: 3 });
    expect(gridFor(15, phoneCols(844))).toEqual({ cols: 8, rows: 2 });
    expect(gridFor(15, phoneCols(320))).toEqual({ cols: 4, rows: 4 });
    expect(gridFor(4, phoneCols(390))).toEqual({ cols: 4, rows: 1 });
    expect(gridFor(40, phoneCols(390))).toEqual({ cols: 6, rows: 7 });
    // On a desktop nothing changes.
    expect(gridFor(15)).toEqual({ cols: 15, rows: 1 });
    expect(stageHeight(15)).toBe(230 + 80);
    // A 390 px iPhone (664 tall), 15 stations in 3 rows: was 435 px with the line in a band in the middle; now about 380.
    const iphone = { width: 366, height: 664 };
    expect(stageHeight(15, iphone)).toBeGreaterThan(330);
    expect(stageHeight(15, iphone)).toBeLessThan(400);
    // More rows, a taller stage; never taller than the screen, also held sideways (844 x 390).
    expect(stageHeight(40, iphone)).toBeGreaterThan(stageHeight(15, iphone));
    expect(stageHeight(15, { width: 820, height: 390 })).toBeLessThanOrEqual(390 - 16);
    expect(stageHeight(60, { width: 296, height: 568 })).toBeLessThanOrEqual(568 - 16);
  });
});

describe('the line as a tree: the wafer fab is a branch feeding pick and place', () => {
  const route = routeFor('smart', [...FAB_CHAIN, 'FABCLEAN']);
  const fab = route.filter((s) => s.area === 'FAB').length;
  const feed = route.findIndex((s) => s.id === FAB_FEEDS);

  it('without a fab it is the same snake as before', () => {
    const n = routeFor('smart', []).length;
    const t = treeLayout(n, 0, -1);
    const { cols } = gridFor(n);
    expect(t.branchRows).toBe(0);
    t.at.forEach((a, i) => expect(a).toEqual({ col: Math.floor(i / cols) % 2 === 0 ? i % cols : cols - 1 - (i % cols), row: Math.floor(i / cols) }));
  });

  for (const [what, maxCols] of [['desktop', Infinity], ['phone', 5]] as const) {
    it(`${what}: the fab's steps sit on rows of their own behind the line, every station in a place of its own, and the branch ends over the station it feeds`, () => {
      expect(route.slice(0, fab).every((s) => s.area === 'FAB')).toBe(true);
      const t = treeLayout(route.length, fab, feed, maxCols);
      expect(t.at).toHaveLength(route.length);
      expect(new Set(t.at.map((a) => `${a.col},${a.row}`)).size).toBe(route.length);
      expect(t.at.slice(0, fab).every((a) => a.row < 0)).toBe(true);
      expect(t.at.slice(fab).every((a) => a.row >= 0)).toBe(true);
      expect(t.branchRows).toBeGreaterThan(0);
      // The fab's last step is in the branch's last row (next to the line), as near the feed station's column as fits.
      const last = t.at[fab - 1];
      expect(last.row).toBe(-1);
      const bc = maxCols === Infinity ? Math.max(t.cols, fab) : t.cols;
      const width = Math.max(t.cols, bc);
      const want = t.at[feed].col;
      const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
      const best = Math.min(Math.abs(clamp(want, bc - 1, width - 1) - want), Math.abs(clamp(want, 0, width - bc) - want));
      expect(Math.abs(last.col - want)).toBe(best);
      // And never wider than the plant.
      expect(Math.min(...t.at.map((a) => a.col))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...t.at.map((a) => a.col))).toBeLessThan(width);
      // Neighbouring fab steps stand side by side, or one above the other where the branch turns.
      for (let k = 1; k < fab; k++) {
        const a = t.at[k - 1], b = t.at[k];
        expect(Math.abs(a.col - b.col) + Math.abs(a.row - b.row), `${k}`).toBe(1);
      }
    });
  }

  it('the stage grows by the branch rows', () => {
    expect(stageHeight(route.length, undefined, fab)).toBeGreaterThan(stageHeight(route.length - fab));
  });
});

describe('the stage beside the workbench on a wide window', () => {
  const box = { width: 970, height: 1060 };

  it('folds a short line into rows about the shape of its column, so it fills it', () => {
    const c = columnStage(15, 0, box);
    expect(c.cols).toBe(4);
    expect(gridForCol(15, c.cols).rows).toBe(4);
    // Most of the room there is, never more.
    expect(c.height).toBeGreaterThan(box.height * 0.8);
    expect(c.height).toBeLessThanOrEqual(box.height);
  });

  it('gives a long line more stations a row, and the fab its own rows, without going past the room', () => {
    const long = columnStage(75, 0, box);
    expect(long.cols).toBeGreaterThan(columnStage(15, 0, box).cols);
    expect(long.cols).toBeLessThanOrEqual(16);
    expect(long.height).toBeLessThanOrEqual(box.height);
    expect(columnStage(89, 14, box).height).toBeLessThanOrEqual(box.height);
  });

  it('a wide, short column keeps the line in long rows', () => {
    const flat = columnStage(15, 0, { width: 1400, height: 420 });
    expect(flat.cols).toBeGreaterThanOrEqual(8);
    expect(flat.height).toBeGreaterThanOrEqual(310);
  });
});
