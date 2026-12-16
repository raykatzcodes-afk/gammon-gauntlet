// In-memory MES, used when no DATABASE_URL is set (local play, tests).
// Same rules as the MariaDB store: replayed events are ignored, events for a
// lot we never saw start create it, and attempts are numbered per floor.

import type { RunEvent } from '../../src/telemetry/events.ts';
import {
  controlChart,
  pareto,
  pct,
  RECENT_LOTS,
  SPC_WINDOW,
  type Dashboard,
  type LotRow,
  type Store,
  type Tool,
} from './store.ts';

interface Step {
  runId: string;
  floor: number;
  attempt: number;
  opponent: string;
  result: 'PASS' | 'FAIL';
  lossCode: string | null;
  turns: number;
  at: number;
}

export class MemoryStore implements Store {
  private lots = new Map<string, LotRow>();
  private steps: Step[] = [];
  private stepKeys = new Set<string>();
  private relics = new Map<string, Set<string>>();
  private tools = new Map<string, Omit<Tool, 'lots' | 'activeAlarms'>>();
  private alarms = new Map<string, Map<number, string>>();

  private lot(runId: string, at: number): LotRow {
    let lot = this.lots.get(runId);
    if (!lot) {
      lot = { runId, source: 'web', toolId: null, status: 'ACTIVE', floor: 1, chips: 0, startedAt: at };
      this.lots.set(runId, lot);
    }
    return lot;
  }

  async record(e: RunEvent): Promise<void> {
    switch (e.type) {
      case 'RUN_STARTED': {
        if (this.lots.has(e.runId)) return;
        this.lots.set(e.runId, {
          runId: e.runId, source: e.source, toolId: e.toolId ?? null, status: 'ACTIVE', floor: 1, chips: 0, startedAt: e.at,
        });
        return;
      }
      case 'MATCH_ENDED': {
        const key = `${e.runId}|${e.floor}|${e.at}`;
        if (this.stepKeys.has(key)) return;
        this.stepKeys.add(key);
        const lot = this.lot(e.runId, e.at);
        const attempt = this.steps.filter((s) => s.runId === e.runId && s.floor === e.floor).length + 1;
        this.steps.push({ runId: e.runId, floor: e.floor, attempt, opponent: e.opponent, result: e.result, lossCode: e.lossCode, turns: e.turns, at: e.at });
        lot.floor = Math.max(lot.floor, e.result === 'PASS' ? Math.min(9, e.floor + 1) : e.floor);
        return;
      }
      case 'RELIC_PICKED': {
        this.lot(e.runId, e.at);
        if (!this.relics.has(e.runId)) this.relics.set(e.runId, new Set());
        this.relics.get(e.runId)!.add(e.relic);
        return;
      }
      case 'RUN_ENDED': {
        const lot = this.lot(e.runId, e.at);
        lot.status = e.outcome;
        lot.floor = e.floor;
        lot.chips = e.chips;
        return;
      }
    }
  }

  async toolOnline(toolId: string, mdln: string, softrev: string, at: number) {
    this.tools.set(toolId, { toolId, mdln, softrev, state: 'ONLINE', lastSeen: at });
  }

  async toolOffline(toolId: string, at: number) {
    const t = this.tools.get(toolId);
    if (t) this.tools.set(toolId, { ...t, state: 'OFFLINE', lastSeen: at });
  }

  async alarm(toolId: string, alid: number, text: string, set: boolean) {
    if (!this.alarms.has(toolId)) this.alarms.set(toolId, new Map());
    const active = this.alarms.get(toolId)!;
    if (set) active.set(alid, text);
    else active.delete(alid);
  }

  async dashboard(): Promise<Dashboard> {
    const lots = [...this.lots.values()];
    const cleared = lots.filter((l) => l.status === 'CLEARED').length;
    const scrapped = lots.filter((l) => l.status === 'SCRAPPED').length;

    const byFloor = new Map<number, { opponent: string; attempts: number; passes: number }>();
    const losses = new Map<string, number>();
    for (const s of this.steps) {
      const f = byFloor.get(s.floor) ?? { opponent: s.opponent, attempts: 0, passes: 0 };
      f.attempts++;
      if (s.result === 'PASS') f.passes++;
      byFloor.set(s.floor, f);
      if (s.result === 'FAIL' && s.lossCode) losses.set(s.lossCode, (losses.get(s.lossCode) ?? 0) + 1);
    }
    const firsts = this.steps.filter((s) => s.attempt === 1);

    const relicLots = new Map<string, { lots: number; cleared: number }>();
    for (const [runId, set] of this.relics) {
      const done = this.lots.get(runId)?.status === 'CLEARED';
      for (const r of set) {
        const v = relicLots.get(r) ?? { lots: 0, cleared: 0 };
        v.lots++;
        if (done) v.cleared++;
        relicLots.set(r, v);
      }
    }

    const sorted = [...this.steps].sort((a, b) => a.at - b.at).slice(-SPC_WINDOW);
    return {
      kpis: {
        lotsStarted: lots.length,
        lotsActive: lots.length - cleared - scrapped,
        lotsCleared: cleared,
        lotsScrapped: scrapped,
        lineYieldPct: pct(cleared, cleared + scrapped),
        firstPassYieldPct: pct(firsts.filter((s) => s.result === 'PASS').length, firsts.length),
        avgFloorReached: lots.length ? Math.round((10 * lots.reduce((s, l) => s + l.floor, 0)) / lots.length) / 10 : 0,
        matches: this.steps.length,
      },
      stepYield: [...byFloor]
        .sort((a, b) => a[0] - b[0])
        .map(([floor, f]) => ({ floor, opponent: f.opponent, attempts: f.attempts, passes: f.passes, yieldPct: pct(f.passes, f.attempts) })),
      lossPareto: pareto(losses),
      spc: controlChart(sorted.map((s) => ({ turns: s.turns, result: s.result }))),
      relics: [...relicLots]
        .map(([relic, v]) => ({ relic, lots: v.lots, cleared: v.cleared, clearRatePct: pct(v.cleared, v.lots) }))
        .sort((a, b) => b.clearRatePct - a.clearRatePct || b.lots - a.lots),
      equipment: [...this.tools.values()]
        .map((t) => ({
          ...t,
          lots: lots.filter((l) => l.toolId === t.toolId).length,
          activeAlarms: [...(this.alarms.get(t.toolId)?.values() ?? [])],
        }))
        .sort((a, b) => a.toolId.localeCompare(b.toolId)),
      recentLots: lots.sort((a, b) => b.startedAt - a.startedAt).slice(0, RECENT_LOTS),
    };
  }

  async close() {}
}
