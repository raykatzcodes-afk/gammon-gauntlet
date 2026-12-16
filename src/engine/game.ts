// Game flow: whose turn it is, dice, the doubling cube, undo and scoring.
// Every function returns a new state and leaves its input untouched.

import {
  CHECKERS,
  applyMove,
  countAt,
  initialBoard,
  isHomeIndex,
  opponent,
  type Board,
  type Move,
  type Player,
} from './board.ts';
import { diceToPlay, legalMoves } from './rules.ts';

export type Rng = () => number;

export type Phase = 'rolling' | 'moving' | 'doubleOffered' | 'gameOver';

export interface GameState {
  board: Board;
  turn: Player;
  phase: Phase;
  roll: [number, number] | null;
  /** Dice still to be played this turn. */
  dice: number[];
  /** Board at the start of this turn, for undo. */
  turnStart: Board;
  played: Move[];
  cube: { value: number; owner: Player | null };
  /** Each player's die from the opening roll, while the first turn is in progress. */
  opening: Record<Player, number> | null;
  winner: Player | null;
  /** Points won, including the cube, once the game is over. */
  points: number;
}

export const MAX_CUBE = 64;

export const rollDie = (rng: Rng = Math.random) => 1 + Math.floor(rng() * 6);

/** Starts a game with the opening roll: each side rolls one die and the higher one moves first with both. */
export function newGame(rng: Rng = Math.random): GameState {
  let white = rollDie(rng);
  let black = rollDie(rng);
  while (white === black) {
    white = rollDie(rng);
    black = rollDie(rng);
  }
  const turn: Player = white > black ? 'white' : 'black';
  const roll: [number, number] = [white, black];
  const board = initialBoard();
  return {
    board,
    turn,
    phase: 'moving',
    roll,
    dice: diceToPlay(roll),
    turnStart: board,
    played: [],
    cube: { value: 1, owner: null },
    opening: { white, black },
    winner: null,
    points: 0,
  };
}

/** A set position with a given roll, ready for `player` to move. Used by lessons. */
export function practiceGame(board: Board, player: Player, roll: [number, number]): GameState {
  return {
    board,
    turn: player,
    phase: 'moving',
    roll,
    dice: diceToPlay(roll),
    turnStart: board,
    played: [],
    cube: { value: 1, owner: null },
    opening: null,
    winner: null,
    points: 0,
  };
}

export function rollDice(s: GameState, rng: Rng = Math.random): GameState {
  if (s.phase !== 'rolling') throw new Error(`Cannot roll during ${s.phase}`);
  const roll: [number, number] = [rollDie(rng), rollDie(rng)];
  return { ...s, phase: 'moving', roll, dice: diceToPlay(roll), turnStart: s.board, played: [], opening: null };
}

export function currentMoves(s: GameState): Move[] {
  return s.phase === 'moving' ? legalMoves(s.board, s.turn, s.dice) : [];
}

const sameMove = (a: Move, b: Move) => a.from === b.from && a.to === b.to && a.die === b.die;

export function playMove(s: GameState, move: Move): GameState {
  const legal = currentMoves(s).find((m) => sameMove(m, move));
  if (!legal) throw new Error('Illegal move');

  const board = applyMove(s.board, s.turn, legal);
  const i = s.dice.indexOf(legal.die);
  const dice = [...s.dice.slice(0, i), ...s.dice.slice(i + 1)];
  const next: GameState = { ...s, board, dice, played: [...s.played, legal] };

  if (board.off[s.turn] === CHECKERS) {
    return { ...next, phase: 'gameOver', winner: s.turn, points: s.cube.value * gameMultiplier(board, s.turn) };
  }
  return next;
}

/** The turn can end once there is nothing left that may legally be played. */
export function canEndTurn(s: GameState): boolean {
  return s.phase === 'moving' && currentMoves(s).length === 0;
}

export function endTurn(s: GameState): GameState {
  if (!canEndTurn(s)) throw new Error('Turn is not finished');
  return {
    ...s,
    turn: opponent(s.turn),
    phase: 'rolling',
    roll: null,
    dice: [],
    turnStart: s.board,
    played: [],
    opening: null,
  };
}

/** Takes back every move made so far this turn. */
export function undoTurn(s: GameState): GameState {
  if (s.phase !== 'moving' || !s.roll) return s;
  return { ...s, board: s.turnStart, dice: diceToPlay(s.roll), played: [] };
}

export function canDouble(s: GameState): boolean {
  return (
    s.phase === 'rolling' &&
    (s.cube.owner === null || s.cube.owner === s.turn) &&
    s.cube.value < MAX_CUBE
  );
}

export function offerDouble(s: GameState): GameState {
  if (!canDouble(s)) throw new Error('Cannot double now');
  return { ...s, phase: 'doubleOffered' };
}

/** The opponent takes: the cube doubles and they own it. */
export function acceptDouble(s: GameState): GameState {
  if (s.phase !== 'doubleOffered') throw new Error('No double to accept');
  return { ...s, phase: 'rolling', cube: { value: s.cube.value * 2, owner: opponent(s.turn) } };
}

/** The opponent drops: the doubler wins the current cube value. */
export function declineDouble(s: GameState): GameState {
  if (s.phase !== 'doubleOffered') throw new Error('No double to decline');
  return { ...s, phase: 'gameOver', winner: s.turn, points: s.cube.value };
}

/** 1 for a normal win, 2 for a gammon, 3 for a backgammon. */
export function gameMultiplier(b: Board, winner: Player): number {
  const loser = opponent(winner);
  if (b.off[loser] > 0) return 1;
  if (b.bar[loser] > 0) return 3;
  for (let i = 0; i < 24; i++) {
    // A checker still in the winner's home board means a backgammon.
    if (isHomeIndex(winner, i) && countAt(b, i, loser) > 0) return 3;
  }
  return 2;
}
