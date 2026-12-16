// Turn-level rules: a player must use as many dice as possible, and if only
// one die of a non-double roll can be used, it must be the larger one.

import { applyMove, boardKey, movesForDie, type Board, type Dest, type Move, type Player, type Source } from './board.ts';

/** The dice a roll gives you to play: doubles count four times. */
export function diceToPlay(roll: [number, number]): number[] {
  return roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [...roll];
}

function without(dice: number[], die: number): number[] {
  const i = dice.indexOf(die);
  return [...dice.slice(0, i), ...dice.slice(i + 1)];
}

const unique = (dice: number[]) => [...new Set(dice)];

/** Most dice that can still be played from this position. */
export function maxPlayable(
  b: Board,
  player: Player,
  dice: number[],
  memo = new Map<string, number>(),
): number {
  if (dice.length === 0) return 0;
  const key = `${boardKey(b)}#${[...dice].sort().join('')}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  let best = 0;
  for (const die of unique(dice)) {
    for (const m of movesForDie(b, player, die)) {
      best = Math.max(best, 1 + maxPlayable(applyMove(b, player, m), player, without(dice, die), memo));
      if (best === dice.length) break;
    }
    if (best === dice.length) break;
  }
  memo.set(key, best);
  return best;
}

/**
 * Single-checker moves that are legal right now, given the dice still to play.
 * A move is legal only if the rest of the turn can still use the required
 * number of dice afterwards.
 */
export function legalMoves(b: Board, player: Player, dice: number[]): Move[] {
  const memo = new Map<string, number>();
  const need = maxPlayable(b, player, dice, memo);
  if (need === 0) return [];

  let moves: Move[] = [];
  for (const die of unique(dice)) {
    for (const m of movesForDie(b, player, die)) {
      if (1 + maxPlayable(applyMove(b, player, m), player, without(dice, die), memo) === need) {
        moves.push(m);
      }
    }
  }

  const isSplitRoll = dice.length === 2 && dice[0] !== dice[1];
  if (isSplitRoll && need === 1) {
    const high = Math.max(...dice);
    if (moves.some((m) => m.die === high)) moves = moves.filter((m) => m.die === high);
  }
  return moves;
}

export interface Play {
  moves: Move[];
  board: Board;
}

/** Every distinct end position reachable this turn, with one move sequence for each. */
export function legalPlays(b: Board, player: Player, dice: number[]): Play[] {
  const plays = new Map<string, Play>();
  const seen = new Set<string>();

  const walk = (board: Board, remaining: number[], moves: Move[]) => {
    const options = legalMoves(board, player, remaining);
    if (options.length === 0) {
      const key = boardKey(board);
      if (!plays.has(key)) plays.set(key, { moves, board });
      return;
    }
    for (const m of options) {
      const next = applyMove(board, player, m);
      const rest = without(remaining, m.die);
      const stateKey = `${boardKey(next)}#${[...rest].sort().join('')}`;
      if (seen.has(stateKey)) continue;
      seen.add(stateKey);
      walk(next, rest, [...moves, m]);
    }
  };

  walk(b, dice, []);
  return [...plays.values()];
}

/**
 * Every spot one checker can reach this turn by moving it one or more times
 * in a row, with the moves that get it there. Each step must be legal at the
 * time it is played. When several routes lead to the same spot, the one with
 * fewer moves wins, then the one that doesn't hit on the way, then the one
 * that spends smaller dice.
 */
export function checkerPaths(b: Board, player: Player, dice: number[], from: Source): Map<Dest, Move[]> {
  const best = new Map<Dest, Move[]>();
  const hitsOnTheWay = (path: Move[]) => path.slice(0, -1).filter((m) => m.hit).length;
  const pips = (path: Move[]) => path.reduce((sum, m) => sum + m.die, 0);
  const better = (a: Move[], c: Move[]) =>
    a.length !== c.length
      ? a.length < c.length
      : hitsOnTheWay(a) !== hitsOnTheWay(c)
        ? hitsOnTheWay(a) < hitsOnTheWay(c)
        : pips(a) < pips(c);

  const walk = (board: Board, remaining: number[], at: Source, path: Move[]) => {
    for (const m of legalMoves(board, player, remaining)) {
      if (m.from !== at) continue;
      const route = [...path, m];
      const current = best.get(m.to);
      if (!current || better(route, current)) best.set(m.to, route);
      if (m.to !== 'off') walk(applyMove(board, player, m), without(remaining, m.die), m.to, route);
    }
  };

  walk(b, dice, from, []);
  return best;
}
