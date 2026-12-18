// Scaled lines start with identical settings and pick their own HSMS session id,
// which becomes their equipment id. Two lines with the same id merge into one
// tool in the MES, so a collision among the lines CI and Compose run must be
// practically impossible.

import { describe, expect, it } from 'vitest';
import { DEVICE_ID_MAX, DEVICE_ID_MIN, randomDeviceId } from './device.ts';
import { toolIdFor } from '../server/host.ts';
import { makeRng } from '../src/factory/rng.ts';
import { parseEvent } from '../src/telemetry/events.ts';

/** Chance that `n` ids drawn uniformly from `range` values are not all different. */
const collision = (n: number, range: number) => 1 - Array.from({ length: n }, (_, i) => (range - i) / range).reduce((a, b) => a * b, 1);

describe('line device ids', () => {
  it('stay inside the HSMS session id range (0xFFFF is for control messages)', () => {
    expect(randomDeviceId(() => 0)).toBe(DEVICE_ID_MIN);
    expect(randomDeviceId(() => 1 - Number.EPSILON)).toBe(DEVICE_ID_MAX);
    expect(DEVICE_ID_MIN).toBeGreaterThanOrEqual(1);
    expect(DEVICE_ID_MAX).toBeLessThan(0xffff);
  });

  it('make collisions between scaled lines practically impossible', () => {
    // What randomDeviceId really spans, measured rather than read from the constants.
    const range = randomDeviceId(() => 1 - Number.EPSILON) - randomDeviceId(() => 0) + 1;
    // Compose smoke runs up to 6 lines; the README suggests --scale line=5.
    expect(collision(6, range)).toBeLessThan(0.001);
  });

  it('do not collide in 2,000 seeded six-line start-ups', () => {
    const rng = makeRng(20261217);
    let clashes = 0;
    for (let trial = 0; trial < 2000; trial++) {
      const ids = Array.from({ length: 6 }, () => randomDeviceId(rng));
      if (new Set(ids).size !== ids.length) clashes++;
    }
    // Expected about 0.5 with 65,534 ids; the old 1-99 scheme gave about 280.
    expect(clashes).toBeLessThanOrEqual(3);
  });

  it('give equipment ids the MES, its API and its database accept', () => {
    for (const id of [DEVICE_ID_MIN, 7, 99, 100, 4242, DEVICE_ID_MAX]) {
      const tool = toolIdFor(id);
      expect(tool).toMatch(/^LINE-\d{2,5}$/); // POST /api/tools/:id/START
      expect(tool.length).toBeLessThanOrEqual(16); // tool_id VARCHAR(16)
      expect(parseEvent({ type: 'RUN_STARTED', runId: 'r', seed: 1, source: 'tool', toolId: tool, upgradeLevels: 0, at: 0 })).not.toBeNull();
    }
  });
});
