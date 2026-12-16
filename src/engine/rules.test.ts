import { describe, expect, it } from 'vitest';
import { CHECKERS, applyMove, initialBoard, pipCount, type Move } from './board.ts';
import { position } from './position.ts';
import { checkerPaths, legalMoves, legalPlays, maxPlayable } from './rules.ts';
import {
  acceptDouble,
  canDouble,
  canEndTurn,
  declineDouble,
  endTurn,
  gameMultiplier,
  newGame,
  offerDouble,
  playMove,
  rollDice,
  undoTurn,
  type GameState,
} from './game.ts';

/** Positions use point numbers as white sees them (1-24). */
const board = position;

/** Readable form of a move using white's point numbers. */
const show = (m: Move) =>
  `${m.from === 'bar' ? 'bar' : m.from + 1}/${m.to === 'off' ? 'off' : m.to + 1}${m.hit ? '*' : ''}`;

const shown = (moves: Move[]) => moves.map(show).sort();

/** An RNG that rolls the given dice in order. */
const dice = (...faces: number[]) => {
  let i = 0;
  return () => (faces[i++] - 1) / 6 + 0.01;
};

describe('starting position', () => {
  it('has 15 checkers and 167 pips per side', () => {
    const b = initialBoard();
    expect(b.points.filter((n) => n > 0).reduce((a, n) => a + n, 0)).toBe(CHECKERS);
    expect(b.points.filter((n) => n < 0).reduce((a, n) => a - n, 0)).toBe(CHECKERS);
    expect(pipCount(b, 'white')).toBe(167);
    expect(pipCount(b, 'black')).toBe(167);
  });

  it('allows the standard 3-1 opening for both colors', () => {
    const b = initialBoard();
    expect(shown(legalMoves(b, 'white', [3, 1]))).toEqual(
      expect.arrayContaining(['8/5', '6/5']),
    );
    const blackPlays = legalPlays(b, 'black', [3, 1]);
    // Black's mirror of 8/5 6/5 makes white's point 20.
    expect(blackPlays.some((p) => p.board.points[19] === -2)).toBe(true);
  });
});

describe('movement', () => {
  it('cannot land on a point held by two or more opponent checkers', () => {
    const b = board({ 10: 1 }, { 7: 2 });
    expect(shown(legalMoves(b, 'white', [3]))).toEqual([]);
  });

  it('hits a single opponent checker and sends it to the bar', () => {
    const b = board({ 10: 1 }, { 7: 1 });
    const [hit] = legalMoves(b, 'white', [3]);
    expect(show(hit)).toBe('10/7*');
    const after = applyMove(b, 'white', hit);
    expect(after.bar.black).toBe(1);
    expect(after.points[6]).toBe(1);
  });

  it('must enter from the bar before moving anything else', () => {
    const b = board({ 10: 1 }, {}, { bar: { white: 1 } });
    expect(shown(legalMoves(b, 'white', [3, 5]))).toEqual(['bar/20', 'bar/22']);
  });

  it('has no moves when the entry points are blocked', () => {
    const b = board({ 10: 1 }, { 22: 2, 20: 2 }, { bar: { white: 1 } });
    expect(legalMoves(b, 'white', [3, 5])).toEqual([]);
  });

  it('black enters on its own side of the board', () => {
    const b = board({}, { 15: 1 }, { bar: { black: 1 } });
    expect(shown(legalMoves(b, 'black', [2]))).toEqual(['bar/2']);
  });
});

describe('using the dice', () => {
  it('must play both dice when possible', () => {
    // 20/19 would leave the 6 unplayable; 10/9 then 9/3 uses both.
    const b = board({ 20: 1, 10: 1 }, { 14: 2, 13: 2, 4: 2 });
    expect(maxPlayable(b, 'white', [6, 1])).toBe(2);
    expect(shown(legalMoves(b, 'white', [6, 1]))).toEqual(['10/9']);
  });

  it('must play the larger die when only one die can be played', () => {
    const b = board({ 10: 1 }, { 1: 2 });
    expect(shown(legalMoves(b, 'white', [6, 3]))).toEqual(['10/4']);
  });

  it('plays the smaller die when the larger one is blocked', () => {
    const b = board({ 10: 1 }, { 4: 2, 1: 2 });
    expect(shown(legalMoves(b, 'white', [6, 3]))).toEqual(['10/7']);
  });

  it('plays up to four moves on doubles', () => {
    const plays = legalPlays(initialBoard(), 'white', [6, 6, 6, 6]);
    expect(plays.length).toBeGreaterThan(0);
    for (const p of plays) expect(p.moves).toHaveLength(4);
  });
});

describe('bearing off', () => {
  it('is not allowed while a checker is outside the home board', () => {
    const b = board({ 7: 1, 3: 1 }, {});
    expect(shown(legalMoves(b, 'white', [3]))).toEqual(['7/4']);
  });

  it('bears off with an exact roll', () => {
    const b = board({ 5: 1, 3: 1 }, {});
    expect(shown(legalMoves(b, 'white', [3]))).toContain('3/off');
  });

  it('uses a higher die on the furthest checker only', () => {
    const b = board({ 5: 1, 3: 1 }, {});
    expect(shown(legalMoves(b, 'white', [6]))).toEqual(['5/off']);
    expect(shown(legalMoves(b, 'white', [4]))).toEqual(['5/1']);
  });

  it('works for black', () => {
    const b = board({}, { 20: 1, 23: 1 });
    expect(shown(legalMoves(b, 'black', [6]))).toEqual(['20/off']);
  });
});

describe('game flow', () => {
  it('gives the first turn to the higher opening die and re-rolls ties', () => {
    const g = newGame(dice(4, 4, 2, 5));
    expect(g.turn).toBe('black');
    expect(g.roll).toEqual([2, 5]);
    expect(g.dice).toEqual([2, 5]);
    expect(g.phase).toBe('moving');
  });

  it('plays a turn, ends it and passes the dice', () => {
    let g = newGame(dice(3, 1));
    expect(g.turn).toBe('white');
    const [first] = legalMoves(g.board, 'white', g.dice).filter((m) => show(m) === '8/5');
    g = playMove(g, first);
    expect(canEndTurn(g)).toBe(false);
    expect(() => endTurn(g)).toThrow();
    g = playMove(g, legalMoves(g.board, 'white', g.dice).find((m) => show(m) === '6/5')!);
    expect(canEndTurn(g)).toBe(true);
    g = endTurn(g);
    expect(g.turn).toBe('black');
    expect(g.phase).toBe('rolling');
    g = rollDice(g, dice(6, 6));
    expect(g.dice).toEqual([6, 6, 6, 6]);
  });

  it('rejects illegal moves', () => {
    const g = newGame(dice(3, 1));
    expect(() => playMove(g, { from: 23, to: 15, die: 3, hit: false })).toThrow();
  });

  it('undoes every move made this turn', () => {
    let g = newGame(dice(3, 1));
    g = playMove(g, legalMoves(g.board, 'white', g.dice)[0]);
    g = undoTurn(g);
    expect(g.board).toEqual(initialBoard());
    expect(g.dice).toEqual([3, 1]);
    expect(g.played).toEqual([]);
  });

  it('ends the game when the last checker is borne off', () => {
    const s: GameState = {
      ...newGame(dice(6, 1)),
      board: board({ 1: 1 }, { 10: 15 }, { off: { white: 14 } }),
      dice: [6, 1],
    };
    const g = playMove(s, legalMoves(s.board, 'white', s.dice)[0]);
    expect(g.phase).toBe('gameOver');
    expect(g.winner).toBe('white');
    expect(g.points).toBe(2); // black has borne nothing off: gammon
  });
});

describe('scoring', () => {
  it('scores a single game when the loser has borne off', () => {
    expect(gameMultiplier(board({}, { 20: 1 }, { off: { white: 15, black: 14 } }), 'white')).toBe(1);
  });

  it('scores a gammon when the loser has borne nothing off', () => {
    expect(gameMultiplier(board({}, { 20: 15 }, { off: { white: 15 } }), 'white')).toBe(2);
  });

  it('scores a backgammon with a loser checker in the winner home board or on the bar', () => {
    expect(gameMultiplier(board({}, { 20: 14, 3: 1 }, { off: { white: 15 } }), 'white')).toBe(3);
    expect(gameMultiplier(board({}, { 20: 14 }, { off: { white: 15 }, bar: { black: 1 } }), 'white')).toBe(3);
  });
});

describe('doubling cube', () => {
  const rolling = (): GameState => endTurn({ ...newGame(dice(3, 1)), dice: [] });

  it('lets either player double while the cube is centered', () => {
    const g = rolling();
    expect(canDouble(g)).toBe(true);
  });

  it('gives the cube to the player who takes', () => {
    let g = acceptDouble(offerDouble(rolling()));
    expect(g.cube).toEqual({ value: 2, owner: 'white' });
    expect(canDouble(g)).toBe(false); // black doubled, white owns the cube now
    g = rollDice(g, dice(1, 2));
    expect(canDouble(g)).toBe(false); // only before rolling
  });

  it('awards the cube value when a double is dropped', () => {
    const g = declineDouble(offerDouble(rolling()));
    expect(g.phase).toBe('gameOver');
    expect(g.winner).toBe('black');
    expect(g.points).toBe(1);
  });
});

describe('moving one checker with several dice', () => {
  /** Destinations as point numbers, with the moves of each route. */
  const routes = (paths: Map<number | 'off', Move[]>) =>
    Object.fromEntries([...paths].map(([to, path]) => [to === 'off' ? 'off' : to + 1, path.map(show).join(' ')]));

  it('reaches the end of both dice in one go', () => {
    const r = routes(checkerPaths(initialBoard(), 'white', [3, 1], 7));
    expect(Object.keys(r).sort()).toEqual(['4', '5', '7']);
    expect(['8/5 5/4', '8/7 7/4']).toContain(r[4]);
  });

  it('goes around a blocked point', () => {
    const b = board({ 13: 1 }, { 7: 2 });
    expect(routes(checkerPaths(b, 'white', [6, 5], 12))[2]).toBe('13/8 8/2');
  });

  it('prefers not to hit on the way', () => {
    const b = board({ 13: 1 }, { 7: 1 });
    const r = routes(checkerPaths(b, 'white', [6, 5], 12));
    expect(r[2]).toBe('13/8 8/2');
    expect(r[7]).toBe('13/7*');
  });

  it('walks a checker up to four steps on doubles', () => {
    const b = board({ 9: 1, 20: 1 }, {});
    expect(routes(checkerPaths(b, 'white', [2, 2, 2, 2], 8))[1]).toBe('9/7 7/5 5/3 3/1');
  });

  it('only continues from the bar once every checker has entered', () => {
    const b = board({ 10: 1 }, {}, { bar: { white: 2 } });
    expect(routes(checkerPaths(b, 'white', [3, 1], 'bar'))).toEqual({ 22: 'bar/22', 24: 'bar/24' });
  });

  it('bears off with the smaller die when either one would do', () => {
    const b = board({ 2: 1, 1: 1 }, {});
    expect(routes(checkerPaths(b, 'white', [5, 6], 1)).off).toBe('2/off');
    expect(checkerPaths(b, 'white', [5, 6], 1).get('off')![0].die).toBe(5);
  });
});
