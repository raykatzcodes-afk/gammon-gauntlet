// The detail tables of the MES (migration 007_run_detail.sql) and the analytics
// read from them, written once for both stores:
//
//   TABLES      every detail table: its key and its columns
//   rowsOf      a detail event as the rows it becomes
//   ROWSETS     every analytics query as a description (table, group by, sums);
//               the MariaDB store turns one into SQL (sqlOf), the in-memory
//               store runs the same description over its rows (runQuery), so
//               the two cannot disagree about what a figure means
//
// Rows are flat records of whole numbers and short text. The time columns
// (TIME_COLS) are epoch ms here and DATETIME(3) in the database.

import { EVENT, STATION, type EventId } from '../../src/factory/content.ts';
import type { DetailEvent, Flow } from '../../src/telemetry/detail.ts';
import { MODULE, TRAIT, withTrait, type TraitId } from '../../src/factory/modules.ts';

export type Row = Record<string, number | string>;

export interface TableSpec {
  /** The natural key: the same event sent twice makes the same key, so the second copy changes nothing. */
  pk: readonly string[];
  cols: readonly string[];
}

export const TABLES = {
  lot_details: {
    pk: ['run_id', 'lot_no'],
    cols: [
      'run_id', 'lot_no', 'product', 'material', 'sets', 'good', 'reworked', 'scrapped', 'escapes', 'false_fails', 'faults',
      'sales', 'warranty', 'materials_cost', 'wages', 'capital', 'price', 'unit_cost_cents', 'return_cost',
      'failure_x10', 'rolling_x10', 'warn_x10', 'shutdown_x10', 'warned', 'tripped',
      'staff_need', 'staff_workers', 'staff_on_site', 'pay_operators', 'pay_crew', 'pay_robots', 'pay_modules', 'power_draw', 'power_supply',
      'tp_base', 'tp_material_pm', 'tp_automation_pm', 'tp_staffing_pm', 'tp_events_pm', 'tp_giga_pm',
      'rework_pm', 'detect_boost_pm', 'events_active', 'news', 'route_len', 'tests_on_line', 'wear_sum', 'serviced', 'completed_at',
    ],
  },
  lot_stations: {
    pk: ['run_id', 'lot_no', 'station'],
    cols: ['run_id', 'lot_no', 'station', 'kind', 'material', 'sets', 'wear_weeks', 'rate_ppm', 'mk', 'defects', 'caught', 'false_fails', 'escapes', 'scrapped'],
  },
  lot_flow: {
    pk: ['run_id', 'lot_no', 'made_at', 'code', 'caught_at', 'outcome'],
    cols: ['run_id', 'lot_no', 'made_at', 'code', 'caught_at', 'outcome', 'cls', 'count'],
  },
  lot_classes: {
    pk: ['run_id', 'lot_no', 'cls'],
    cols: ['run_id', 'lot_no', 'cls', 'made', 'caught', 'reworked', 'scrapped', 'escapes'],
  },
  lot_events: {
    pk: ['run_id', 'lot_no', 'event_id', 'target'],
    cols: ['run_id', 'lot_no', 'event_id', 'target', 'weeks_left', 'good_news', 'sets', 'capital', 'failure_x10'],
  },
  lot_maintenance: {
    pk: ['run_id', 'lot_no', 'seq'],
    cols: ['run_id', 'lot_no', 'seq', 'day_no', 'station', 'kind'],
  },
  lot_options: {
    pk: ['run_id', 'lot_no', 'slot'],
    cols: ['run_id', 'lot_no', 'slot', 'option_id', 'sets', 'capital', 'failures'],
  },
  lot_modules: {
    pk: ['run_id', 'lot_no', 'slot'],
    cols: ['run_id', 'lot_no', 'slot', 'module', 'cat', 'station', 'trait', 'active', 'upkeep', 'power', 'sets', 'capital', 'failures'],
  },
  lot_combos: {
    pk: ['run_id', 'lot_no', 'seq'],
    cols: ['run_id', 'lot_no', 'seq', 'combo', 'sets', 'capital', 'failures'],
  },
  lot_bom: {
    pk: ['run_id', 'lot_no', 'station'],
    cols: ['run_id', 'lot_no', 'station', 'list_cents', 'cost_cents', 'sets', 'spend', 'list_spend'],
  },
  plant_items: {
    pk: ['run_id', 'lot_no', 'kind', 'item'],
    cols: ['run_id', 'lot_no', 'kind', 'item', 'qty', 'product'],
  },
  purchases: {
    pk: ['run_id', 'bought_at', 'kind', 'item'],
    cols: ['run_id', 'bought_at', 'kind', 'item', 'lot_no', 'cost', 'bank_after', 'mid_run'],
  },
  maintenance_actions: {
    pk: ['run_id', 'done_at', 'station', 'kind'],
    cols: ['run_id', 'done_at', 'station', 'kind', 'lot_no', 'cost'],
  },
  run_reviews: {
    pk: ['run_id'],
    cols: [
      'run_id', 'grade', 'score', 'payout', 'weeks', 'sales', 'materials_cost', 'wages', 'warranty', 'profit', 'best_week', 'worst_week',
      'shutdown_failure_x10', 'top_cause', 'top_cause_lost', 'reviewed_at',
    ],
  },
  review_parts: {
    pk: ['run_id', 'label'],
    cols: ['run_id', 'label', 'points', 'max_points'],
  },
  holidays: {
    pk: ['run_id', 'decided_at'],
    cols: ['run_id', 'decided_at', 'lot_no', 'choice', 'cash'],
  },
  roulette_spins: {
    pk: ['run_id', 'spun_at'],
    cols: ['run_id', 'spun_at', 'lot_no', 'bet', 'stake', 'landed', 'delta'],
  },
} as const satisfies Record<string, TableSpec>;

export type TableName = keyof typeof TABLES;
export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

export interface TableRow {
  table: TableName;
  row: Row;
}

/** The rows a detail event becomes. */
export function rowsOf(e: DetailEvent): TableRow[] {
  const out: TableRow[] = [];
  const add = (table: TableName, row: Row) => out.push({ table, row });
  switch (e.type) {
    case 'PLANT_REPORTED':
      // The product is a row of its own, so a plant that owns nothing yet is still on record.
      add('plant_items', { run_id: e.runId, lot_no: e.lotNo, kind: 'product', item: e.product, qty: 1, product: e.product });
      for (const i of e.items) add('plant_items', { run_id: e.runId, lot_no: e.lotNo, kind: i.kind, item: i.id, qty: i.qty, product: e.product });
      return out;

    case 'LOT_DETAIL': {
      const sum = (f: (x: Flow) => boolean) => e.flow.filter(f).reduce((s, x) => s + x.count, 0);
      const falseFail = (x: Flow) => STATION[x.madeAt]?.kind === 'test';
      const faults = sum(() => true);
      const reworked = sum((x) => x.outcome === 'REWORKED');
      const scrapped = sum((x) => x.outcome === 'SCRAPPED');
      const escapes = sum((x) => x.outcome === 'ESCAPED');
      const capital = e.money.sales - e.money.warranty - e.money.materials - e.money.wages;
      const failures = scrapped + escapes;
      add('lot_details', {
        run_id: e.runId, lot_no: e.lotNo, product: e.product, material: e.material, sets: e.sets,
        good: e.sets - faults, reworked, scrapped, escapes, false_fails: sum(falseFail), faults,
        sales: e.money.sales, warranty: e.money.warranty, materials_cost: e.money.materials, wages: e.money.wages, capital,
        price: e.price, unit_cost_cents: e.unitCostCents, return_cost: e.returnCost,
        failure_x10: e.failureX10, rolling_x10: e.rollingX10, warn_x10: e.warnX10, shutdown_x10: e.shutdownX10,
        warned: e.warning ? 1 : 0, tripped: e.shutdown ? 1 : 0,
        staff_need: e.staff.need, staff_workers: e.staff.workers, staff_on_site: e.staff.onSite,
        pay_operators: e.payroll.operators, pay_crew: e.payroll.crew, pay_robots: e.payroll.robots, pay_modules: e.payroll.modules ?? 0,
        power_draw: e.power?.draw ?? 0, power_supply: e.power?.supply ?? 0,
        tp_base: e.throughput.base, tp_material_pm: e.throughput.materialPm, tp_automation_pm: e.throughput.automationPm,
        tp_staffing_pm: e.throughput.staffingPm, tp_events_pm: e.throughput.eventsPm, tp_giga_pm: e.throughput.gigaPm,
        rework_pm: e.reworkPm, detect_boost_pm: e.detectBoostPm, events_active: e.events.length, news: e.news,
        route_len: e.stations.length, tests_on_line: e.stations.filter((s) => STATION[s.id]?.kind === 'test').length,
        wear_sum: e.stations.reduce((s, x) => s + x.wear, 0), serviced: e.maintenance.length, completed_at: e.at,
      });
      for (const s of e.stations) {
        add('lot_stations', {
          run_id: e.runId, lot_no: e.lotNo, station: s.id, kind: STATION[s.id]?.kind ?? 'process', material: e.material, sets: e.sets,
          wear_weeks: s.wear, rate_ppm: s.ratePpm, mk: s.mk,
          defects: sum((x) => x.madeAt === s.id && !falseFail(x)),
          caught: sum((x) => x.caughtAt === s.id && !falseFail(x)),
          false_fails: sum((x) => x.madeAt === s.id && falseFail(x)),
          escapes: sum((x) => x.madeAt === s.id && x.outcome === 'ESCAPED'),
          scrapped: sum((x) => x.madeAt === s.id && x.outcome === 'SCRAPPED'),
        });
      }
      for (const f of e.flow) add('lot_flow', { run_id: e.runId, lot_no: e.lotNo, made_at: f.madeAt, code: f.code, caught_at: f.caughtAt, outcome: f.outcome, cls: f.cls, count: f.count });
      for (const cls of new Set(e.flow.map((f) => f.cls).filter((c) => c !== ''))) {
        const of = (f: (x: Flow) => boolean) => sum((x) => x.cls === cls && f(x));
        add('lot_classes', {
          run_id: e.runId, lot_no: e.lotNo, cls, made: of(() => true), caught: of((x) => x.caughtAt !== ''),
          reworked: of((x) => x.outcome === 'REWORKED'), scrapped: of((x) => x.outcome === 'SCRAPPED'), escapes: of((x) => x.outcome === 'ESCAPED'),
        });
      }
      for (const ev of e.events) {
        add('lot_events', {
          run_id: e.runId, lot_no: e.lotNo, event_id: ev.id, target: ev.target, weeks_left: ev.weeksLeft,
          good_news: EVENT[ev.id as EventId]?.good ? 1 : 0, sets: e.sets, capital, failure_x10: e.failureX10,
        });
      }
      e.maintenance.forEach((m, i) => add('lot_maintenance', { run_id: e.runId, lot_no: e.lotNo, seq: i + 1, day_no: m.day, station: m.station, kind: m.kind }));
      for (const sp of e.spec) add('lot_options', { run_id: e.runId, lot_no: e.lotNo, slot: sp.slot, option_id: sp.option, sets: e.sets, capital, failures });
      for (const md of e.modules ?? []) {
        const x = MODULE[md.id];
        const fx = x ? withTrait(x, (md.trait in TRAIT ? md.trait : 'standard') as TraitId) : null;
        add('lot_modules', {
          run_id: e.runId, lot_no: e.lotNo, slot: md.slot, module: md.id, cat: x?.cat ?? '', station: md.at ?? '', trait: md.trait ?? 'standard',
          active: md.active ? 1 : 0, upkeep: Math.round(fx?.upkeep ?? 0), power: fx?.power ?? 0, sets: e.sets, capital, failures,
        });
      }
      (e.combos ?? []).forEach((c, i) => add('lot_combos', { run_id: e.runId, lot_no: e.lotNo, seq: i + 1, combo: c, sets: e.sets, capital, failures }));
      // The bill of materials: what each part cost a set this week and against its list price, and the week's spend on it.
      for (const b of e.bom ?? []) {
        add('lot_bom', {
          run_id: e.runId, lot_no: e.lotNo, station: b.station, list_cents: b.listCents, cost_cents: b.costCents, sets: e.sets,
          spend: Math.round((b.costCents * e.sets) / 100), list_spend: Math.round((b.listCents * e.sets) / 100),
        });
      }
      return out;
    }

    case 'PURCHASE':
      add('purchases', { run_id: e.runId, bought_at: e.at, kind: e.kind, item: e.id, lot_no: e.lotNo, cost: e.cost, bank_after: e.bank, mid_run: e.midRun ? 1 : 0 });
      return out;

    case 'MAINTENANCE':
      add('maintenance_actions', { run_id: e.runId, done_at: e.at, station: e.station, kind: e.kind, lot_no: e.lotNo, cost: e.cost });
      return out;

    case 'HOLIDAY':
      add('holidays', { run_id: e.runId, decided_at: e.at, lot_no: e.lotNo, choice: e.choice, cash: e.cash });
      return out;

    case 'SPIN':
      add('roulette_spins', { run_id: e.runId, spun_at: e.at, lot_no: e.lotNo, bet: e.bet, stake: e.stake, landed: e.landed, delta: e.delta });
      return out;

    case 'RUN_REVIEWED':
      add('run_reviews', {
        run_id: e.runId, grade: e.grade, score: e.score, payout: e.payout, weeks: e.weeks,
        sales: e.money.sales, materials_cost: e.money.materials, wages: e.money.wages, warranty: e.money.warranty, profit: e.money.profit,
        best_week: e.bestWeek, worst_week: e.worstWeek, shutdown_failure_x10: e.shutdownFailureX10,
        top_cause: e.topCause, top_cause_lost: e.topCauseLost, reviewed_at: e.at,
      });
      for (const p of e.parts) add('review_parts', { run_id: e.runId, label: p.label, points: p.points, max_points: p.max });
      return out;
  }
}

/** The time columns (made_at and caught_at are stations, not times). */
const TIME_COLS = new Set(['completed_at', 'bought_at', 'done_at', 'reviewed_at', 'decided_at', 'spun_at']);
export const isTime = (col: string) => TIME_COLS.has(col);
export const keyOf = (table: TableName, row: Row) => TABLES[table].pk.map((c) => row[c]).join('\u0001');

/** INSERT IGNORE for one row: the same row again changes nothing. */
export function insertSql(table: TableName): string {
  const cols = TABLES[table].cols;
  return `INSERT IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
}
export const insertValues = (table: TableName, row: Row): (number | string | Date)[] =>
  TABLES[table].cols.map((c) => (isTime(c) ? new Date(row[c] as number) : row[c]));

// ---- the analytics queries ----------------------------------------------------

/** A column to group by, or a band worked out from the row (the same sum in SQL and here). */
export type Key = string | { as: string; sql: string; js: (r: Row) => number | string };

export interface Query {
  from: TableName;
  keys: readonly Key[];
  /** Columns added up. Each group also has `n`, its number of rows. */
  sums: readonly string[];
  /** Also count the different runs in each group, as `runs`. */
  runs?: boolean;
  where?: { sql: string; js: (r: Row) => boolean };
  /** Instead of groups: the newest rows by this time column, these columns only. */
  newest?: { by: string; limit: number };
}

const n = (r: Row, c: string) => Number(r[c] ?? 0);
const band = (as: string, col: string, size: number, max: number): Key => ({
  as, sql: `LEAST(${col} DIV ${size}, ${max})`, js: (r) => Math.min(Math.floor(n(r, col) / size), max),
});
/** Weeks past this are counted with it, so a marathon run does not stretch every by-week chart. */
export const WEEK_CAP = 40;
const week: Key = { as: 'week', sql: `LEAST(lot_no, ${WEEK_CAP})`, js: (r) => Math.min(n(r, 'lot_no'), WEEK_CAP) };

const LOT_SUMS = [
  'sets', 'good', 'reworked', 'scrapped', 'escapes', 'false_fails', 'faults', 'sales', 'warranty', 'materials_cost', 'wages', 'capital',
  'price', 'unit_cost_cents', 'return_cost', 'failure_x10', 'rolling_x10', 'warned', 'tripped',
  'staff_need', 'staff_workers', 'staff_on_site', 'pay_operators', 'pay_crew', 'pay_robots', 'pay_modules', 'power_draw', 'power_supply',
  'tp_base', 'tp_material_pm', 'tp_automation_pm', 'tp_staffing_pm', 'tp_events_pm', 'tp_giga_pm',
  'rework_pm', 'detect_boost_pm', 'events_active', 'route_len', 'tests_on_line', 'wear_sum', 'serviced',
] as const;
const STATION_SUMS = ['sets', 'defects', 'caught', 'false_fails', 'escapes', 'scrapped', 'wear_weeks', 'rate_ppm', 'mk'] as const;
const PROCESS = { sql: `kind = 'process'`, js: (r: Row) => r.kind === 'process' };

export const ROWSETS = {
  totals: { from: 'lot_details', keys: [], sums: LOT_SUMS, runs: true },
  byWeek: { from: 'lot_details', keys: [week], sums: LOT_SUMS, runs: true },
  byMaterial: { from: 'lot_details', keys: ['material'], sums: LOT_SUMS, runs: true },
  byProduct: { from: 'lot_details', keys: ['product'], sums: LOT_SUMS, runs: true },
  byEventLoad: { from: 'lot_details', keys: [{ as: 'event_load', sql: 'LEAST(events_active, 3)', js: (r) => Math.min(n(r, 'events_active'), 3) }], sums: LOT_SUMS },
  byStaffGap: {
    from: 'lot_details',
    keys: [{
      as: 'gap', sql: 'GREATEST(-3, LEAST(3, CAST(staff_on_site AS SIGNED) - CAST(staff_need AS SIGNED)))',
      js: (r) => Math.max(-3, Math.min(3, n(r, 'staff_on_site') - n(r, 'staff_need'))),
    }],
    sums: LOT_SUMS,
  },
  byTests: { from: 'lot_details', keys: [{ as: 'tests', sql: 'LEAST(tests_on_line, 12)', js: (r) => Math.min(n(r, 'tests_on_line'), 12) }], sums: LOT_SUMS },
  recentLots: { from: 'lot_details', keys: ['run_id', 'lot_no', 'price', 'unit_cost_cents', 'rolling_x10', 'shutdown_x10', 'warn_x10', 'failure_x10', 'capital', 'sets', 'completed_at'], sums: [], newest: { by: 'completed_at', limit: 60 } },
  byStation: { from: 'lot_stations', keys: ['station'], sums: STATION_SUMS },
  byStationKind: { from: 'lot_stations', keys: ['kind'], sums: STATION_SUMS },
  byWear: { from: 'lot_stations', keys: [band('band', 'wear_weeks', 3, 7)], sums: STATION_SUMS, where: PROCESS },
  // (Not SUM(mk): mk is what this one groups by.)
  byMk: { from: 'lot_stations', keys: ['mk'], sums: STATION_SUMS.filter((c) => c !== 'mk'), where: PROCESS },
  byClass: { from: 'lot_classes', keys: ['cls'], sums: ['made', 'caught', 'reworked', 'scrapped', 'escapes'] },
  flow: { from: 'lot_flow', keys: ['made_at', 'caught_at', 'outcome'], sums: ['count'] },
  byCode: { from: 'lot_flow', keys: ['code', 'outcome'], sums: ['count'] },
  byEvent: { from: 'lot_events', keys: ['event_id', 'good_news'], sums: ['sets', 'capital', 'failure_x10'], runs: true },
  servicing: { from: 'lot_maintenance', keys: ['station', 'kind'], sums: [] },
  servicingDay: { from: 'lot_maintenance', keys: ['day_no', 'kind'], sums: [] },
  actions: { from: 'maintenance_actions', keys: ['station', 'kind'], sums: ['cost'] },
  byOption: { from: 'lot_options', keys: ['slot', 'option_id'], sums: ['sets', 'capital', 'failures'] },
  byModule: { from: 'lot_modules', keys: ['module', 'cat', 'active'], sums: ['sets', 'capital', 'failures', 'upkeep'] },
  byModuleCat: { from: 'lot_modules', keys: ['cat'], sums: ['sets', 'capital', 'failures', 'upkeep'], runs: true },
  byPartStation: { from: 'lot_modules', keys: ['station', 'cat'], sums: ['sets', 'failures', 'upkeep'] },
  byTrait: { from: 'lot_modules', keys: ['trait'], sums: ['sets', 'capital', 'failures', 'upkeep'] },
  byCombo: { from: 'lot_combos', keys: ['combo'], sums: ['sets', 'capital', 'failures'], runs: true },
  byBom: { from: 'lot_bom', keys: ['station'], sums: ['sets', 'spend', 'list_spend'], runs: true },
  // Weeks the modules drew more power than the plant supplied (a brownout) against the others.
  byBrownout: {
    from: 'lot_details',
    keys: [{ as: 'brownout', sql: 'IF(power_draw > power_supply, 1, 0)', js: (r) => (n(r, 'power_draw') > n(r, 'power_supply') ? 1 : 0) }],
    sums: LOT_SUMS,
    runs: true,
  },
  plant: { from: 'plant_items', keys: ['kind', 'item'], sums: ['qty'], runs: true },
  plantRuns: { from: 'plant_items', keys: [], sums: [], runs: true },
  purchasesByKind: { from: 'purchases', keys: ['kind', 'mid_run'], sums: ['cost'], runs: true },
  purchasesByItem: { from: 'purchases', keys: ['kind', 'item'], sums: ['cost'] },
  purchasesByWeek: { from: 'purchases', keys: [week], sums: ['cost'], where: { sql: 'mid_run = 1', js: (r) => r.mid_run === 1 } },
  reviews: { from: 'run_reviews', keys: ['grade'], sums: ['score', 'payout', 'weeks', 'sales', 'materials_cost', 'wages', 'warranty', 'profit', 'best_week', 'worst_week', 'shutdown_failure_x10'] },
  causes: { from: 'run_reviews', keys: ['top_cause'], sums: ['top_cause_lost'] },
  scoreParts: { from: 'review_parts', keys: ['label'], sums: ['points', 'max_points'] },
  holidays: { from: 'holidays', keys: ['choice'], sums: ['cash'], runs: true },
  casino: { from: 'roulette_spins', keys: ['bet'], sums: ['stake', 'delta'], runs: true },
} as const satisfies Record<string, Query>;

export type RowsetName = keyof typeof ROWSETS;
export const ROWSET_NAMES = Object.keys(ROWSETS) as RowsetName[];
export type Rowsets = Record<RowsetName, Row[]>;

const keyName = (k: Key) => (typeof k === 'string' ? k : k.as);

/** The SELECT for a query. Every name in it comes from the descriptions above, never from outside. */
export function sqlOf(q: Query): string {
  const where = q.where ? ` WHERE ${q.where.sql}` : '';
  if (q.newest) return `SELECT ${q.keys.map(keyName).join(', ')} FROM ${q.from}${where} ORDER BY ${q.newest.by} DESC LIMIT ${q.newest.limit}`;
  const keys = q.keys.map((k) => (typeof k === 'string' ? k : `${k.sql} AS ${k.as}`));
  const cols = [...keys, 'COUNT(*) AS n', ...q.sums.map((c) => `SUM(${c}) AS ${c}`), ...(q.runs ? ['COUNT(DISTINCT run_id) AS runs'] : [])];
  const group = q.keys.length ? ` GROUP BY ${q.keys.map(keyName).join(', ')}` : '';
  return `SELECT ${cols.join(', ')} FROM ${q.from}${where}${group}`;
}

/** Text columns: everything else the analytics read is a number. */
const TEXT_COLS = new Set(['run_id', 'station', 'item', 'code', 'made_at', 'caught_at', 'option_id', 'event_id', 'top_cause', 'label', 'target', 'cls', 'grade', 'kind', 'material', 'product', 'outcome', 'slot', 'choice', 'bet', 'module', 'cat', 'trait', 'combo']);

/** What the database answered as plain rows: numbers as numbers (SUM comes back as text), times as epoch ms. */
export function cleanRow(raw: Record<string, unknown>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(raw)) out[k] = v instanceof Date ? v.getTime() : TEXT_COLS.has(k) ? String(v ?? '') : Number(v ?? 0);
  return out;
}

/** The same query over rows held in memory. */
export function runQuery(q: Query, rows: readonly Row[]): Row[] {
  const kept = q.where ? rows.filter(q.where.js) : rows;
  if (q.newest) {
    const by = q.newest.by;
    return [...kept].sort((a, b) => n(b, by) - n(a, by)).slice(0, q.newest.limit).map((r) => Object.fromEntries(q.keys.map((k) => [keyName(k), r[keyName(k)]])));
  }
  const groups = new Map<string, { out: Row; runs: Set<string | number> }>();
  for (const r of kept) {
    const vals = q.keys.map((k) => (typeof k === 'string' ? r[k] : k.js(r)));
    const id = vals.join('\u0001');
    let g = groups.get(id);
    if (!g) {
      g = { out: { ...Object.fromEntries(q.keys.map((k, i) => [keyName(k), vals[i]])), n: 0, ...Object.fromEntries(q.sums.map((c) => [c, 0])) }, runs: new Set() };
      groups.set(id, g);
    }
    (g.out.n as number)++;
    for (const c of q.sums) (g.out[c] as number) += n(r, c);
    g.runs.add(r.run_id);
  }
  // No rows and nothing to group by: SQL still answers one row of zeros.
  if (groups.size === 0 && q.keys.length === 0) return [{ n: 0, ...Object.fromEntries(q.sums.map((c) => [c, 0])), ...(q.runs ? { runs: 0 } : {}) }];
  return [...groups.values()].map((g) => (q.runs ? { ...g.out, runs: g.runs.size } : g.out));
}

/** What /api/analytics answers. */
export interface Analytics {
  generatedAt: number;
  rows: Rowsets;
  /** Every event the MES was sent, by type: how much of each it has on record. */
  eventLog: { type: string; n: number }[];
  /** Rows in each detail table. */
  tables: { table: string; rows: number }[];
}

/** Rowsets in a fixed order (the newest-first ones as asked, the grouped ones by their keys), so two stores can be compared. */
export function sortRows(name: RowsetName, rows: Row[]): Row[] {
  const q: Query = ROWSETS[name];
  if (q.newest) return rows;
  const keys = q.keys.map(keyName);
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const x = a[k], y = b[k];
      if (x === y) continue;
      return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    }
    return 0;
  });
}
