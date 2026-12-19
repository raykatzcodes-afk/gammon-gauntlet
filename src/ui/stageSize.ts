// How big the 3D line is drawn, kept apart from the three.js code so the page
// can reserve the right space before that code has loaded.

import { STATIONS, type Station } from '../factory/content.ts';

/** At most this many stations in a row on a phone: a longer row draws each station too small to see or tap. */
export const PHONE_COLS = 6;
/** Screens at most this wide get the phone layout (the stylesheet's phone rules use the same width). */
export const PHONE_WIDTH = 700;

/** Stations per row and rows, for a route this long: one row while it fits, then a snake. `maxCols` caps a row. */
export function gridFor(n: number, maxCols = Infinity): { cols: number; rows: number } {
  const wide = n <= 16 ? Math.max(1, n) : Math.max(12, Math.ceil(Math.sqrt(n * 3.4)));
  const cols = Math.max(1, Math.min(wide, maxCols));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** Height of the stage for a route, in px: it only changes when the number of rows does. A phone's rows are short, so more of them fit. */
export const stageHeight = (n: number, narrow = false) =>
  narrow ? Math.min(640, 150 + gridFor(n, PHONE_COLS).rows * 95) : Math.min(620, 230 + gridFor(n).rows * 80);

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
