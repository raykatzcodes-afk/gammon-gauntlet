// What a run is made of: the relics you can collect and the nine floors of
// opponents. Relic ids are stored and reported, so never rename one.

import type { Personality } from '../engine/ai.ts';

export type RelicId =
  | 'loadedDie'
  | 'doubleVision'
  | 'runningStart'
  | 'ambush'
  | 'thickSkin'
  | 'gammonHunter'
  | 'pipSiphon'
  | 'secondWind'
  | 'snakeCharmer'
  | 'leech';

export interface Relic {
  id: RelicId;
  name: string;
  text: string;
  icon: string;
}

export const RELICS: Record<RelicId, Relic> = {
  loadedDie: { id: 'loadedDie', name: 'Loaded Die', icon: '🎲', text: 'Once per match, reroll your dice before you move.' },
  doubleVision: { id: 'doubleVision', name: 'Double Vision', icon: '👀', text: 'Your doubles give five moves instead of four.' },
  runningStart: { id: 'runningStart', name: 'Running Start', icon: '👟', text: 'Your two back checkers start on your 21-point.' },
  ambush: { id: 'ambush', name: 'Ambush', icon: '🪤', text: 'Opponents start each match with one back checker on the bar.' },
  thickSkin: { id: 'thickSkin', name: 'Thick Skin', icon: '🛡️', text: 'Defeats cost 1 less HP (never below 1).' },
  gammonHunter: { id: 'gammonHunter', name: 'Gammon Hunter', icon: '🏹', text: 'Gammons and backgammons pay 50% more chips.' },
  pipSiphon: { id: 'pipSiphon', name: 'Pip Siphon', icon: '🧲', text: 'Earn 2 chips for every checker you hit.' },
  secondWind: { id: 'secondWind', name: 'Second Wind', icon: '💨', text: 'Once per run, survive a fatal defeat with 1 HP.' },
  snakeCharmer: { id: 'snakeCharmer', name: 'Snake Charmer', icon: '🐍', text: 'Rolling 1-1 pays 6 chips.' },
  leech: { id: 'leech', name: 'Leech', icon: '🩸', text: 'Winning a match heals 1 HP.' },
};

export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

/** Rule-bending powers only bosses have. */
export type BossPower = 'fiveMoveDoubles' | 'barPointStart' | 'bestOfTwoRolls';

export interface Floor {
  number: number;
  name: string;
  title: string;
  personality: Personality;
  /** 0..1, how often it plays a worse move on purpose. */
  jitter: number;
  boss?: { power: BossPower; text: string };
}

export const FLOORS: Floor[] = [
  { number: 1, name: 'Rookie Rick', title: 'Still reading the rulebook', personality: 'rookie', jitter: 0.8 },
  { number: 2, name: 'The Courier', title: 'Runs home at every chance', personality: 'runner', jitter: 0.4 },
  {
    number: 3,
    name: 'The Pit Boss',
    title: 'Boss',
    personality: 'blitzer',
    jitter: 0.2,
    boss: { power: 'fiveMoveDoubles', text: 'Its doubles give five moves.' },
  },
  { number: 4, name: 'Madame Prime', title: 'Builds walls', personality: 'primer', jitter: 0.3 },
  { number: 5, name: 'The Hitman', title: 'Hits everything that moves', personality: 'blitzer', jitter: 0.2 },
  {
    number: 6,
    name: 'The Prime Minister',
    title: 'Boss',
    personality: 'primer',
    jitter: 0.1,
    boss: { power: 'barPointStart', text: 'Starts with its bar point already made.' },
  },
  { number: 7, name: 'The Accountant', title: 'Counts every pip', personality: 'balanced', jitter: 0.15 },
  { number: 8, name: 'The Sprinter', title: 'Pure race', personality: 'runner', jitter: 0.05 },
  {
    number: 9,
    name: 'The House',
    title: 'Final boss',
    personality: 'balanced',
    jitter: 0,
    boss: { power: 'bestOfTwoRolls', text: 'Rolls twice and keeps the bigger roll.' },
  },
];

/** Floors after which the shop opens. */
export const SHOP_AFTER = new Set([2, 5, 8]);

export const START_HP = 10;

export const SHOP = {
  heal: { cost: 12, amount: 3 },
  maxHp: { cost: 20, amount: 2 },
  relic: { cost: 25 },
} as const;
