// Golden replays: a fingerprint of the event stream for fixed seeds. A change
// here means the same seed now plays differently (a rules or balance change, or
// arithmetic that differs between Node versions). If the change is intended,
// update the snapshot with `npx vitest run -u src/factory/replay.test.ts`.

import { describe, expect, it } from 'vitest';
import { FactoryRun, simulateRun } from './sim.ts';
import { makeRng } from './rng.ts';
import { MAX_LEVEL, UPGRADES, type Levels } from './content.ts';
import type { RunEvent } from '../telemetry/events.ts';

/** FNV-1a, 32 bit: enough to notice any change in the stream. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function fingerprint(seed: number, levels: Levels): string {
  const run = new FactoryRun({ runId: `golden-${seed}`, seed, plant: { product: 'classic', levels, installed: [] }, rng: makeRng(seed), source: 'web' });
  const events: RunEvent[] = [];
  let t = 0;
  simulateRun(run, (e) => events.push(e), () => t++);
  const end = events.at(-1)!;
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
});
