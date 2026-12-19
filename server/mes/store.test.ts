// The same behaviour checks run against both MES stores. The MariaDB one only
// runs when TEST_DATABASE_URL points at a database it may wipe (CI does this).

import { afterAll, describe, expect, it } from 'vitest';
import type { LotCompleted, RunEvent } from '../../src/telemetry/events.ts';
import { MemoryStore } from './memoryStore.ts';
import { openTestStore } from './testDatabase.ts';
import { controlChart, pareto, type Store } from './store.ts';

const T = Date.UTC(2026, 11, 16, 12);
const CLASSIC = ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY', 'TEST', 'PACK'];
const SMART = ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'PASTE', 'SPI', 'REFLOW', 'ASSY', 'TEST', 'PACK'];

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
        { type: 'RUN_STARTED', runId: 'run-a', seed: 1, source: 'tool', toolId: 'LINE-01', upgradeLevels: 3, product: 'classic', route: CLASSIC, at: T },
        lot('run-a', 1, T + 1000, { good: 8, reworked: 1, scrapped: 1 }, [
          { station: 'CNC', code: 'TOOL_CHATTER', count: 1 },
          { station: 'CARVE', code: 'INLAY_GAP', count: 1 },
        ]),
        { type: 'KAIZEN_PICKED', runId: 'run-a', lotNo: 1, kaizen: 'checker_scale', at: T + 1500 },
        lot('run-a', 2, T + 2000, { good: 6, escaped: 4 }, [{ station: 'CARVE', code: 'INLAY_GAP', count: 4 }]),
        { type: 'RUN_ENDED', runId: 'run-a', reason: 'QUALITY_HOLD', lots: 2, shipped: 15, capital: 265, kaizens: ['checker_scale'], at: T + 3000 },
        { type: 'RUN_STARTED', runId: 'run-b', seed: 2, source: 'web', upgradeLevels: 0, product: 'smart', route: SMART, at: T + 5000 },
        lot('run-b', 1, T + 6000, { good: 9, reworked: 1 }, [{ station: 'PASTE', code: 'PASTE_BRIDGE', count: 1 }]),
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
        firstPassYieldPct: 76.7, lineYieldPct: 83.3, escapePct: 13.3, avgLotsPerRun: 2,
      });
      const carve = d.stationYield.find((s) => s.station === 'CARVE')!;
      expect(carve).toEqual({ station: 'CARVE', sets: 30, defects: 5, yieldPct: 83.3 });
      // Smart-only stations only saw the smart run's 10 sets.
      expect(d.stationYield.find((s) => s.station === 'PASTE')).toEqual({ station: 'PASTE', sets: 10, defects: 1, yieldPct: 90 });
      expect(d.stationYield.find((s) => s.station === 'SPI')).toEqual({ station: 'SPI', sets: 10, defects: 0, yieldPct: 100 });
      expect(d.stationYield.map((s) => s.station)).toEqual(['SOURCE', 'CNC', 'CARVE', 'FINISH', 'PASTE', 'SPI', 'REFLOW', 'ASSY', 'TEST', 'PACK']);
      // 96.7% (CNC) x 83.3% (CARVE) x 90% (PASTE), the rest 100% = 72.5%
      expect(d.kpis.rtyPct).toBe(72.5);
      expect(d.defectPareto.map((p) => [p.code, p.count])).toEqual([['INLAY_GAP', 5], ['PASTE_BRIDGE', 1], ['TOOL_CHATTER', 1]]);
      expect(d.products).toEqual([
        { product: 'smart', runs: 1, setsShipped: 10, capital: 250 },
        { product: 'classic', runs: 1, setsShipped: 15, capital: 265 },
      ].sort((a, b) => b.capital - a.capital));
      expect(d.spc.points.map((p) => p.value)).toEqual([10, 40, 0]);
      expect(d.kaizens).toEqual([{ kaizen: 'checker_scale', runs: 1, avgLots: 2 }]);
      expect(d.highScores.map((r) => [r.runId, r.shipped, r.status])).toEqual([['run-a', 15, 'QUALITY_HOLD']]);
      expect(d.recentRuns[0]).toMatchObject({ runId: 'run-b', status: 'RUNNING', product: 'smart', lots: 1, shipped: 10, capital: 250 });
      expect(d.equipment).toHaveLength(1);
      expect(d.equipment[0]).toMatchObject({ toolId: 'LINE-01', state: 'ONLINE', runs: 1, activeAlarms: ['Quality hold'] });

      await store.alarm('LINE-01', 2, 'Quality hold', false, T + 300);
      await store.toolOffline('LINE-01', T + 400);
      const after = await store.dashboard();
      expect(after.equipment[0]).toMatchObject({ state: 'OFFLINE', activeAlarms: [] });
    });

    it('counts every week played and ranks finished runs on the leaderboard', async () => {
      // A fresh store of its own: the one before is closed first (a MariaDB test store holds the database until it is closed).
      await store?.close();
      store = await make();
      const s = store;
      {
        await s.record({ type: 'RUN_STARTED', runId: 'lb-ray', seed: 1, source: 'web', upgradeLevels: 0, product: 'classic', route: CLASSIC, player: 'Ray', at: T });
        for (let n = 1; n <= 3; n++) await s.record(lot('lb-ray', n, T + n * 1000, { good: 9, scrapped: 1 }));
        await s.record({ type: 'RUN_ENDED', runId: 'lb-ray', reason: 'QUALITY_HOLD', lots: 3, shipped: 27, capital: 600, kaizens: [], at: T + 4000 });
        // Same score, later: ranks below.
        await s.record({ type: 'RUN_STARTED', runId: 'lb-anon', seed: 2, source: 'web', upgradeLevels: 0, product: 'classic', route: CLASSIC, at: T + 5000 });
        await s.record(lot('lb-anon', 1, T + 6000, { good: 10 }));
        await s.record({ type: 'RUN_ENDED', runId: 'lb-anon', reason: 'STOPPED', lots: 1, shipped: 27, capital: 100, kaizens: [], at: T + 7000 });
        // A line's weeks count apart from what people played.
        await s.record({ type: 'RUN_STARTED', runId: 'lb-line', seed: 3, source: 'tool', toolId: 'LINE-07', upgradeLevels: 0, product: 'classic', route: CLASSIC, at: T });
        for (let n = 1; n <= 2; n++) await s.record(lot('lb-line', n, T + n * 1000, { good: 20 }));
        await s.record({ type: 'RUN_ENDED', runId: 'lb-line', reason: 'QUALITY_HOLD', lots: 2, shipped: 40, capital: 900, kaizens: [], at: T + 3000 });
        // Still running: counted as played, not on the board.
        await s.record({ type: 'RUN_STARTED', runId: 'lb-going', seed: 4, source: 'web', upgradeLevels: 0, product: 'classic', route: CLASSIC, player: 'Ray', at: T + 8000 });
        await s.record(lot('lb-going', 1, T + 9000, { good: 99 }));
        // A resent week changes nothing.
        await s.record(lot('lb-ray', 1, T + 1000, { good: 9, scrapped: 1 }));

        const b = await s.leaderboard();
        expect(b).toMatchObject({ scope: 'server', weeksPlayed: 5, weeksByLines: 2, runsPlayed: 3, players: 1, setsShipped: 27 + 10 + 99 });
        expect(b.top.map((r) => [r.rank, r.runId, r.player, r.shipped])).toEqual([[1, 'lb-line', '', 40], [2, 'lb-ray', 'Ray', 27], [3, 'lb-anon', '', 27]]);
        expect(b.top[0]).toMatchObject({ source: 'tool', toolId: 'LINE-07', lots: 2, capital: 900, endedAt: T + 3000 });
        expect(b.top[1]).toMatchObject({ source: 'web', toolId: null, product: 'classic', endedAt: T + 4000 });
      }
    });

    // F-002: after swarm 2026-12-17 the MES still shows 33 runs as RUNNING
    // (12 from lines stopped mid-run, 21 from closed bot windows), and they
    // stay "active" forever. A line that goes offline mid-run must not leave its run open.
    // Regression test pinning an open finding (docs/FINDINGS.md): change to `it` once fixed.
    it.fails('F-002: closes a run left open when its line goes offline', async () => {
      await store.toolOnline('LINE-02', 'GG-LINE', '0.2.0', T + 10_000);
      await store.record({ type: 'RUN_STARTED', runId: 'run-orphan', seed: 3, source: 'tool', toolId: 'LINE-02', upgradeLevels: 0, at: T + 10_000 });
      await store.record(lot('run-orphan', 1, T + 11_000, { good: 10 }));
      await store.toolOffline('LINE-02', T + 12_000);
      const d = await store.dashboard();
      expect(d.recentRuns.find((r) => r.runId === 'run-orphan')?.status).not.toBe('RUNNING');
    });
  });
}

suite('MemoryStore', async () => new MemoryStore());

const url = process.env.TEST_DATABASE_URL;
if (url) {
  // Empty tables, and the database to itself until the suite closes the store (F-019).
  suite('MariaDbStore', () => openTestStore(url));

  describe('MariaDbStore run results', () => {
    it('writes one result row for each finished run, once, and logs every event as it arrived', async () => {
      const store = await openTestStore(url);
      try {
        const end: RunEvent = { type: 'RUN_ENDED', runId: 'res-a', reason: 'QUALITY_HOLD', lots: 2, shipped: 15, capital: 265, kaizens: [], at: T + 3000 };
        const second = lot('res-a', 2, T + 2000, { good: 6, escaped: 4 }, [{ station: 'CARVE', code: 'INLAY_GAP', count: 4 }]);
        const events: RunEvent[] = [
          { type: 'RUN_STARTED', runId: 'res-a', seed: 7, source: 'tool', toolId: 'LINE-01', upgradeLevels: 3, product: 'classic', route: CLASSIC, at: T },
          lot('res-a', 1, T + 1000, { good: 8, reworked: 1, scrapped: 1 }, [{ station: 'CNC', code: 'TOOL_CHATTER', count: 1 }, { station: 'CARVE', code: 'INLAY_GAP', count: 1 }]),
          second,
          end,
          // A line that timed out sends its last lot and its run end again: still one result.
          second,
          end,
          // A run that is still going has no result yet.
          { type: 'RUN_STARTED', runId: 'res-b', seed: 8, source: 'web', upgradeLevels: 0, product: 'smart', route: SMART, at: T + 5000 },
        ];
        for (const e of events) await store.record(e);

        const [results] = await store.pool.query<import('mysql2/promise').RowDataPacket[]>('SELECT * FROM run_results');
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({
          run_id: 'res-a', stack: '', source: 'tool', tool_id: 'LINE-01', product: 'classic', seed: 7, upgrade_levels: 3, outcome: 'QUALITY_HOLD',
          lots: 2, sets_started: 20, good: 14, reworked: 1, scrapped: 1, escapes: 4, shipped: 15, capital: 265, defects: 6,
        });
        expect(Number(results[0].line_yield_pct)).toBe(75);
        expect(Number(results[0].duration_ms)).toBe(3000);

        // The event log has every arrival, resends included, in order.
        const [log] = await store.pool.query<import('mysql2/promise').RowDataPacket[]>('SELECT run_id, event_type, lot_no, payload FROM run_events ORDER BY event_id');
        expect(log.map((r) => `${r.run_id} ${r.event_type} ${r.lot_no ?? ''}`.trim())).toEqual([
          'res-a RUN_STARTED', 'res-a LOT_COMPLETED 1', 'res-a LOT_COMPLETED 2', 'res-a RUN_ENDED', 'res-a LOT_COMPLETED 2', 'res-a RUN_ENDED', 'res-b RUN_STARTED',
        ]);
        expect(JSON.parse(String(log[3].payload))).toEqual(end);
      } finally {
        await store.close();
      }
    });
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
