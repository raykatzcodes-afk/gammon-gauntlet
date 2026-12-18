// How big the 3D line is drawn, kept apart from the three.js code so the page
// can reserve the right space before that code has loaded.

/** Stations per row and rows, for a route this long: one row while it fits, then a snake. */
export function gridFor(n: number): { cols: number; rows: number } {
  const cols = n <= 16 ? Math.max(1, n) : Math.max(12, Math.ceil(Math.sqrt(n * 3.4)));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** Height of the stage for a route, in px: it only changes when the number of rows does. */
export const stageHeight = (n: number) => Math.min(620, 230 + gridFor(n).rows * 80);

/** What a set looks like as it goes down the line: from raw stock to a boxed set, in the order it happens. */
export const SET_STAGES = ['Raw stock', 'Blank', 'Routed', 'Carved', 'Points painted', 'Lacquered', 'Pieces added', 'Hardware fitted', 'Lined', 'Closed case', 'Boxed'] as const;

/** The stage a set reaches at a station that changes its shape (the other stations leave it as it is). */
const STAGE_AT: Record<string, number> = {
  SOURCE: 0,
  KILN: 1, GLUE: 1, MOULD: 1, BILLET: 1, SLAB: 1, LAYUP: 1,
  CNC: 2, CARVE: 3, PAINT: 4, FINISH: 5,
  CHECKERS: 6, DICE: 6, FASTEN: 7, FELT: 8,
  ASSY: 9, PACK: 10,
};

/** For each station of a route, the stage a set shows once it has reached it. A set never goes back a stage. */
export function stagesAlong(route: readonly string[]): number[] {
  let stage = 0;
  return route.map((id) => (stage = Math.max(stage, STAGE_AT[id] ?? stage)));
}
