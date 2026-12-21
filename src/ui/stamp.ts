// The rating the inspector stamps on a run. The game's grade (D to S, review.ts: it sets the bonus and goes to the
// MES) stays as it is; the stamp reads further up the score, into ratings that exist only on the stamp: S+, S++ and
// GOD. Each rating has a power, 0 to 7, and everything about the stamp's arrival grows with it: how long it makes the
// player wait, how hard it lands, how many sparks fly, what it sounds like. Plain data, tested without the UI.

export type Rating = 'D' | 'C' | 'B' | 'A' | 'S' | 'S+' | 'S++' | 'GOD';

export interface StampTier {
  rating: Rating;
  /** The lowest score that earns it. */
  from: number;
  /** What the stamp says under the rating. */
  word: string;
  /** 0 (a dull thud) to 7 (the works). */
  power: number;
}

/** Highest first. S and below start where the game's grades do (review.ts GRADES). */
export const STAMP_TIERS: readonly StampTier[] = [
  { rating: 'GOD', from: 99, word: 'Beyond inspection', power: 7 },
  { rating: 'S++', from: 95, word: 'Flawless', power: 6 },
  { rating: 'S+', from: 90, word: 'Outstanding', power: 5 },
  { rating: 'S', from: 85, word: 'Exemplary', power: 4 },
  { rating: 'A', from: 70, word: 'Approved', power: 3 },
  { rating: 'B', from: 50, word: 'Passed', power: 2 },
  { rating: 'C', from: 30, word: 'Conditional', power: 1 },
  { rating: 'D', from: 0, word: 'Rejected', power: 0 },
];

/** The stamp for a score out of 100. */
export const stampTier = (score: number): StampTier => STAMP_TIERS.find((t) => score >= t.from) ?? STAMP_TIERS[STAMP_TIERS.length - 1];

export interface StampShow {
  /** How long the inspector hovers before the stamp lands, ms: the wait is part of it, and longer for a better run. */
  suspenseMs: number;
  /** How many times it lands: once, twice for S++, three times for GOD. */
  slams: number;
  /** How far the report card is knocked on impact, px. */
  shakePx: number;
  /** Sparks thrown out on impact. */
  sparks: number;
  /** Sparks keep falling after the impact (the top ratings). */
  shower: boolean;
}

/** How a stamp of this power arrives. */
export function stampShow(power: number): StampShow {
  const p = Math.max(0, Math.min(7, Math.round(power)));
  return {
    suspenseMs: 1100 + p * 260,
    slams: p >= 7 ? 3 : p >= 6 ? 2 : 1,
    shakePx: 3 + p * 3,
    sparks: [0, 0, 8, 16, 28, 44, 64, 96][p],
    shower: p >= 5,
  };
}

/** A spark's flight: where it goes and when, the same every time for the same spark (no dice in the render). */
export function sparkAt(i: number, of: number, power: number): { x: number; y: number; delay: number; size: number; hue: number } {
  // A golden-angle spiral with a wobble: even all round, never in rows.
  const a = i * 2.39996 + (i % 3) * 0.4;
  const far = 70 + ((i * 53) % 100) * (0.9 + power * 0.25);
  return {
    x: Math.round(Math.cos(a) * far),
    y: Math.round(Math.sin(a) * far * 0.8),
    delay: Math.round(((i * 37) % 100) * (of > 40 ? 6 : 3)),
    size: 4 + ((i * 7) % 5) * (power >= 6 ? 2 : 1),
    hue: power >= 7 ? (i * 47) % 360 : 40 + ((i * 13) % 25),
  };
}
