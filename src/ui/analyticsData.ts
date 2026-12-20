// The analytics pages of the MES dashboard, as data: what /api/analytics answers
// (the grouped sums of the detail tables, server/mes/detailTables.ts) turned into
// sections of stat tiles and chart descriptions. No drawing here: Analytics.tsx
// draws whatever this describes, and the tests count and check it.

import { RIVAL, parseTune, treeFor } from '../factory/rivals.ts';
import { CATEGORY, COMBOS, MODULE, TRAIT, type ModuleCategory, type TraitId } from '../factory/modules.ts';
import {
  BOSS_LEVELS, CLASS_LABEL, DEFECT_LABEL, EVENT, GIGA, MATERIAL, OPTION, PRODUCT, ROBOT, ROLE, SLOTS, STATION, UPGRADE,
  type DefectClass, type EventId, type GigaId, type MaterialId, type ProductId, type RobotId, type RoleId, type UpgradeId,
} from '../factory/content.ts';

export type Row = Record<string, number | string>;
/** Mirrors server/mes/detailTables.ts (the API contract). */
export interface AnalyticsData {
  generatedAt: number;
  rows: Record<string, Row[]>;
  eventLog: { type: string; n: number }[];
  tables: { table: string; rows: number }[];
}

/** How a number is written: a count, dollars, dollars and cents, a percentage, a factor. */
export type Fmt = 'int' | 'usd' | 'usd2' | 'pct' | 'x' | 'num1';

export interface Stat {
  label: string;
  value: string;
  sub: string;
}
export interface BarRow {
  label: string;
  value: number;
  /** A second fact for the tooltip and the table view. */
  note?: string;
}
export type Chart = { title: string; sub: string } & (
  /** `whole`: the values are shares of a whole, so a full bar is 100% (else the longest bar is the largest value). */
  | { type: 'bars'; rows: BarRow[]; fmt: Fmt; whole?: boolean }
  | {
      type: 'trend'; kind: 'line' | 'bars' | 'stack'; x: string[]; xTitle: string; fmt: Fmt;
      series: { name: string; values: number[] }[];
      /** A limit or an average, drawn dashed across the plot. */
      ref?: { value: number; label: string };
      /** The series are the four ways a set ends: drawn in the status colours, each named. */
      outcomes?: boolean;
    }
  | { type: 'share'; parts: { name: string; value: number }[]; fmt: Fmt; outcomes?: boolean }
  | { type: 'heat'; rows: string[]; cols: string[]; cells: number[][]; rowTitle: string; colTitle: string }
  | { type: 'table'; head: string[]; body: string[][] }
);
export interface Section {
  id: string;
  title: string;
  sub: string;
  stats: Stat[];
  charts: Chart[];
}

// ---- small helpers ------------------------------------------------------------

const n = (r: Row | undefined, c: string) => Number(r?.[c] ?? 0);
const div = (a: number, b: number) => (b === 0 ? 0 : a / b);
const pct = (a: number, b: number) => Math.round(1000 * div(a, b)) / 10;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const sum = (rows: readonly Row[], c: string) => rows.reduce((s, r) => s + n(r, c), 0);
const by = (rows: readonly Row[], c: string) => [...rows].sort((a, b) => n(a, c) - n(b, c));
const top = (rows: BarRow[], count = 10) => [...rows].sort((a, b) => b.value - a.value).slice(0, count);

export const fmt: Record<Fmt, (v: number) => string> = {
  int: (v) => Math.round(v).toLocaleString('en-US'),
  usd: (v) => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`,
  usd2: (v) => `${v < 0 ? '−' : ''}$${Math.abs(v).toFixed(2)}`,
  pct: (v) => `${r1(v)}%`,
  x: (v) => `${r2(v)}×`,
  num1: (v) => String(r1(v)),
};

const station = (id: string) => STATION[id]?.name ?? id;
/** 'CNC:ab' (a plant's paths) or 'CNC:2b' (a purchase) in words. */
const tuneName = (id: string) => {
  const [st, t] = id.split(':');
  const one = parseTune(id);
  if (one) { const l = treeFor(STATION[one.station])[one.level - 1]; return `${station(st)} Lv ${one.level}: ${l[one.path].name}`; }
  return STATION[st] && t ? `${station(st)}: ${[...t].map((c, i) => treeFor(STATION[st])[i]?.[c as 'a' | 'b']?.name ?? c).join(' › ')}` : id;
};
const material = (id: string) => MATERIAL[id as MaterialId]?.name ?? id;
const product = (id: string) => PRODUCT[id as ProductId]?.name ?? id;
const cls = (id: string) => CLASS_LABEL[id as DefectClass] ?? id;
const itemName = (kind: string, id: string): string =>
  kind === 'level' ? (UPGRADE[id as UpgradeId]?.name ?? id)
  : kind === 'station' || kind === 'mk' ? station(id)
  : kind === 'crew' ? (ROLE[id as RoleId]?.name ?? id)
  : kind === 'robot' ? (ROBOT[id as RobotId]?.name ?? id)
  : kind === 'material' ? material(id)
  : kind === 'option' ? (OPTION[id]?.name ?? id)
  : kind === 'giga' ? (GIGA[id as GigaId]?.name ?? id)
  : kind === 'product' ? product(id)
  : kind === 'hire' || kind === 'workers' ? 'Operator'
  : kind === 'module' || kind === 'fitted' ? (MODULE[id]?.name ?? id)
  : kind === 'slot' || kind === 'slots' ? 'Part capacity'
  : kind === 'rival' ? (RIVAL[id] ? `${RIVAL[id].name} (for ${station(RIVAL[id].of)})` : id)
  : kind === 'tune' ? tuneName(id)
  : kind === 'boss' ? (BOSS_LEVELS[Number(id) - 1]?.name ?? `Boss ${id}`)
  : id;
const KIND_NAME: Record<string, string> = {
  level: 'Improvements', station: 'Stations', mk: 'Machine tiers', crew: 'Crew', robot: 'Robots', material: 'Materials', option: 'Part options',
  giga: 'Giga projects', product: 'Products', hire: 'Operators', workers: 'Operators', module: 'Parts', slot: 'Part capacity', rival: 'Rival stations', tune: 'Upgrade paths', boss: 'Bosses',
};
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const OUTCOME_NAMES = ['Good first time', 'Reworked', 'Scrapped', 'Returned'];

/** The sections of the analytics, in tab order. Every figure comes from the detail tables. */
export function buildSections(a: AnalyticsData): Section[] {
  const R = (name: string) => a.rows[name] ?? [];
  const tot = R('totals')[0];
  const weeks = by(R('byWeek'), 'week');
  const wx = weeks.map((w) => (n(w, 'week') >= 40 ? '40+' : String(n(w, 'week'))));
  /** A column of the by-week rows as the average of a week. */
  const perWeek = (c: string, scale = 1) => weeks.map((w) => r2(div(n(w, c), n(w, 'n')) * scale));
  const lots = n(tot, 'n');
  const sets = n(tot, 'sets');
  const shipped = n(tot, 'good') + n(tot, 'reworked');
  const costs = n(tot, 'materials_cost') + n(tot, 'wages') + n(tot, 'warranty');
  const realFaults = n(tot, 'faults') - n(tot, 'false_fails');
  const stations = R('byStation');
  const process = stations.filter((s) => STATION[String(s.station)]?.kind === 'process');
  const tests = stations.filter((s) => STATION[String(s.station)]?.kind === 'test');
  const scrapCost = n(tot, 'scrapped') * div(n(tot, 'materials_cost'), sets);
  const recent = [...R('recentLots')].reverse();
  const rx = recent.map((_, i) => String(i + 1));

  // ---- money ----
  const money: Section = {
    id: 'money', title: 'Money', sub: 'Every week\u2019s sales and what they cost: parts and materials, wages and returns.',
    stats: [
      { label: 'Sales', value: fmt.usd(n(tot, 'sales')), sub: `${fmt.int(shipped)} sets shipped` },
      { label: 'Parts & materials', value: fmt.usd(n(tot, 'materials_cost')), sub: `${fmt.pct(pct(n(tot, 'materials_cost'), n(tot, 'sales')))} of sales` },
      { label: 'Wages', value: fmt.usd(n(tot, 'wages')), sub: `${fmt.usd2(div(n(tot, 'wages'), sets))} a set started` },
      { label: 'Returns paid', value: fmt.usd(n(tot, 'warranty')), sub: `${fmt.int(n(tot, 'escapes'))} sets came back` },
      { label: 'Net margin', value: fmt.pct(pct(n(tot, 'capital'), n(tot, 'sales'))), sub: `${fmt.usd(n(tot, 'capital'))} kept of ${fmt.usd(n(tot, 'sales'))}` },
      { label: 'Profit per set started', value: fmt.usd2(div(n(tot, 'capital'), sets)), sub: `${fmt.int(sets)} sets started` },
      { label: 'Cost of poor quality', value: fmt.usd(n(tot, 'warranty') + scrapCost), sub: 'returns paid + parts of scrapped sets' },
      { label: 'Average selling price', value: fmt.usd2(div(n(tot, 'sales'), shipped)), sub: `parts ${fmt.usd2(div(n(tot, 'materials_cost'), sets))} a set` },
    ],
    charts: [
      {
        type: 'share', title: 'Where a dollar of sales goes', sub: 'All weeks on record', fmt: 'usd',
        parts: [
          { name: 'Parts & materials', value: n(tot, 'materials_cost') }, { name: 'Wages', value: n(tot, 'wages') },
          { name: 'Returns', value: n(tot, 'warranty') }, { name: 'Profit', value: Math.max(0, n(tot, 'sales') - costs) },
        ],
      },
      { type: 'trend', kind: 'bars', title: 'Profit by week of the run', sub: 'Average profit of a week, by how far into its run it was', x: wx, xTitle: 'Week of the run', fmt: 'usd', series: [{ name: 'Profit', values: perWeek('capital') }] },
      {
        type: 'trend', kind: 'stack', title: 'Costs by week of the run', sub: 'Average week: what was spent', x: wx, xTitle: 'Week of the run', fmt: 'usd',
        series: [{ name: 'Parts & materials', values: perWeek('materials_cost') }, { name: 'Wages', values: perWeek('wages') }, { name: 'Returns', values: perWeek('warranty') }],
      },
      {
        type: 'trend', kind: 'line', title: 'Price and cost of a set', sub: 'What a set sold for and what its parts cost, by week of the run', x: wx, xTitle: 'Week of the run', fmt: 'usd2',
        series: [{ name: 'Selling price', values: perWeek('price') }, { name: 'Parts & materials', values: perWeek('unit_cost_cents', 0.01) }],
      },
      { type: 'bars', title: 'Profit by product', sub: 'Every week of every run added up', fmt: 'usd', rows: top(R('byProduct').map((p) => ({ label: product(String(p.product)), value: n(p, 'capital'), note: `${n(p, 'runs')} runs, ${n(p, 'n')} weeks` }))) },
      { type: 'bars', title: 'Profit per set by material', sub: 'Profit of the weeks on each board material, over the sets they started', fmt: 'usd2', rows: top(R('byMaterial').map((m) => ({ label: material(String(m.material)), value: r2(div(n(m, 'capital'), n(m, 'sets'))), note: `${n(m, 'n')} weeks` }))) },
      {
        type: 'trend', kind: 'stack', title: 'Payroll by week of the run', sub: 'Average week: operators, crew and robot upkeep', x: wx, xTitle: 'Week of the run', fmt: 'usd',
        series: [{ name: 'Operators', values: perWeek('pay_operators') }, { name: 'Crew', values: perWeek('pay_crew') }, { name: 'Robots', values: perWeek('pay_robots') }],
      },
      { type: 'trend', kind: 'line', title: 'Profit of the last weeks made', sub: `The newest ${recent.length} weeks the MES was sent, oldest first`, x: rx, xTitle: 'Weeks, oldest to newest', fmt: 'usd', series: [{ name: 'Profit', values: recent.map((l) => n(l, 'capital')) }] },
    ],
  };

  // ---- quality ----
  const classes = R('byClass');
  const codes = R('byCode');
  const codeRows = (outcome: string) => top(codes.filter((c) => c.outcome === outcome).map((c) => ({ label: DEFECT_LABEL[String(c.code)] ?? String(c.code), value: n(c, 'count') })), 8);
  const flow = R('flow');
  const makers = top(process.map((s) => ({ label: String(s.station), value: n(s, 'defects') })).filter((s) => s.value > 0), 8).map((s) => s.label);
  const catcherIds = [...new Set(flow.map((f) => String(f.caught_at)))].sort((x, y) => sum(flow.filter((f) => f.caught_at === y), 'count') - sum(flow.filter((f) => f.caught_at === x), 'count')).slice(0, 8);
  const byTests = by(R('byTests'), 'tests');
  const warnedPct = pct(n(tot, 'warned'), lots);
  const quality: Section = {
    id: 'quality', title: 'Quality', sub: 'How sets ended, which faults were caught and which reached a customer.',
    stats: [
      { label: 'Faults per 100 sets', value: fmt.num1(100 * div(realFaults, sets)), sub: `${fmt.int(realFaults)} real faults in ${fmt.int(sets)} sets` },
      { label: 'Caught before shipping', value: fmt.pct(pct(realFaults - n(tot, 'escapes'), realFaults)), sub: `${fmt.int(n(tot, 'escapes'))} faults reached a customer` },
      { label: 'Rework saves', value: fmt.pct(pct(n(tot, 'reworked'), n(tot, 'reworked') + n(tot, 'scrapped'))), sub: `${fmt.int(n(tot, 'reworked'))} saved, ${fmt.int(n(tot, 'scrapped'))} scrapped` },
      { label: 'Good sets failed by a test', value: fmt.pct(pct(n(tot, 'false_fails'), sets)), sub: `${fmt.int(n(tot, 'false_fails'))} false fails` },
      { label: 'Weeks under warning', value: fmt.pct(warnedPct), sub: `${fmt.int(n(tot, 'warned'))} of ${fmt.int(lots)} weeks over the warning limit` },
      { label: 'Average failure rate', value: fmt.pct(div(n(tot, 'failure_x10'), lots) / 10), sub: `shutdown limit ${fmt.pct(div(sum(recent, 'shutdown_x10'), recent.length) / 10)}` },
      { label: 'Sets scrapped', value: fmt.pct(pct(n(tot, 'scrapped'), sets)), sub: `${fmt.int(n(tot, 'scrapped'))} of ${fmt.int(sets)} sets started` },
      { label: 'Sets returned', value: fmt.pct(pct(n(tot, 'escapes'), sets)), sub: `each costs ${fmt.usd2(div(n(tot, 'return_cost'), lots))} on average` },
    ],
    charts: [
      {
        type: 'trend', kind: 'stack', outcomes: true, title: 'How sets ended, by week of the run', sub: 'Share of the sets started in that week', x: wx, xTitle: 'Week of the run', fmt: 'pct',
        series: [['good', 0], ['reworked', 1], ['scrapped', 2], ['escapes', 3]].map(([c, i]) => ({ name: OUTCOME_NAMES[i as number], values: weeks.map((w) => pct(n(w, c as string), n(w, 'sets'))) })),
      },
      {
        type: 'trend', kind: 'line', title: 'Failure rate by week of the run', sub: 'Scrapped and returned sets, average of the weeks', x: wx, xTitle: 'Week of the run', fmt: 'pct',
        series: [{ name: 'Failure rate', values: perWeek('failure_x10', 0.1) }, { name: 'Three-week rate', values: perWeek('rolling_x10', 0.1) }],
        ref: recent.length ? { value: r1(div(sum(recent, 'shutdown_x10'), recent.length) / 10), label: 'Shutdown limit' } : undefined,
      },
      { type: 'bars', title: 'Faults by kind', sub: 'Defect classes, by how many sets picked one up', fmt: 'int', rows: top(classes.map((c) => ({ label: cls(String(c.cls)), value: n(c, 'made'), note: `${n(c, 'escapes')} reached a customer` }))) },
      { type: 'bars', title: 'Share that reached a customer, by kind of fault', sub: 'Of the faults of each class, the ones no test caught', fmt: 'pct', whole: true, rows: top(classes.filter((c) => n(c, 'made') >= 3).map((c) => ({ label: cls(String(c.cls)), value: pct(n(c, 'escapes'), n(c, 'made')), note: `${n(c, 'escapes')} of ${n(c, 'made')}` }))) },
      { type: 'bars', title: 'Share saved by rework, by kind of fault', sub: 'Of the faults a test caught, the sets that shipped after rework', fmt: 'pct', whole: true, rows: top(classes.filter((c) => n(c, 'caught') >= 3).map((c) => ({ label: cls(String(c.cls)), value: pct(n(c, 'reworked'), n(c, 'caught')), note: `${n(c, 'reworked')} of ${n(c, 'caught')}` }))) },
      { type: 'bars', title: 'Faults customers found', sub: 'The defects that were returned most', fmt: 'int', rows: codeRows('ESCAPED') },
      { type: 'bars', title: 'Faults that ended in scrap', sub: 'Caught, and not saved', fmt: 'int', rows: codeRows('SCRAPPED') },
      {
        type: 'trend', kind: 'line', title: 'Three-week failure rate, last weeks made', sub: 'What the shutdown rule watches, against the limit it trips at', x: rx, xTitle: 'Weeks, oldest to newest', fmt: 'pct',
        series: [{ name: 'Three-week failure rate', values: recent.map((l) => n(l, 'rolling_x10') / 10) }],
        ref: recent.length ? { value: r1(div(sum(recent, 'shutdown_x10'), recent.length) / 10), label: 'Shutdown limit' } : undefined,
      },
      { type: 'trend', kind: 'bars', title: 'Returns by how many test stations the line had', sub: 'Sets returned by customers, as a share of the sets started', x: byTests.map((t) => (n(t, 'tests') >= 12 ? '12+' : String(n(t, 'tests')))), xTitle: 'Test stations on the line', fmt: 'pct', series: [{ name: 'Returned', values: byTests.map((t) => pct(n(t, 'escapes'), n(t, 'sets'))) }] },
      {
        type: 'heat', title: 'Where faults are made and what catches them', sub: 'Sets, for the eight stations that made the most faults; the darker, the more', rowTitle: 'Made at', colTitle: 'Caught by',
        rows: makers.map(station), cols: catcherIds.map((c) => (c === '' ? 'Nothing (returned)' : station(c))),
        cells: makers.map((m) => catcherIds.map((c) => sum(flow.filter((f) => f.made_at === m && f.caught_at === c), 'count'))),
      },
    ],
  };

  // ---- stations ----
  const wear = by(R('byWear'), 'band');
  const mk = by(R('byMk'), 'mk');
  const stationsSection: Section = {
    id: 'stations', title: 'Stations', sub: 'Every station in every week it stood on a line: what it made, what it caught and how worn it was.',
    stats: [
      { label: 'Stations on a line', value: fmt.num1(div(n(tot, 'route_len'), lots)), sub: 'average week' },
      { label: 'Test stations on a line', value: fmt.num1(div(n(tot, 'tests_on_line'), lots)), sub: 'average week' },
      { label: 'Wear per station', value: `${fmt.num1(div(n(tot, 'wear_sum'), n(tot, 'route_len')))} wk`, sub: 'weeks since new or since a service' },
      { label: 'Station-weeks on record', value: fmt.int(sum(stations, 'n')), sub: `${stations.length} different stations` },
    ],
    charts: [
      { type: 'bars', title: 'Defect rate by station', sub: 'Sets that picked up a defect there, of the sets it saw (the 12 worst)', fmt: 'pct', rows: top(process.filter((s) => n(s, 'sets') > 0).map((s) => ({ label: station(String(s.station)), value: pct(n(s, 'defects'), n(s, 'sets')), note: `${n(s, 'defects')} of ${n(s, 'sets')} sets` })), 12) },
      { type: 'bars', title: 'What each test caught', sub: 'Real defects stopped at each test station', fmt: 'int', rows: top(stations.map((s) => ({ label: station(String(s.station)), value: n(s, 'caught') })).filter((s) => s.value > 0), 12) },
      { type: 'bars', title: 'Good sets a test failed', sub: 'False fails, of the sets each test station saw', fmt: 'pct', rows: top(tests.filter((s) => n(s, 'sets') > 0).map((s) => ({ label: station(String(s.station)), value: pct(n(s, 'false_fails'), n(s, 'sets')), note: `${n(s, 'false_fails')} of ${n(s, 'sets')}` })), 12) },
      { type: 'bars', title: 'Where returned sets came from', sub: 'Defects made at each station that no test caught', fmt: 'int', rows: top(process.map((s) => ({ label: station(String(s.station)), value: n(s, 'escapes') })).filter((s) => s.value > 0), 12) },
      { type: 'bars', title: 'Most worn stations', sub: 'Average weeks of wear a station carried into a week', fmt: 'num1', rows: top(stations.filter((s) => STATION[String(s.station)]?.kind !== 'aid').map((s) => ({ label: station(String(s.station)), value: r1(div(n(s, 'wear_weeks'), n(s, 'n'))) })), 12) },
      { type: 'trend', kind: 'bars', title: 'Defect rate by wear', sub: 'Process stations: defects per 100 sets, by weeks of wear', x: wear.map((w) => (n(w, 'band') >= 7 ? '21+' : `${n(w, 'band') * 3}-${n(w, 'band') * 3 + 2}`)), xTitle: 'Weeks of wear', fmt: 'pct', series: [{ name: 'Defect rate', values: wear.map((w) => pct(n(w, 'defects'), n(w, 'sets'))) }] },
      { type: 'trend', kind: 'bars', title: 'Defect rate by machine tier', sub: 'Process stations: defects per 100 sets on Mk I, II and III machines', x: mk.map((m) => `Mk ${['', 'I', 'II', 'III'][n(m, 'mk')] ?? n(m, 'mk')}`), xTitle: 'Machine tier', fmt: 'pct', series: [{ name: 'Defect rate', values: mk.map((m) => pct(n(m, 'defects'), n(m, 'sets'))) }] },
      {
        type: 'table', title: 'Expected and seen', sub: 'The defect chance the line gave each station against what it did (the 12 with the most sets)',
        head: ['Station', 'Station-weeks', 'Sets', 'Expected', 'Seen', 'Defects', 'Avg. wear'],
        body: [...process].sort((x, y) => n(y, 'sets') - n(x, 'sets')).slice(0, 12).map((s) => [
          station(String(s.station)), fmt.int(n(s, 'n')), fmt.int(n(s, 'sets')), fmt.pct(div(n(s, 'rate_ppm'), n(s, 'n')) / 10_000), fmt.pct(pct(n(s, 'defects'), n(s, 'sets'))), fmt.int(n(s, 'defects')), fmt.num1(div(n(s, 'wear_weeks'), n(s, 'n'))),
        ]),
      },
    ],
  };

  // ---- materials and the build spec ----
  const mats = R('byMaterial');
  const options = R('byOption');
  const materials: Section = {
    id: 'materials', title: 'Materials & spec', sub: 'The board material picked each week and the part chosen for every slot of the build spec.',
    stats: [
      { label: 'Materials used', value: String(mats.length), sub: mats.length ? `most weeks: ${material(String([...mats].sort((x, y) => n(y, 'n') - n(x, 'n'))[0].material))}` : 'none yet' },
      { label: 'Part options used', value: String(options.length), sub: `over ${SLOTS.length} slots` },
      { label: 'Parts cost of a set', value: fmt.usd2(div(n(tot, 'unit_cost_cents'), lots) / 100), sub: 'parts and materials, average week' },
      { label: 'Rework success', value: fmt.pct(div(n(tot, 'rework_pm'), lots) / 10), sub: 'the line\u2019s chance of saving a caught set, average week' },
    ],
    charts: [
      { type: 'bars', title: 'Weeks on each material', sub: 'How often each board material was picked', fmt: 'int', rows: top(mats.map((m) => ({ label: material(String(m.material)), value: n(m, 'n'), note: `${n(m, 'runs')} runs` }))) },
      { type: 'bars', title: 'Failure rate by material', sub: 'Scrapped and returned sets, of the sets started', fmt: 'pct', rows: top(mats.map((m) => ({ label: material(String(m.material)), value: pct(n(m, 'scrapped') + n(m, 'escapes'), n(m, 'sets')) }))) },
      { type: 'bars', title: 'Sets a week by material', sub: 'Average lot size on each board material', fmt: 'num1', rows: top(mats.map((m) => ({ label: material(String(m.material)), value: r1(div(n(m, 'sets'), n(m, 'n'))) }))) },
      { type: 'bars', title: 'Parts cost of a set by material', sub: 'Parts and materials of one set, average of the weeks', fmt: 'usd2', rows: top(mats.map((m) => ({ label: material(String(m.material)), value: r2(div(n(m, 'unit_cost_cents'), n(m, 'n')) / 100) }))) },
      {
        type: 'table', title: 'Every part option used', sub: 'For each slot: how many weeks an option was on the line, and how those weeks went',
        head: ['Slot', 'Option', 'Weeks', 'Profit a set', 'Failure rate'],
        body: [...options]
          .sort((x, y) => String(x.slot).localeCompare(String(y.slot)) || n(y, 'n') - n(x, 'n'))
          .map((o) => [SLOTS.find((s) => s.id === o.slot)?.name ?? String(o.slot), OPTION[String(o.option_id)]?.name ?? String(o.option_id), fmt.int(n(o, 'n')), fmt.usd2(div(n(o, 'capital'), n(o, 'sets'))), fmt.pct(pct(n(o, 'failures'), n(o, 'sets')))]),
      },
    ],
  };

  // ---- people and robots ----
  const gaps = by(R('byStaffGap'), 'gap');
  const short = sum(gaps.filter((g) => n(g, 'gap') < 0), 'n');
  const plant = R('plant');
  const plantRuns = n(R('plantRuns')[0], 'runs');
  const owned = (kind: string) => top(plant.filter((p) => p.kind === kind).map((p) => ({ label: itemName(kind, String(p.item)), value: pct(n(p, 'runs'), plantRuns), note: `${n(p, 'runs')} of ${plantRuns} runs, ${r1(div(n(p, 'qty'), n(p, 'n')))} each` })), 12);
  const people: Section = {
    id: 'people', title: 'People & robots', sub: 'Operators needed and on site, what the payroll cost, and what moved the weekly lot size.',
    stats: [
      { label: 'Short-handed weeks', value: fmt.pct(pct(short, lots)), sub: `${fmt.int(short)} of ${fmt.int(lots)} weeks had fewer operators than the line needs` },
      { label: 'Wages per set', value: fmt.usd2(div(n(tot, 'wages'), sets)), sub: 'operators, crew and robot upkeep' },
      { label: 'Operators on site', value: fmt.num1(div(n(tot, 'staff_on_site'), lots)), sub: `the line needs ${fmt.num1(div(n(tot, 'staff_need'), lots))} on average` },
      { label: 'Sets a week', value: fmt.num1(div(sets, lots)), sub: `base lot ${fmt.num1(div(n(tot, 'tp_base'), lots))}` },
    ],
    charts: [
      {
        type: 'trend', kind: 'line', title: 'Operators needed and on site', sub: 'Average week, by week of the run', x: wx, xTitle: 'Week of the run', fmt: 'num1',
        series: [{ name: 'Needed', values: perWeek('staff_need') }, { name: 'On site', values: perWeek('staff_on_site') }],
      },
      {
        type: 'trend', kind: 'bars', title: 'Failure rate by staffing', sub: 'Operators on site minus operators needed', x: gaps.map((g) => (n(g, 'gap') <= -3 ? '−3 or fewer' : n(g, 'gap') >= 3 ? '+3 or more' : `${n(g, 'gap') > 0 ? '+' : n(g, 'gap') < 0 ? '−' : ''}${Math.abs(n(g, 'gap'))}`)),
        xTitle: 'Operators over (+) or short (−)', fmt: 'pct', series: [{ name: 'Failure rate', values: gaps.map((g) => pct(n(g, 'scrapped') + n(g, 'escapes'), n(g, 'sets'))) }],
      },
      {
        type: 'trend', kind: 'line', title: 'What moved the lot size', sub: 'Each factor on the base lot, average week (1× = no effect)', x: wx, xTitle: 'Week of the run', fmt: 'x',
        series: [{ name: 'Staffing', values: perWeek('tp_staffing_pm', 0.001) }, { name: 'Automation', values: perWeek('tp_automation_pm', 0.001) }, { name: 'Events', values: perWeek('tp_events_pm', 0.001) }, { name: 'Material', values: perWeek('tp_material_pm', 0.001) }],
      },
      { type: 'trend', kind: 'bars', title: 'Sets a week, by week of the run', sub: 'Average lot size', x: wx, xTitle: 'Week of the run', fmt: 'num1', series: [{ name: 'Sets', values: perWeek('sets') }] },
      { type: 'bars', title: 'Crew on the payroll', sub: 'Share of runs that had each role', fmt: 'pct', whole: true, rows: owned('crew') },
      { type: 'bars', title: 'Robots on the floor', sub: 'Share of runs that had each robot', fmt: 'pct', whole: true, rows: owned('robot') },
    ],
  };

  // ---- events and upkeep ----
  const events = R('byEvent');
  const load = by(R('byEventLoad'), 'event_load');
  const quiet = load.find((l) => n(l, 'event_load') === 0);
  const quietProfit = div(n(quiet, 'capital'), n(quiet, 'n'));
  const servicing = R('servicing');
  const days = R('servicingDay');
  const actions = R('actions');
  const eventName = (id: string) => EVENT[id as EventId]?.name ?? id;
  const holidays = R('holidays');
  const casino = R('casino');
  const holidayCount = sum(holidays, 'n');
  const choiceName: Record<string, string> = { casino: 'Went to the casino', cash: 'Took the cash prize', hr: 'HR said no (cash)' };
  const upkeep: Section = {
    id: 'events', title: 'Events & upkeep', sub: 'The weekly events (tariffs, breakdowns, rush orders...) and the repairs and services done about them.',
    stats: [
      { label: 'Weeks with an event', value: fmt.pct(pct(lots - n(quiet, 'n'), lots)), sub: `${fmt.int(lots - n(quiet, 'n'))} of ${fmt.int(lots)} weeks` },
      { label: 'Servicer jobs', value: fmt.int(sum(servicing, 'n')), sub: `${fmt.int(sum(servicing.filter((s) => s.kind === 'repair'), 'n'))} repairs, ${fmt.int(sum(servicing.filter((s) => s.kind === 'service'), 'n'))} services` },
      { label: 'Paid upkeep', value: fmt.usd(sum(actions, 'cost')), sub: `${fmt.int(sum(actions, 'n'))} repairs and services the plant manager called in` },
      { label: 'A quiet week earns', value: fmt.usd(quietProfit), sub: 'average profit of a week with no event' },
      { label: 'Company holidays', value: fmt.int(holidayCount), sub: `${fmt.int(n(holidays.find((h) => h.choice === 'casino'), 'n'))} went to the casino` },
      { label: 'Casino net', value: fmt.usd(sum(casino, 'delta')), sub: `${fmt.int(sum(casino, 'n'))} spins, ${fmt.usd(sum(casino, 'stake'))} staked` },
      { label: 'Holiday cash paid', value: fmt.usd(sum(holidays, 'cash')), sub: 'the cash prize, asked for or HR\u2019s' },
      { label: 'House edge seen', value: fmt.pct(pct(-sum(casino, 'delta'), sum(casino, 'stake'))), sub: 'of every dollar staked (single zero: 2.7%)' },
    ],
    charts: [
      { type: 'bars', title: 'Events by weeks they lasted', sub: 'How many weeks each event was going on', fmt: 'int', rows: top(events.map((e) => ({ label: eventName(String(e.event_id)), value: n(e, 'n'), note: `${n(e, 'runs')} runs` })), 12) },
      { type: 'bars', title: 'What a week earns under each event', sub: `Average profit of the weeks it was on (a quiet week: ${fmt.usd(quietProfit)})`, fmt: 'usd', rows: top(events.filter((e) => n(e, 'n') >= 2).map((e) => ({ label: eventName(String(e.event_id)), value: Math.round(div(n(e, 'capital'), n(e, 'n'))), note: `${n(e, 'n')} weeks` })), 12) },
      { type: 'bars', title: 'Failure rate under each event', sub: 'Average failure rate of the weeks it was on', fmt: 'pct', rows: top(events.filter((e) => n(e, 'n') >= 2).map((e) => ({ label: eventName(String(e.event_id)), value: r1(div(n(e, 'failure_x10'), n(e, 'n')) / 10), note: `${n(e, 'n')} weeks` })), 12) },
      {
        type: 'trend', kind: 'bars', title: 'Profit by how much was going on', sub: 'Average profit of a week, by the number of events on at once', x: load.map((l) => (n(l, 'event_load') >= 3 ? '3+' : String(n(l, 'event_load')))), xTitle: 'Events going on', fmt: 'usd',
        series: [{ name: 'Profit', values: load.map((l) => Math.round(div(n(l, 'capital'), n(l, 'n')))) }],
      },
      { type: 'bars', title: 'Stations the servicers worked on', sub: 'Repairs and services after a week, by station', fmt: 'int', rows: top([...new Set(servicing.map((s) => String(s.station)))].map((id) => ({ label: station(id), value: sum(servicing.filter((s) => s.station === id), 'n') })), 12) },
      {
        type: 'trend', kind: 'stack', title: 'The servicers\u2019 week', sub: 'Jobs done on each day', x: DAYS.slice(0, 5), xTitle: 'Day', fmt: 'int',
        series: ['repair', 'service'].map((k) => ({ name: k === 'repair' ? 'Repairs' : 'Services', values: DAYS.slice(0, 5).map((_, d) => sum(days.filter((x) => n(x, 'day_no') === d && x.kind === k), 'n')) })),
      },
      { type: 'share', title: 'What the company did on holiday', sub: 'Every company holiday: the casino, the cash prize, or HR\u2019s no', fmt: 'int', parts: ['casino', 'cash', 'hr'].map((c) => ({ name: choiceName[c], value: n(holidays.find((h) => h.choice === c), 'n') })) },
      { type: 'bars', title: 'The casino by bet', sub: 'What each kind of bet won or lost the bank, all spins', fmt: 'usd', rows: top(casino.map((c) => ({ label: String(c.bet).replace(/-/g, ' '), value: n(c, 'delta'), note: `${n(c, 'n')} spins, ${fmt.usd(n(c, 'stake'))} staked` })), 12) },
      { type: 'bars', title: 'Paid repairs and services by station', sub: 'What the plant manager spent calling the crew in', fmt: 'usd', rows: top([...new Set(actions.map((s) => String(s.station)))].map((id) => ({ label: station(id), value: sum(actions.filter((s) => s.station === id), 'cost'), note: `${sum(actions.filter((s) => s.station === id), 'n')} jobs` })), 12) },
    ],
  };

  // ---- the shop and the plant ----
  const buys = R('purchasesByKind');
  const items = R('purchasesByItem');
  const buyWeeks = by(R('purchasesByWeek'), 'week');
  const spent = sum(buys, 'cost');
  const midRun = sum(buys.filter((b) => n(b, 'mid_run') === 1), 'cost');
  const kinds = [...new Set(buys.map((b) => String(b.kind)))];
  const shop: Section = {
    id: 'shop', title: 'Shop & plant', sub: 'What was bought, when, and what the plants that ran were made of.',
    stats: [
      { label: 'Spent in the shop', value: fmt.usd(spent), sub: `${fmt.int(sum(buys, 'n'))} purchases` },
      { label: 'Bought mid-run', value: fmt.pct(pct(midRun, spent)), sub: `${fmt.usd(midRun)} while the line was running` },
      { label: 'Average purchase', value: fmt.usd(div(spent, sum(buys, 'n'))), sub: `${items.length} different things bought` },
      { label: 'Plants on record', value: fmt.int(plantRuns), sub: 'runs that reported what they were made of' },
    ],
    charts: [
      { type: 'bars', title: 'Spend by kind', sub: 'Dollars spent on each kind of purchase', fmt: 'usd', rows: top(kinds.map((k) => ({ label: KIND_NAME[k] ?? k, value: sum(buys.filter((b) => b.kind === k), 'cost'), note: `${sum(buys.filter((b) => b.kind === k), 'n')} purchases` }))) },
      { type: 'bars', title: 'Most bought', sub: 'The things bought most often', fmt: 'int', rows: top(items.map((i) => ({ label: itemName(String(i.kind), String(i.item)), value: n(i, 'n'), note: `${fmt.usd(n(i, 'cost'))} in all` })), 12) },
      { type: 'bars', title: 'Where the money went', sub: 'The things most was spent on', fmt: 'usd', rows: top(items.map((i) => ({ label: itemName(String(i.kind), String(i.item)), value: n(i, 'cost'), note: `${n(i, 'n')} bought` })), 12) },
      { type: 'trend', kind: 'bars', title: 'Mid-run spending by week', sub: 'Dollars spent while the line ran, by week of the run', x: buyWeeks.map((w) => (n(w, 'week') >= 40 ? '40+' : String(n(w, 'week')))), xTitle: 'Week of the run', fmt: 'usd', series: [{ name: 'Spent', values: buyWeeks.map((w) => n(w, 'cost')) }] },
      { type: 'bars', title: 'Stations plants had installed', sub: 'Share of runs whose plant had each bought station', fmt: 'pct', whole: true, rows: owned('station') },
      { type: 'bars', title: 'Improvements plants had', sub: 'Share of runs with at least one level of each improvement', fmt: 'pct', whole: true, rows: owned('level') },
      { type: 'bars', title: 'Rival stations bought', sub: 'Share of runs whose plant owned each rival station (standing in its step or on the shelf)', fmt: 'pct', whole: true, rows: owned('rival') },
      { type: 'bars', title: 'Upgrade paths taken', sub: 'Share of runs with each station\u2019s upgrade paths, level by level', fmt: 'pct', whole: true, rows: owned('tune') },
      { type: 'bars', title: 'Bosses on the plant', sub: 'Share of runs whose plant had a boss with runs left to restart, by level', fmt: 'pct', whole: true, rows: owned('boss') },
      { type: 'bars', title: 'Machines above Mk I', sub: 'Share of runs whose plant had upgraded each machine', fmt: 'pct', whole: true, rows: owned('mk') },
      { type: 'bars', title: 'Materials and parts qualified', sub: 'Share of runs that had each material or part option in stock', fmt: 'pct', whole: true, rows: top([...owned('material'), ...owned('option')], 12) },
      { type: 'bars', title: 'Products built', sub: 'Share of runs on each product', fmt: 'pct', whole: true, rows: owned('product') },
    ],
  };

  // ---- parts: what was fitted where, the copies' traits, the combos ----
  const mods = R('byModule');
  const atStation = R('byPartStation');
  const traits = R('byTrait');
  const combos = R('byCombo');
  const placeWeeks = new Map<string, number>();
  for (const r of atStation) placeWeeks.set(String(r.station), (placeWeeks.get(String(r.station)) ?? 0) + n(r, 'n'));
  const cats = R('byModuleCat');
  const bom = R('byBom');
  const bomSpend = sum(bom, 'spend');
  const bomList = sum(bom, 'list_spend');
  const bomName = (at: string) => (at === 'STOCK' ? '🪵 Board stock' : station(at));
  const dearest = [...bom].sort((x, y) => n(y, 'spend') - n(x, 'spend'))[0];
  const brown = R('byBrownout');
  const brownOn = brown.find((b) => n(b, 'brownout') === 1);
  const brownOff = brown.find((b) => n(b, 'brownout') === 0);
  const modWeeks = (id: string) => sum(mods.filter((m) => m.module === id), 'n');
  const modIds = [...new Set(mods.map((m) => String(m.module)))];
  const idleWeeks = sum(mods.filter((m) => n(m, 'active') === 0), 'n');
  const slotWeeks = sum(mods, 'n');
  const catName = (c: string) => (CATEGORY[c as ModuleCategory] ? `${CATEGORY[c as ModuleCategory].icon} ${CATEGORY[c as ModuleCategory].name}` : c);
  const modulesSection: Section = {
    id: 'modules', title: 'Parts', sub: 'The modifiers fitted to stations and the plant row: which, where, with what trait, the combos they made, and the power they drew.',
    stats: [
      { label: 'Parts fitted', value: fmt.num1(div(slotWeeks, lots)), sub: 'parts on the line, average week' },
      { label: 'Part upkeep', value: fmt.usd(n(tot, 'pay_modules')), sub: `${fmt.usd(div(n(tot, 'pay_modules'), lots))} a week on average` },
      { label: 'Idle part weeks', value: fmt.pct(pct(idleWeeks, slotWeeks)), sub: 'a part that did nothing: its station off the line, or a missing layer (an ERP with no MES)' },
      { label: 'Brownout weeks', value: fmt.pct(pct(n(brownOn, 'n'), lots)), sub: `parts drew more ⚡ than the plant supplied in ${fmt.int(n(brownOn, 'n'))} weeks` },
      { label: 'Bill of materials', value: fmt.usd(bomSpend), sub: 'parts and materials bought, all weeks' },
      { label: 'Against list prices', value: bomList > 0 ? `${bomSpend >= bomList ? '+' : '−'}${fmt.pct(Math.abs(pct(bomSpend - bomList, bomList)))}` : '—', sub: 'tariffs and shut routes push it up; deals, giga projects, parts, robots and own silicon pull it down' },
      { label: 'Parts in a set', value: fmt.usd2(div(bomSpend, sets)), sub: 'average over every set started' },
      { label: 'Dearest part', value: dearest ? bomName(String(dearest.station)) : '—', sub: dearest ? `${fmt.pct(pct(n(dearest, 'spend'), bomSpend))} of the bill` : 'no weeks with a bill yet' },
    ],
    charts: [
      { type: 'bars', title: 'Bill of materials: where the parts money went', sub: 'What each part of a set cost over all weeks, by the station that uses it', fmt: 'usd', rows: top(bom.map((b) => ({ label: bomName(String(b.station)), value: n(b, 'spend'), note: n(b, 'list_spend') > 0 ? `${n(b, 'spend') >= n(b, 'list_spend') ? '+' : '−'}${Math.abs(pct(n(b, 'spend') - n(b, 'list_spend'), n(b, 'list_spend'))).toFixed(0)}% vs list` : '' })), 12) },
      { type: 'bars', title: 'Most used parts', sub: 'Weeks each part was fitted', fmt: 'int', rows: top(modIds.map((id) => ({ label: itemName('module', id), value: modWeeks(id), note: CATEGORY[MODULE[id]?.cat]?.name ?? '' })), 12) },
      { type: 'bars', title: 'Where parts were fitted', sub: 'Part-weeks on each station, and in the plant row', fmt: 'int', rows: top([...placeWeeks].map(([at, v]) => ({ label: at === 'PLANT' ? '🏭 Plant row' : station(at), value: v })), 12) },
      { type: 'share', title: 'Parts by category', sub: 'Part-weeks in each category', fmt: 'int', parts: cats.map((c) => ({ name: catName(String(c.cat)), value: n(c, 'n') })) },
      { type: 'share', title: 'Traits on the line', sub: 'Part-weeks by the trait of the copy', fmt: 'int', parts: traits.map((t) => ({ name: TRAIT[t.trait as TraitId] ? `${TRAIT[t.trait as TraitId].icon} ${TRAIT[t.trait as TraitId].name}` : String(t.trait), value: n(t, 'n') })) },
      { type: 'bars', title: 'Combos made', sub: 'Weeks each combo was on the line', fmt: 'int', rows: top(combos.map((c) => { const d = COMBOS.find((x) => x.id === c.combo); return { label: d ? `${d.icon} ${d.name}` : String(c.combo), value: n(c, 'n'), note: `${n(c, 'runs')} runs` }; })) },
      { type: 'bars', title: 'Profit of a week by category', sub: 'Average profit of the weeks a category was fitted', fmt: 'usd', rows: top(cats.map((c) => ({ label: catName(String(c.cat)), value: Math.round(div(n(c, 'capital'), n(c, 'n'))), note: `${n(c, 'runs')} runs` }))) },
      { type: 'bars', title: 'Failure rate by part', sub: 'Scrapped and returned sets in the weeks each part was fitted, at least 3 weeks', fmt: 'pct', rows: top(modIds.filter((id) => modWeeks(id) >= 3).map((id) => { const r = mods.filter((m) => m.module === id); return { label: itemName('module', id), value: pct(sum(r, 'failures'), sum(r, 'sets')), note: `${modWeeks(id)} weeks` }; }), 12) },
      {
        type: 'trend', kind: 'bars', title: 'A brownout week against a powered one', sub: 'Average sets of a week, by whether the parts drew more ⚡ than supplied', x: ['Powered', 'Brownout'], xTitle: 'Power', fmt: 'num1',
        series: [{ name: 'Sets a week', values: [brownOff, brownOn].map((b) => r1(div(n(b, 'sets'), n(b, 'n')))) }],
      },
      { type: 'trend', kind: 'line', title: 'Power by week of the run', sub: 'Average ⚡ drawn and supplied', x: wx, xTitle: 'Week of the run', fmt: 'num1', series: [{ name: 'Drawn', values: perWeek('power_draw') }, { name: 'Supplied', values: perWeek('power_supply') }] },
      { type: 'trend', kind: 'bars', title: 'Part upkeep by week of the run', sub: 'Average running cost of the parts in a week', x: wx, xTitle: 'Week of the run', fmt: 'usd', series: [{ name: 'Upkeep', values: perWeek('pay_modules') }] },
    ],
  };

  // ---- run reviews ----
  const reviews = [...R('reviews')].sort((x, y) => 'SABCD'.indexOf(String(x.grade)) - 'SABCD'.indexOf(String(y.grade)));
  const reviewed = sum(reviews, 'n');
  const causes = R('causes').filter((c) => c.top_cause !== '');
  const parts = R('scoreParts');
  const review: Section = {
    id: 'reviews', title: 'Run reviews', sub: 'How finished runs were graded, what the grade paid, and what cost them most.',
    stats: [
      { label: 'Runs reviewed', value: fmt.int(reviewed), sub: reviews.length ? `most common grade: ${String([...reviews].sort((x, y) => n(y, 'n') - n(x, 'n'))[0].grade)}` : 'none yet' },
      { label: 'Average score', value: fmt.num1(div(sum(reviews, 'score'), reviewed)), sub: 'out of 100' },
      { label: 'Bonuses paid', value: fmt.usd(sum(reviews, 'payout')), sub: `${fmt.usd(div(sum(reviews, 'payout'), reviewed))} a run` },
      { label: 'Profit of a run', value: fmt.usd(div(sum(reviews, 'profit'), reviewed)), sub: `${fmt.num1(div(sum(reviews, 'weeks'), reviewed))} weeks on average` },
    ],
    charts: [
      { type: 'trend', kind: 'bars', title: 'Grades', sub: 'Runs by the grade their review gave them', x: reviews.map((g) => String(g.grade)), xTitle: 'Grade', fmt: 'int', series: [{ name: 'Runs', values: reviews.map((g) => n(g, 'n')) }] },
      { type: 'trend', kind: 'bars', title: 'Bonus by grade', sub: 'Average bonus a run of each grade was paid', x: reviews.map((g) => String(g.grade)), xTitle: 'Grade', fmt: 'usd', series: [{ name: 'Bonus', values: reviews.map((g) => Math.round(div(n(g, 'payout'), n(g, 'n')))) }] },
      { type: 'trend', kind: 'bars', title: 'Weeks a run lasted, by grade', sub: 'Average length of the runs of each grade', x: reviews.map((g) => String(g.grade)), xTitle: 'Grade', fmt: 'num1', series: [{ name: 'Weeks', values: reviews.map((g) => r1(div(n(g, 'weeks'), n(g, 'n')))) }] },
      { type: 'bars', title: 'Where the score is won and lost', sub: 'Points earned of the points on offer, for each part of the review', fmt: 'pct', whole: true, rows: top(parts.map((p) => ({ label: String(p.label), value: pct(n(p, 'points'), n(p, 'max_points')), note: `${n(p, 'n')} runs` }))) },
      { type: 'bars', title: 'What cost runs the most', sub: 'The station named as a run\u2019s dearest fault source, by dollars lost', fmt: 'usd', rows: top(causes.map((c) => ({ label: station(String(c.top_cause)), value: n(c, 'top_cause_lost'), note: `${n(c, 'n')} runs` })), 12) },
      { type: 'bars', title: 'Best and worst week of a run', sub: 'Average over the reviewed runs', fmt: 'usd', rows: [{ label: 'Best week', value: Math.round(div(sum(reviews, 'best_week'), reviewed)) }, { label: 'Worst week', value: Math.round(div(sum(reviews, 'worst_week'), reviewed)) }] },
    ],
  };

  // ---- the data itself ----
  const tableRows = a.tables.reduce((s, t) => s + t.rows, 0);
  const received = a.eventLog.reduce((s, e) => s + e.n, 0);
  const lotEvents = a.eventLog.find((e) => e.type === 'LOT_COMPLETED')?.n ?? 0;
  const detailEvents = a.eventLog.find((e) => e.type === 'LOT_DETAIL')?.n ?? 0;
  const data: Section = {
    id: 'data', title: 'Data', sub: 'What the MES has on record: every event it was sent and every table it keeps.',
    stats: [
      { label: 'Events received', value: fmt.int(received), sub: `${a.eventLog.length} kinds of event` },
      { label: 'Detail rows kept', value: fmt.int(tableRows), sub: `in ${a.tables.length} detail tables` },
      { label: 'Weeks with their detail', value: fmt.pct(lotEvents ? Math.min(100, pct(detailEvents, lotEvents)) : 0), sub: `${fmt.int(detailEvents)} of ${fmt.int(lotEvents)} weeks sent it (older clients do not)` },
      { label: 'Rows per week', value: fmt.num1(div(tableRows, lots)), sub: 'detail kept for an average week' },
    ],
    charts: [
      { type: 'bars', title: 'Events received by kind', sub: 'Every event as it arrived (the run_events log)', fmt: 'int', rows: top(a.eventLog.map((e) => ({ label: e.type.replace(/_/g, ' ').toLowerCase(), value: e.n })), 12) },
      { type: 'bars', title: 'Rows in each detail table', sub: 'What the database holds', fmt: 'int', rows: top(a.tables.map((t) => ({ label: t.table, value: t.rows })), 12) },
    ],
  };

  return [money, quality, stationsSection, materials, people, upkeep, shop, modulesSection, review, data];
}

/** How many figures the sections show: tiles and charts. */
export const countFigures = (sections: readonly Section[]) => sections.reduce((s, x) => s + x.stats.length + x.charts.length, 0);
