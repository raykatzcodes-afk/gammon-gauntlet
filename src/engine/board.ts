// Board model and single-checker move rules. No UI code here.
//
// points[i] holds point i+1 as seen by white. Positive counts are white
// checkers, negative counts are black. White moves from point 24 down to 1
// and bears off below point 1; black moves the other way.

export type Player = 'white' | 'black';

export interface Board {
  points: number[];
  bar: Record<Player, number>;
  off: Record<Player, number>;
}

export type Source = number | 'bar';
export type Dest = number | 'off';

export interface Move {
  from: Source;
  to: Dest;
  die: number;
  hit: boolean;
}

export const CHECKERS = 15;

export const opponent = (p: Player): Player => (p === 'white' ? 'black' : 'white');

const sign = (p: Player) => (p === 'white' ? 1 : -1);
const direction = (p: Player) => (p === 'white' ? -1 : 1);

export function initialBoard(): Board {
  const points = new Array<number>(24).fill(0);
  points[23] = 2;
  points[12] = 5;
  points[7] = 3;
  points[5] = 5;
  points[0] = -2;
  points[11] = -5;
  points[16] = -3;
  points[18] = -5;
  return { points, bar: { white: 0, black: 0 }, off: { white: 0, black: 0 } };
}

export function cloneBoard(b: Board): Board {
  return { points: [...b.points], bar: { ...b.bar }, off: { ...b.off } };
}

export function boardKey(b: Board): string {
  return `${b.points.join(',')}|${b.bar.white},${b.bar.black}|${b.off.white},${b.off.black}`;
}

/** Number of `player`'s checkers on point index `idx`. */
export function countAt(b: Board, idx: number, player: Player): number {
  const v = b.points[idx] * sign(player);
  return v > 0 ? v : 0;
}

/** Point index a checker enters on from the bar with `die`. */
export function entryIndex(player: Player, die: number): number {
  return player === 'white' ? 24 - die : die - 1;
}

/** Pips a checker on `idx` needs to bear off exactly. */
export function pipsToOff(player: Player, idx: number): number {
  return player === 'white' ? idx + 1 : 24 - idx;
}

export function isHomeIndex(player: Player, idx: number): boolean {
  return pipsToOff(player, idx) <= 6;
}

export function allHome(b: Board, player: Player): boolean {
  if (b.bar[player] > 0) return false;
  for (let i = 0; i < 24; i++) {
    if (countAt(b, i, player) > 0 && !isHomeIndex(player, i)) return false;
  }
  return true;
}

export function pipCount(b: Board, player: Player): number {
  let total = b.bar[player] * 25;
  for (let i = 0; i < 24; i++) total += countAt(b, i, player) * pipsToOff(player, i);
  return total;
}

function isOpen(b: Board, idx: number, player: Player): boolean {
  return countAt(b, idx, opponent(player)) <= 1;
}

function isBlot(b: Board, idx: number, player: Player): boolean {
  return countAt(b, idx, opponent(player)) === 1;
}

/** Every single-checker move `player` can make with one die, ignoring the other dice. */
export function movesForDie(b: Board, player: Player, die: number): Move[] {
  if (b.bar[player] > 0) {
    const to = entryIndex(player, die);
    return isOpen(b, to, player) ? [{ from: 'bar', to, die, hit: isBlot(b, to, player) }] : [];
  }

  const moves: Move[] = [];
  const canBearOff = allHome(b, player);
  // Furthest checker from home, used for the "higher die bears off the back checker" rule.
  let furthest = 0;
  if (canBearOff) {
    for (let i = 0; i < 24; i++) {
      if (countAt(b, i, player) > 0) furthest = Math.max(furthest, pipsToOff(player, i));
    }
  }

  for (let i = 0; i < 24; i++) {
    if (countAt(b, i, player) === 0) continue;
    const to = i + direction(player) * die;
    if (to >= 0 && to < 24) {
      if (isOpen(b, to, player)) moves.push({ from: i, to, die, hit: isBlot(b, to, player) });
    } else if (canBearOff) {
      const dist = pipsToOff(player, i);
      if (die === dist || (die > dist && dist === furthest)) {
        moves.push({ from: i, to: 'off', die, hit: false });
      }
    }
  }
  return moves;
}

export function applyMove(b: Board, player: Player, m: Move): Board {
  const next = cloneBoard(b);
  const s = sign(player);
  if (m.from === 'bar') next.bar[player]--;
  else next.points[m.from] -= s;

  if (m.to === 'off') {
    next.off[player]++;
  } else {
    if (m.hit) {
      next.points[m.to] = 0;
      next.bar[opponent(player)]++;
    }
    next.points[m.to] += s;
  }
  return next;
}
