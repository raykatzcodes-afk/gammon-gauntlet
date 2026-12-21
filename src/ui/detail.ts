// How much the 3D line draws, remembered in this browser. High detail: a working machine on every station, what they
// give off, the giga projects behind the line, the parts going round their machines. Low detail: the plain beds and
// gates, with the gold on what has been paid for, for a slow computer or a quieter screen.

export type Detail = 'high' | 'low';

const KEY = 'gammon-gauntlet-detail';
/** Narrower than this (a phone) the line starts in low detail, until the player picks. */
export const LOW_BELOW_PX = 700;

/** The detail to start in: the saved choice, else high on a computer and low on a phone. */
export function detailFrom(saved: string | null, width: number): Detail {
  if (saved === 'high' || saved === 'low') return saved;
  return width < LOW_BELOW_PX ? 'low' : 'high';
}

export const otherDetail = (d: Detail): Detail => (d === 'high' ? 'low' : 'high');

export function loadDetail(): Detail {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // No storage: the default for this window.
  }
  return detailFrom(saved, typeof window === 'undefined' ? Infinity : window.innerWidth);
}

export function storeDetail(d: Detail): Detail {
  try {
    localStorage.setItem(KEY, d);
  } catch {
    // No storage: the choice lasts until the tab is closed.
  }
  return d;
}
