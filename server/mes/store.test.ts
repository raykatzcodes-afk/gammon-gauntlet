// The same behaviour checks run against both MES stores. The MariaDB one only
// runs when TEST_DATABASE_URL points at a database it may wipe (CI does this).

import { afterAll, describe, expect, it } from 'vitest';
import type { RunEvent } from '../../src/telemetry/events.ts';
import { MemoryStore } from './memoryStore.ts';
import { MariaDbStore } from './mariaDbStore.ts';
import { controlChart, pareto, type Store } from './store.ts';

const T = Date.UTC(2026, 11, 16, 12);

function match(runId: string, floor: number, result: 'PASS' | 'FAIL', at: number, lossCode: 'LOST' | 'GAMMONED' | null = null): RunEvent {
  return {
    type: 'MATCH_ENDED', runId, floor, opponent: `Opp ${floor}`, result, points: lossCode === 'GAMMONED' ? 2 : 1,
    lossCode: result === 'FAIL' ? (lossCode ?? 'LOST') : null, winKind: result === 'PASS' ? 'SINGLE' : null,
    turns: 30 + floor, pipsLeft: 0, hitsFor: 1, hitsAgainst: 1, durationMs: 60000, hpAfter: 8, at,
  };
}

function suite(name: string, make: () => Promise<Store>) {
  describe(name, () => {
    let store: Store;
    afterAll(async () => store && (await store.close()));

    it('tracks lots, steps, rework, relics, equipment and alarms', async () => {
      store = await make();
      const events: RunEvent[] = [
        { type: 'RUN_STARTED', runId: 'lot-a', seed: 1, source: 'tool', toolId: 'TOOL-01', at: T },
        match('lot-a', 1, 'PASS', T + 1000),
        { type: 'RELIC_PICKED', runId: 'lot-a', floor: 1, relic: 'leech', at: T + 1500 },
        match('lot-a', 2, 'FAIL', T + 2000, 'GAMMONED'),
        match('lot-a', 2, 'PASS', T + 3000),
        { type: 'RUN_ENDED', runId: 'lot-a', outcome: 'SCRAPPED', floor: 3, chips: 20, relics: ['leech'], at: T + 4000 },
        { type: 'RUN_STARTED', runId: 'lot-b', seed: 2, source: 'web', at: T + 5000 },
        match('lot-b', 1, 'FAIL', T + 6000),
      ];
      for (const e of events) await store.record(e);
      // A resent event (tool timed out waiting for S6F12) must not count twice.
      await store.record(events[3]);

      await store.toolOnline('TOOL-01', 'GG-AUTOPLAYER', '0.1.0', T);
      await store.alarm('TOOL-01', 1, 'HP critical', true, T + 100);
      await store.alarm('TOOL-01', 1, 'HP critical', true, T + 200);

      const d = await store.dashboard();
      expect(d.kpis).toMatchObject({ lotsStarted: 2, lotsActive: 1, lotsScrapped: 1, lotsCleared: 0, matches: 4, lineYieldPct: 0 });
      // First attempts: lot-a f1 PASS, lot-a f2 FAIL, lot-b f1 FAIL -> 1 of 3.
      expect(d.kpis.firstPassYieldPct).toBe(33.3);
      expect(d.stepYield.map((s) => [s.floor, s.attempts, s.passes])).toEqual([[1, 2, 1], [2, 2, 1]]);
      expect(d.lossPareto.map((p) => [p.code, p.count])).toEqual([['GAMMONED', 1], ['LOST', 1]]);
      expect(d.relics).toEqual([{ relic: 'leech', lots: 1, cleared: 0, clearRatePct: 0 }]);
      expect(d.equipment).toHaveLength(1);
      expect(d.equipment[0]).toMatchObject({ toolId: 'TOOL-01', state: 'ONLINE', lots: 1, activeAlarms: ['HP critical'] });

      await store.alarm('TOOL-01', 1, 'HP critical', false, T + 300);
      await store.toolOffline('TOOL-01', T + 400);
      const after = await store.dashboard();
      expect(after.equipment[0]).toMatchObject({ state: 'OFFLINE', activeAlarms: [] });
      expect(after.recentLots[0].runId).toBe('lot-b');
    });
  });
}

suite('MemoryStore', async () => new MemoryStore());

const url = process.env.TEST_DATABASE_URL;
if (url) {
  suite('MariaDbStore', async () => {
    const store = await MariaDbStore.connect(url);
    // Start from empty tables (the test database is throwaway).
    const pool = (store as unknown as { pool: import('mysql2/promise').Pool }).pool;
    await pool.query('SET FOREIGN_KEY_CHECKS = 0; TRUNCATE step_results; TRUNCATE lot_relics; TRUNCATE lots; TRUNCATE equipment; TRUNCATE alarms; SET FOREIGN_KEY_CHECKS = 1;');
    return store;
  });
} else {
  describe.skip('MariaDbStore (set TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
}

describe('SPC helpers', () => {
  it('builds a Pareto with running percentages', () => {
    expect(pareto(new Map([['A', 1], ['B', 3]]))).toEqual([
      { code: 'B', count: 3, cumulativePct: 75 },
      { code: 'A', count: 1, cumulativePct: 100 },
    ]);
  });

  it('computes I-chart limits from the average moving range', () => {
    const c = controlChart([10, 12, 11, 13].map((turns) => ({ turns, result: 'PASS' as const })));
    // mean 11.5, MR-bar (2+1+2)/3 = 1.667, sigma = 1.667/1.128 = 1.478
    expect(c.mean).toBe(11.5);
    expect(c.ucl).toBe(15.9);
    expect(c.lcl).toBe(7.1);
  });
});
