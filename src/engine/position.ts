// Helpers for writing positions and plays by hand, using point numbers as
// white sees them (1-24) for both colors.

import { applyMove, type Board, type Dest, type Move, type Player, type Source } from './board.ts';
import { checkerPaths, diceToPlay } from './rules.ts';

export function position(
  white: Record<number, number>,
  black: Record<number, number>,
  extra: { bar?: Partial<Record<Player, number>>; off?: Partial<Record<Player, number>> } = {},
): Board {
  const points = new Array<number>(24).fill(0);
  for (const [p, n] of Object.entries(white)) points[Number(p) - 1] = n;
  for (const [p, n] of Object.entries(black)) points[Number(p) - 1] = -n;
  return {
    points,
    bar: { white: 0, black: 0, ...extra.bar },
    off: { white: 0, black: 0, ...extra.off },
  };
}

const TOKEN = /^(bar|\d+)\/(off|\d+)\*?(?:\((\d)\))?$/;

/**
 * Plays standard notation such as "8/5 6/5", "bar/22*", "6/off" or
 * "8/5(2)" from `board` with the given roll. Throws if any part is illegal.
 */
export function playNotation(
  board: Board,
  player: Player,
  roll: [number, number],
  notation: string,
): { board: Board; moves: Move[]; dice: number[] } {
  let b = board;
  let dice = diceToPlay(roll);
  const moves: Move[] = [];
  for (const token of notation.trim().split(/\s+/)) {
    const m = TOKEN.exec(token);
    if (!m) throw new Error(`Bad notation "${token}"`);
    const from: Source = m[1] === 'bar' ? 'bar' : Number(m[1]) - 1;
    const to: Dest = m[2] === 'off' ? 'off' : Number(m[2]) - 1;
    for (let k = 0; k < Number(m[3] ?? 1); k++) {
      const path = checkerPaths(b, player, dice, from).get(to);
      if (!path) throw new Error(`Illegal "${token}" in "${notation}"`);
      for (const step of path) {
        b = applyMove(b, player, step);
        dice = [...dice.slice(0, dice.indexOf(step.die)), ...dice.slice(dice.indexOf(step.die) + 1)];
        moves.push(step);
      }
    }
  }
  return { board: b, moves, dice };
}
