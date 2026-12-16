// One match against a floor's opponent, on top of the plain backgammon engine.
// The player is always white; the opponent is black. Relics and boss powers
// change the starting board and the dice, never the move rules.

import { choosePlay, PERSONALITIES, shouldTake } from '../engine/ai.ts';
import { CHECKERS, initialBoard, pipCount, type Board, type Move, type Player } from '../engine/board.ts';
import { diceToPlay } from '../engine/rules.ts';
import {
  acceptDouble,
  declineDouble,
  endTurn,
  newGame,
  playMove,
  rollDie,
  type GameState,
} from '../engine/game.ts';
import type { Floor, RelicId } from './content.ts';
import type { Rng } from './rng.ts';
import type { LossCode, WinKind } from '../telemetry/events.ts';

export const YOU: Player = 'white';
export const THEM: Player = 'black';

export interface MatchStats {
  turns: number;
  hitsFor: number;
  hitsAgainst: number;
  /** Chips earned during the match (Snake Charmer, Pip Siphon). */
  bonusChips: number;
}

export interface Match {
  floor: Floor;
  relics: RelicId[];
  game: GameState;
  stats: MatchStats;
  rerollsLeft: number;
  startedAt: number;
}

export function startingBoard(floor: Floor, relics: RelicId[]): Board {
  const b = initialBoard();
  if (relics.includes('runningStart')) {
    // White's back checkers: 24-point (index 23) up to the 21-point (index 20).
    b.points[23] -= 2;
    b.points[20] += 2;
  }
  if (relics.includes('ambush')) {
    // One of black's back checkers (index 0) starts on the bar.
    b.points[0] += 1;
    b.bar.black += 1;
  }
  if (floor.boss?.power === 'barPointStart') {
    // Two from black's midpoint (index 11) make its bar point (index 17).
    b.points[11] += 2;
    b.points[17] -= 2;
  }
  return b;
}

export function startMatch(floor: Floor, relics: RelicId[], rng: Rng, now = Date.now()): Match {
  const opening = newGame(rng);
  const board = startingBoard(floor, relics);
  return {
    floor,
    relics,
    game: { ...opening, board, turnStart: board },
    stats: { turns: 0, hitsFor: 0, hitsAgainst: 0, bonusChips: 0 },
    rerollsLeft: relics.includes('loadedDie') ? 1 : 0,
    startedAt: now,
  };
}

function hasFiveMoveDoubles(m: Match, who: Player): boolean {
  return who === YOU ? m.relics.includes('doubleVision') : m.floor.boss?.power === 'fiveMoveDoubles';
}

function diceFor(m: Match, who: Player, roll: [number, number]): number[] {
  const dice = diceToPlay(roll);
  return roll[0] === roll[1] && hasFiveMoveDoubles(m, who) ? [...dice, roll[0]] : dice;
}

function rollPair(rng: Rng): [number, number] {
  return [rollDie(rng), rollDie(rng)];
}

/** Rolls for whoever is on turn, applying relics and boss powers. */
export function roll(m: Match, rng: Rng): Match {
  const g = m.game;
  if (g.phase !== 'rolling') throw new Error(`Cannot roll during ${g.phase}`);
  let r = rollPair(rng);
  if (g.turn === THEM && m.floor.boss?.power === 'bestOfTwoRolls') {
    const other = rollPair(rng);
    const value = (x: [number, number]) => (x[0] === x[1] ? 4 * x[0] : x[0] + x[1]);
    if (value(other) > value(r)) r = other;
  }
  let bonus = 0;
  if (g.turn === YOU && r[0] === 1 && r[1] === 1 && m.relics.includes('snakeCharmer')) bonus = 6;
  return {
    ...m,
    game: { ...g, phase: 'moving', roll: r, dice: diceFor(m, g.turn, r), turnStart: g.board, played: [], opening: null },
    stats: { ...m.stats, bonusChips: m.stats.bonusChips + bonus },
  };
}

export function canReroll(m: Match): boolean {
  const g = m.game;
  return m.rerollsLeft > 0 && g.turn === YOU && g.phase === 'moving' && g.played.length === 0 && g.opening === null;
}

/** Loaded Die: throw this turn's dice again. */
export function reroll(m: Match, rng: Rng): Match {
  if (!canReroll(m)) throw new Error('Cannot reroll now');
  const back = { ...m, rerollsLeft: m.rerollsLeft - 1, game: { ...m.game, phase: 'rolling' as const } };
  return roll(back, rng);
}

/** Counts this turn's hits, then passes the dice. */
export function finishTurn(m: Match): Match {
  const g = m.game;
  const hits = g.played.filter((mv) => mv.hit).length;
  const mine = g.turn === YOU;
  const siphon = mine && m.relics.includes('pipSiphon') ? 2 * hits : 0;
  return {
    ...m,
    game: endTurn(g),
    stats: {
      ...m.stats,
      turns: m.stats.turns + 1,
      hitsFor: m.stats.hitsFor + (mine ? hits : 0),
      hitsAgainst: m.stats.hitsAgainst + (mine ? 0 : hits),
      bonusChips: m.stats.bonusChips + siphon,
    },
  };
}

/** Plays the opponent's whole turn (or both sides', for the headless tools). */
export function autoMove(m: Match, rng: Rng, personality = m.floor.personality, jitter = m.floor.jitter): Match {
  const g = m.game;
  const moves = choosePlay(g.board, g.turn, g.dice, PERSONALITIES[personality], rng, jitter);
  const game = moves.reduce(playMove, g);
  return { ...m, game };
}

/** You doubled: the opponent takes or drops. */
export function respondToDouble(m: Match): Match {
  const g = m.game;
  const take = shouldTake(g.board, THEM);
  return { ...m, game: take ? acceptDouble(g) : declineDouble(g) };
}

export interface MatchResult {
  won: boolean;
  points: number;
  winKind: WinKind | null;
  lossCode: LossCode | null;
  pipsLeft: number;
}

export function result(m: Match): MatchResult {
  const g = m.game;
  if (g.phase !== 'gameOver' || !g.winner) throw new Error('Match is not over');
  const won = g.winner === YOU;
  const dropped = g.board.off[g.winner] < CHECKERS;
  const mult = dropped ? 0 : g.points / g.cube.value;
  const kinds: WinKind[] = ['DROP', 'SINGLE', 'GAMMON', 'BACKGAMMON'];
  const losses: LossCode[] = ['DROPPED', 'LOST', 'GAMMONED', 'BACKGAMMONED'];
  return {
    won,
    points: g.points,
    winKind: won ? kinds[mult] : null,
    lossCode: won ? null : losses[mult],
    pipsLeft: pipCount(g.board, YOU),
  };
}

/** The opponent's moves for this turn, chosen up front so the UI can show them one at a time. */
export function planMoves(m: Match, rng: Rng): Move[] {
  const g = m.game;
  return choosePlay(g.board, g.turn, g.dice, PERSONALITIES[m.floor.personality], rng, m.floor.jitter);
}

export function applyOne(m: Match, move: Move): Match {
  return { ...m, game: playMove(m.game, move) };
}
