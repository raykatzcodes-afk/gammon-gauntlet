// Seed soak: plays many whole runs and checks what must hold for every seed,
// end to end: the simulation's own accounting, the MES validator, the SECS-II
// S6F11 round trip and the MES totals. CI shards it by seed range and upgrade
// profile; locally it plays a small default range.
//
//   SOAK_SEED_FROM  first seed (default 1)
//   SOAK_SEEDS      how many seeds (default 60)
//   SOAK_PROFILE    fresh | mid | maxed | all (default all)

import { describe, expect, it } from 'vitest';
import { isDeepStrictEqual } from 'node:util';
import { FactoryRun, simulateRun } from '../src/factory/sim.ts';
import { makeRng } from '../src/factory/rng.ts';
import { KAIZEN_EVERY, LOOKBACK_LOTS, MAX_LEVEL, UPGRADES, type Levels } from '../src/factory/content.ts';
import { parseEvent, type RunEvent } from '../src/telemetry/events.ts';
import { decode, encode } from './secs/secs2.ts';
import { eventReport, parseEventReport } from './secs/gem.ts';
import { MemoryStore } from './mes/memoryStore.ts';

const PROFILES: Record<string, Levels> = {
  fresh: {},
  mid: Object.fromEntries(UPGRADES.map((u) => [u.id, 2])),
  maxed: Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL])),
};

const from = Number(process.env.SOAK_SEED_FROM ?? 1);
const count = Number(process.env.SOAK_SEEDS ?? 60);
const profile = process.env.SOAK_PROFILE ?? 'all';
const profiles = profile === 'all' ? Object.keys(PROFILES) : [profile];
const MAX_LOTS = 200;
const T0 = Date.UTC(2026, 0, 1);
const TOOL = 'LINE-07';

if (!Number.isInteger(from) || from < 0 || !Number.isInteger(count) || count < 1 || from + count - 1 > 0xffffffff) {
  throw new Error(`bad soak range ${from} + ${count}`);
}
for (const p of profiles) if (!PROFILES[p]) throw new Error(`unknown SOAK_PROFILE ${p}`);

function play(seed: number, levels: Levels) {
  const run = new FactoryRun({ runId: `soak-${seed}`, seed, plant: { product: 'classic', levels, installed: [] }, rng: makeRng(seed), source: 'tool', toolId: TOOL });
  const events: RunEvent[] = [];
  let tick = 0;
  // 10 ms steps: GEM CLOCK carries centiseconds.
  simulateRun(run, (e) => events.push(e), () => T0 + 10 * tick++, MAX_LOTS);
  return { run, events };
}

/** Every invariant one run's events must satisfy; returns the first broken one. */
function check(seed: number, events: RunEvent[]): string | null {
  const first = events[0];
  const last = events.at(-1)!;
  if (first.type !== 'RUN_STARTED' || first.seed !== seed) return 'does not start with its RUN_STARTED';
  if (last.type !== 'RUN_ENDED') return 'does not end with RUN_ENDED';
  if (events.filter((e) => e.type === 'RUN_STARTED' || e.type === 'RUN_ENDED').length !== 2) return 'more than one start or end';

  const lots = events.filter((e) => e.type === 'LOT_COMPLETED');
  const picks = events.filter((e) => e.type === 'KAIZEN_PICKED');
  let shipped = 0;
  let capital = 0;
  for (const [i, l] of lots.entries()) {
    if (l.lotNo !== i + 1) return `lot ${i + 1} numbered ${l.lotNo}`;
    if (l.good + l.reworked + l.scrapped + l.escaped !== l.sets) return `lot ${l.lotNo} loses sets`;
    const defects = l.defects.reduce((s, d) => s + d.count, 0);
    if (defects > l.sets) return `lot ${l.lotNo} has more defects than sets`;
    if (l.reworked + l.scrapped + l.escaped > defects) return `lot ${l.lotNo} fails sets that had no defect`;
    if (new Set(l.defects.map((d) => `${d.station}|${d.code}`)).size !== l.defects.length) return `lot ${l.lotNo} counts a defect twice`;
    shipped += l.good + l.reworked;
    capital += l.capital;
  }
  for (const p of picks) {
    if (p.lotNo % KAIZEN_EVERY !== 0 || p.lotNo > lots.length) return `kaizen picked after lot ${p.lotNo}`;
  }
  if (new Set(picks.map((p) => p.kaizen)).size !== picks.length) return 'same kaizen picked twice';

  if (last.lots !== lots.length) return `RUN_ENDED says ${last.lots} lots, saw ${lots.length}`;
  if (last.shipped !== shipped) return `RUN_ENDED says ${last.shipped} shipped, lots add up to ${shipped}`;
  if (last.capital !== Math.max(0, capital)) return `RUN_ENDED capital ${last.capital}, lots add up to ${capital}`;
  if (last.kaizens.join() !== picks.map((p) => p.kaizen).join()) return 'RUN_ENDED kaizens differ from the picks';
  if (last.reason === 'QUALITY_HOLD' && lots.length < LOOKBACK_LOTS) return 'quality hold before a full window';
  if (last.reason === 'STOPPED' && lots.length !== MAX_LOTS) return 'stopped early without a STOP';

  for (const [i, e] of events.entries()) {
    if (parseEvent(JSON.parse(JSON.stringify(e))) === null) return `event ${i} (${e.type}) fails the MES validator`;
    const wire = parseEventReport(decode(encode(eventReport(i + 1, e))), TOOL);
    if (!isDeepStrictEqual(wire, e)) return `event ${i} (${e.type}) changes over S6F11`;
  }
  return null;
}

describe.each(profiles)('seed soak (%s)', (name) => {
  it(`seeds ${from}..${from + count - 1}: replay, accounting, validator, S6F11 and MES totals hold`, async () => {
    const store = new MemoryStore();
    const failures: string[] = [];
    let lotsTotal = 0;
    let setsTotal = 0;
    let shippedTotal = 0;
    for (let seed = from; seed < from + count; seed++) {
      const { events } = play(seed, PROFILES[name]);
      const again = play(seed, PROFILES[name]).events;
      if (!isDeepStrictEqual(again, events)) failures.push(`seed ${seed}: does not replay`);
      const broken = check(seed, events);
      if (broken) failures.push(`seed ${seed}: ${broken}`);
      for (const e of events) {
        await store.record(e);
        if (e.type === 'LOT_COMPLETED') {
          lotsTotal++;
          setsTotal += e.sets;
          shippedTotal += e.good + e.reworked;
        }
      }
      if (failures.length >= 10) break;
    }
    expect(failures).toEqual([]);

    const d = await store.dashboard();
    expect(d.kpis).toMatchObject({ runsStarted: count, runsActive: 0, lotsCompleted: lotsTotal, setsStarted: setsTotal, setsShipped: shippedTotal });
    expect(d.equipment).toEqual([]);
  }, 600_000);
});
