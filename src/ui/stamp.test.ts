// The stamp on the report card: which rating a score earns (the game's grades, and above S the stamp's own S+, S++
// and GOD), and how its arrival grows with the rating.

import { describe, expect, it } from 'vitest';
import { sparkAt, STAMP_TIERS, stampShow, stampTier } from './stamp.ts';

describe('the rating stamped on a run', () => {
  it('is the game\u2019s grade up to S, at the same scores', () => {
    // review.ts GRADES: S 85, A 70, B 50, C 30, D 0.
    expect([0, 29, 30, 49, 50, 69, 70, 84, 85].map((s) => stampTier(s).rating)).toEqual(['D', 'D', 'C', 'C', 'B', 'B', 'A', 'A', 'S']);
    expect(stampTier(12).word).toBe('Rejected');
    expect(stampTier(75).word).toBe('Approved');
  });

  it('reads further up the score than the grade does: S+, S++, GOD', () => {
    expect([89, 90, 94, 95, 98, 99, 100].map((s) => stampTier(s).rating)).toEqual(['S', 'S+', 'S+', 'S++', 'S++', 'GOD', 'GOD']);
    expect(stampTier(100).word).toBe('Beyond inspection');
    // Eight ratings, each with more power than the one under it, 0 to 7.
    expect(STAMP_TIERS.map((t) => t.power)).toEqual([7, 6, 5, 4, 3, 2, 1, 0]);
    expect(STAMP_TIERS.map((t) => t.from)).toEqual([...STAMP_TIERS.map((t) => t.from)].sort((a, b) => b - a));
  });
});

describe('how the stamp arrives', () => {
  const shows = [0, 1, 2, 3, 4, 5, 6, 7].map(stampShow);

  it('makes the player wait, longer for a better run, and never skips the wait', () => {
    expect(shows[0].suspenseMs).toBeGreaterThanOrEqual(1000);
    for (let p = 1; p < 8; p++) expect(shows[p].suspenseMs).toBeGreaterThan(shows[p - 1].suspenseMs);
    expect(shows[7].suspenseMs).toBeLessThanOrEqual(3500);
  });

  it('lands harder, throws more sparks and slams more times as the rating climbs', () => {
    for (let p = 1; p < 8; p++) {
      expect(shows[p].shakePx).toBeGreaterThan(shows[p - 1].shakePx);
      expect(shows[p].sparks).toBeGreaterThanOrEqual(shows[p - 1].sparks);
    }
    // A D gets the thud and nothing else; GOD gets everything.
    expect(shows[0]).toMatchObject({ sparks: 0, slams: 1, shower: false });
    expect(shows.map((s) => s.slams)).toEqual([1, 1, 1, 1, 1, 1, 2, 3]);
    expect(shows[7]).toMatchObject({ sparks: 96, slams: 3, shower: true });
    expect(shows.filter((s) => s.shower)).toHaveLength(3);
  });

  it('throws each spark its own way, all round the stamp, the same way every time', () => {
    const sparks = Array.from({ length: 44 }, (_, i) => sparkAt(i, 44, 5));
    expect(sparks).toEqual(Array.from({ length: 44 }, (_, i) => sparkAt(i, 44, 5)));
    expect(new Set(sparks.map((s) => `${s.x},${s.y}`)).size).toBeGreaterThan(40);
    for (const sign of [1, -1]) {
      expect(sparks.some((s) => Math.sign(s.x) === sign)).toBe(true);
      expect(sparks.some((s) => Math.sign(s.y) === sign)).toBe(true);
    }
    // GOD's sparks come in every colour; the others stay gold.
    expect(new Set(Array.from({ length: 96 }, (_, i) => Math.floor(sparkAt(i, 96, 7).hue / 60))).size).toBe(6);
    expect(sparks.every((s) => s.hue >= 40 && s.hue < 65)).toBe(true);
  });
});
