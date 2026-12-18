// The works-outing roulette table: a single-zero wheel the plant manager can
// play with the bank while the plant is shut for a company holiday. It is
// outside the seeded factory sim: it only moves money in the bank.

export type Bet =
  | { kind: 'red' | 'black' | 'odd' | 'even' | 'low' | 'high' }
  | { kind: 'dozen'; dozen: 1 | 2 | 3 }
  | { kind: 'number'; n: number };

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export const colourOf = (n: number): 'green' | 'red' | 'black' => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');

/** Where the ball lands: 0 to 36, each as likely as any other. */
export const spinWheel = (rng: () => number): number => Math.min(36, Math.floor(rng() * 37));

/** Spins allowed per holiday. */
export const SPINS_PER_HOLIDAY = 10;

/** What a bet wins per dollar staked when it comes in (the stake comes back too). */
export function odds(bet: Bet): number {
  return bet.kind === 'number' ? 35 : bet.kind === 'dozen' ? 2 : 1;
}

export function wins(bet: Bet, n: number): boolean {
  if (n === 0) return bet.kind === 'number' && bet.n === 0;
  switch (bet.kind) {
    case 'red': return RED.has(n);
    case 'black': return !RED.has(n);
    case 'odd': return n % 2 === 1;
    case 'even': return n % 2 === 0;
    case 'low': return n <= 18;
    case 'high': return n >= 19;
    case 'dozen': return Math.ceil(n / 12) === bet.dozen;
    case 'number': return bet.n === n;
  }
}

/** Change in the bank from a stake on a bet when the ball lands on n. */
export const settle = (bet: Bet, stake: number, n: number): number => (wins(bet, n) ? stake * odds(bet) : -stake);

export function betName(bet: Bet): string {
  switch (bet.kind) {
    case 'dozen': return ['1-12', '13-24', '25-36'][bet.dozen - 1];
    case 'number': return `number ${bet.n}`;
    case 'low': return '1-18';
    case 'high': return '19-36';
    default: return bet.kind;
  }
}
