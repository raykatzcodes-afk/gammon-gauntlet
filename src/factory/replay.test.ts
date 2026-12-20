// Golden replays: a fingerprint of the event stream for fixed seeds. A change
// here means the same seed now plays differently (a rules or balance change, or
// arithmetic that differs between Node versions). If the change is intended,
// update the snapshot with `npx vitest run -u src/factory/replay.test.ts`.

import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun, type Plant } from './sim.ts';
import { makeRng } from './rng.ts';
import { MAX_LEVEL, UPGRADES, WORKSHOPS, type Levels, type MaterialId, type Spec } from './content.ts';
import type { RunEvent } from '../telemetry/events.ts';

const CORE: readonly string[] = ['RUN_STARTED', 'LOT_COMPLETED', 'KAIZEN_PICKED', 'RUN_ENDED'];

/** FNV-1a, 32 bit: enough to notice any change in the stream. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function fingerprint(seed: number, levels: Levels, over: Partial<Plant> = {}, start: { material?: MaterialId; spec?: Spec } = {}): string {
  const run = new FactoryRun({ runId: `golden-${seed}`, seed, plant: { product: 'classic', levels, installed: [], ...over }, rng: makeRng(seed), source: 'web', ...start });
  const events: RunEvent[] = [];
  let t = 0;
  // The four book-keeping events: the run must play as it always did. (Its detail events are checked in detail.test.ts.)
  simulateRun(run, (e) => CORE.includes(e.type) && events.push(e), () => t++);
  const end = events.at(-1) as Extract<RunEvent, { type: 'RUN_ENDED' }>;
  if (end.type !== 'RUN_ENDED') throw new Error('run did not end');
  return `${end.reason} lots=${end.lots} shipped=${end.shipped} capital=${end.capital} ${fnv1a(JSON.stringify(events))}`;
}

const SEEDS = [0, 1, 2, 3, 42, 1000, 65535, 2 ** 31 - 1, 2 ** 31, 0xffffffff];

describe('golden replays', () => {
  it('a fresh factory plays the same as before for fixed seeds', () => {
    expect(Object.fromEntries(SEEDS.map((s) => [s, fingerprint(s, {})]))).toMatchSnapshot();
  });

  it('a maxed factory plays the same as before for fixed seeds', () => {
    const maxed: Levels = Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL]));
    expect(Object.fromEntries(SEEDS.map((s) => [s, fingerprint(s, maxed)]))).toMatchSnapshot();
  });

  // The rest of the game, one golden each: a change to any of these systems shows up as a changed fingerprint.
  const mk2 = Object.fromEntries(WORKSHOPS.map((w) => [w.id, 2]));
  const FEW = [1, 42, 0xffffffff];
  // The tier 0-1 tests the catalogue had when this replay was recorded (stations added later would change it).
  const SMART_TESTS = ['MOIST', 'CMM', 'VISION', 'WEIGH', 'HINGE', 'LABELV', 'DROP', 'SPI', 'AOI', 'XRAY', 'ICT', 'FPROBE', 'BSCAN', 'BURNIN', 'CURRENT', 'LEDTEST', 'BTTEST', 'RFTEST', 'FINALQA'];
  const cases: [string, Parameters<typeof fingerprint>[1], Partial<Plant>, { material?: MaterialId; spec?: Spec }][] = [
    ['a smart line with its tests, a crew and robots', {}, { product: 'smart', installed: SMART_TESTS, workers: 12, crew: { engineer: 2, manager: 1, technician: 1, inspector: 1 }, robots: { roomba: 2, agv: 1, cobot: 1 } }, {}],
    ['a polymer set with bought part options', {}, { mk: mk2, workers: 6, materials: ['wood', 'plastic'], options: ['pt_screen', 'ch_urea', 'fin_oil'] }, { material: 'plastic', spec: { points: 'pt_screen', checkers: 'ch_urea', finish: 'fin_oil' } }],
    ['a tracker line with giga projects', {}, { product: 'tracker', mk: mk2, workers: 16, giga: ['sawmill', 'second_shift', 'academy', 'warehouse'] }, {}],
    ['a short-handed mil-spec line', {}, { product: 'milspec', workers: 5 }, {}],
    ['an autonomous line in carbon fibre', {}, { product: 'autonomous', mk: Object.fromEntries(WORKSHOPS.map((w) => [w.id, 3])), materials: ['wood', 'carbon'], workers: 30 }, { material: 'carbon' }],
  ];
  it.each(cases)('%s plays the same as before for fixed seeds', (_name, levels, over, start) => {
    expect(Object.fromEntries(FEW.map((s) => [s, fingerprint(s, levels, over, start)]))).toMatchSnapshot();
  });
});
