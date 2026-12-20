// How big the 3D line is drawn, kept apart from the three.js code so the page
// can reserve the right space before that code has loaded.

import { STATIONS, type Station } from '../factory/content.ts';

/** Screens at most this wide get the phone layout; so does a touch screen at most PHONE_SHORT tall (a phone held sideways). */
export const PHONE_WIDTH = 700;
export const PHONE_SHORT = 500;
/** The stylesheet's phone rules and the code's use this same query. */
export const PHONE_QUERY = `(max-width: ${PHONE_WIDTH}px), (pointer: coarse) and (max-height: ${PHONE_SHORT}px)`;

/**
 * Stations per row and rows, for a route this long: one row while it fits, then a snake. `maxCols` caps a row; the
 * rows are then made as even as they can be (15 stations in rows of at most 12: 8 and 7, not 12 and a stub of 3).
 */
export function gridFor(n: number, maxCols = Infinity): { cols: number; rows: number } {
  const wide = n <= 16 ? Math.max(1, n) : Math.max(12, Math.ceil(Math.sqrt(n * 3.4)));
  const cap = Math.max(1, Math.min(wide, maxCols));
  const rows = Math.max(1, Math.ceil(n / cap));
  const cols = Number.isFinite(maxCols) ? Math.max(1, Math.ceil(n / rows)) : cap;
  return { cols, rows };
}

/**
 * The line as a tree: the wafer fab's steps (the first `fab` of the route) on a branch of their own behind the line,
 * the rest (the trunk) snaking as before. Grid places, in station widths (x) and rows (z): the branch's rows have
 * negative z. The branch ends as near as it can above the station its chips feed (`feed`, an index into the route),
 * and an overhead rail carries them down to it.
 */
export interface TreeLayout {
  /** Each station's place, in route order. */
  at: { col: number; row: number }[];
  /** Trunk columns and rows (as gridFor). */
  cols: number;
  rows: number;
  /** The branch's rows (0 without a fab). */
  branchRows: number;
}
export function treeLayout(n: number, fab: number, feed: number, maxCols = Infinity): TreeLayout {
  const m = n - fab;
  const { cols, rows } = gridFor(Math.max(1, m), maxCols);
  const trunk = (j: number) => {
    const row = Math.floor(j / cols);
    const c = j % cols;
    return { col: row % 2 === 0 ? c : cols - 1 - c, row };
  };
  const at: { col: number; row: number }[] = [];
  if (fab <= 0) {
    for (let j = 0; j < n; j++) at.push(trunk(j));
    return { at, cols, rows, branchRows: 0 };
  }
  // The branch: rows as wide as the trunk's (or the whole fab, if the trunk is shorter), the last row next to the
  // trunk and running toward the feed station, so the rail from its last step down to that station is short.
  const bc = Math.max(1, Math.min(fab, Number.isFinite(maxCols) ? cols : Math.max(cols, fab)));
  const br = Math.ceil(fab / bc);
  const width = Math.max(bc, cols);
  const feedCol = feed >= fab ? trunk(feed - fab).col : bc - 1;
  // The last row runs whichever way lets its end come nearest the feed station: left to right it can end in
  // columns bc-1 to width-1, right to left in 0 to width-bc.
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
  const endRight = clamp(feedCol, bc - 1, width - 1);
  const endLeft = clamp(feedCol, 0, width - bc);
  const lastLeft = Math.abs(endLeft - feedCol) < Math.abs(endRight - feedCol);
  const shift = (lastLeft ? endLeft : endRight - (bc - 1));
  // Laid out from the branch's end backwards, so the row next to the line is full and ends at the feed station;
  // a short row, if any, is the first one, farthest back.
  for (let k = 0; k < fab; k++) {
    const j = fab - 1 - k;
    const fromLast = Math.floor(j / bc);
    const c = j % bc;
    // c counts from the end of the row the set leaves by: the left end when the row runs leftward.
    const leftward = fromLast % 2 === 0 ? lastLeft : !lastLeft;
    at.push({ col: (leftward ? c : bc - 1 - c) + shift, row: -1 - fromLast });
  }
  for (let j = 0; j < m; j++) at.push(trunk(j));
  return { at, cols, rows, branchRows: br };
}

/** Stations in a row on a phone this wide (px): about 65 px each, so a station is big enough to see and to tap. */
export const phoneCols = (width: number) => Math.max(4, Math.min(12, Math.floor(width / 65)));

/** Room on the stage above the line (the Start-week button, the streak, the counts) and below it (Mute, Build the line), px. */
export const PHONE_TOP = 96;
export const PHONE_BOTTOM = 42;

/**
 * Height of the stage, px. On a desktop it only changes when the number of rows does. On a phone it follows the
 * line's shape at this width (from the 3D view: a row of `cols` stations is about 0.93 x rows / cols of the width
 * tall, plus the stations' height), so the line fills its box with no empty band above or below it.
 */
export function stageHeight(n: number, phone?: { width: number; height: number }, fab = 0): number {
  const branch = (cols: number) => (fab > 0 ? Math.ceil(fab / Math.max(1, Math.min(fab, cols))) : 0);
  if (phone === undefined) {
    const g = gridFor(Math.max(1, n - fab));
    return Math.min(620, 230 + (g.rows + branch(g.cols)) * 80);
  }
  const g = gridFor(Math.max(1, n - fab), phoneCols(phone.width));
  const cols = g.cols;
  const rows = g.rows + branch(cols);
  const line = phone.width * (0.08 + (0.93 * rows) / cols);
  // Never taller than the screen (a phone held sideways is about 390 px tall): the line then draws a little smaller.
  return Math.round(Math.min(PHONE_TOP + Math.min(line, 700) + PHONE_BOTTOM, phone.height - 16));
}

/** From this window width the 3D line and the workbench stand side by side (styles.css: the same number). */
export const WIDE_WIDTH = 1800;

/**
 * The stage beside the workbench on a wide window: a column of `box.width` with `box.height` to fill. The line is
 * folded into as many rows as make it about the column's shape (so it fills the column instead of running as one
 * thin strip across it), and the stage is as tall as that takes, never taller than the room there is.
 */
export function columnStage(n: number, fab: number, box: { width: number; height: number }): { cols: number; height: number } {
  const trunk = Math.max(1, n - fab);
  const room = Math.max(1, box.height - PHONE_TOP - PHONE_BOTTOM);
  // rows / cols of the line should be about room / width (a row of `cols` stations is 0.93 / cols of the width tall).
  const want = Math.ceil(Math.sqrt(((trunk + fab) * 0.93 * box.width) / room));
  const cols = Math.max(4, Math.min(16, want));
  const g = gridFor(trunk, cols);
  const rows = g.rows + (fab > 0 ? Math.ceil(fab / Math.max(1, Math.min(fab, g.cols))) : 0);
  const line = box.width * (0.08 + (0.93 * rows) / g.cols);
  return { cols: g.cols, height: Math.round(Math.max(310, Math.min(PHONE_TOP + line + PHONE_BOTTOM, box.height))) };
}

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

/**
 * The size the rendered set is drawn at, in px, for the width it is given. The renderer takes it from here and
 * never from the canvas on the page: a canvas in a tab that is not showing measures 0 x 0 (finding F-025).
 */
export const setCanvasSize = (width: number): { w: number; h: number } => ({ w: Math.max(1, Math.round(width)), h: Math.max(1, Math.round(width * 0.66)) });

/**
 * The line as it is drawn while a week is on it: the stations that week's sets go through, plus whatever has been
 * put on the line since, in process order. A station bought or put back mid-week stands on the line at once (its
 * sets come next week); one taken off stays until the sets still going through it are done (finding F-027).
 */
export function shownRoute(week: readonly Station[], now: readonly Station[]): Station[] {
  const order = new Map(STATIONS.map((s, i) => [s.id, i]));
  const seen = new Set(week.map((s) => s.id));
  return [...week, ...now.filter((s) => !seen.has(s.id))].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** Where each station of the week's route stands on the drawn line. */
export function slotsAlong(week: readonly Station[], shown: readonly Station[]): number[] {
  const at = new Map(shown.map((s, i) => [s.id, i]));
  return week.map((s, i) => at.get(s.id) ?? Math.min(i, shown.length - 1));
}

/**
 * Whether the floor terminal starts open. It is docked over the bottom of the window, and open it lay over the
 * parts bin, so the cards under it could not be dragged (finding F-026): it starts shut, and stays as it was left.
 */
export const terminalStartsOpen = (stored: string | null): boolean => stored === 'open';
