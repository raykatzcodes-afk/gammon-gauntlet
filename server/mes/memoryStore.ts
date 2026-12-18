// In-memory MES, used when no DATABASE_URL is set (local play, tests).
// Same rules as the MariaDB store: replayed events are ignored, and events for
// a run we never saw start create it.

import { withRoute, type LotCompleted, type RunEvent } from '../../src/telemetry/events.ts';
import {
  controlChart,
  HIGH_SCORES,
  pareto,
  pct,
  RECENT_RUNS,
  rty,
  SPC_WINDOW,
  stationYields,
  type Dashboard,
  type RunRow,
  type Store,
  type Tool, investmentBands, runLengthBands, THROUGHPUT_MINUTES, type Insights } from './store.ts';

export class MemoryStore implements Store {
  private runs = new Map<string, RunRow>();
  private lots = new Map<string, LotCompleted>();
  private kaizens = new Map<string, Set<string>>();
  /** Each run's current route, and the route each lot went down. */
  private routes = new Map<string, readonly string[]>();
  private lotRoutes = new Map<string, readonly string[]>();
  private tools = new Map<string, Omit<Tool, 'runs' | 'activeAlarms'>>();
  private alarms = new Map<string, Map<number, string>>();

  private run(runId: string, at: number): RunRow {
    let run = this.runs.get(runId);
    if (!run) {
      run = { runId, source: 'web', toolId: null, status: 'RUNNING', product: 'classic', upgradeLevels: 0, lots: 0, shipped: 0, capital: 0, startedAt: at };
      this.runs.set(runId, run);
    }
    return run;
  }

  async record(e: RunEvent): Promise<void> {
    switch (e.type) {
      case 'RUN_STARTED': {
        const { product, route } = withRoute(e);
        if (!this.routes.has(e.runId)) this.routes.set(e.runId, route);
        if (this.runs.has(e.runId)) return;
        this.runs.set(e.runId, {
          runId: e.runId, source: e.source, toolId: e.toolId ?? null, status: 'RUNNING', product,
          upgradeLevels: e.upgradeLevels, lots: 0, shipped: 0, capital: 0, startedAt: e.at,
        });
        return;
      }
      case 'LOT_COMPLETED': {
        const key = `${e.runId}|${e.lotNo}`;
        if (this.lots.has(key)) return; // a resend
        this.lots.set(key, e);
        if (e.route) this.routes.set(e.runId, e.route);
        this.lotRoutes.set(key, this.routes.get(e.runId) ?? []);
        const run = this.run(e.runId, e.at);
        if (run.status === 'RUNNING') {
          run.lots = Math.max(run.lots, e.lotNo);
          run.shipped += e.good + e.reworked;
          run.capital = Math.max(0, run.capital + e.capital);
        }
        return;
      }
      case 'KAIZEN_PICKED': {
        this.run(e.runId, e.at);
        if (!this.kaizens.has(e.runId)) this.kaizens.set(e.runId, new Set());
        this.kaizens.get(e.runId)!.add(e.kaizen);
        return;
      }
      case 'RUN_ENDED': {
        const run = this.run(e.runId, e.at);
        if (run.status !== 'RUNNING') return;
        Object.assign(run, { status: e.reason, lots: e.lots, shipped: e.shipped, capital: e.capital });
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

  private insights(runs: RunRow[], finished: RunRow[], lots: LotCompleted[]): Insights {
    const sum = (f: (l: LotCompleted) => number) => lots.reduce((s, l) => s + f(l), 0);
    // The last half hour of production, counted back from the newest lot (not the wall clock: an idle plant still shows its last shift).
    const newest = lots.reduce((m, l) => Math.max(m, l.at), 0);
    const minute = (at: number) => Math.floor(at / 60_000) * 60_000;
    const perMinute = new Map<number, { sets: number; shipped: number }>();
    for (const l of lots) {
      if (l.at <= newest - THROUGHPUT_MINUTES * 60_000) continue;
      const b = perMinute.get(minute(l.at)) ?? { sets: 0, shipped: 0 };
      b.sets += l.sets;
      b.shipped += l.good + l.reworked;
      perMinute.set(minute(l.at), b);
    }
    const byLine = new Map<string, { toolId: string; runs: number; shipped: number; capital: number }>();
    for (const r of runs) {
      if (!r.toolId) continue;
      const b = byLine.get(r.toolId) ?? { toolId: r.toolId, runs: 0, shipped: 0, capital: 0 };
      b.runs++;
      b.shipped += r.shipped;
      b.capital += r.capital;
      byLine.set(r.toolId, b);
    }
    const reasons = (['QUALITY_HOLD', 'STOPPED'] as const).map((reason) => ({ reason, runs: finished.filter((r) => r.status === reason).length }));
    return {
      outcomes: { good: sum((l) => l.good), reworked: sum((l) => l.reworked), scrapped: sum((l) => l.scrapped), escaped: sum((l) => l.escaped) },
      capital: sum((l) => l.capital),
      throughput: [...perMinute].sort((a, b) => a[0] - b[0]).map(([m, b]) => ({ minute: m, ...b })),
      runLengths: runLengthBands(finished.map((r) => r.lots)),
      endReasons: reasons.filter((r) => r.runs > 0),
      investment: investmentBands(finished),
      lines: [...byLine.values()].sort((a, b) => b.shipped - a.shipped || a.toolId.localeCompare(b.toolId)),
    };
  }

  async dashboard(): Promise<Dashboard> {
    const runs = [...this.runs.values()];
    const lots = [...this.lots.values()];
    const sum = (f: (l: LotCompleted) => number) => lots.reduce((s, l) => s + f(l), 0);
    const sets = sum((l) => l.sets);

    const byStation = new Map<string, number>();
    const byCode = new Map<string, number>();
    const seen = new Map<string, number>();
    for (const l of lots) {
      for (const st of this.lotRoutes.get(`${l.runId}|${l.lotNo}`) ?? []) seen.set(st, (seen.get(st) ?? 0) + l.sets);
      for (const d of l.defects) {
        byStation.set(d.station, (byStation.get(d.station) ?? 0) + d.count);
        byCode.set(d.code, (byCode.get(d.code) ?? 0) + d.count);
      }
    }
    const stationYield = stationYields(seen, byStation);

    const byProduct = new Map<string, { product: string; runs: number; setsShipped: number; capital: number }>();
    for (const r of runs) {
      const row = byProduct.get(r.product) ?? { product: r.product, runs: 0, setsShipped: 0, capital: 0 };
      row.runs++;
      row.setsShipped += r.shipped;
      row.capital += r.capital;
      byProduct.set(r.product, row);
    }

    const kaizenRuns = new Map<string, number[]>();
    for (const [runId, set] of this.kaizens) {
      const run = this.runs.get(runId);
      if (!run || run.status === 'RUNNING') continue;
      for (const k of set) kaizenRuns.set(k, [...(kaizenRuns.get(k) ?? []), run.lots]);
    }

    const finished = runs.filter((r) => r.status !== 'RUNNING');
    const recentLots = [...lots].sort((a, b) => a.at - b.at).slice(-SPC_WINDOW);
    const byShipped = (a: RunRow, b: RunRow) => b.shipped - a.shipped || a.startedAt - b.startedAt;

    return {
      kpis: {
        runsStarted: runs.length,
        runsActive: runs.length - finished.length,
        lotsCompleted: lots.length,
        setsStarted: sets,
        setsShipped: sum((l) => l.good + l.reworked),
        firstPassYieldPct: pct(sum((l) => l.good), sets),
        lineYieldPct: pct(sum((l) => l.good + l.reworked), sets),
        rtyPct: rty(stationYield),
        escapePct: pct(sum((l) => l.escaped), sets),
        avgLotsPerRun: finished.length ? Math.round((10 * finished.reduce((s, r) => s + r.lots, 0)) / finished.length) / 10 : 0,
      },
      stationYield,
      products: [...byProduct.values()].sort((a, b) => b.capital - a.capital || a.product.localeCompare(b.product)),
      defectPareto: pareto(byCode),
      spc: controlChart(
        recentLots.map((l) => ({ value: pct(l.scrapped + l.escaped, l.sets), label: `${l.runId.slice(0, 8)} lot ${l.lotNo}` })),
      ),
      kaizens: [...kaizenRuns]
        .map(([kaizen, ls]) => ({ kaizen, runs: ls.length, avgLots: Math.round((10 * ls.reduce((s, n) => s + n, 0)) / ls.length) / 10 }))
        .sort((a, b) => b.avgLots - a.avgLots || b.runs - a.runs),
      equipment: [...this.tools.values()]
        .map((t) => ({
          ...t,
          runs: runs.filter((r) => r.toolId === t.toolId).length,
          activeAlarms: [...(this.alarms.get(t.toolId)?.values() ?? [])],
        }))
        .sort((a, b) => a.toolId.localeCompare(b.toolId)),
      recentRuns: [...runs].sort((a, b) => b.startedAt - a.startedAt).slice(0, RECENT_RUNS),
      highScores: [...finished].sort(byShipped).slice(0, HIGH_SCORES),
      insights: this.insights(runs, finished, lots),
    };
  }

  async close() {}
}
