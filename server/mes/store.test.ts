// The same behaviour checks run against both MES stores. The MariaDB one only
// runs when TEST_DATABASE_URL points at a database it may wipe (CI does this).

import { afterAll, describe, expect, it } from 'vitest';
import type { LotCompleted, RunEvent } from '../../src/telemetry/events.ts';
import { MemoryStore } from './memoryStore.ts';
import { MariaDbStore } from './mariaDbStore.ts';
import { controlChart, pareto, type Store } from './store.ts';

const T = Date.UTC(2026, 11, 16, 12);

function lot(runId: string, lotNo: number, at: number, o: { good: number; reworked?: number; scrapped?: number; escaped?: number }, defects: LotCompleted['defects'] = []): RunEvent {
  const reworked = o.reworked ?? 0;
  const scrapped = o.scrapped ?? 0;
  const escaped = o.escaped ?? 0;
  return {
    type: 'LOT_COMPLETED', runId, lotNo, sets: o.good + reworked + scrapped + escaped, good: o.good, reworked, scrapped, escaped,
    capital: (o.good + reworked) * 25 - escaped * 40, defects, cycleMs: 5000, at,
  };
}

function suite(name: string, make: () => Promise<Store>) {
  describe(name, () => {
    let store: Store;
    afterAll(async () => store && (await store.close()));

    it('tracks runs, lots, defects, kaizens, equipment and alarms', async () => {
      store = await make();
      const events: RunEvent[] = [
        { type: 'RUN_STARTED', runId: 'run-a', seed: 1, source: 'tool', toolId: 'LINE-01', upgradeLevels: 3, at: T },
        lot('run-a', 1, T + 1000, { good: 8, reworked: 1, scrapped: 1 }, [
          { station: 'CNC', code: 'TOOL_CHATTER', count: 1 },
          { station: 'CARVE', code: 'INLAY_GAP', count: 1 },
        ]),
        { type: 'KAIZEN_PICKED', runId: 'run-a', lotNo: 1, kaizen: 'checker_scale', at: T + 1500 },
        lot('run-a', 2, T + 2000, { good: 6, escaped: 4 }, [{ station: 'CARVE', code: 'INLAY_GAP', count: 4 }]),
        { type: 'RUN_ENDED', runId: 'run-a', reason: 'QUALITY_HOLD', lots: 2, shipped: 15, capital: 265, kaizens: ['checker_scale'], at: T + 3000 },
        { type: 'RUN_STARTED', runId: 'run-b', seed: 2, source: 'web', upgradeLevels: 0, at: T + 5000 },
        lot('run-b', 1, T + 6000, { good: 10 }),
      ];
      for (const e of events) await store.record(e);
      // A resent lot (line timed out waiting for S6F12) must not count twice.
      await store.record(events[1]);

      await store.toolOnline('LINE-01', 'GG-LINE', '0.2.0', T);
      await store.alarm('LINE-01', 2, 'Quality hold', true, T + 100);
      await store.alarm('LINE-01', 2, 'Quality hold', true, T + 200);

      const d = await store.dashboard();
      expect(d.kpis).toMatchObject({
        runsStarted: 2, runsActive: 1, lotsCompleted: 3, setsStarted: 30, setsShipped: 25,
        firstPassYieldPct: 80, lineYieldPct: 83.3, escapePct: 13.3, avgLotsPerRun: 2,
      });
      const carve = d.stationYield.find((s) => s.station === 'CARVE')!;
      expect(carve).toEqual({ station: 'CARVE', sets: 30, defects: 5, yieldPct: 83.3 });
      expect(d.stationYield.map((s) => s.station)).toEqual(['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY', 'TEST', 'PACK']);
      // 100% x 96.7% x 83.3% (others 100%) = 80.6%
      expect(d.kpis.rtyPct).toBe(80.6);
      expect(d.defectPareto.map((p) => [p.code, p.count])).toEqual([['INLAY_GAP', 5], ['TOOL_CHATTER', 1]]);
      expect(d.spc.points.map((p) => p.value)).toEqual([10, 40, 0]);
      expect(d.kaizens).toEqual([{ kaizen: 'checker_scale', runs: 1, avgLots: 2 }]);
      expect(d.highScores.map((r) => [r.runId, r.shipped, r.status])).toEqual([['run-a', 15, 'QUALITY_HOLD']]);
      expect(d.recentRuns[0]).toMatchObject({ runId: 'run-b', status: 'RUNNING', lots: 1, shipped: 10, capital: 250 });
      expect(d.equipment).toHaveLength(1);
      expect(d.equipment[0]).toMatchObject({ toolId: 'LINE-01', state: 'ONLINE', runs: 1, activeAlarms: ['Quality hold'] });

      await store.alarm('LINE-01', 2, 'Quality hold', false, T + 300);
      await store.toolOffline('LINE-01', T + 400);
      const after = await store.dashboard();
      expect(after.equipment[0]).toMatchObject({ state: 'OFFLINE', activeAlarms: [] });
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
    await pool.query('SET FOREIGN_KEY_CHECKS = 0; TRUNCATE lot_defects; TRUNCATE run_kaizens; TRUNCATE lots; TRUNCATE runs; TRUNCATE equipment; TRUNCATE alarms; SET FOREIGN_KEY_CHECKS = 1;');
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
    const c = controlChart([10, 12, 11, 13].map((value) => ({ value, label: '' })));
    // mean 11.5, MR-bar (2+1+2)/3 = 1.667, sigma = 1.667/1.128 = 1.478
    expect(c.mean).toBe(11.5);
    expect(c.ucl).toBe(15.9);
    expect(c.lcl).toBe(7.1);
  });
});
