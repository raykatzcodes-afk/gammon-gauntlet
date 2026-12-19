// In-memory MES, used when no DATABASE_URL is set (local play, tests).
// Same rules as the MariaDB store: replayed events are ignored, and events for
// a run we never saw start create it.

import { withRoute, type LotCompleted, type RunEvent } from '../../src/telemetry/events.ts';
import { isDetailEvent } from '../../src/telemetry/detail.ts';
import { keyOf, ROWSET_NAMES, ROWSETS, rowsOf, runQuery, TABLE_NAMES, type Analytics, type Row, type Rowsets, type TableName } from './detailTables.ts';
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
  type Tool, type Leaderboard, LEADERBOARD_SIZE, investmentBands, runLengthBands, THROUGHPUT_MINUTES, bucketFor, RUN_HISTORY, STATION_TREND, type History, type Insights } from './store.ts';

export class MemoryStore implements Store {
  private runs = new Map<string, RunRow>();
  private lots = new Map<string, LotCompleted>();
  private kaizens = new Map<string, Set<string>>();
  /** Each run's current route, and the route each lot went down. */
  private routes = new Map<string, readonly string[]>();
  private lotRoutes = new Map<string, readonly string[]>();
  private tools = new Map<string, Omit<Tool, 'runs' | 'activeAlarms'>>();
  private alarms = new Map<string, Map<number, string>>();
  /** The detail tables, each keyed by its natural key (a resend changes nothing). */
  private detail = new Map<TableName, Map<string, Row>>(TABLE_NAMES.map((t) => [t, new Map()]));
  /** Leaderboard names and when each run ended. */
  private players = new Map<string, string>();
  private endedAt = new Map<string, number>();
  /** Events received, by type. */
  private received = new Map<string, number>();

  private run(runId: string, at: number): RunRow {
    let run = this.runs.get(runId);
    if (!run) {
      run = { runId, source: 'web', toolId: null, status: 'RUNNING', product: 'classic', upgradeLevels: 0, lots: 0, shipped: 0, capital: 0, startedAt: at };
      this.runs.set(runId, run);
    }
    return run;
  }

  async record(e: RunEvent): Promise<void> {
    this.received.set(e.type, (this.received.get(e.type) ?? 0) + 1);
    // The detail of a run goes to the detail tables (every type in DETAIL_TYPES: a new one cannot be left out).
    if (isDetailEvent(e)) {
      for (const { table, row } of rowsOf(e)) {
        const rows = this.detail.get(table)!;
        const key = keyOf(table, row);
        if (!rows.has(key)) rows.set(key, row);
      }
      return;
    }
    switch (e.type) {
      case 'RUN_STARTED': {
        const { product, route } = withRoute(e);
        if (!this.routes.has(e.runId)) this.routes.set(e.runId, route);
        if (this.runs.has(e.runId)) return;
        if (e.player) this.players.set(e.runId, e.player);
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
        this.endedAt.set(e.runId, e.at);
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

  private history(runs: RunRow[], finished: RunRow[], lots: LotCompleted[]): History {
    const first = lots.reduce((m, l) => Math.min(m, l.at), Infinity);
    const last = lots.reduce((m, l) => Math.max(m, l.at), 0);
    const bucketMs = bucketFor(lots.length ? last - first : 0);
    const bucket = (at: number) => Math.floor(at / bucketMs) * bucketMs;
    const timeline = new Map<number, History['timeline'][number]>();
    for (const l of lots) {
      const at = bucket(l.at);
      const b = timeline.get(at) ?? { at, lots: 0, sets: 0, shipped: 0, scrapped: 0, escaped: 0, capital: 0 };
      b.lots++;
      b.sets += l.sets;
      b.shipped += l.good + l.reworked;
      b.scrapped += l.scrapped;
      b.escaped += l.escaped;
      b.capital += l.capital;
      timeline.set(at, b);
    }
    const buckets = [...timeline.values()].sort((a, b) => a.at - b.at);
    const indexOf = new Map(buckets.map((b, i) => [b.at, i]));

    const startedBy = new Map<string, number>();
    const shippedBy = new Map<string, number>();
    const byStation = new Map<string, number[]>();
    for (const l of lots) {
      startedBy.set(l.runId, (startedBy.get(l.runId) ?? 0) + l.sets);
      shippedBy.set(l.runId, (shippedBy.get(l.runId) ?? 0) + l.good + l.reworked);
      for (const d of l.defects) {
        const row = byStation.get(d.station) ?? buckets.map(() => 0);
        row[indexOf.get(bucket(l.at))!] += d.count;
        byStation.set(d.station, row);
      }
    }
    const best = (f: (r: RunRow) => number) => (finished.length ? finished.reduce((a, b) => (f(b) > f(a) || (f(b) === f(a) && b.startedAt < a.startedAt) ? b : a)) : null);
    const bestLot = lots.length ? lots.reduce((a, b) => (b.capital > a.capital ? b : a)) : null;

    const products = new Map<string, { runs: number; lots: number; shipped: number; capital: number; started: number; made: number }>();
    for (const r of runs) {
      const p = products.get(r.product) ?? { runs: 0, lots: 0, shipped: 0, capital: 0, started: 0, made: 0 };
      p.runs++;
      p.lots += r.lots;
      p.shipped += r.shipped;
      p.capital += r.capital;
      p.started += startedBy.get(r.runId) ?? 0;
      p.made += shippedBy.get(r.runId) ?? 0;
      products.set(r.product, p);
    }
    return {
      bucketMs,
      timeline: buckets,
      runs: [...finished]
        .sort((a, b) => a.startedAt - b.startedAt)
        .slice(-RUN_HISTORY)
        .map((r) => ({
          runId: r.runId, source: r.source, product: r.product, startedAt: r.startedAt, lots: r.lots, started: startedBy.get(r.runId) ?? 0,
          shipped: r.shipped, capital: r.capital, upgradeLevels: r.upgradeLevels,
        })),
      records: {
        mostShipped: best((r) => r.shipped),
        longest: best((r) => r.lots),
        mostProfit: best((r) => r.capital),
        bestWeek: bestLot ? { runId: bestLot.runId, lotNo: bestLot.lotNo, capital: bestLot.capital } : null,
      },
      defectTrend: [...byStation]
        .map(([station, perBucket]) => ({ station, total: perBucket.reduce((s, n) => s + n, 0), perBucket }))
        .sort((a, b) => b.total - a.total || a.station.localeCompare(b.station))
        .slice(0, STATION_TREND),
      products: [...products]
        .map(([product, p]) => ({
          product, runs: p.runs, avgLots: Math.round((10 * p.lots) / p.runs) / 10, avgShipped: Math.round(p.shipped / p.runs), yieldPct: pct(p.made, p.started), capital: p.capital,
        }))
        .sort((a, b) => b.capital - a.capital || a.product.localeCompare(b.product)),
    };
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
      history: this.history(runs, finished, lots),
    };
  }

  async leaderboard(): Promise<Leaderboard> {
    const runs = [...this.runs.values()];
    const source = new Map(runs.map((r) => [r.runId, r.source]));
    const lots = [...this.lots.values()];
    const web = lots.filter((l) => (source.get(l.runId) ?? 'web') === 'web');
    const top = runs
      .filter((r) => r.status !== 'RUNNING')
      .sort((a, b) => b.shipped - a.shipped || a.startedAt - b.startedAt || a.runId.localeCompare(b.runId))
      .slice(0, LEADERBOARD_SIZE);
    return {
      scope: 'server',
      weeksPlayed: web.length,
      weeksByLines: lots.length - web.length,
      runsPlayed: runs.filter((r) => r.source === 'web').length,
      players: new Set(this.players.values()).size,
      setsShipped: web.reduce((s, l) => s + l.good + l.reworked, 0),
      top: top.map((r, i) => ({
        rank: i + 1, runId: r.runId, player: this.players.get(r.runId) ?? '', source: r.source, toolId: r.toolId, product: r.product,
        shipped: r.shipped, lots: r.lots, capital: r.capital, endedAt: this.endedAt.get(r.runId) ?? r.startedAt,
      })),
    };
  }

  async analytics(): Promise<Analytics> {
    const rows = Object.fromEntries(ROWSET_NAMES.map((name) => [name, runQuery(ROWSETS[name], [...this.detail.get(ROWSETS[name].from)!.values()])])) as Rowsets;
    return {
      generatedAt: Date.now(),
      rows,
      eventLog: [...this.received].map(([type, n]) => ({ type, n })).sort((a, b) => a.type.localeCompare(b.type)),
      tables: TABLE_NAMES.map((table) => ({ table, rows: this.detail.get(table)!.size })),
    };
  }

  async close() {}
}
