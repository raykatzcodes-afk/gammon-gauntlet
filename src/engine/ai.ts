// A heuristic opponent. It scores every distinct position it can reach this
// turn and plays the best one. Personalities are just different weights, so a
// "blitzer" values hitting and a "primer" values walls of made points.

import { countAt, opponent, pipCount, pipsToOff, type Board, type Move, type Player } from './board.ts';
import { legalPlays } from './rules.ts';

export interface Weights {
  /** Per pip of race lead. */
  race: number;
  /** Per expected pip lost to a shot at one of our blots. */
  blot: number;
  /** Per made point (2+ checkers), doubled inside our home board. */
  point: number;
  /** Per point in our longest run of made points, squared-ish. */
  prime: number;
  /** Per opponent checker on the bar. */
  bar: number;
  /** Per checker borne off. */
  off: number;
}

export const PERSONALITIES = {
  balanced: { race: 1, blot: 0.12, point: 4, prime: 3, bar: 10, off: 3 },
  blitzer: { race: 0.6, blot: 0.05, point: 5, prime: 2, bar: 22, off: 3 },
  primer: { race: 0.8, blot: 0.15, point: 5, prime: 7, bar: 8, off: 3 },
  runner: { race: 1.8, blot: 0.08, point: 2, prime: 1, bar: 6, off: 4 },
  /** Plays almost at random: the first floor should be gentle. */
  rookie: { race: 0.3, blot: 0, point: 1, prime: 0, bar: 2, off: 1 },
} satisfies Record<string, Weights>;

export type Personality = keyof typeof PERSONALITIES;

/** Pip distance from the opponent's checkers (and bar) to our checker on `idx`; nearest first. */
function shotDistances(b: Board, me: Player, idx: number): number[] {
  const them = opponent(me);
  const out: number[] = [];
  // White moves toward index 0, so a white checker above `idx` can hit it.
  const dist = (j: number) => (them === 'white' ? j - idx : idx - j);
  for (let j = 0; j < 24; j++) {
    if (countAt(b, j, them) === 0) continue;
    const d = dist(j);
    if (d > 0) out.push(d);
  }
  if (b.bar[them] > 0) out.push(them === 'white' ? 24 - idx : idx + 1);
  return out.sort((a, c) => a - c);
}

/** Rough chance a blot gets hit: direct shots are likely, indirect ones less so. */
function shotChance(distances: number[]): number {
  if (distances.length === 0) return 0;
  const d = distances[0];
  if (d <= 6) return 0.42;
  if (d <= 12) return 0.12;
  return d <= 24 ? 0.03 : 0;
}

export function evaluate(b: Board, me: Player, w: Weights): number {
  const them = opponent(me);
  let score = (pipCount(b, them) - pipCount(b, me)) * w.race;

  let run = 0;
  let longest = 0;
  // Walk from our 24-point toward home so "run" follows our direction of travel.
  for (let step = 24; step >= 1; step--) {
    const idx = me === 'white' ? step - 1 : 24 - step;
    const n = countAt(b, idx, me);
    if (n >= 2) {
      score += w.point * (pipsToOff(me, idx) <= 6 ? 2 : 1);
      run++;
      longest = Math.max(longest, run);
    } else {
      run = 0;
      if (n === 1) {
        // Getting hit costs the pips this checker has already travelled.
        const lost = 25 - pipsToOff(me, idx);
        score -= w.blot * lost * shotChance(shotDistances(b, me, idx)) * 10;
      }
    }
  }
  score += w.prime * longest * longest;
  score += w.bar * b.bar[them];
  score -= w.bar * 0.6 * b.bar[me];
  score += w.off * b.off[me];
  return score;
}

/**
 * The moves `player` should make with these dice. `jitter` (0..1) blends in
 * randomness so weak opponents blunder; pass an rng to keep runs reproducible.
 */
export function choosePlay(
  b: Board,
  player: Player,
  dice: number[],
  w: Weights,
  rng: () => number = Math.random,
  jitter = 0,
): Move[] {
  const plays = legalPlays(b, player, dice);
  if (plays.length === 0) return [];
  let best = plays[0];
  let bestScore = -Infinity;
  for (const p of plays) {
    const s = evaluate(p.board, player, w) + (jitter > 0 ? (rng() - 0.5) * 60 * jitter : 0);
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }
  return best.moves;
}

/**
 * Whether `player` should accept a double. Takes unless clearly losing the
 * race or badly stuck on the bar: a simple stand-in for a real equity estimate.
 */
export function shouldTake(b: Board, player: Player): boolean {
  const mine = pipCount(b, player);
  const theirs = pipCount(b, opponent(player));
  const deficit = mine - theirs;
  if (b.bar[player] >= 2) return false;
  return deficit <= Math.max(8, theirs * 0.14);
}
