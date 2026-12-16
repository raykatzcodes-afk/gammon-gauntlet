// Plays a whole run with no one at the keyboard: the AI moves for you too.
// The headless "tools" use it to generate production data, and the tests use
// it to check that every run ends and the numbers add up.

import { pipCount } from '../engine/board.ts';
import { canDouble, offerDouble } from '../engine/game.ts';
import type { Personality } from '../engine/ai.ts';
import { RELICS } from './content.ts';
import { autoMove, finishTurn, respondToDouble, roll, YOU, THEM, type Match } from './match.ts';
import { buy, canBuy, chooseReward, leaveShop, newRun, settleMatch, type Run } from './run.ts';
import type { Rng } from './rng.ts';
import type { RunEvent } from '../telemetry/events.ts';

export interface Pilot {
  personality: Personality;
  jitter: number;
}

/** Hard stop so a bug can never spin forever. */
const MAX_TURNS = 2000;

/** One turn for whoever is on turn, including the pilot's doubling decision. */
export function stepMatch(m: Match, rng: Rng, pilot: Pilot): Match {
  const g = m.game;
  if (g.phase === 'rolling') {
    const lead = pipCount(g.board, THEM) - pipCount(g.board, YOU);
    if (g.turn === YOU && canDouble(g) && lead > Math.max(12, pipCount(g.board, YOU) * 0.12)) {
      return respondToDouble({ ...m, game: offerDouble(g) });
    }
    return roll(m, rng);
  }
  if (g.phase === 'moving') {
    const moved = g.turn === YOU ? autoMove(m, rng, pilot.personality, pilot.jitter) : autoMove(m, rng);
    return moved.game.phase === 'gameOver' ? moved : finishTurn(moved);
  }
  throw new Error(`Unexpected phase ${g.phase}`);
}

export function playMatch(m: Match, rng: Rng, pilot: Pilot): Match {
  let cur = m;
  for (let i = 0; cur.game.phase !== 'gameOver'; i++) {
    if (i > MAX_TURNS) throw new Error('Match did not finish');
    cur = stepMatch(cur, rng, pilot);
  }
  return cur;
}

/**
 * Plays a run to the end. `onEvent` is called as each event happens, with a
 * simulated clock so durations look like a person playing.
 */
export function simulateRun(
  id: string,
  seed: number,
  rng: Rng,
  pilot: Pilot,
  onEvent: (e: RunEvent) => void = () => {},
  toolId?: string,
  startAt = Date.now(),
): Run {
  let clock = startAt;
  let step = newRun(id, seed, rng, 'tool', toolId, clock);
  step.events.forEach(onEvent);
  let run = step.run;

  for (let guard = 0; run.phase !== 'cleared' && run.phase !== 'dead'; guard++) {
    if (guard > 200) throw new Error('Run did not finish');
    if (run.phase === 'match' && run.match) {
      const done = playMatch(run.match, rng, pilot);
      clock += done.stats.turns * 9000; // ~9 s a turn
      step = settleMatch({ ...run, match: done }, rng, clock);
    } else if (run.phase === 'reward') {
      // Prefer relics that keep you alive.
      const order = ['secondWind', 'thickSkin', 'leech', 'doubleVision', 'loadedDie'];
      const choice = [...run.offer].sort((a, b) => rank(order, a) - rank(order, b))[0] ?? null;
      step = chooseReward(run, choice, rng, clock);
    } else {
      let r = run;
      const events: RunEvent[] = [];
      for (const item of ['heal', 'relic', 'heal', 'maxHp'] as const) {
        if (canBuy(r, item)) {
          const s = buy(r, item, clock);
          r = s.run;
          events.push(...s.events);
        }
      }
      step = { run: leaveShop(r, rng, clock), events };
    }
    step.events.forEach(onEvent);
    run = step.run;
  }
  return run;
}

function rank(order: string[], relic: string): number {
  const i = order.indexOf(relic);
  return i === -1 ? order.length + (relic in RELICS ? 0 : 1) : i;
}
