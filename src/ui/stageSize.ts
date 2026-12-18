// How big the 3D line is drawn, kept apart from the three.js code so the page
// can reserve the right space before that code has loaded.

/** Stations per row and rows, for a route this long: one row while it fits, then a snake. */
export function gridFor(n: number): { cols: number; rows: number } {
  const cols = n <= 16 ? Math.max(1, n) : Math.max(12, Math.ceil(Math.sqrt(n * 3.4)));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** Height of the stage for a route, in px: it only changes when the number of rows does. */
export const stageHeight = (n: number) => Math.min(620, 230 + gridFor(n).rows * 80);
