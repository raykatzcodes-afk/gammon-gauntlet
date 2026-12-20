// Weeks survived: the rank a plant has at its age, the record it is chasing, the cheers on the way, and how a
// finished run is told on the end screen and the report card.

import { describe, expect, it } from 'vitest';
import { cheerAt, MILESTONES, nextRank, rankAt, RANKS, survival, verdict } from './survival.ts';

describe('weeks survived: the number a run is played for', () => {
  it('gives a plant a rank for its age, and always a next one to reach until the top', () => {
    expect(rankAt(0).name).toBe('Garage workshop');
    expect(rankAt(9).name).toBe('Small shop');
    expect(rankAt(10).name).toBe('Proper works');
    expect(nextRank(10)).toMatchObject({ at: 15 });
    expect(nextRank(1000)).toBeNull();
    // Ranks and milestones climb.
    expect(RANKS.map((r) => r.at)).toEqual([...RANKS.map((r) => r.at)].sort((a, b) => a - b));
    expect(MILESTONES).toEqual([...MILESTONES].sort((a, b) => a - b));
  });

  it('chases the record while it stands: how many weeks to go, and a bar that fills toward it', () => {
    const s = survival(9, 12);
    expect(s).toMatchObject({ record: false, toRecord: 4 });
    expect(s.goal).toBe('4 weeks to beat your best (12)');
    expect(s.progress).toBeCloseTo(9 / 13);
    expect(survival(12, 12).goal).toBe('1 week to beat your best (12)');
    // The bar only ever grows as the weeks do.
    const bar = [0, 3, 6, 9, 12].map((w) => survival(w, 12).progress);
    expect(bar).toEqual([...bar].sort((a, b) => a - b));
  });

  it('once the record falls it says so, and the next rank becomes the goal', () => {
    const s = survival(13, 12);
    expect(s).toMatchObject({ record: true, toRecord: 0 });
    expect(s.goal).toBe('2 weeks to 📈 Going concern');
    // A first run has no record to beat: the next rank from the start.
    expect(survival(2, 0)).toMatchObject({ record: false, goal: '3 weeks to 🔨 Small shop' });
    expect(survival(500, 0)).toMatchObject({ progress: 1, goal: 'The top rank. Keep it alive.' });
  });

  it('cheers the week the record falls, a new rank, and round milestones; other weeks pass quietly', () => {
    expect(cheerAt(13, 12)).toBe('🔥 NEW RECORD · 13 WEEKS');
    // Only the week it falls, not every week after.
    expect(cheerAt(14, 12)).toBeNull();
    expect(cheerAt(10, 30)).toBe('🏭 10 WEEKS · PROPER WORKS');
    expect(cheerAt(25, 60)).toBe('🏅 25 WEEKS SURVIVED');
    expect(cheerAt(7, 60)).toBeNull();
    // The record beats a rank reached the same week.
    expect(cheerAt(10, 9)).toBe('🔥 NEW RECORD · 10 WEEKS');
    // No record to beat on a first run: the ranks still cheer.
    expect(cheerAt(5, 0)).toBe('🔨 5 WEEKS · SMALL SHOP');
  });

  it('tells a finished run against the record: a new one, a near miss, a tie, a long way off', () => {
    expect(verdict(15, 12, [8, 12, 5])).toMatchObject({ record: true, line: 'NEW RECORD: 3 weeks past your old best of 12.', place: 1, of: 4 });
    expect(verdict(11, 12, [8, 12, 5])).toMatchObject({ record: false, line: 'So close: 1 week short of your best (12).', place: 2, of: 4 });
    expect(verdict(12, 12, [8, 12, 5]).line).toBe('Tied your best of 12. One more week and the record was yours.');
    expect(verdict(4, 12, [8, 12, 5])).toMatchObject({ line: '8 weeks short of your best (12).', place: 4 });
    const first = verdict(6, 0, []);
    expect(first).toMatchObject({ record: true, line: 'Your first run on record. This is the number to beat.', place: 1, of: 1 });
  });

  it('always leaves a number to beat next time', () => {
    expect(verdict(11, 12, [12]).hook).toBe('Next run: survive 13 weeks to set a new record. 📈 Going concern waits at week 15.');
    expect(verdict(15, 12, [12]).hook).toBe('Next run: survive 16 weeks to set a new record. 🏗️ Regional plant waits at week 20.');
    expect(verdict(300, 12, []).hook).toBe('Next run: survive 301 weeks to set a new record.');
  });
});
