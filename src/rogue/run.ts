// A whole run: nine floors, HP, chips, relics and the shop. Every function
// returns the next state plus the events to report, and never touches its input.

import {
  FLOORS,
  RELIC_IDS,
  RELICS,
  SHOP,
  SHOP_AFTER,
  START_HP,
  type RelicId,
} from './content.ts';
import { result, startMatch, type Match } from './match.ts';
import { pick, type Rng } from './rng.ts';
import type { MatchEnded, RunEvent } from '../telemetry/events.ts';

export type RunPhase = 'match' | 'reward' | 'shop' | 'cleared' | 'dead';

export interface FloorLog {
  floor: number;
  opponent: string;
  won: boolean;
  points: number;
  how: string;
}

export interface Run {
  id: string;
  seed: number;
  phase: RunPhase;
  floor: number;
  hp: number;
  maxHp: number;
  chips: number;
  relics: RelicId[];
  secondWindUsed: boolean;
  /** Relics on offer after a win, or the one for sale in the shop. */
  offer: RelicId[];
  shopRelicSold: boolean;
  match: Match | null;
  log: FloorLog[];
}

export interface Step {
  run: Run;
  events: RunEvent[];
}

export function newRun(id: string, seed: number, rng: Rng, source: 'web' | 'tool' = 'web', toolId?: string, now = Date.now()): Step {
  const run: Run = {
    id,
    seed,
    phase: 'match',
    floor: 1,
    hp: START_HP,
    maxHp: START_HP,
    chips: 0,
    relics: [],
    secondWindUsed: false,
    offer: [],
    shopRelicSold: false,
    match: startMatch(FLOORS[0], [], rng, now),
    log: [],
  };
  return { run, events: [{ type: 'RUN_STARTED', runId: id, seed, source, toolId, at: now }] };
}

const unowned = (run: Run) => RELIC_IDS.filter((r) => !run.relics.includes(r));

/** Chips for a win: a base fee, more per point, Gammon Hunter on top. */
export function winChips(points: number, multiplier: number, relics: RelicId[]): number {
  let chips = 8 + 6 * points;
  if (multiplier >= 2 && relics.includes('gammonHunter')) chips = Math.round(chips * 1.5);
  return chips;
}

export function lossDamage(points: number, relics: RelicId[]): number {
  return Math.max(1, 2 * points - (relics.includes('thickSkin') ? 1 : 0));
}

/** Settles the finished match: chips or damage, then the next screen. */
export function settleMatch(run: Run, rng: Rng, now = Date.now()): Step {
  const m = run.match;
  if (!m || run.phase !== 'match') throw new Error('No match to settle');
  const r = result(m);
  const g = m.game;
  let { hp, chips, secondWindUsed } = run;
  chips += m.stats.bonusChips;

  if (r.won) {
    const mult = r.winKind === 'GAMMON' ? 2 : r.winKind === 'BACKGAMMON' ? 3 : 1;
    chips += winChips(r.points, mult, run.relics);
    if (run.relics.includes('leech')) hp = Math.min(run.maxHp, hp + 1);
  } else {
    hp -= lossDamage(r.points, run.relics);
    if (hp <= 0 && run.relics.includes('secondWind') && !secondWindUsed) {
      hp = 1;
      secondWindUsed = true;
    }
  }

  const ended: MatchEnded = {
    type: 'MATCH_ENDED',
    runId: run.id,
    floor: run.floor,
    opponent: m.floor.name,
    result: r.won ? 'PASS' : 'FAIL',
    points: r.points,
    lossCode: r.lossCode,
    winKind: r.winKind,
    turns: m.stats.turns,
    pipsLeft: r.pipsLeft,
    hitsFor: m.stats.hitsFor,
    hitsAgainst: m.stats.hitsAgainst,
    durationMs: Math.max(0, now - m.startedAt),
    hpAfter: hp,
    at: now,
  };
  const how = r.won ? (r.winKind ?? '') : (r.lossCode ?? '');
  const log = [...run.log, { floor: run.floor, opponent: m.floor.name, won: r.won, points: g.points, how }];
  const events: RunEvent[] = [ended];
  const next: Run = { ...run, hp, chips, secondWindUsed, log, match: null };

  if (!r.won) {
    if (hp <= 0) {
      events.push(runEnded(next, 'SCRAPPED', now));
      return { run: { ...next, hp: 0, phase: 'dead' }, events };
    }
    // Rework: the same floor again.
    return { run: { ...next, match: startMatch(m.floor, run.relics, rng, now) }, events };
  }
  if (run.floor === FLOORS.length) {
    events.push(runEnded(next, 'CLEARED', now));
    return { run: { ...next, phase: 'cleared' }, events };
  }
  return { run: { ...next, phase: 'reward', offer: pick(unowned(next), 3, rng) }, events };
}

function runEnded(run: Run, outcome: 'CLEARED' | 'SCRAPPED', now: number): RunEvent {
  return { type: 'RUN_ENDED', runId: run.id, outcome, floor: run.floor, chips: run.chips, relics: run.relics, at: now };
}

/** Takes one of the offered relics, or `null` to skip it for 10 chips. */
export function chooseReward(run: Run, relic: RelicId | null, rng: Rng, now = Date.now()): Step {
  if (run.phase !== 'reward') throw new Error('No reward to choose');
  if (relic !== null && !run.offer.includes(relic)) throw new Error('That relic is not on offer');
  const relics = relic ? [...run.relics, relic] : run.relics;
  const chips = relic ? run.chips : run.chips + 10;
  const events: RunEvent[] = relic ? [{ type: 'RELIC_PICKED', runId: run.id, floor: run.floor, relic, at: now }] : [];
  const after: Run = { ...run, relics, chips, offer: [] };
  if (SHOP_AFTER.has(run.floor)) {
    return { run: { ...after, phase: 'shop', offer: pick(unowned(after), 1, rng), shopRelicSold: false }, events };
  }
  return { run: nextFloor(after, rng, now), events };
}

function nextFloor(run: Run, rng: Rng, now: number): Run {
  const floor = run.floor + 1;
  return { ...run, phase: 'match', floor, offer: [], match: startMatch(FLOORS[floor - 1], run.relics, rng, now) };
}

export type ShopItem = 'heal' | 'maxHp' | 'relic';

export function canBuy(run: Run, item: ShopItem): boolean {
  if (run.phase !== 'shop' || run.chips < SHOP[item].cost) return false;
  if (item === 'heal') return run.hp < run.maxHp;
  if (item === 'relic') return !run.shopRelicSold && run.offer.length > 0;
  return true;
}

export function buy(run: Run, item: ShopItem, now = Date.now()): Step {
  if (!canBuy(run, item)) throw new Error(`Cannot buy ${item}`);
  const chips = run.chips - SHOP[item].cost;
  if (item === 'heal') return { run: { ...run, chips, hp: Math.min(run.maxHp, run.hp + SHOP.heal.amount) }, events: [] };
  if (item === 'maxHp') {
    const maxHp = run.maxHp + SHOP.maxHp.amount;
    return { run: { ...run, chips, maxHp, hp: run.hp + SHOP.maxHp.amount }, events: [] };
  }
  const relic = run.offer[0];
  return {
    run: { ...run, chips, relics: [...run.relics, relic], shopRelicSold: true },
    events: [{ type: 'RELIC_PICKED', runId: run.id, floor: run.floor, relic, at: now }],
  };
}

export function leaveShop(run: Run, rng: Rng, now = Date.now()): Run {
  if (run.phase !== 'shop') throw new Error('Not in the shop');
  return nextFloor(run, rng, now);
}

export const relicName = (id: RelicId) => RELICS[id].name;
