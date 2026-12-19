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
export function stageHeight(n: number, phone?: { width: number; height: number }): number {
  if (phone === undefined) return Math.min(620, 230 + gridFor(n).rows * 80);
  const { cols, rows } = gridFor(n, phoneCols(phone.width));
  const line = phone.width * (0.08 + (0.93 * rows) / cols);
  // Never taller than the screen (a phone held sideways is about 390 px tall): the line then draws a little smaller.
  return Math.round(Math.min(PHONE_TOP + Math.min(line, 700) + PHONE_BOTTOM, phone.height - 16));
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
