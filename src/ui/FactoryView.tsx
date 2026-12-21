// The game: press Go and watch backgammon sets move down the line, one week at
// a time. After each week the line stops for a weekly report (output, money,
// what went wrong and where, what is coming next week); you pick next week's
// material and, every other week, one of three upgrade cards (they last until
// the shutdown; the code and the MES still call them kaizens). When the failure
// rate over the last three weeks gets too high the factory shuts down; its
// capital goes to the bank, to spend between runs on workshop machines,
// improvements, test and process stations, materials, staff and products.

import { MODULE, TRAIT, type ModuleId } from '../factory/modules.ts';
import { RIVAL, type RivalId } from '../factory/rivals.ts';
import type { PartsProps } from './Parts.tsx';
import { placeName } from './placeName.ts';
import type { FloorPlanProps } from './FloorPlan.tsx';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  HOLIDAY_CASH,
  AREA_LABEL,
  BASE,
  CLASS_LABEL,
  DEFECT_LABEL,
  DAY_NAMES,
  EVENT,
  GIGAS,
  GIGA,
  KAIZEN,
  KAIZEN_EVERY,
  LOOKBACK_LOTS,
  MATERIAL,
  MATERIALS,
  MAX_LEVEL,
  MAX_MK,
  MK_THROUGHPUT,
  OPTION,
  OPTIONS,
  ROBOT,
  ROBOTS,
  ROLE,
  ROLES,
  roleCap,
  SLOTS,
  STAFF,
  UPGRADE,
  WORKSHOP,
  WORKSHOP_OF,
  WORKSHOPS,
  eventText,
  improvementCap,
  PRODUCT,
  PRODUCTS,
  SHOP_STATIONS,
  STATION,
  UPGRADES,
  routeFor,
  type DefectClass,
  type KaizenId,
  type GigaId,
  type MaterialId,
  type OptionId,
  type ProductId,
  type RobotId,
  type RoleId,
  fitsTier,
  BOSS_LEVELS, BREWS, BEER_SAFE,
  BOSS_ICON,
  type Station,
  type StationId,
  type UpgradeId,
} from '../factory/content.ts';
import {
  beerOf, canUse, canUseOption, defectRate, detectChance, FactoryRun, lineFor, mkOf, plantHealth, staffEffect,
  type StationHealth,
  type ActiveEvent, type Line as LineSettings, type LotResult, type Plant, type SetResult,
} from '../factory/sim.ts';
import { whyLocked, type Go } from '../factory/shortcut.ts';
import { flashTarget, Locked } from './Locked.tsx';
import { autoRestarter, beerCap, carryOver, chooseRival, coverageReport, fitPart, stationOpen, listPrice, MID_RUN, priceOf, swapPart, purchase, rollDeals, staffNeeded, totalLevels, type Deal, type Owned, type Purchase } from '../factory/progress.ts';
import { measure } from '../factory/measure.ts';
import { makeRng, randomSeed } from '../factory/rng.ts';
import { report } from '../telemetry/client.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { runReviewed } from '../telemetry/detail.ts';
import { BoardTable, loadPlayer, PlayerName } from './leaderboard.tsx';
import { stopEvents } from './stopEvents.ts';
import { holidayDue } from './holiday.ts';
import { AREA_COLOR } from './theme.ts';
import { addScore, loadSave, plantOf, storeSave, type Save, type Score } from './save.ts';
import { cardEffects, isTradeOff, moduleEffects, moveStation } from '../factory/floor.ts';
import { staffShort, staffSummary } from './staffText.ts';
import { shownRoute, stageHeight, terminalStartsOpen } from './stageSize.ts';
import { usePhone } from './narrow.ts';
import { fresh } from './lazyChunk.ts';
import type { InfoLine } from './termText.ts';
import { hoverGrace } from './hoverGrace.ts';
import { cheerAt, survival, verdict, WEEKS_KEPT, type Verdict } from './survival.ts';

// three.js is most of the page's code: it is fetched when the first run starts, not with the page.
const Stage3D = lazy(fresh(() => import('./Stage3D.tsx').then((m) => ({ default: m.Stage3D }))));
// The line builder is fetched with the rest of the heavy parts: the first screen stays light.
const FloorPlan = lazy(fresh(() => import('./FloorPlan.tsx').then((m) => ({ default: m.FloorPlan }))));
const Set3D = lazy(fresh(() => import('./Set3D.tsx').then((m) => ({ default: m.Set3D }))));
// The grade's stamp (its suspense, slam, sparks and sounds) loads with the report card.
const GradeStamp = lazy(fresh(() => import('./GradeStamp.tsx').then((m) => ({ default: m.GradeStamp }))));
// The bill of materials loads with Build spec's first look at it (it is not on the first screen).
const BillOfMaterials = lazy(fresh(() => import('./BillOfMaterials.tsx').then((m) => ({ default: m.BillOfMaterials }))));
// The first-time players' tour (and the 🎓 Tutorial button's).
const Tutorial = lazy(fresh(() => import('./Tutorial.tsx').then((m) => ({ default: m.Tutorial }))));
import { useSound } from './sound.ts';
import { PAYOUT, recommend, reviewRun, shutdownLines, type Cause, type RunReview } from '../factory/review.ts';
import { betName, colourOf, settle, spinWheel, SPINS_PER_HOLIDAY, type Bet } from '../factory/roulette.ts';

/** The time an event is stamped with (asked for in event handlers, never while drawing). */
const clockNow = () => Date.now();
const BEAT_MS = 420;
/** Shortest wait between two screen updates; faster lines move several stations per update. */
const MIN_TICK_MS = 30;
const SPEEDS = [1, 2, 4, 8] as const;
/** Routes longer than this are drawn as a dense grid. */
const DENSE_AFTER = 9;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString()}`;
/** Dollars and cents, for part costs. */
const money2 = (n: number) => `$${n.toFixed(2)}`;

/** One colour per area of the plant, readable on light and dark. */

/** running: the line makes a week's sets; week: it stands still for the weekly report. */
type Phase = 'between' | 'running' | 'week';
/** The tabs of the workbench under the line. */
type DockTab = 'report' | 'line' | 'live' | 'shop' | 'products';
const DOCK_TABS: readonly [DockTab, string][] = [
  // Where improving the line starts: the tab is lit yellow.
  ['line', '🏭 Build the line'],
  // What a run opens on: every station live, with the test readings.
  ['live', '📡 Live stations & tester'],
  ['shop', '🛒 Shop'],
  // The product and what its sets are made of, in one tab.
  ['products', '📦 Product & build spec'],
  ['report', '📋 Weekly report'],
];
/** The tab a run opens on. */
const FIRST_DOCK: DockTab = 'live';
/** With auto-continue on, how long the weekly report stays up. */
const AUTO_WEEK_MS = 2500;
const ROMAN = ['', 'I', 'II', 'III'];
/** No run yet (one array, so a memo keyed on it holds). */
const NO_LOTS: readonly LotResult[] = [];
const ownedOf = (s: Save): Owned => ({ plant: plantOf(s), products: s.products, known: s.known, runs: s.runs, stored: s.stored });

/** A save with one more thing bought (deals applied), and what it cost; null when it cannot be bought. */
function saveAfter(save: Save, kind: Purchase['kind'], id: string, at?: string): { next: Save; cost: number } | null {
  const r = purchase(ownedOf(save), kind, id, save.bank, save.deals, at);
  if (!r) return null;
  const p = r.owned.plant;
  const next: Save = {
    ...save,
    bank: save.bank - r.cost,
    levels: { ...p.levels },
    installed: [...p.installed],
    mk: { ...p.mk },
    workers: p.workers ?? save.workers,
    materials: [...(p.materials ?? save.materials)],
    giga: [...(p.giga ?? save.giga)],
    options: [...(p.options ?? save.options)],
    crew: { ...p.crew },
    robots: { ...p.robots },
    parts: (p.parts ?? save.parts).map((x) => ({ ...x })),
    slots: p.slots ?? save.slots,
    rivals: [...(p.rivals ?? save.rivals)],
    chosen: { ...(p.chosen ?? save.chosen) },
    tune: { ...(p.tune ?? save.tune) },
    boss: p.boss ? { ...p.boss } : undefined,
    brew: p.brew,
    products: [...r.owned.products],
    // A newly tooled product is the one the next run builds.
    product: p.product,
    deals: save.deals.filter((d) => !(d.kind === kind && d.id === id)),
  };
  return { next, cost: r.cost };
}

/** With Auto-restart, how long the run review stays up before the next run starts. */
const AUTO_RESTART_MS = 4000;

/** What the servicers did in a week, day by day: "Mon repaired CNC routing, Tue serviced Carving". */
function maintenanceText(lot: LotResult): string {
  return lot.maintenance.map((m) => `${DAY_NAMES[m.day]} ${m.kind === 'repair' ? 'repaired' : 'serviced'} ${STATION[m.station].name}`).join(', ');
}

/** An event in plain words, its target named. */
function eventLine(e: ActiveEvent): string {
  // A tariff or shortage names the parts bought for a station; a breakdown names the station.
  const station = e.station ? STATION[e.station] : undefined;
  const part = station && EVENT[e.id].target === 'part' ? (station.parts ?? station.name) : station?.name;
  return eventText(e.id, e.material ? MATERIAL[e.material].name : part);
}

interface Anim {
  lot: LotResult;
  /** The route this week's sets go down (the run's line can change while they are on it). */
  route: Station[];
  events: RunEvent[];
  beat: number;
  startedAt: number;
}

interface Totals {
  good: number;
  reworked: number;
  scrapped: number;
  returns: number;
  capital: number;
  defectsBy: Partial<Record<StationId, number>>;
}

const NO_TOTALS: Totals = { good: 0, reworked: 0, scrapped: 0, returns: 0, capital: 0, defectsBy: {} };

interface Summary {
  reason: 'QUALITY_HOLD' | 'STOPPED';
  product: ProductId;
  lots: number;
  shipped: number;
  capital: number;
  rollingPct: number;
  topDefect: string | null;
  escapedClasses: string[];
  rank: number | null;
  review: RunReview;
  /** What the shutdown took: staff who left and stock used up. */
  lost: { staff: number; stock: string[] };
  /** Weeks survived against the record and the runs before (survival.ts). */
  verdict: Verdict;
  /** The earlier runs' weeks, oldest first (the chart beside the verdict). */
  earlier: number[];
}

export function FactoryView({ active }: { active: boolean }) {
  const phone = usePhone();
  const [save, setSave] = useState<Save>(loadSave);
  const [phase, setPhase] = useState<Phase>('between');
  const [paused, setPaused] = useState(false);
  /** The holiday being asked about (the line is paused until it is answered), and the last one answered. */
  const [holidayAsk, setHolidayAsk] = useState<string | null>(null);
  const [holidayDone, setHolidayDone] = useState('');
  /** A shop tab asked for from outside the shop (the casino), a new n each time. */
  const [shopWant, setShopWant] = useState<{ tab: ShopTab; n: number } | null>(null);
  /** The cheer over the line for a week worth one (a new `n` replays it). */
  const [cheer, setCheer] = useState<{ text: string; n: number } | null>(null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(2);
  const [offer, setOffer] = useState<KaizenId[]>([]);
  /** The floor terminal: plant messages and each week's closing figures (the sets of the week in progress are drawn live). */
  const [term, setTerm] = useState<TermLine[]>([
    { kind: 'cmd', text: 'mes status' },
    { kind: 'sys', text: 'Plant idle. Press Go: every station step, every stamped set and each week\'s books print here.' },
  ]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lastLot, setLastLot] = useState<LotResult | null>(null);
  const [totals, setTotals] = useState<Totals>(NO_TOTALS);
  const [, setFrame] = useState(0);
  /** The shop and build spec, opened from the HUD while the line runs. */
  /** The workbench under the line: its tabs are always there and always the same size; only the player switches them. */
  const [dock, setDock] = useState<DockTab>(FIRST_DOCK);
  /** A weekly report arrived while another tab was open: the Report tab shows a dot until it is looked at. */
  const [reportNew, setReportNew] = useState(false);
  /** A station picked on the 3D line, to show in the line builder's inspector. */
  const [focus, setFocus] = useState<{ id: StationId; n: number; machine?: boolean } | null>(null);
  const dockNow = useRef<DockTab>('report');
  dockNow.current = dock;
  const openDock = (tab: DockTab) => {
    // A new tab starts at its top: the panes share one scroll box, so it kept the last tab's place.
    if (tab !== dockNow.current) document.querySelector('.workbench .dock-body')?.scrollTo(0, 0);
    setDock(tab);
    if (tab === 'report') setReportNew(false);
  };
  /** Roulette spins used, for the holiday they were used in. */
  const [spun, setSpun] = useState({ holiday: '', spins: 0 });
  /** (The station grid is a tab of the workbench now.) */
  const runRef = useRef<FactoryRun | null>(null);
  const animRef = useRef<Anim | null>(null);

  useEffect(() => storeSave(save), [save]);

  // M mutes and unmutes, unless you are typing a number somewhere.
  const [sound, toggleSound] = useSound();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey || el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT') return;
      toggleSound();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSound]);

  const push = (...lines: TermLine[]) => setTerm((t) => [...t, ...lines].slice(-TERM_KEEP));
  const say = (line: string) => push({ kind: 'sys', text: line });
  const [termText, setTermText] = useState<typeof import('./termText.ts') | null>(null);
  useEffect(() => {
    void loadTermText().then(setTermText, () => undefined);
  }, []);


  function startRun(from: Save = save) {
    const seed = randomSeed();
    const run = new FactoryRun({ runId: crypto.randomUUID(), seed, plant: plantOf(from), rng: makeRng(seed), source: 'web', material: from.material, spec: from.spec, player: loadPlayer() });
    runRef.current = run;
    animRef.current = null;
    report([run.start(Date.now())]);
    setTotals(NO_TOTALS);
    setLastLot(null);
    setSummary(null);
    setCheer(null);
    const p = PRODUCT[from.product];
    setTerm((t) => [...t.slice(-60), { kind: 'cmd', text: `mes run start --product ${from.product} --run ${from.runs + 1}` }, { kind: 'sys', text:
      `Run ${from.runs + 1}: ${p.icon} ${p.name} in ${run.line.material.icon} ${run.line.material.name}, ${run.line.route.length} stations, ${run.line.staff.workers} staff. About ${run.line.lotSize} sets a week.` },
      ...(termText?.runBanner(run.line, from.runs + 1) ?? []).map((l) => ({ kind: 'info' as const, ...l }))]);
    setSave((s) => ({ ...s, runs: s.runs + 1 }));
    setPaused(false);
    setPhase('running');
  }

  function endRun(run: FactoryRun, rollingPct: number) {
    const score: Score = {
      shipped: run.shipped, lots: run.lotsDone, capital: run.capital, upgradeLevels: totalLevels(run.levels), product: run.plant.product, at: Date.now(),
    };
    const { scores, rank } = addScore(save.scores, score);
    // From the run itself: the totals state may not include the final lot yet.
    const escaped = new Map<string, number>();
    for (const l of run.history) {
      for (const s of l.sets) if (s.outcome === 'ESCAPED' && s.cls) escaped.set(s.cls, (escaped.get(s.cls) ?? 0) + 1);
    }
    const review = reviewRun(run);
    report([runReviewed(run.runId, review, Date.now())]);
    // What the shutdown takes: the staff leave and the stock in house is used up. Machines, improvements, stations, robots and giga projects stay.
    const kept = carryOver(ownedOf(save));
    const lost = {
      staff: Math.max(0, save.workers - (kept.plant.workers ?? 0)) + ROLES.filter((r) => !r.stays).reduce((n, r) => n + (save.crew[r.id] ?? 0), 0),
      stock: [...save.materials.filter((m) => m !== 'wood').map((m) => MATERIAL[m].name), ...save.options.map((o) => OPTION[o].name)],
    };
    // Each week's profit was banked as it was made; the review pays a bonus on top. New deals in the shop each time a run ends.
    setSave((s) => {
      const after: Save = {
        ...s, scores, bank: s.bank + review.payout,
        bestWeeks: Math.max(s.bestWeeks, run.lotsDone), weeks: [...s.weeks, run.lotsDone].slice(-WEEKS_KEPT),
        workers: kept.plant.workers ?? s.workers, crew: { ...(kept.plant.crew ?? {}) }, materials: ['wood'], options: [], known: [...(kept.known ?? [])], material: 'wood', spec: {},
      };
      return { ...after, deals: rollDeals(ownedOf(after), makeRng(randomSeed())) };
    });
    push(
      { kind: 'cmd', text: `mes run review --run ${save.runs}` },
      ...shutdownLines(review).map((text) => ({ kind: 'sys' as const, text })),
      {
        kind: 'sys',
        text: `Run: ${review.weeks} weeks, ${review.shipped} of ${review.started} sets shipped (${review.shipPct}%), ${review.scrapped} scrapped, ${review.returned} returned. Sales ${money(review.money.sales)} − parts ${money(review.money.materials)} − wages ${money(review.money.wages)} − returns ${money(review.money.warranty)} = profit ${money(review.money.profit)}.`,
      },
      { kind: 'sys', text: `Grade ${review.grade} (${review.score}/100). Performance bonus ${money(review.payout)} paid into the bank.` },
      { kind: 'sys', text: `Shutdown: ${lost.staff} staff left${lost.stock.length ? `, stock used up: ${lost.stock.join(', ')}` : ''}. Machines, improvements, stations and robots stay.` },
    );
    setDock(FIRST_DOCK);
    setReportNew(false);
    setSummary({
      reason: run.over ?? 'STOPPED',
      product: run.plant.product,
      lots: run.lotsDone,
      shipped: run.shipped,
      capital: run.capital,
      rollingPct,
      // From the review itself, so the headline and the breakdown below it cannot point at different stations.
      topDefect: review.stations[0]
        ? review.stations[0].failed > 0
          ? `${review.stations[0].name} (${review.stations[0].failed} of the ${review.scrapped + review.returned} sets lost)`
          : `${review.stations[0].name} (${review.stations[0].defects} defects, all reworked)`
        : null,
      escapedClasses: [...escaped].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${CLASS_LABEL[c as DefectClass]} (${n})`),
      rank,
      review,
      lost,
      verdict: verdict(run.lotsDone, save.bestWeeks, save.weeks),
      earlier: save.weeks,
    });
    animRef.current = null;
    setPhase('between');
  }

  function finishLot(anim: Anim) {
    const run = runRef.current!;
    const now = Date.now();
    const cycleMs = now - anim.startedAt;
    report(anim.events.map((e) => (e.type === 'LOT_COMPLETED' ? { ...e, at: now, cycleMs } : { ...e, at: now })));
    const l = anim.lot;
    setLastLot(l);
    if (dockNow.current !== 'report') setReportNew(true);
    // A week survived. Some are worth a cheer: a milestone, a new rank, the record falling.
    const cheer = l.shutdown ? null : cheerAt(run.lotsDone, save.bestWeeks);
    if (cheer) {
      setCheer({ text: cheer, n: run.lotsDone });
      say(cheer);
    }
    // The week's profit goes to the bank (a losing week comes out of it), so it can be spent mid-run.
    setSave((s) => ({ ...s, bank: Math.max(0, s.bank + l.capital) }));
    setTotals((t) => {
      const defectsBy = { ...t.defectsBy };
      for (const s of l.sets) if (s.defectAt) defectsBy[s.defectAt] = (defectsBy[s.defectAt] ?? 0) + 1;
      return {
        good: t.good + l.good, reworked: t.reworked + l.reworked, scrapped: t.scrapped + l.scrapped,
        returns: t.returns + l.escaped, capital: t.capital + l.capital, defectsBy,
      };
    });
    // The week's sets and its closing figures go into the terminal's history.
    push(...weekLines(l, Infinity, run.line.route, false), { kind: 'close', lot: l }, ...(termText?.weekDigest(l, run.line) ?? []).map((d) => ({ kind: 'info' as const, ...d })));
    if (l.shutdown) {
      say(`🛑 Quality hold: ${l.rollingPct}% of the sets of the last ${LOOKBACK_LOTS} weeks failed (the limit is ${run.line.shutdownPct}%). Line shut down.`);
      endRun(run, l.rollingPct);
      return;
    }
    if (l.warning) {
      // Until week 3 there are fewer than three weeks to judge: say how many the figure covers, and that no hold can fall yet.
      const span = Math.min(LOOKBACK_LOTS, l.lotNo);
      say(
        `⚠️ Quality warning: ${l.rollingPct}% of the sets failed over ${span === 1 ? 'the first week' : span < LOOKBACK_LOTS ? `the first ${span} weeks` : `the last ${span} weeks`}` +
          ` (hold at ${run.line.shutdownPct}%${span < LOOKBACK_LOTS ? `, judged from week ${LOOKBACK_LOTS}` : ''}).`,
      );
    }
    if (l.news) say(`${EVENT[l.news.id].good ? '🟢' : '🔴'} ${EVENT[l.news.id].icon} ${eventLine(l.news)}`);
    if (l.maintenance.length) say(`🧰 Servicers this week: ${maintenanceText(l)}.`);
    // The supplier of the material in use went down: start next week on the best one left.
    if (!run.materialOk(run.material)) {
      const was = run.material;
      run.setMaterial(run.bestMaterial());
      say(`🔁 ${MATERIAL[was].name} is unavailable: next week runs on ${MATERIAL[run.material].name}.`);
    }
    animRef.current = null;
    // An upgrade to pick stops the line until it is picked. The tab the player is on stays theirs: the Weekly report
    // tab blinks instead (and with auto-continue on, a card is picked for them).
    setOffer(run.kaizenDue() ? run.offer() : []);
    setPhase('week');
  }

  /** Leaves the weekly report: next week starts on the material picked. */
  function nextWeek() {
    const run = runRef.current;
    if (!run || phase !== 'week' || offer.length > 0) return;
    setPhase('running');
  }

  // The build spec can be changed any time; the line picks it up from the next week.
  function chooseMaterial(id: MaterialId) {
    const run = runRef.current;
    if (!run || !run.materialOk(id)) return;
    run.setMaterial(id);
    setSave((s) => ({ ...s, material: id }));
  }

  function chooseOption(id: OptionId) {
    const run = runRef.current;
    if (!run || !canUseOption(run.plant, id)) return;
    run.setOption(id);
    setSave((s) => ({ ...s, spec: { ...s.spec, [OPTION[id].slot]: id } }));
  }

  // The line's clock: one beat moves every set one station along. Long routes
  // beat faster, so a lot takes about as long to watch whatever the product.
  const routeLen = runRef.current?.line.route.length ?? 7;
  const beatMs = (BEAT_MS * Math.min(1, 12 / routeLen)) / speed;
  const tickMs = Math.max(MIN_TICK_MS, beatMs);
  const beatsPerTick = Math.max(1, Math.round(tickMs / beatMs));
  useEffect(() => {
    if (phase !== 'running' || paused) return;
    const t = setTimeout(() => {
      const run = runRef.current;
      if (!run) return;
      const anim = animRef.current;
      if (!anim) {
        // A company holiday starts this week: the plant stops and asks (or HR answers: no casino).
        const due = holidayDue({ runId: run.runId, lotsDone: run.lotsDone, events: run.events, hr: run.plant.crew?.hr ?? 0 }, holidayDone);
        if (due) {
          if (due.hr) holiday$(run, due.key, 'hr');
          else {
            setPaused(true);
            setHolidayAsk(due.key);
          }
          return;
        }
        const { lot, events } = run.nextLot(Date.now());
        animRef.current = { lot, events, beat: 0, startedAt: Date.now(), route: run.line.route };
      } else if (anim.beat + 1 >= anim.lot.sets.length + anim.route.length) {
        finishLot(anim);
      } else {
        anim.beat = Math.min(anim.beat + beatsPerTick, anim.lot.sets.length + anim.route.length - 1);
      }
      setFrame((f) => f + 1);
    }, tickMs);
    return () => clearTimeout(t);
  });

  /** The holiday's answer: the $50 cash prize (asked, or HR's call), or the casino (the roulette table, the line stays paused). */
  function holiday$(run: FactoryRun, key: string, choice: 'cash' | 'casino' | 'hr') {
    setHolidayDone(key);
    setHolidayAsk(null);
    const cash = choice === 'casino' ? 0 : HOLIDAY_CASH;
    if (cash) setSave((s) => ({ ...s, bank: s.bank + cash }));
    report([{ type: 'HOLIDAY', runId: run.runId, lotNo: run.lotsDone, choice, cash, at: clockNow() }]);
    if (choice === 'casino') {
      openDock('shop');
      setShopWant((w) => ({ tab: 'roulette', n: (w?.n ?? 0) + 1 }));
      say('🎰 Company holiday: off to the casino. The line waits: press Back to work at the table when you are done.');
      return;
    }
    say(choice === 'hr' ? `🙅 Company holiday: HR kept everyone away from the casino. ${money(cash)} holiday cash paid into the bank.` : `🏖️ Company holiday: took the ${money(cash)} cash prize.`);
    setPaused(false);
  }

  // Auto-restart (a shareholder's, for ever; or a boss's, for the runs it has left): the review stays up a moment, then
  // the operators the line needs are hired, another shareholder is bought if there is one and the bank covers it, a
  // boss uses up a run, and the next run starts.
  const shareholders = save.crew.shareholder ?? 0;
  const restarter = autoRestarter(plantOf(save));
  const canRestart = restarter !== null;
  const restartDue = phase === 'between' && summary !== null && save.autoRestart && canRestart;
  useEffect(() => {
    if (!restartDue) return;
    const t = setTimeout(() => {
      let s = save;
      const bought: { kind: Purchase['kind']; id: string; cost: number }[] = [];
      for (let i = 0; i < 80 && s.workers < staffNeeded(plantOf(s)); i++) {
        const r = saveAfter(s, 'hire', 'worker');
        if (!r) break;
        s = r.next;
        bought.push({ kind: 'hire', id: 'worker', cost: r.cost });
      }
      const sh = shareholders > 0 ? saveAfter(s, 'crew', 'shareholder') : null;
      if (sh) {
        s = sh.next;
        bought.push({ kind: 'crew', id: 'shareholder', cost: sh.cost });
      }
      const by = autoRestarter(plantOf(s));
      if (by?.by === 'boss') s = { ...s, boss: by.boss };
      const last = runRef.current;
      if (last && bought.length) {
        let bank = save.bank;
        report(bought.map((b, i) => ({ type: 'PURCHASE' as const, runId: last.runId, lotNo: last.lotsDone, kind: b.kind, id: b.id, cost: b.cost, bank: Math.max(0, (bank -= b.cost)), midRun: false, at: clockNow() + i })));
      }
      const who = by?.by === 'boss' ? `${BOSS_ICON} ${BOSS_LEVELS[by.boss!.level - 1].name}` : '🎩';
      const left = by?.by === 'boss' ? (by.boss!.runs > 0 ? ` (${by.boss!.runs} more after this)` : ' (the last one: the boss retires after it)') : '';
      push({ kind: 'sys', text: `${who} Auto-restart: ${bought.length ? bought.map((b) => (b.kind === 'hire' ? 'an operator' : 'a shareholder')).join(', ') + ' bought, ' : ''}next run starting${left}.` });
      setSave(s);
      startRun(s);
    }, AUTO_RESTART_MS);
    return () => clearTimeout(t);
  });

  function pickKaizen(id: KaizenId) {
    const run = runRef.current;
    if (!run || phase !== 'week' || !offer.includes(id)) return;
    report([run.pickKaizen(id, Date.now())]);
    say(`${KAIZEN[id].icon} Upgrade: ${KAIZEN[id].name} (${KAIZEN[id].text}).`);
    setOffer([]);
  }

  // Auto-continue: the report stays up a moment, takes the left card if one is offered, and goes on.
  useEffect(() => {
    if (phase !== 'week' || !save.autoWeek) return;
    const t = setTimeout(() => {
      const run = runRef.current;
      if (!run) return;
      if (offer.length) {
        // Any of the cards, not always the left one.
        const pick = offer[Math.floor(Math.random() * offer.length)];
        report([run.pickKaizen(pick, Date.now())]);
        say(`Auto-continue picked an upgrade: ${KAIZEN[pick].icon} ${KAIZEN[pick].name}.`);
      }
      setOffer([]);
      setPhase('running');
    }, AUTO_WEEK_MS);
    return () => clearTimeout(t);
  });

  function stopRun() {
    const run = runRef.current;
    if (!run) return;
    // The week on the line was built and is counted in the run's end: its report goes first (F-030).
    const now = Date.now();
    report(stopEvents(animRef.current?.events ?? null, run.stop(now), now));
    say('Run stopped by the plant manager.');
    endRun(run, lastLot?.rollingPct ?? 0);
  }

  const shop: ShopActions = {
    showMachine(id) {
      shop.go({ to: 'machine', id });
    },
    showProducts() {
      openDock('products');
    },
    go(g) {
      if (g.to === 'station' || g.to === 'machine') {
        openDock('line');
        setFocus({ id: g.id, n: Date.now(), machine: g.to === 'machine' });
      } else if (g.to === 'product') openDock('products');
      else {
        openDock('shop');
        setShopWant((w) => ({ tab: 'robots', n: (w?.n ?? 0) + 1 }));
      }
      requestAnimationFrame(() => document.querySelector('.workbench')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      flashTarget(g);
    },
    buy(kind, id) {
      const running = phase !== 'between';
      if (running && !MID_RUN.includes(kind)) return;
      const r = saveAfter(save, kind, id);
      if (!r) return;
      const next = r.next;
      setSave(next);
      // The MES keeps what was bought, with the run it was bought in (or after).
      const boughtIn = runRef.current;
      if (boughtIn) report([{ type: 'PURCHASE', runId: boughtIn.runId, lotNo: boughtIn.lotsDone, kind, id, cost: r.cost, bank: Math.max(0, next.bank), midRun: running, at: Date.now() }]);
      push({ kind: 'cmd', text: `shop buy ${kind} ${id}` }, { kind: 'sys', text: `Paid ${money(r.cost)}. Bank ${money(next.bank)}.${running ? ' On the line from next week.' : ''}` });
      // Bought while the line runs: the run gets it from next week.
      if (running) runRef.current?.refit(plantOf(next));
    },
    buyPart(id, at) {
      const running = phase !== 'between';
      const r = saveAfter(save, 'module', id, at);
      if (!r) return;
      const next = r.next;
      setSave(next);
      const boughtIn = runRef.current;
      if (boughtIn) report([{ type: 'PURCHASE', runId: boughtIn.runId, lotNo: boughtIn.lotsDone, kind: 'module', id, cost: r.cost, bank: Math.max(0, next.bank), midRun: running, at: Date.now() }]);
      const got = next.parts.filter((x) => x.id === id).at(-1);
      push(
        { kind: 'cmd', text: `shop buy part ${id}${at ? ` @${at}` : ''}` },
        { kind: 'sys', text: `Paid ${money(r.cost)} for ${MODULE[id].name}${got && got.trait !== 'standard' ? ` (${TRAIT[got.trait].name})` : ''}. Bank ${money(next.bank)}. ${got?.at ? `Fitted on ${placeName(got.at)}${running ? ' from next week' : ''}.` : 'On the shelf.'}` },
      );
      if (running) runRef.current?.refit(plantOf(next));
    },
    fitPart(uid, at) {
      const plant = fitPart(plantOf(save), uid, at);
      if (!plant) return;
      const next: Save = { ...save, parts: [...(plant.parts ?? [])] };
      setSave(next);
      const x = next.parts.find((q) => q.uid === uid)!;
      push({ kind: 'cmd', text: `part ${at ? 'fit' : 'remove'} ${uid}${at ? ` @${at}` : ''}` }, { kind: 'sys', text: `${MODULE[x.id].name} ${at ? `is on ${placeName(at)}` : 'is back on the shelf'}${phase !== 'between' ? ' from next week' : ''}.` });
      if (phase !== 'between') runRef.current?.refit(plantOf(next));
    },
    swapPart(out, inn) {
      const plant = swapPart(plantOf(save), out, inn);
      if (!plant) return;
      const next: Save = { ...save, parts: [...(plant.parts ?? [])] };
      setSave(next);
      push({ kind: 'cmd', text: `part swap ${out} ${inn}` }, { kind: 'sys', text: `Swapped${phase !== 'between' ? ', from next week' : ''}.` });
      if (phase !== 'between') runRef.current?.refit(plantOf(next));
    },
    chooseRival(station, rival) {
      const plant = chooseRival(plantOf(save), station, rival);
      if (!plant) return;
      const next: Save = { ...save, chosen: { ...plant.chosen } };
      setSave(next);
      const name = rival ? RIVAL[rival].name : STATION[station].name;
      push({ kind: 'cmd', text: `line choose ${station} ${rival ?? 'standard'}` }, { kind: 'sys', text: `${name} stands in the ${STATION[station].name} step${phase !== 'between' ? ' from next week' : ''}.` });
      if (phase !== 'between') runRef.current?.refit(plantOf(next));
    },
    seen(id) {
      setSave((s) => (s.seenModules.includes(id) ? s : { ...s, seenModules: [...s.seenModules, id] }));
    },
    letGo(id) {
      // No refund: the hiring cost is gone, the wage stops.
      const next: Save =
        id === 'worker'
          ? { ...save, workers: Math.max(1, save.workers - 1) }
          : { ...save, crew: { ...save.crew, [id]: Math.max(0, (save.crew[id] ?? 0) - 1) } };
      setSave(next);
      if (phase !== 'between') runRef.current?.refit(plantOf(next));
    },
    move(id, to) {
      const moved = moveStation({ installed: save.installed, stored: save.stored }, id, to);
      if (!moved) return;
      const next: Save = { ...save, ...moved };
      setSave(next);
      if (phase !== 'between') {
        runRef.current?.refit(plantOf(next));
        push(
          { kind: 'cmd', text: `line ${to === 'line' ? 'install' : 'remove'} ${id}` },
          { kind: 'sys', text: to === 'line' ? `${STATION[id].name} is back on the line: sets go through it from next week.` : `${STATION[id].name} comes off the line when this week's sets are through, and goes into storage.` },
        );
        setHealthVersion((v) => v + 1);
      }
    },
    choose(id) {
      if (!save.products.includes(id) || save.product === id) return;
      const next: Save = { ...save, product: id };
      setSave(next);
      if (phase !== 'between') {
        // On the line from the next week (F-052): this week's sets are already made.
        runRef.current?.refit(plantOf(next));
        push({ kind: 'cmd', text: `line product ${id}` }, { kind: 'sys', text: `${PRODUCT[id].icon} ${PRODUCT[id].name} is on the line from next week.` });
        setHealthVersion((v) => v + 1);
      }
    },
    material(id) {
      if (phase !== 'between') chooseMaterial(id);
      else if (canUse(plantOf(save), id)) setSave((s) => ({ ...s, material: id }));
    },
    option(id) {
      if (phase !== 'between') chooseOption(id);
      else if (canUseOption(plantOf(save), id)) setSave((s) => ({ ...s, spec: { ...s.spec, [OPTION[id].slot]: id } }));
    },
  };

  const run = runRef.current;
  // The next product, once the bank covers it: the header and the Products tab both show a dot.
  const dueProduct = productDue(save);
  const anim = animRef.current;

  // How each station is doing: worked out again when a week ends, an event changes, or something is bought, repaired or serviced.
  const [healthVersion, setHealthVersion] = useState(0);
  const health = useMemo(
    () => (run && phase !== 'between' ? plantHealth(run) : new Map<StationId, StationHealth>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, phase, run?.lotsDone, run?.events.length, healthVersion, save.levels, save.installed, save.mk, save.workers, save.crew, save.robots],
  );
  const issues = useMemo(() => Object.fromEntries([...health].filter(([, h]) => h.level !== 'ok').map(([id, h]) => [id, h.level as 'warn' | 'bad'])), [health]);
  const maintain = (kind: 'repair' | 'service', id: StationId) => {
    if (!run) return;
    const cost = kind === 'repair' ? run.repairCost(id) : run.serviceCost(id);
    if (cost === null || cost > save.bank) return;
    if (kind === 'repair') run.repair(id);
    else run.service(id);
    setSave((s) => ({ ...s, bank: s.bank - cost }));
    report([{ type: 'MAINTENANCE', runId: run.runId, lotNo: run.lotsDone, station: id, kind, cost, at: clockNow() }]);
    push(
      { kind: 'cmd', text: `maint ${kind} ${id}` },
      { kind: 'sys', text: kind === 'repair' ? `${STATION[id].name} repaired for ${money(cost)}: the breakdown is over.` : `${STATION[id].name} serviced for ${money(cost)}: half its wear is gone from next week.` },
    );
    setHealthVersion((v) => v + 1);
  };  /** A station's card with its Repair and Service buttons: on the 3D line and on the tiles of Stations live. */
  const stationPopup = (id: StationId) => {
    const h = health.get(id);
    return h ? (
      <>
        <StationCard id={id} h={h} bank={save.bank} onRepair={() => maintain('repair', id)} onService={() => maintain('service', id)} />
        <button
          className="s3-open"
          onClick={() => {
            openDock('line');
            setFocus({ id, n: Date.now() });
            document.querySelector('.workbench')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }}
        >
          🔎 Everything about this machine
        </button>
      </>
    ) : null;
  };


  // The roulette table is open only while a company holiday is on (announced or under way).
  const holiday = phase !== 'between' && run?.events.some((e) => e.id === 'holiday') ? `${run.runId}|${run.lotsDone}` : null;
  const hasHR = (run?.plant.crew?.hr ?? save.crew.hr ?? 0) > 0;
  const table: Table | null = holiday && !hasHR
    ? {
        backToWork: paused && !holidayAsk ? () => setPaused(false) : undefined,
        bank: save.bank,
        spinsLeft: SPINS_PER_HOLIDAY - (spun.holiday === holiday ? spun.spins : 0),
        play(bet, stake) {
          if (stake < 1 || stake > save.bank) return null;
          const n = spinWheel(Math.random);
          const delta = settle(bet, stake, n);
          setSave((s) => ({ ...s, bank: Math.max(0, s.bank + delta) }));
          setSpun((g) => ({ holiday, spins: (g.holiday === holiday ? g.spins : 0) + 1 }));
          if (run) report([{ type: 'SPIN', runId: run.runId, lotNo: run.lotsDone, bet: betName(bet).replace(/\s+/g, '-'), stake, landed: n, delta, at: clockNow() }]);
          push(
            { kind: 'cmd', text: `roulette bet ${stake} ${betName(bet).replace(' ', '-')}` },
            { kind: 'sys', text: `Ball lands on ${n} ${colourOf(n)}. ${delta > 0 ? `Won ${money(delta)}` : `Lost ${money(-delta)}`}. Bank ${money(Math.max(0, save.bank + delta))}.` },
          );
          return { n, delta };
        },
      }
    : null;

  // The 3D line shows what stands on the line now: a station placed mid-week is there at once (F-027).
  const weekRoute = run && anim && phase === 'running' && anim.route.length > 0 ? anim.route : undefined;
  const drawn = run ? (weekRoute ? shownRoute(weekRoute, run.line.route) : run.line.route) : [];

  return (
    <section className={`view factory ${phase !== 'between' ? 'running' : ''}`} hidden={!active}>
      <Suspense fallback={null}>
        <Tutorial shown={active} runs={save.runs} />
      </Suspense>
      {holidayAsk && run && (
        <HolidayPrompt
          bank={save.bank}
          onCasino={() => holiday$(run, holidayAsk, 'casino')}
          onCash={() => holiday$(run, holidayAsk, 'cash')}
        />
      )}
      {phase === 'between' ? (
        <Between
          save={save}
          summary={summary}
          onStart={() => startRun()}
          shop={shop}
          restarting={restartDue}
          onAutoRestart={() => setSave((s) => ({ ...s, autoRestart: !s.autoRestart, autoWeek: s.autoRestart ? s.autoWeek : true }))}
        />
      ) : (
        run && (
          <>
            <Hud
              run={run}
              totals={totals}
              lastLot={lastLot}
              bank={save.bank}
              paused={paused}
              speed={speed}
              autoWeek={save.autoWeek}
              autoRestart={canRestart ? save.autoRestart : undefined}
              restartBy={shareholders > 0 ? '🎩' : BOSS_ICON}
              onAutoRestart={() => setSave((s) => ({ ...s, autoRestart: !s.autoRestart, autoWeek: s.autoRestart ? s.autoWeek : true }))}
              onPause={() => setPaused((p) => !p)}
              onSpeed={setSpeed}
              onStop={stopRun}
              onAutoWeek={() => setSave((s) => ({ ...s, autoWeek: !s.autoWeek }))}
              productDue={dueProduct?.name}
              onProducts={() => {
                openDock('products');
                document.querySelector('.workbench')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }}
              shopOpen={dock === 'shop'}
              onShop={() => {
                openDock(dock === 'shop' ? 'report' : 'shop');
                document.querySelector('.workbench')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }}
              sound={sound}
              onSound={toggleSound}
            />
            {/* Everything from here down keeps its height while the weeks run, so nothing moves under the cursor. */}
            {cheer && (
              <div className="cheer" key={cheer.n} role="status">
                {cheer.text}
              </div>
            )}
            <div className="events-row">
              <Events events={run.events} />
              {table && (
                <span className="holiday-note">
                  🎰 Company holiday: the roulette table is open.{' '}
                  <button className="link" onClick={() => openDock('shop')}>
                    Open the shop
                  </button>
                </span>
              )}
              {holiday && hasHR && <span className="holiday-note">🙅 Company holiday: HR keeps the casino shut. {money(HOLIDAY_CASH)} holiday cash instead.</span>}
            </div>
            <Suspense fallback={<div className="stage3d loading" style={{ height: stageHeight(drawn.length, phone, drawn.filter((s) => s.area === 'FAB').length) }}>Loading the line…</div>}>
            <Stage3D
              state={{ route: drawn, built: weekRoute, lot: phase === 'running' ? (anim?.lot ?? null) : null, beat: anim?.beat ?? -1, tickMs }}
              colours={AREA_COLOR}
              {...liveBins(totals, anim)}
              // Who is on the line this week: this week's head count (flu keeps some at home) and the crew.
              staffing={{ onSite: (anim?.lot.staff ?? run.line.staff).onSite, need: (anim?.lot.staff ?? run.line.staff).need, crew: run.plant.crew ?? {}, robots: run.plant.robots ?? {} }}
              // What the machines are dressed from: the plant (Mk, improvements, paths, rivals, parts, what was spent on each
              // station: plantLook.ts), with the week's build spec and material and the run's cards.
              plant={run.plant}
              look={{ spec: run.buildSpec, material: anim?.lot.material ?? run.material, cards: run.kaizens.map((id) => KAIZEN[id].icon) }}
              action={
                phase === 'week' && lastLot ? (
                  offer.length > 0 ? (
                    // An upgrade has to be picked first: the button takes you to the cards.
                    <button
                      className="primary s3-next"
                      onClick={() => {
                        openDock('report');
                        requestAnimationFrame(() => document.querySelector('.week-upgrade')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
                      }}
                    >
                      ⬇ Pick an upgrade to start week {lastLot.lotNo + 1}
                    </button>
                  ) : (
                    <button className="primary s3-next" onClick={nextWeek} title="Start the next week (the report stays below)">
                      ▶ Start week {lastLot.lotNo + 1}
                    </button>
                  )
                ) : null
              }
              issues={issues}
              weeks={<WeeksSurvived weeks={run.lotsDone} best={save.bestWeeks} />}
              station={stationPopup}
              preview={
                <>
                  <Suspense fallback={<div style={{ width: 190, height: 125 }} />}>
                    <Set3D product={run.plant.product} material={anim?.lot.material ?? run.material} spec={run.buildSpec} width={190} />
                  </Suspense>
                  <span>Now building</span>
                </>
              }
            >
              <button onClick={() => openDock('line')} aria-pressed={dock === 'line'}>
                🏭 Build the line
              </button>
            </Stage3D>
            </Suspense>
            {/* The workbench: five tabs that never appear, disappear or change size. Every pane stays mounted, so switching is instant and nothing is lost. */}
            <div className="workbench">
              <div className="dock-tabs" role="tablist" aria-label="Workbench">
                {DOCK_TABS.map(([id, label]) => (
                  <button key={id} role="tab" data-tour={`dock-${id}`} aria-selected={dock === id} className={`${dock === id ? 'on' : ''} ${id === 'line' ? 'nudge' : ''} ${id === 'report' && offer.length > 0 && dock !== 'report' && !save.autoWeek ? 'blink' : ''}`} onClick={() => openDock(id)}>
                    {label}
                    {id === 'report' && (reportNew || (offer.length > 0 && dock !== 'report')) && <span className="deal-dot" title={offer.length > 0 ? 'Pick an upgrade' : 'A new weekly report'} />}
                    {id === 'line' && Object.keys(issues).length > 0 && <span className="deal-dot warn" title="A station needs attention" />}
                    {id === 'products' && dueProduct && <span className="deal-dot" title={`You can unlock ${dueProduct.name}`} />}
                  </button>
                ))}
                <span className="dock-bank">
                  Bank <b>{money(save.bank)}</b>
                </span>
              </div>
              <div className="dock-body">
            <div className="dock-pane" hidden={dock !== 'line'}>
              <Suspense fallback={<div className="floor" />}>
              <LineBuilder
                save={save}
                shop={shop}
                product={save.product}
                material={run.material}
                installed={save.installed}
                stored={save.stored}
                mk={save.mk}
                bank={save.bank}
                colours={AREA_COLOR}
                price={(kind, id) => priceOf(ownedOf(save), kind, id, save.deals)}
                onBuy={(kind, id) => shop.buy(kind, id)}
                onMove={shop.move}
                health={health}
                busy={busyStations(run, anim, phase)}
                running
                focus={focus}
                maintain={(id) => {
                  const h = health.get(id);
                  if (!h || (h.repairCost === null && h.serviceCost === null)) return null;
                  return (
                    <div className="sc-actions">
                      {h.repairCost !== null && (
                        <button className="primary" disabled={h.repairCost > save.bank} onClick={() => maintain('repair', id)} title="Call the repair crew: the breakdown ends now">
                          🔧 Repair · {money(h.repairCost)}
                        </button>
                      )}
                      {h.serviceCost !== null && (
                        <button disabled={h.serviceCost > save.bank} onClick={() => maintain('service', id)} title="Service the station: half its wear is gone from next week">
                          🧰 Service · {money(h.serviceCost)}
                        </button>
                      )}
                    </div>
                  );
                }}
              />
              </Suspense>
            </div>
            <div className="dock-pane live-pane" hidden={dock !== 'live'}>
              {/* The test readings and the run's upgrades, then every station: one place to watch the line. */}
              <div className="below">
                <TestBench run={run} anim={anim} />
                <div className="kaizen-held">
                  <h3>Upgrades this run</h3>
                  {run.kaizens.length === 0 ? (
                    <p className="muted">You pick one every {KAIZEN_EVERY} weeks, in the weekly report.</p>
                  ) : (
                    <ul>
                      {run.kaizens.map((k) => (
                        <li key={k} title={KAIZEN[k].text}>
                          {KAIZEN[k].icon} {KAIZEN[k].name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <Line run={run} anim={anim} totals={totals} station={stationPopup} />
            </div>
            <div className="dock-pane report-slot" hidden={dock !== 'report'}>
              {lastLot ? (
                <WeekReport run={run} lot={lastLot} current={phase === 'week'} offer={offer} auto={save.autoWeek} onPick={pickKaizen} onNext={nextWeek} />
              ) : (
                <div className="week-report wait">
                  <h2>📋 Weekly report</h2>
                  <p className="muted">Week 1 is on the line. Its report (output, money, what went wrong and where, what is coming) appears here and stays here.</p>
                </div>
              )}
            </div>
            <div className="dock-pane run-shop" hidden={dock !== 'shop'}>
              <h3>
                🛒 Shop <span className="muted small">· what you buy now is on the line from next week</span>
              </h3>
              <Shop save={save} shop={shop} midRun table={table} want={shopWant} />
            </div>
            <div className="dock-pane run-shop" hidden={dock !== 'products'}>
              <h3>
                📦 Products <span className="muted small">· unlock or switch any time: a switch is on the line from next week</span>
              </h3>
              <Products save={save} shop={shop} midRun />
              <BuildSpec run={run} save={save} shop={shop} />
            </div>
              </div>
            </div>
          </>
        )
      )}
      {/* Docked to the bottom of the window, on every screen of the factory tab. */}
      <Terminal
        lines={term}
        live={run && anim && phase === 'running' ? weekLines(anim.lot, anim.beat, anim.route, true) : []}
        busy={phase === 'running' && !paused}
        status={termText?.termStatus(phase === 'between' ? null : lastLot, phase === 'between' ? null : (run?.line ?? null), save.bank) ?? ''}
      />
    </section>
  );
}

// ---- the floor terminal -------------------------------------------------------

const TERM_KEEP = 400;
/** Typed commands and their excuses kept above the prompt. */
const TERM_CHAT = 24;
const loadExcuses = fresh(() => import('./excuses.ts'));
// The terminal's words (the run banner, the weekly digest, the status line) load right after the first screen.
const loadTermText = fresh(() => import('./termText.ts'));

type TermLine =
  | { kind: 'cmd'; text: string }
  | { kind: 'sys'; text: string }
  | { kind: 'set'; lot: LotResult; set: SetResult; time: string }
  | { kind: 'step'; time: string; station: string; serial: string; text: string; level: 'ok' | 'warn' | 'fail' }
  | { kind: 'close'; lot: LotResult }
  /** A tagged line of the digest (termText.ts): the SECS/GEM exchange, quality, costs, alarms. */
  | ({ kind: 'info' } & InfoLine);

/** How many of the line's latest beats the terminal prints station steps for (older ones have scrolled away). */
const STEP_BEATS = 10;

const textHash = (t: string) => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** What a station prints when a set goes through it. */
function stepLine(lot: LotResult, set: SetResult, beat: number, routeLength: number, st: Station): TermLine | null {
  if (st.kind === 'aid') return null;
  const base = { kind: 'step' as const, time: shiftClock(lot, beat, routeLength), station: st.name, serial: set.serial };
  if (st.kind === 'process') {
    const secs = 20 + (textHash(`${st.id}|${set.serial}`) % 70);
    if (set.defectAt === st.id && set.code) {
      return { ...base, level: 'warn', text: `cycle ${secs} s  WARN ${(DEFECT_LABEL[set.code] ?? set.code).toLowerCase()}` };
    }
    return { ...base, level: 'ok', text: `cycle ${secs} s  ${st.parts ? `used ${st.parts}` : 'ok'}` };
  }
  const caught = set.caughtAt === st.id;
  const readings = measure(st.id, set.serial, caught).map((r) => `${r.name} ${r.text}${r.ok ? '' : ' ✗'}`).join('  ');
  if (!caught) return { ...base, level: 'ok', text: `${readings}  PASS` };
  const falseFail = set.defectAt === st.id;
  const then = set.outcome === 'REWORKED' ? (falseFail ? 'retest passed' : 'sent to rework, saved') : 'scrapped';
  return { ...base, level: 'fail', text: `${readings}  FAIL${falseFail ? ' (false alarm)' : ''} → ${then}` };
}

/**
 * A week's terminal lines up to a beat of the line's clock: the start command,
 * then one line per set as it leaves the line (a scrapped set leaves at the
 * station that caught it). Beat = Infinity gives the whole week.
 */
function weekLines(lot: LotResult, beat: number, route: readonly Station[], steps: boolean): TermLine[] {
  const index = new Map(route.map((s, i) => [s.id, i]));
  const lines: TermLine[] = [
    { kind: 'cmd', text: `line start --week ${lot.lotNo} --board ${lot.material} --sets ${lot.sets.length} --price ${lot.price} --unit-cost ${lot.unitCost.toFixed(2)}` },
  ];
  // Where each set leaves the line: the end, or the station that scrapped it.
  const sets = lot.sets.map((set, j) => {
    const last = set.outcome === 'SCRAPPED' && set.caughtAt ? (index.get(set.caughtAt) ?? route.length - 1) : route.length - 1;
    return { set, j, last, at: j + last + 1 };
  });
  const exits = (from: number, to: number) => {
    // In the order they leave (a scrapped set leaves at the test that caught it, before the sets ahead of it finish),
    // each stamped with the time it left: the log reads top to bottom in time.
    for (const x of sets.filter((x) => x.at > from && x.at <= to).sort((a, b) => a.at - b.at || a.j - b.j)) {
      lines.push({ kind: 'set', lot, set: x.set, time: shiftClock(lot, x.at, route.length) });
    }
  };
  if (!steps || !Number.isFinite(beat)) {
    exits(-1, beat);
    return lines;
  }
  // Sets that left before the window, then beat by beat: what each station did, and who left.
  const from = Math.max(0, beat - STEP_BEATS + 1);
  exits(-1, from);
  for (let b = from; b <= beat; b++) {
    for (const x of sets) {
      const i = b - x.j;
      if (i < 0 || i > x.last) continue;
      const line = stepLine(lot, x.set, b, route.length, route[i]);
      if (line) lines.push(line);
    }
    exits(b, b + 1);
  }
  return lines;
}

const STAMP: Record<SetResult['outcome'], { text: string; cls: string }> = {
  GOOD: { text: 'QC PASS', cls: 'pass' },
  REWORKED: { text: 'REWORKED', cls: 'rework' },
  SCRAPPED: { text: 'SCRAP', cls: 'scrap' },
  ESCAPED: { text: 'RETURNED', cls: 'return' },
};

/** A fake shift clock: the week's sets spread over Monday to Friday, 06:00-22:00. */
/** The week's clock at a beat of the line: lines print in the order things happen, so the times only go forward. */
function shiftClock(lot: LotResult, beat: number, routeLength: number): string {
  const frac = Math.min(0.999, Math.max(0, beat / (lot.sets.length + routeLength)));
  const day = Math.min(4, Math.floor(frac * 5));
  const mins = 360 + Math.floor((frac * 5 - day) * 960);
  return `W${String(lot.lotNo).padStart(2, '0')} ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][day]} ${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(2)}`;

function SetLine({ lot, set, time }: { lot: LotResult; set: SetResult; time: string }) {
  const stamp = STAMP[set.outcome];
  const sold = set.outcome === 'GOOD' || set.outcome === 'REWORKED';
  // A shipped set clears its price less its parts; a scrapped one loses its parts; a returned one also costs the return.
  const profit = sold ? lot.price - lot.unitCost : set.outcome === 'SCRAPPED' ? -lot.unitCost : -lot.unitCost - lot.returnCost;
  const st = set.defectAt ? STATION[set.defectAt] : null;
  const what = !st || !set.code ? null : st.kind === 'test' ? `false fail at ${st.name}` : `${(DEFECT_LABEL[set.code] ?? set.code).toLowerCase()} at ${st.name}`;
  return (
    <li className={`t-set ${stamp.cls}`}>
      <span className="t-time">{time}</span>
      <span className="t-serial">{set.serial}</span>
      <span className={`stamp ${stamp.cls}`}>{stamp.text}</span>
      <span className="t-num">{sold ? `sold ${usd(lot.price)}` : 'not sold'}</span>
      <span className="t-num">cost {usd(lot.unitCost)}</span>
      <span className={`t-num t-profit ${profit < 0 ? 'neg' : 'pos'}`}>
        {profit < 0 ? 'loss' : 'margin'} {usd(profit)}
        {sold && ` (${Math.round((100 * profit) / lot.price)}%)`}
      </span>
      {what && (
        <span className="t-note">
          {set.outcome === 'ESCAPED' ? '! ' : ''}
          {what}
          {set.caughtAt && set.caughtAt !== set.defectAt ? `, caught by ${STATION[set.caughtAt].name}` : ''}
          {set.outcome === 'ESCAPED' ? ', no test caught it' : ''}
        </span>
      )}
    </li>
  );
}

function CloseLine({ lot }: { lot: LotResult }) {
  const m = lot.money;
  const shipped = lot.good + lot.reworked;
  const pct = m.sales > 0 ? Math.round((100 * lot.capital) / m.sales) : 0;
  return (
    <li className="t-close">
      <span>
        == week {lot.lotNo} closed: shipped {shipped}/{lot.sets.length}
        {lot.scrapped > 0 && `, scrapped ${lot.scrapped}`}
        {lot.escaped > 0 && `, returned ${lot.escaped}`} ==
      </span>
      <span>
        sales {money(m.sales)} − parts {money(m.materials)} − wages {money(m.wages)} − returns {money(m.warranty)} ={' '}
        <b className={lot.capital < 0 ? 'neg' : 'pos'}>
          profit {money(lot.capital)} ({pct}% margin)
        </b>
      </span>
    </li>
  );
}

/** Lines drawn at once: the terminal is a window on the newest output. */
const TERM_SHOW = 260;

/**
 * The floor terminal, docked to the bottom of the window: every station step as
 * it happens, every set stamped as it leaves, each week's books, plant messages
 * and shop purchases.
 */
const TERMINAL_KEY = 'gammon-gauntlet-terminal';
const TERMINAL_H_KEY = 'gammon-gauntlet-terminal-h';
/** The size button's steps, px of log: small (the default), medium, large. */
const TERM_SIZES = [104, 260, 480] as const;
/** A stored or dragged height made safe: a number, between a few lines and most of the window. */
const termHeight = (raw: string | null): number => {
  const h = Number(raw);
  const max = typeof window === 'undefined' ? 480 : Math.max(160, Math.round(window.innerHeight * 0.7));
  return Number.isFinite(h) && h > 0 ? Math.round(Math.max(60, Math.min(max, h))) : TERM_SIZES[0];
};
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function readTerminal(): string | null {
  try {
    return localStorage.getItem(TERMINAL_KEY);
  } catch {
    return null;
  }
}

function Terminal({ lines, live, busy, status }: { lines: TermLine[]; live: TermLine[]; busy: boolean; status: string }) {
  // What is being typed, and what was typed before (the up and down arrows walk through it).
  const [typing, setTyping] = useState('');
  const past = useRef<string[]>([]);
  const at = useRef(0);
  // What was typed and what it got back: kept right above the prompt, under the line's own output, so a reply is
  // never buried by the week going by. Nothing typed is ever run: it is answered with an excuse (excuses.ts, loaded
  // the first time something is typed).
  const [chat, setChat] = useState<{ cmd: boolean; text: string }[]>([]);
  const say = (cmd: boolean, text: string) => setChat((c) => [...c, { cmd, text }].slice(-TERM_CHAT));
  const onCommand = (text: string) => {
    say(true, text);
    const n = past.current.length;
    void loadExcuses().then(
      (m) => say(false, m.excuseFor(text, n)),
      () => say(false, 'The excuse generator failed to load. Even our excuses have excuses.'),
    );
  };
  // Shut until asked for, and as it was left: open, it lies over the bottom of the workbench (F-026).
  const [open, setOpenState] = useState(() => terminalStartsOpen(readTerminal()));
  const setOpen = (f: (o: boolean) => boolean) =>
    setOpenState((o) => {
      const next = f(o);
      try {
        localStorage.setItem(TERMINAL_KEY, next ? 'open' : 'shut');
      } catch {
        // No storage: it is shut again next time.
      }
      return next;
    });
  const box = useRef<HTMLOListElement | null>(null);
  const all = [...lines, ...live].slice(-TERM_SHOW);
  // Follow the output, unless the operator has scrolled up to read.
  const stick = useRef(true);
  // Before the browser paints, not after: an effect scrolled one frame late, so every new line showed for a frame
  // above the fold and then jumped (the terminal flickered while a week ran).
  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  // How tall the log is: dragged by the grip on its top edge, or stepped with the size button; kept between visits.
  const [height, setHeightState] = useState(() => termHeight(readStored(TERMINAL_H_KEY)));
  const setHeight = (h: number) => {
    const next = termHeight(String(h));
    setHeightState(next);
    try {
      localStorage.setItem(TERMINAL_H_KEY, String(next));
    } catch {
      // No storage: the default height next time.
    }
  };
  const drag = useRef<{ y: number; h: number } | null>(null);
  return (
    <div className={`terminal dock ${open ? '' : 'shut'}`} aria-label="Line terminal">
      {open && (
        <div
          className="t-grip"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Drag to resize the terminal"
          title="Drag to resize the terminal"
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, h: height };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => drag.current && setHeightState(termHeight(String(drag.current.h + drag.current.y - e.clientY)))}
          onPointerUp={(e) => {
            if (drag.current) setHeight(drag.current.h + drag.current.y - e.clientY);
            drag.current = null;
          }}
        />
      )}
      <div className="t-bar">
        <span className="t-dots" aria-hidden>
          <i /> <i /> <i />
        </span>
        <span>line01@gammon-plant: ~/mes {busy ? '· running' : '· idle'}</span>
        <span className="t-status">{status}</span>
        {open && (
          <button className="t-toggle" onClick={() => setHeight(TERM_SIZES.find((h) => h > height + 4) ?? TERM_SIZES[0])} title="Make the terminal taller (it goes round: small, medium, large)">
            ⤢ size
          </button>
        )}
        <button className="t-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? '▾ hide' : '▴ show log'}
        </button>
      </div>
      {open && (
        <ol
          ref={box}
          style={{ height }}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
          }}
        >
          {all.map((l, i) =>
            l.kind === 'set' ? (
              <SetLine key={i} lot={l.lot} set={l.set} time={l.time} />
            ) : l.kind === 'close' ? (
              <CloseLine key={i} lot={l.lot} />
            ) : l.kind === 'step' ? (
              <li key={i} className={`t-step ${l.level}`}>
                <span className="t-time">{l.time}</span>
                <span className="t-station">{l.station}</span>
                <span className="t-serial">{l.serial}</span>
                <span>{l.text}</span>
              </li>
            ) : l.kind === 'info' ? (
              <li key={i} className={`t-step ${l.level}`}>
                <span className="t-station">{l.tag}</span>
                <span>{l.text}</span>
              </li>
            ) : (
              <li key={i} className={l.kind === 'cmd' ? 't-cmd' : 't-sys'}>
                {l.kind === 'cmd' ? '$ ' : '# '}
                {l.text}
              </li>
            ),
          )}
          {chat.map((c, i) => (
            <li key={`c${i}`} className={c.cmd ? 't-cmd' : 't-sys t-excuse'}>
              {c.cmd ? '$ ' : '# '}
              {c.text}
            </li>
          ))}
          <li className="t-cmd t-prompt">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = typing.trim().slice(0, 120);
                if (!text) return;
                past.current = [...past.current.slice(-30), text];
                at.current = past.current.length;
                setTyping('');
                stick.current = true;
                onCommand(text);
              }}
            >
              ${' '}
              <input
                className="t-input"
                value={typing}
                onChange={(e) => setTyping(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  at.current = Math.max(0, Math.min(past.current.length, at.current + (e.key === 'ArrowUp' ? -1 : 1)));
                  setTyping(past.current[at.current] ?? '');
                }}
                maxLength={120}
                spellCheck={false}
                autoComplete="off"
                aria-label="Terminal command"
                placeholder="type a command (try: help)"
              />
            </form>
          </li>
        </ol>
      )}
    </div>
  );
}

// ---- running ----------------------------------------------------------------

function Hud(p: {
  run: FactoryRun;
  totals: Totals;
  lastLot: LotResult | null;
  bank: number;
  paused: boolean;
  speed: number;
  autoWeek: boolean;
  /** Undefined until the plant has a shareholder, or a boss with runs left. */
  autoRestart?: boolean;
  /** Who restarts: the shareholders' hat, or the boss's icon. */
  restartBy?: string;
  onAutoRestart: () => void;
  onPause: () => void;
  onSpeed: (s: (typeof SPEEDS)[number]) => void;
  onStop: () => void;
  onAutoWeek: () => void;
  shopOpen: boolean;
  onShop: () => void;
  /** The next product, when the bank can unlock it now. */
  productDue?: string;
  onProducts: () => void;
  sound: boolean;
  onSound: () => void;
}) {
  const line = p.run.line;
  const rolling = p.lastLot?.rollingPct ?? 0;
  const scale = line.shutdownPct * 1.5;
  const level = rolling >= line.shutdownPct ? 'bad' : rolling >= line.warnPct ? 'warn' : 'ok';
  return (
    <div className="hud">
      <button className="stat stat-btn" data-tour="hud-product" onClick={p.onProducts} title="Unlock or switch products: a switch is on the line from next week">
        <span className="stat-label">Building ▾</span>
        <span className="stat-value smaller">
          {line.product.icon} {line.product.name}
          {p.productDue && <span className="deal-dot" title={`You can unlock ${p.productDue}`} />}
        </span>
      </button>
      <Stat label="Material" value={`${line.material.icon} ${line.material.name}`} small />
      <Stat label="Operators / needed" value={staffShort(line.staff, p.run.plant.crew)} small />
      <Stat label="Sets shipped" value={String(p.totals.good + p.totals.reworked)} />
      <Stat label="Run capital" value={money(Math.max(0, p.totals.capital))} />
      <Stat label="Bank" value={money(p.bank)} />
      <div className="gauge" data-tour="fail" title={`Shutdown at ${line.shutdownPct}%, warning at ${line.warnPct}%`}>
        <span className="stat-label">
          Failure rate, last {LOOKBACK_LOTS} weeks {p.run.lotsDone < LOOKBACK_LOTS && <span className="muted">(warming up)</span>}
        </span>
        <div className={`gauge-track ${level}`}>
          <div className="gauge-fill" style={{ width: `${Math.min(100, (100 * rolling) / scale)}%` }} />
          <div className="gauge-mark warn" style={{ left: `${(100 * line.warnPct) / scale}%` }} />
          <div className="gauge-mark limit" style={{ left: `${(100 * line.shutdownPct) / scale}%` }} />
        </div>
        <span className="gauge-text">
          <b>{rolling}%</b> <span className="muted">· shuts down at {line.shutdownPct}%</span>
        </span>
      </div>
      <div className="controls">
        <div className="speeds" role="group" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} className={p.speed === s ? 'on' : ''} onClick={() => p.onSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <button onClick={p.onPause}>{p.paused ? '▶ Resume' : '⏸ Pause'}</button>
        <button className={p.shopOpen ? 'on' : ''} data-tour="shop-btn" onClick={p.onShop} title="Buy tools, stations, staff and materials, and change the build spec, while the line runs">
          🛒 Shop
        </button>
        <button onClick={p.onSound} aria-pressed={!p.sound} title="Mute or unmute all game sound (M)">
          {p.sound ? '🔊 Mute' : '🔇 Muted'}
        </button>
        <button className="quiet" data-tour="stop" onClick={p.onStop}>
          ⏹ Stop run
        </button>
        <label className="toggle" data-tour="autoweek">
          <input type="checkbox" checked={p.autoWeek} onChange={p.onAutoWeek} /> Auto-continue weeks
        </label>
        {p.autoRestart !== undefined && (
          <label className="toggle" title="A shareholder's or a boss's: when a run ends, the next one starts by itself (operators hired; with a shareholder, another bought if the bank covers it; a boss uses up one of its runs)">
            <input type="checkbox" checked={p.autoRestart} onChange={p.onAutoRestart} /> {p.restartBy ?? '🎩'} Auto-restart runs
          </label>
        )}
      </div>
    </div>
  );
}

/** A number that counts up to its value when it appears (at once for a reader who asked for less motion). */
function CountUp({ to }: { to: number }) {
  const still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (still) return;
    let frame = 0;
    const t0 = performance.now();
    const ms = Math.min(1800, 600 + to * 45);
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      // Fast, then slowing into the last few weeks.
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, still]);
  return <>{still ? to : n}</>;
}

/** The run's header: weeks survived, the number the run is played for, with the record (or the next rank) to chase. */
function WeeksSurvived({ weeks, best }: { weeks: number; best: number }) {
  const s = survival(weeks, best);
  return (
    <div className={`weeks ${s.record ? 'record' : ''}`} data-tour="weeks" title={`${s.rank.icon} ${s.rank.name}. ${s.goal}`}>
      <span className="stat-label">Weeks survived</span>
      {/* A new key each week: the number pops as it grows. */}
      <span className="weeks-n" key={weeks}>
        {weeks}
      </span>
      <span className="weeks-goal">
        {s.record ? `🔥 New record (was ${best})` : s.goal}
      </span>
      <span className="weeks-bar" aria-hidden>
        <span style={{ width: `${Math.round(s.progress * 100)}%` }} />
      </span>
      <span className="weeks-rank">
        {s.rank.icon} {s.rank.name}
      </span>
    </div>
  );
}

/** The end of a run: how long the factory survived, big, against the record and the runs before. */
function SurvivedHero({ v, earlier }: { v: Verdict; earlier: readonly number[] }) {
  const runs = [...earlier, v.weeks];
  const top = Math.max(1, ...runs);
  return (
    <div className={`surv ${v.record ? 'record' : ''}`}>
      <div className="surv-count">
        <span className="surv-n">
          <CountUp to={v.weeks} />
        </span>
        <span className="surv-unit">weeks survived</span>
      </div>
      <div className="surv-words">
        <b className="surv-line">{v.record ? `🔥 ${v.line}` : v.line}</b>
        <span>
          {v.rank.icon} {v.rank.name} · #{v.place} of your last {v.of} run{v.of === 1 ? '' : 's'}
        </span>
        <span className="surv-hook">{v.hook}</span>
      </div>
      {runs.length > 1 && (
        <div className="surv-chart" role="img" aria-label={`Weeks survived in your last ${runs.length} runs: ${runs.join(', ')}`}>
          {runs.map((w, i) => (
            <span key={i} className={i === runs.length - 1 ? 'now' : ''} style={{ height: `${Math.max(6, Math.round((100 * w) / top))}%` }} title={`${w} weeks`} />
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${small ? 'smaller' : ''}`}>{value}</span>
    </div>
  );
}

/** Where a set is: the route index it reached, and whether it has left the line (scrapped earlier). */
function setsAt(route: readonly Station[], sets: readonly SetResult[], beat: number) {
  const at = new Map<number, SetResult>();
  const index = new Map(route.map((s, i) => [s.id, i]));
  sets.forEach((s, j) => {
    const i = beat - j;
    if (i < 0 || i >= route.length) return;
    // A scrapped set leaves the line at the station that caught it.
    if (s.outcome === 'SCRAPPED' && s.caughtAt && i > (index.get(s.caughtAt) ?? route.length)) return;
    at.set(i, s);
  });
  return { at, index };
}

/** The stations that have a set at them right now, for the line builder's tiles. */
function busyStations(run: FactoryRun, anim: Anim | null, phase: Phase): ReadonlySet<StationId> {
  if (!anim || phase !== 'running') return new Set();
  const route = anim.route.length ? anim.route : run.line.route;
  return new Set([...setsAt(route, anim.lot.sets, anim.beat).at.keys()].map((i) => route[i].id));
}

/** What a set looks like at a station: what a watcher can see, including defects the line does not know about yet. */
function setLook(s: SetResult, at: number, index: Map<StationId, number>): 'ok' | 'defect' | 'rework' | 'scrap' {
  const caught = s.caughtAt ? index.get(s.caughtAt)! : Infinity;
  if (at >= caught) return s.outcome === 'SCRAPPED' ? 'scrap' : 'rework';
  if (s.defectAt && index.get(s.defectAt)! <= at) return 'defect';
  return 'ok';
}

function stationStats(line: LineSettings, st: Station, lotNo: number): [string, string][] {
  const rate = defectRate(line, st.id, lotNo);
  if (st.kind === 'aid') return [['Cuts', `${st.aids!.stations.length} stations −${Math.round(100 * (1 - st.aids!.mult))}%`]];
  if (st.kind === 'test') {
    const best = Object.keys(st.covers ?? {})
      .map((c) => [c as DefectClass, detectChance(line, st.id, c as DefectClass)] as const)
      .sort((a, b) => b[1] - a[1]);
    return [
      ['Catches', best.length ? `${best[0][0]} ${Math.round(best[0][1] * 100)}%` : '—'],
      ['False fails', `${(rate * 100).toFixed(1)}%`],
    ];
  }
  const rows: [string, string][] = [['Defect rate', `${(rate * 100).toFixed(1)}%`]];
  if (st.id === 'PACK' && line.packCheck > 0) rows.push(['Label scan', `${Math.round(line.packCheck * 100)}%`]);
  return rows;
}

function Line({ run, anim, totals, station }: { run: FactoryRun; anim: Anim | null; totals: Totals; station?: (id: StationId) => ReactNode }) {
  // A station's card, as on the 3D line: hover a tile (or tap it), and the card's buttons work while the pointer is on it.
  const [card, setCard] = useState<{ id: StationId; x: number; y: number; over: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // The card closes a moment after the pointer leaves, not at once: on the bottom row it hangs below the grid, and the
  // pointer crosses a gap (outside the grid's box) on its way to the card's buttons (F-053).
  const grace = useMemo(() => hoverGrace(() => setCard(null)), []);
  const stay = grace.stay;
  const closeSoon = grace.leave;
  useEffect(() => stay, [stay]);
  const show = (id: StationId, el: HTMLElement) => {
    stay();
    const wrap = wrapRef.current;
    if (!wrap || !station) return;
    const w = wrap.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const view = el.closest('.dock-body')?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    // Over the tile when there is more room above it in the panel, else under it.
    const over = r.top - view.top > view.bottom - r.bottom;
    setCard({ id, x: r.left + r.width / 2 - w.left, y: (over ? r.top : r.bottom) - w.top, over });
  };
  const line = run.line;
  const route = line.route;
  const lotNo = anim?.lot.lotNo ?? run.lotsDone + 1;
  const sets = anim?.lot.sets ?? [];
  const beat = anim?.beat ?? -1;
  const { at, index } = setsAt(route, sets, beat);
  const dense = route.length > DENSE_AFTER;

  // Sets that left the line in this lot, by where they ended up.
  const bins = { good: totals.good, reworked: totals.reworked, scrapped: totals.scrapped, shippedDefective: 0 };
  sets.forEach((s, j) => {
    const leftAt = s.outcome === 'SCRAPPED' && s.caughtAt ? index.get(s.caughtAt)! : route.length - 1;
    if (beat - leftAt > j) {
      if (s.outcome === 'GOOD') bins.good++;
      else if (s.outcome === 'REWORKED') bins.reworked++;
      else if (s.outcome === 'SCRAPPED') bins.scrapped++;
      else bins.shippedDefective++;
    }
  });

  return (
    <div
      className="line-wrap"
      ref={wrapRef}
      onMouseLeave={closeSoon}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('.line > li, .s3-card')) setCard(null);
      }}
    >
      {card && station && (
        <div
          className={`s3-card line-card ${card.over ? 'card-over' : 'card-under'}`}
          style={{ left: `clamp(150px, ${card.x}px, calc(100% - 150px))`, top: card.y }}
          role="dialog"
          aria-label="Station status"
          onMouseEnter={stay}
          onMouseLeave={closeSoon}
        >
          {station(card.id)}
        </div>
      )}
      <ol className={`line ${dense ? 'dense' : ''}`} style={{ '--cols': route.length } as CSSProperties}>
        {route.map((st, i) => {
          const set = at.get(i) ?? null;
          const look = set ? setLook(set, i, index) : null;
          const hit = set && set.defectAt === st.id;
          const caughtHere = set && set.caughtAt === st.id;
          const failed = caughtHere && st.kind === 'test';
          const reading = set && st.kind === 'test' ? measure(st.id, set.serial, !!failed) : [];
          const shown = reading.find((r) => !r.ok) ?? reading[0];
          return (
            <li
              key={st.id}
              className={`station ${st.kind} ${hit ? 'hit' : ''} ${failed ? 'caught' : ''} ${card?.id === st.id ? 'picked' : ''}`}
              style={{ '--area': AREA_COLOR[st.area] } as CSSProperties}
              title={station ? undefined : `${st.name} (${AREA_LABEL[st.area]}): ${st.does}`}
              onMouseEnter={(e) => show(st.id, e.currentTarget)}
              onClick={(e) => show(st.id, e.currentTarget)}
            >
              <div className="station-head">
                <span className="station-icon" aria-hidden>
                  {st.icon}
                </span>
                <span className="station-name">{st.name}</span>
              </div>
              {!dense && <p className="station-does">{st.does}</p>}
              <div className="slot">
                {set ? (
                  <span className={`set ${look}`} title={set.code ? DEFECT_LABEL[set.code] : 'No defect'}>
                    {set.serial}
                    {hit && <em>{DEFECT_LABEL[set.code!]}</em>}
                    {caughtHere && <em>{set.outcome === 'SCRAPPED' ? 'Scrapped' : st.kind === 'test' ? 'Reworked' : 'Repacked'}</em>}
                    {!hit && !caughtHere && shown && <em className={shown.ok ? 'pass' : 'fail'}>{shown.text}</em>}
                  </span>
                ) : (
                  <span className="set empty">{st.kind === 'aid' ? 'aid' : 'idle'}</span>
                )}
              </div>
              <dl className="station-stats">
                {stationStats(line, st, lotNo).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
                {!dense && (
                  <div>
                    <dt>Defects this run</dt>
                    <dd>{totals.defectsBy[st.id] ?? 0}</dd>
                  </div>
                )}
              </dl>
            </li>
          );
        })}
      </ol>
      <div className="bins">
        <Bin label="Shipped" value={bins.good + bins.reworked + bins.shippedDefective} sub={`${bins.reworked} after rework`} kind="good" />
        <Bin label="Scrapped" value={bins.scrapped} sub={`rework saves ${Math.round(line.reworkSuccess * 100)}%`} kind="scrap" />
        <Bin label="Customer returns" value={totals.returns} sub={`defects the line missed · ${money(line.returnCost)} each`} kind="bad" />
      </div>
    </div>
  );
}

/** The readings of every test station that has a set in it right now, last station first. */
function TestBench({ run, anim }: { run: FactoryRun; anim: Anim | null }) {
  const route = run.line.route;
  const { at } = setsAt(route, anim?.lot.sets ?? [], anim?.beat ?? -1);
  const rows = [...at]
    .filter(([i]) => route[i].kind === 'test' && route[i].readings?.length)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 5)
    .map(([i, set]) => {
      const st = route[i];
      const fail = set.caughtAt === st.id;
      return { st, set, fail, readings: measure(st.id, set.serial, fail) };
    });
  return (
    <div className="bench">
      <h3>Test bench</h3>
      {rows.length === 0 ? (
        <p className="muted small">Readings show here while a set is in a test station.</p>
      ) : (
        <table>
          <tbody>
            {rows.map(({ st, set, fail, readings }) => (
              <tr key={st.id} className={fail ? 'fail' : ''}>
                <th>
                  {st.icon} {st.name}
                  <span className="muted small"> {set.serial}</span>
                </th>
                <td>
                  {readings.map((r) => (
                    <span key={r.name} className={`reading ${r.ok ? 'pass' : 'fail'}`}>
                      {r.name} <b>{r.text}</b> {r.ok ? '✓' : '✗'}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Bin({ label, value, sub, kind }: { label: string; value: number; sub: string; kind: string }) {
  return (
    <div className={`bin ${kind}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="muted small">{sub}</span>
    </div>
  );
}

/** What is going on this coming week, as a strip under the HUD. */
/** The card that opens when a station on the line is pointed at: how it is doing, what is wrong, and what can be done. */
function StationCard({ id, h, bank, onRepair, onService }: { id: StationId; h: StationHealth; bank: number; onRepair: () => void; onService: () => void }) {
  const st = STATION[id];
  const isTest = st.kind === 'test';
  return (
    <div className={`station-card ${h.level}`}>
      <b>
        {st.icon} {st.name}
      </b>
      <span className="muted small">{st.does}</span>
      {h.issue ? <p className={`sc-issue ${h.level}`}>{h.level === 'bad' ? '🛑' : '⚠️'} {h.issue}</p> : <p className="sc-issue ok">✓ Running normally</p>}
      {st.kind !== 'aid' && (
        <dl>
          <dt>{isTest ? 'Good sets wrongly failed' : 'Sets that pick up a defect'}</dt>
          <dd>
            {(h.rate * 100).toFixed(1)}% <span className="muted">({h.timesNew.toFixed(1)}× week 1)</span>
          </dd>
          <dt>Wear</dt>
          <dd>{h.wearWeeks} weeks</dd>
          <dt>{isTest ? 'False fails' : 'Defects'} last week / this run</dt>
          <dd>
            {h.lastWeek} / {h.thisRun}
          </dd>
          {h.topFault && (
            <>
              <dt>Most common</dt>
              <dd>
                {(DEFECT_LABEL[h.topFault.code] ?? h.topFault.code).toLowerCase()} ({h.topFault.count})
              </dd>
            </>
          )}
        </dl>
      )}
      <div className="sc-actions">
        {h.repairCost !== null && (
          <button className="primary" disabled={h.repairCost > bank} onClick={onRepair} title="Call the repair crew: the breakdown ends now">
            🔧 Repair · {money(h.repairCost)}
          </button>
        )}
        {h.serviceCost !== null && (
          <button disabled={h.serviceCost > bank} onClick={onService} title="Service the station: half its wear is gone from next week">
            🧰 Service · {money(h.serviceCost)}
          </button>
        )}
        {h.repairCost === null && h.serviceCost === null && st.kind !== 'aid' && <span className="muted small">Nothing to service yet.</span>}
      </div>
    </div>
  );
}

/** Sets shipped, scrapped and returned so far this run, counting the ones that have left the line this week. */
function liveBins(totals: Totals, anim: Anim | null): { shipped: number; scrapped: number; returns: number } {
  let shipped = totals.good + totals.reworked;
  let scrapped = totals.scrapped;
  if (anim) {
    const index = new Map(anim.route.map((s, i) => [s.id, i]));
    anim.lot.sets.forEach((s, j) => {
      const leftAt = s.outcome === 'SCRAPPED' && s.caughtAt ? (index.get(s.caughtAt) ?? anim.route.length - 1) : anim.route.length - 1;
      if (anim.beat - leftAt <= j) return;
      if (s.outcome === 'SCRAPPED') scrapped++;
      else shipped++;
    });
  }
  return { shipped, scrapped, returns: totals.returns };
}

function Events({ events }: { events: readonly ActiveEvent[] }) {
  if (events.length === 0) return null;
  return (
    <ul className="events">
      {events.map((e) => (
        <li key={`${e.id}-${e.material ?? e.station ?? ''}`} className={EVENT[e.id].good ? 'good' : 'bad'} title={eventLine(e)}>
          {EVENT[e.id].icon} {EVENT[e.id].name}
          {e.material && <> · {MATERIAL[e.material].name}</>}
          {e.station && <> · {STATION[e.station].name}</>}
          <span className="muted"> · {e.weeksLeft === 1 ? 'this week' : `${e.weeksLeft} weeks`}</span>
        </li>
      ))}
    </ul>
  );
}

interface Trouble {
  station: StationId;
  code: string;
  count: number;
  saved: number;
  scrapped: number;
  escaped: number;
}

/** This week's defects grouped by where they came from, worst first. */
function troubles(lot: LotResult): Trouble[] {
  const m = new Map<string, Trouble>();
  for (const s of lot.sets) {
    if (!s.defectAt || !s.code) continue;
    const k = `${s.defectAt}|${s.code}`;
    const t = m.get(k) ?? { station: s.defectAt, code: s.code, count: 0, saved: 0, scrapped: 0, escaped: 0 };
    t.count++;
    if (s.outcome === 'REWORKED') t.saved++;
    else if (s.outcome === 'SCRAPPED') t.scrapped++;
    else if (s.outcome === 'ESCAPED') t.escaped++;
    m.set(k, t);
  }
  return [...m.values()].sort((a, b) => b.escaped - a.escaped || b.scrapped - a.scrapped || b.count - a.count);
}

/** The line stands still between weeks: what happened, what is coming, and next week's material. */
function WeekReport(p: {
  run: FactoryRun;
  lot: LotResult;
  /** False while the next week is already on the line: the report stays up to read, without its buttons. */
  current: boolean;
  offer: KaizenId[];
  auto: boolean;
  onPick: (id: KaizenId) => void;
  onNext: () => void;
}) {
  const { run, lot } = p;
  const line = run.line;
  const shipped = lot.good + lot.reworked;
  const verdict = lot.warning ? 'warn' : lot.capital < 0 ? 'warn' : 'ok';
  const list = troubles(lot).slice(0, 5);
  const m = lot.money;
  const short = lot.staff.onSite < lot.staff.need;
  const nextNo = lot.lotNo + 1;
  return (
    <div className={`week-report ${p.current ? '' : 'past'}`} role="region" aria-label={`Week ${lot.lotNo} report`}>
      <header>
        <h2>
          📋 Week {lot.lotNo} report {!p.current && <span className="tag">last week · week {nextNo} is on the line</span>}
        </h2>
        <span className={`verdict ${verdict}`}>
          {lot.warning
            ? `⚠️ Quality slipping: ${lot.rollingPct}% failed over the last ${LOOKBACK_LOTS} weeks; the plant shuts at ${line.shutdownPct}%.`
            : lot.capital < 0
              ? '📉 A losing week: costs were more than sales.'
              : `✅ ${shipped} sets shipped, ${money(lot.capital)} profit.`}
        </span>
      </header>
      <div className="week-grid">
        <section>
          <h4>Output</h4>
          <dl>
            <dt>Sets started</dt>
            <dd>
              {lot.sets.length} <span className="muted small">in {MATERIAL[lot.material].icon} {MATERIAL[lot.material].name}</span>
            </dd>
            <dt>Shipped</dt>
            <dd>
              <b>{shipped}</b> {lot.reworked > 0 && <span className="muted small">({lot.reworked} after rework)</span>}
            </dd>
            <dt>Scrapped</dt>
            <dd className={lot.scrapped ? 'bad' : ''}>{lot.scrapped}</dd>
            <dt>Came back from customers</dt>
            <dd className={lot.escaped ? 'bad' : ''}>{lot.escaped}</dd>
            <dt>Failed this week</dt>
            <dd>
              {lot.failurePct}% <span className="muted small">· {lot.rollingPct}% over {LOOKBACK_LOTS} weeks</span>
            </dd>
          </dl>
        </section>
        <section>
          <h4>Money</h4>
          <dl className="money">
            <dt>Sales</dt>
            <dd>+{money(m.sales)}</dd>
            <dt title={line.costs.map((c) => `${c.name} ${money2(c.cost)}`).join('\n')}>Parts &amp; materials</dt>
            <dd>−{money(m.materials)}</dd>
            <dt title={`Operators ${money(line.payroll.operators)} · crew ${money(line.payroll.crew)} · robots ${money(line.payroll.robots)} · parts ${money(line.payroll.modules)}`}>Wages &amp; upkeep</dt>
            <dd>
              −{money(m.wages)}
              {line.payroll.modules > 0 && <span className="muted small"> · parts {money(line.payroll.modules)}</span>}
            </dd>
            <dt>Returns</dt>
            <dd>−{money(m.warranty)}</dd>
            <dt className="total">Profit</dt>
            <dd className={`total ${lot.capital < 0 ? 'bad' : ''}`}>{money(lot.capital)}</dd>
          </dl>
        </section>
        <section className="wrong">
          <h4>What went wrong, and where</h4>
          {line.modules.power.over > 0 && (
            <p className="warn small">
              ⚡ Brownout: the parts draw {line.modules.power.draw} ⚡ and the plant supplies {line.modules.power.supply}. Fewer sets and more defects until a generator goes in or a part comes off.
            </p>
          )}
          {line.modules.fitted.some((f) => !f.active) && (
            <p className="warn small">
              💤 Idle, costing upkeep for nothing: {line.modules.fitted.filter((f) => !f.active).map((f) => `${MODULE[f.id]?.name ?? f.id} (${f.why})`).join(', ')}.
            </p>
          )}
          {line.modules.combos.length > 0 && (
            <p className="good small">
              🧩 Combos on the line: {line.modules.combos.map((c) => `${c.icon} ${c.name}`).join(', ')}.
            </p>
          )}
          {list.length === 0 ? (
            <p className="muted">Nothing: a clean week.</p>
          ) : (
            <ul>
              {list.map((t) => {
                const st = STATION[t.station];
                const falseFail = st.kind === 'test';
                return (
                  <li key={`${t.station}${t.code}`}>
                    <b>
                      {st.icon} {st.name}
                    </b>
                    : {t.count}× {falseFail ? 'good sets wrongly failed' : (DEFECT_LABEL[t.code] ?? t.code).toLowerCase()}
                    <span className="muted small">
                      {' '}
                      → {[t.saved && `${t.saved} reworked`, t.scrapped && `${t.scrapped} scrapped`, t.escaped && `${t.escaped} reached customers`]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {list.some((t) => t.escaped > 0) && <p className="small">Faults reaching customers mean no test covers them well: see test coverage between runs.</p>}
        </section>
        <section>
          <h4>Staff</h4>
          <p>
            Last week <b>{lot.staff.onSite}</b> operators were in; the line needed {lot.staff.need}.
          </p>
          <p className={short ? 'bad small' : 'muted small'}>
            {short
              ? 'Short-handed: fewer sets and more defects. Hire in the shop below, buy cobots, or buy higher-Mk machines.'
              : lot.staff.onSite > lot.staff.need
                ? 'Extra hands: a few more sets a week.'
                : 'Fully staffed.'}
          </p>
          <p className="small">
            <b>On the payroll now:</b> {staffSummary(line.staff, run.plant.crew)}.
          </p>
          {lot.maintenance.length > 0 && (
            <p className="small">
              <b>🧰 Servicers, one machine a day:</b> {maintenanceText(lot)}.
            </p>
          )}
        </section>
      </div>

      <section className="week-next">
        <h4>Week {nextNo}: what is coming</h4>
        {run.events.length === 0 ? (
          <p className="muted">Nothing unusual on the calendar.</p>
        ) : (
          <ul className="news">
            {run.events.map((e) => (
              <li key={`${e.id}${e.material ?? e.station ?? ''}`} className={EVENT[e.id].good ? 'good' : 'bad'}>
                {lot.news && lot.news.id === e.id && <span className="tag">new</span>} {EVENT[e.id].icon} <b>{EVENT[e.id].name}</b>: {eventLine(e)}
                {e.weeksLeft > 1 && <span className="muted small"> ({e.weeksLeft} weeks left)</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.offer.length > 0 && (
        <section className="week-upgrade">
          <h4>Upgrade: pick one (it lasts until this run shuts down)</h4>
          <div className="cards3">
            {p.offer.map((id) => (
              <button key={id} className={`kaizen-card ${isTradeOff(id) ? 'tradeoff' : ''}`} onClick={() => p.onPick(id)}>
                <span className="kaizen-ribbon">{isTradeOff(id) ? '⚖️ Trade-off' : '✚ Boost'}</span>
                <span className="kaizen-icon">{KAIZEN[id].icon}</span>
                <b>{KAIZEN[id].name}</b>
                <span className="kaizen-text">{KAIZEN[id].text}</span>
                <span className="kaizen-fx">
                  {cardEffects(id).map((e) => (
                    <span key={e.text} className={e.good ? 'fx good' : 'fx bad'}>
                      {e.text}
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <footer className={p.current ? '' : 'idle'}>
        <button className="primary big" disabled={!p.current || p.offer.length > 0} onClick={p.onNext}>
          ▶ Start week {nextNo}
        </button>
        <span className="muted small">
          {!p.current
            ? 'The line is running.'
            : p.auto
              ? 'Auto-continue is on: the next week starts in a moment.'
              : p.offer.length > 0
                ? 'Pick an upgrade first.'
                : 'The line waits for you.'}
        </span>
      </footer>
    </div>
  );
}

// ---- between runs -------------------------------------------------------------

interface ShopActions {
  buy: (kind: Purchase['kind'], id: string) => void;
  /** Parts: buy a copy (fitted at `at` if it can go there), fit or move one (null: to the shelf), swap two. */
  buyPart: (id: ModuleId, at?: string) => void;
  fitPart: (uid: string, at: string | null) => void;
  swapPart: (out: string, inn: string) => void;
  /** Puts a rival the plant owns in its step, or (null) the standard station back (free). */
  chooseRival: (station: StationId, rival: RivalId | null) => void;
  /** A newly unlocked part has been looked at (its NEW tag goes). */
  seen: (id: ModuleId) => void;
  /** Takes a bought station off the line into storage, or puts a stored one back (free). */
  move: (id: StationId, to: 'line' | 'storage') => void;
  letGo: (id: RoleId | 'worker') => void;
  choose: (id: ProductId) => void;
  material: (id: MaterialId) => void;
  option: (id: OptionId) => void;
  /** Goes to a station's machine in the line builder's inspector (where its Mk upgrade is). */
  showMachine: (id: StationId) => void;
  /** Opens the Products tab. */
  showProducts?: () => void;
  /** A shortcut (shortcut.ts): goes to where a station, a machine's Mk, a product or a robot is bought. */
  go: (g: Go) => void;
}

type ShopTab = 'giga' | 'workshops' | 'improvements' | 'tests' | 'aids' | 'materials' | 'parts' | 'staff' | 'robots' | 'roulette';

/** The roulette table while a company holiday is on. */
interface Table {
  /** While the line waits for the casino: starts it again. */
  backToWork?: () => void;
  bank: number;
  spinsLeft: number;
  /** Spins the wheel; null if the stake cannot be covered. */
  play: (bet: Bet, stake: number) => { n: number; delta: number } | null;
}

const TABS: readonly [ShopTab, string][] = [
  ['giga', '🏗️ Giga projects'],
  ['workshops', 'Tools & machines'],
  ['improvements', 'Plant improvements'],
  ['tests', 'Test stations'],
  ['aids', 'Process aids & steps'],
  ['materials', 'Board materials'],
  ['parts', 'Parts & finishes'],
  ['staff', 'Staff'],
  ['robots', '🤖 Robots'],
];

/** The line builder with its parts half wired to the shop. */
function LineBuilder({ save, shop, ...rest }: Omit<FloorPlanProps, 'parts'> & { save: Save; shop: ShopActions }) {
  return <FloorPlan {...rest} parts={partsProps(save, shop)} />;
}

/** The parts' half of the line builder, wired to the shop. */
function partsProps(save: Save, shop: ShopActions): PartsProps {
  const owned = ownedOf(save);
  return {
    owned,
    bank: save.bank,
    price: (kind, id) => priceOf(owned, kind, id, save.deals),
    onBuy: (id, at) => shop.buyPart(id, at),
    onFit: (uid, at) => shop.fitPart(uid, at),
    onSwap: (out, inn) => shop.swapPart(out, inn),
    onBuySlot: () => shop.buy('slot', 'line'),
    onBuy2: (kind, id) => shop.buy(kind, id),
    onChooseRival: (station, rival) => shop.chooseRival(station, rival),
    onShowProducts: shop.showProducts,
    onGo: shop.go,
    seen: save.seenModules,
    onSeen: (id) => shop.seen(id),
  };
}

/** A deal's item in plain words. */
function dealName(save: Save, d: Deal): string {
  switch (d.kind) {
    case 'level': return UPGRADE[d.id as UpgradeId].name;
    case 'station': return STATION[d.id].name;
    case 'product': return `Tooling for ${PRODUCT[d.id as ProductId].name}`;
    case 'mk': return WORKSHOP[d.id as keyof typeof WORKSHOP].tiers[mkOf(plantOf(save), d.id as keyof typeof WORKSHOP)].name;
    case 'material': return MATERIAL[d.id as MaterialId].name;
    case 'option': return OPTION[d.id].name;
    case 'giga': return GIGA[d.id as GigaId].name;
    case 'crew': return `Hiring a ${ROLE[d.id as RoleId].name.toLowerCase()}`;
    case 'robot': return ROBOT[d.id as RobotId].name;
    case 'hire': return 'Hiring';
    case 'module': return MODULE[d.id]?.name ?? d.id;
    case 'slot': return 'Capacity for another part';
    case 'rival': return RIVAL[d.id]?.name ?? d.id;
    case 'tune': return d.id;
    case 'boss': return BOSS_LEVELS[Number(d.id) - 1]?.name ?? 'A boss';
    case 'brew': return `Beerbot brew: ${BREWS[Number(d.id) - 1]?.name ?? d.id}`;
  }
}

/**
 * A buy button at today's price (deal applied). The deal badge sits outside the
 * button so the button's text is only the price (the soak bots read it).
 */
function BuyButton({ save, shop, kind, id, none = 'Maxed' }: { save: Save; shop: ShopActions; kind: Purchase['kind']; id: string; none?: string }) {
  const o = ownedOf(save);
  const price = priceOf(o, kind, id, save.deals);
  if (price === null) {
    // Locked by something the plant can get: the greyed button is a shortcut to it.
    const lock = whyLocked(o, kind, id);
    return lock ? <Locked lock={lock} onGo={shop.go} /> : <button disabled>{none}</button>;
  }
  const deal = save.deals.find((d) => d.kind === kind && d.id === id);
  return (
    <span className="buy">
      {deal && (
        <span className="deal-tag" title={`Was ${money(listPrice(o, kind, id) ?? 0)}`}>
          −{deal.pct}%
        </span>
      )}
      <button disabled={price > save.bank} onClick={() => shop.buy(kind, id)}>
        {money(price)}
      </button>
    </span>
  );
}

/** The tabs of the workbench between runs. */
type YardTab = 'review' | 'line' | 'shop' | 'products' | 'scores';

function Between({ save, summary, onStart, shop: runShop, restarting, onAutoRestart }: {
  save: Save; summary: Summary | null; onStart: () => void; shop: ShopActions;
  /** Auto-restart is about to start the next run. */
  restarting: boolean;
  onAutoRestart: () => void;
}) {
  const [introOpen, setIntroOpen] = useState(false);
  // A machine asked for (a locked choice's 🔧): this screen's line builder opens at it.
  const [focus, setFocus] = useState<{ id: StationId; n: number; machine?: boolean } | null>(null);
  const [shopWant, setShopWant] = useState<{ tab: ShopTab; n: number } | null>(null);
  const shop: ShopActions = {
    ...runShop,
    showMachine(id) {
      shop.go({ to: 'machine', id });
    },
    showProducts() {
      setTab('products');
    },
    go(g) {
      if (g.to === 'station' || g.to === 'machine') {
        setTab('line');
        setFocus((f) => ({ id: g.id, n: (f?.n ?? 0) + 1, machine: g.to === 'machine' }));
      } else if (g.to === 'product') setTab('products');
      else {
        setTab('shop');
        setShopWant((w) => ({ tab: 'robots', n: (w?.n ?? 0) + 1 }));
      }
      flashTarget(g);
    },
  };
  const plant = plantOf(save);
  const product = PRODUCT[save.product];
  const route = routeFor(save.product, save.installed);
  // After a run the review comes first; before the first run, the line to build.
  const [picked, setTab] = useState<YardTab>(summary ? 'review' : 'line');
  const tab = picked === 'review' && !summary ? 'line' : picked;
  const tabs: [YardTab, string][] = [
    ...(summary ? ([['review', '📋 Run review']] as [YardTab, string][]) : []),
    ['line', '🏭 Build the line'],
    ['shop', '🛒 Shop'],
    ['products', '📦 Product & build spec'],
    ['scores', '🏆 Leaderboard & coverage'],
  ];
  return (
    <div className="between">
      {summary ? (
        <div className={`summary ${summary.reason === 'QUALITY_HOLD' ? 'hold' : ''}`}>
          <h2>{summary.reason === 'QUALITY_HOLD' ? '🛑 Quality hold: factory shut down' : 'Run stopped'}</h2>
          <SurvivedHero v={summary.verdict} earlier={summary.earlier} />
          <p>
            {PRODUCT[summary.product].icon} {PRODUCT[summary.product].name}: {summary.lots} weeks, <b>{summary.shipped} sets shipped</b>,{' '}
            {money(summary.capital)} earned
            {summary.reason === 'QUALITY_HOLD' && <> · failure rate {summary.rollingPct}% at shutdown</>}
            {summary.topDefect && <> · most lost sets came from <b>{summary.topDefect}</b></>}
          </p>
          {summary.rank && <p className="rank">🏆 #{summary.rank} on your high-score table</p>}
        </div>
      ) : (
        <div className={`intro ${introOpen ? 'open' : ''}`}>
          <h2>Run a backgammon-set factory</h2>
          <p className="intro-lead">
            Press <b>Go</b> and watch the line build backgammon sets. Keep failures under {BASE.shutdownPct}%; spend what it earns on a better
            line.
          </p>
          {/* On a phone the rest waits behind this button, so Go is on the first screen. */}
          <button type="button" className="link intro-more" onClick={() => setIntroOpen(true)}>
            How it works ▾
          </button>
          <p>
            Start with classic walnut sets, one week at a time. Every station can put a defect into a set, and defects get more
            common every week as demand and wear build up. Test stations catch the kinds of defect they test for; rework saves
            some, and anything no test catches reaches a customer and comes back as a return.
          </p>
          <p>
            After each week the line stops for a report: what you made and earned, what went wrong and where, and what is coming
            (tariffs, a supplier going down, a breakdown, a rush order...). Pick next week's material there, and every{' '}
            {KAIZEN_EVERY} weeks an upgrade card.
          </p>
          <p>
            When more than {BASE.shutdownPct}% of the sets in the last {LOOKBACK_LOTS} weeks fail, the factory shuts down. Spend what
            it earned on workshop machines, improvements, test stations, materials, staff and smarter products (LED boards, GPS
            trackers, mil-spec sealed cases, magnetic AI sets), then go again.
          </p>
          <p>
            <b>Build the line below:</b> drag a station from the parts bin onto the line to install it (on a phone, tap it and
            press Install), drag a bought one off to store it, and click any station to see what it does, what goes wrong there
            and which test catches it. Its card also lets you swap in a rival station, pick an upgrade path (speed or precision,
            sensitive or forgiving) and fit parts, each with a gain and a cost.
          </p>
          <p>
            New here? <b>🎓 Tutorial</b> at the top of the page walks you through a run, one button at a time.
          </p>
        </div>
      )}

      <div className="start-row">
        <button className="primary big" data-tour="go" onClick={onStart}>
          ▶ {summary ? 'Start next run' : 'Go'}
        </button>
        <span className="bank">
          Bank: <b>{money(save.bank)}</b>
        </span>
        <span className="muted">
          Next run: {product.icon} <b>{product.name}</b> · {route.length} stations · {money(product.margin)} a set ·{' '}
          {save.workers}/{staffNeeded(plant)} staff
        </span>
        {save.bestWeeks > 0 && (
          <span className="best-weeks" title="The longest your factory has survived. Beat it.">
            🏆 Record: <b>{save.bestWeeks} weeks</b>
          </span>
        )}
        <PlayerName />
        {(save.crew.shareholder ?? 0) > 0 ? (
          <label className="toggle auto-restart" title="When a run ends, the next one starts by itself: the operators the line needs are hired and another shareholder is bought if the bank covers it">
            <input type="checkbox" checked={save.autoRestart} onChange={onAutoRestart} /> 🎩 Auto-restart runs ({save.crew.shareholder} shareholder{save.crew.shareholder === 1 ? '' : 's'})
          </label>
        ) : (
          save.boss && save.boss.runs > 0 && (
            <label className="toggle auto-restart" title="When a run ends, the next one starts by itself (the operators the line needs are hired), for as many runs as the boss has left">
              <input type="checkbox" checked={save.autoRestart} onChange={onAutoRestart} /> {BOSS_ICON} Auto-restart runs ({BOSS_LEVELS[save.boss.level - 1].name}: {save.boss.runs} run{save.boss.runs === 1 ? '' : 's'} left)
            </label>
          )
        )}
      </div>
      {restarting && <p className="auto-restart-note">{(save.crew.shareholder ?? 0) > 0 ? '🎩' : BOSS_ICON} Auto-restart: the next run starts by itself in a few seconds. Untick Auto-restart to stop here.</p>}
      {save.workers < staffNeeded(plant) && !restarting && <p className="bad small">⚠️ Short-handed for this line: hire in the shop's Staff tab.</p>}
      {/* The same workbench as during a run: one box of one size, tabs that are always there. */}
      <div className="workbench">
        <div className="dock-tabs" role="tablist" aria-label="Workbench">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" data-tour={`tab-${id}`} aria-selected={tab === id} className={`${tab === id ? 'on' : ''} ${id === 'line' ? 'nudge' : ''}`} onClick={() => setTab(id)}>
              {label}
              {id === 'shop' && save.deals.length > 0 && <span className="deal-dot" title="Something is on sale" />}
            </button>
          ))}
          <span className="dock-bank">
            Bank <b>{money(save.bank)}</b>
          </span>
        </div>
        <div className="dock-body">
      {summary && (
        <div className={`dock-pane summary ${summary.reason === 'QUALITY_HOLD' ? 'hold' : ''}`} hidden={tab !== 'review'}>
          <Review r={summary.review} reason={summary.reason} lost={summary.lost} save={save} shop={shop} v={summary.verdict} />
        </div>
      )}
      <div className="dock-pane" hidden={tab !== 'line'}>
      <Suspense fallback={<div className="floor" />}>
      <LineBuilder
        save={save}
        shop={shop}
        product={save.product}
        material={save.material}
        installed={save.installed}
        stored={save.stored}
        mk={save.mk}
        bank={save.bank}
        colours={AREA_COLOR}
        price={(kind, id) => priceOf(ownedOf(save), kind, id, save.deals)}
        onBuy={(kind, id) => shop.buy(kind, id)}
        onMove={shop.move}
        focus={focus}
      />
      </Suspense>
      </div>
      <div className="dock-pane yard-shop" hidden={tab !== 'shop'}>
      {save.deals.length > 0 && (
        <div className="deals">
          <b>🏷️ On sale until the next run ends:</b>
          {save.deals.map((d) => (
            <span key={`${d.kind}${d.id}`} className="chip deal">
              {dealName(save, d)} −{d.pct}%
            </span>
          ))}
        </div>
      )}
      <Shop save={save} shop={shop} want={shopWant} />
      </div>
      <div className="dock-pane product-spec" hidden={tab !== 'products'}>
      <h3>
        📦 Products <span className="muted small">· what the next run builds</span>
      </h3>
      <Products save={save} shop={shop} />
      <BuildSpec run={null} save={save} shop={shop} />
      </div>
      <div className="dock-pane" hidden={tab !== 'scores'}>
      <BoardTable />
      <div className="between-grid">
        <Coverage save={save} />
        <div>
          <h3>Your high scores</h3>
          {save.scores.length === 0 ? (
            <p className="muted">No runs yet.</p>
          ) : (
            <table className="scores">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Product</th>
                  <th className="num">Sets shipped</th>
                  <th className="num">Lots</th>
                  <th className="num">Earned</th>
                  <th className="num">Upgrades</th>
                </tr>
              </thead>
              <tbody>
                {save.scores.map((s, i) => (
                  <tr key={s.at}>
                    <td>{i + 1}</td>
                    <td title={PRODUCT[s.product].name}>{PRODUCT[s.product].icon}</td>
                    <td className="num">{s.shipped}</td>
                    <td className="num">{s.lots}</td>
                    <td className="num">{money(s.capital)}</td>
                    <td className="num">{s.upgradeLevels}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted small">Runs played: {save.runs}. Every run is also reported to the MES; see the dashboard tab.</p>
        </div>
      </div>
      </div>
        </div>
      </div>
    </div>
  );
}

function CauseList({ causes }: { causes: Cause[] }) {
  return (
    <ol className="causes">
      {causes.map((c) => (
        <li key={`${c.station}${c.label}`}>
          <div className="cause-head">
            <b>
              {STATION[c.station].icon} {c.name}: {c.label}
            </b>
            <span className="cause-nums">
              {c.count}× · {c.reworked} reworked · {c.scrapped} scrapped · {c.returned} returned
              {c.caughtBy.length > 0 && <> · caught by {c.caughtBy.map((x) => `${x.name}${x.count > 1 ? ` ×${x.count}` : ''}`).join(', ')}</>} ·{' '}
              <b className="bad">−{money2(c.lost)}</b>
            </span>
          </div>
          <p className="small">
            <b>Why:</b> {c.why}
          </p>
          <p className="small">
            <b>Fix:</b> {c.fix}
          </p>
        </li>
      ))}
    </ol>
  );
}

/** The run review: the grade and bonus, the books, why the plant shut down, and what each failure cost with its fix. */
function Review({ r, reason, lost, save, shop, v }: { r: RunReview; reason: 'QUALITY_HOLD' | 'STOPPED'; lost: { staff: number; stock: string[] }; save: Save; shop: ShopActions; v: Verdict }) {
  // Worked out from what the plant owns now: an item leaves the list once it is bought.
  const advice = recommend(r, ownedOf(save), save.bank);
  return (
    <div className="review">
      <div className="review-top">
        {/* The number the run was played for, first on the card. (Not a `.grade`: the card has one, the stamp. F-054) */}
        <div className="grades">
          <div className={`weeks-badge ${v.record ? 'record' : ''}`} aria-label={`${v.weeks} weeks survived`}>
            <span>{v.weeks}</span>
            <small>{v.weeks === 1 ? 'week' : 'weeks'}</small>
          </div>
          <small className="weeks-note">{v.record ? '🔥 new record' : `#${v.place} of ${v.of} runs`}</small>
        </div>
        <div className="review-pay">
          <h3>
            Performance bonus: <b className="pos">{money(r.payout)}</b>
          </h3>
          <p className="small muted">
            Grade {r.grade} pays {Math.round(PAYOUT[r.grade] * 100)}% of the run's profit on top of what it earned. Save it for a giga project.
          </p>
          <ul className="score-parts">
            {r.parts.map((p) => (
              <li key={p.label} title={p.detail}>
                <span>{p.label}</span>
                <span className="inline-bar">
                  <span style={{ width: `${(100 * p.points) / p.max}%` }} />
                </span>
                <b>
                  {p.points}/{p.max}
                </b>
                <span className="muted small">{p.detail}</span>
              </li>
            ))}
          </ul>
        </div>
        {/* The grade, stamped on the card: in the room between the bonus and the books. */}
        <Suspense fallback={<div className="stamp-slot" />}>
          <GradeStamp grade={r.grade} score={r.score} run={save.runs} />
        </Suspense>
        <dl className="review-books">
          <dt>Sets started</dt>
          <dd>{r.started.toLocaleString()}</dd>
          <dt>Shipped</dt>
          <dd>
            {r.shipped.toLocaleString()} ({r.shipPct}%)
          </dd>
          <dt>Good first time</dt>
          <dd>{r.firstPassPct}%</dd>
          <dt>Scrapped / returned</dt>
          <dd>
            {r.scrapped} / {r.returned}
          </dd>
          <dt>Sales</dt>
          <dd>+{money(r.money.sales)}</dd>
          <dt>Parts &amp; materials</dt>
          <dd>−{money(r.money.materials)}</dd>
          <dt>Wages &amp; upkeep</dt>
          <dd>−{money(r.money.wages)}</dd>
          <dt>Returns</dt>
          <dd>−{money(r.money.warranty)}</dd>
          <dt className="total">Profit</dt>
          <dd className={`total ${r.money.profit < 0 ? 'bad' : ''}`}>{money(r.money.profit)}</dd>
          {r.bestWeek && r.worstWeek && (
            <>
              <dt>Best / worst week</dt>
              <dd>
                wk {r.bestWeek.week} {money(r.bestWeek.profit)} / wk {r.worstWeek.week} {money(r.worstWeek.profit)}
              </dd>
            </>
          )}
        </dl>
      </div>

      {r.shutdown ? (
        <section>
          <h3>Why the plant shut down</h3>
          <p>
            In weeks {r.shutdown.weeks.join(', ')}, <b>{r.shutdown.scrapped + r.shutdown.returned} of {r.shutdown.sets} sets failed ({r.shutdown.failurePct}%)</b>;
            the limit is {r.shutdown.limit}%. {r.shutdown.scrapped} were scrapped and {r.shutdown.returned} sent back by customers.
          </p>
          <p>
            <b>By station:</b> {r.shutdown.stations.filter((t) => t.failed > 0).map((t) => `${t.name} ${t.failed}`).join(', ') || 'none'}.
          </p>
          <table className="data failed-sets">
            <thead>
              <tr>
                <th>Set</th>
                <th>Week</th>
                <th>Result</th>
                <th>What went wrong</th>
                <th>Caught by</th>
              </tr>
            </thead>
            <tbody>
              {r.shutdown.failed.slice(0, 40).map((f) => (
                <tr key={f.serial}>
                  <td className="mono">{f.serial}</td>
                  <td>{f.week}</td>
                  <td>{f.outcome === 'SCRAPPED' ? 'Scrapped' : 'Returned'}</td>
                  <td>{f.what}</td>
                  <td>{f.caughtBy ?? <span className="bad">no test caught it</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.shutdown.failed.length > 40 && <p className="muted small">…and {r.shutdown.failed.length - 40} more; the terminal lists them all.</p>}
          <p className="small muted">The same sets are stamped SCRAP or RETURNED in the terminal, and its closing lines repeat this breakdown.</p>
          <h3>What cost the most in those weeks</h3>
          <CauseList causes={r.shutdown.causes} />
        </section>
      ) : (
        <section>
          <h3>{reason === 'STOPPED' ? 'You stopped the run' : 'Run over'}</h3>
          <p className="muted">The plant was still under its failure limit.</p>
        </section>
      )}

      <section>
        <h3>What cost the most over the whole run</h3>
        {r.causes.length === 0 ? <p className="muted">No defects at all.</p> : <CauseList causes={r.causes} />}
      </section>

      {r.notes.length > 0 && (
        <section>
          <h3>What made it worse</h3>
          <ul className="review-notes">
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="advice">
        <h3>What to buy before the next run</h3>
        <p className="muted small">
          In order of what would help most, from what failed in this run. Bank: {money(save.bank)}. A green tick means it fits if you buy down the list.
        </p>
        {advice.length === 0 ? (
          <p className="muted">Nothing stands out: spend on whatever you like.</p>
        ) : (
          <ol>
            {advice.map((a, i) => (
              <li key={`${a.kind}${a.id}`} className={a.fits ? 'fits' : 'short'}>
                <span className="advice-no">{i + 1}</span>
                <div>
                  <b>{a.title}</b>
                  <span className="small">{a.why}</span>
                  {!a.fits && <span className="muted small">Not in reach yet: {money(a.cost)}.</span>}
                </div>
                <span className="advice-fit" title={a.fits ? 'Fits your bank, buying down the list' : 'Does not fit yet'}>
                  {a.fits ? '✓' : '…'}
                </span>
                <BuyButton save={save} shop={shop} kind={a.kind} id={a.id} none="Bought" />
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="carry">
        <h3>After the shutdown</h3>
        <p>
          <b>Lost:</b> {lost.staff} staff left (you start again with {STAFF.start} operators){lost.stock.length > 0 && <>; stock used up: {lost.stock.join(', ')} (restocking costs a quarter of the first price)</>}.
        </p>
        <p>
          <b>Kept:</b> every machine, improvement level, test and aid station, robot, giga project and product tooling.
        </p>
      </section>
    </div>
  );
}

/** The shop's tabs. Mid-run it leaves out what has to wait for the shutdown (giga projects). */
function Shop({ save, shop, midRun = false, table = null, want = null }: { save: Save; shop: ShopActions; midRun?: boolean; table?: Table | null; want?: { tab: ShopTab; n: number } | null }) {
  const tabs: [ShopTab, string][] = TABS.filter(([id]) => !midRun || id !== 'giga');
  // The roulette tab exists only during a company holiday.
  if (table) tabs.push(['roulette', '🎰 Roulette']);
  const [picked, setTab] = useState<ShopTab>(midRun ? 'workshops' : 'giga');
  // A tab asked for from outside (the holiday's casino): switched to once per ask.
  const [seenWant, setSeenWant] = useState(0);
  if (want && want.n !== seenWant) {
    setSeenWant(want.n);
    setTab(want.tab);
  }
  const tab = picked === 'roulette' && !table ? 'workshops' : picked;
  return (
    <div className="shop-col">
      <div className="shop-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
            {save.deals.some((d) => tabOf(d) === id) && <span className="deal-dot" title="Something here is on sale" />}
          </button>
        ))}
      </div>
      {tab === 'giga' && <Gigas save={save} shop={shop} />}
      {tab === 'workshops' && <Workshops save={save} shop={shop} />}
      {tab === 'improvements' && <Improvements save={save} shop={shop} />}
      {tab === 'tests' && <Stations save={save} shop={shop} kind="test" />}
      {tab === 'aids' && <Stations save={save} shop={shop} kind="aid" />}
      {tab === 'materials' && <Materials save={save} shop={shop} />}
      {tab === 'parts' && <Parts save={save} shop={shop} />}
      {tab === 'staff' && <Staff save={save} shop={shop} />}
      {tab === 'robots' && <Robots save={save} shop={shop} />}
      {tab === 'roulette' && table && <Roulette table={table} />}
    </div>
  );
}

/** Under a product the bank can't cover yet: how far off it is, so a greyed button never looks broken. */
function ShortBy({ save, id }: { save: Save; id: ProductId }) {
  const price = priceOf(ownedOf(save), 'product', id, save.deals);
  if (price === null || price <= save.bank) return null;
  const pct = Math.min(100, Math.round((save.bank / price) * 100));
  return (
    <li className="short-by">
      <span className="small">
        Bank {money(save.bank)} · <b>{money(price - save.bank)} more</b> to unlock
      </span>
      <span className="short-bar" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="muted small">Runs pay into the bank when they end; spending mid-run comes out of it too.</span>
    </li>
  );
}

/** The next product to unlock, when the bank covers it now (deals applied). */
function productDue(save: Save) {
  const next = PRODUCTS.find((p) => !save.products.includes(p.id));
  if (!next) return null;
  const price = priceOf(ownedOf(save), 'product', next.id, save.deals);
  return price !== null && price <= save.bank ? next : null;
}

function Products({ save, shop, midRun }: { save: Save; shop: ShopActions; midRun?: boolean }) {
  return (
    <ol className="products">
      {PRODUCTS.map((p) => {
        const owned = save.products.includes(p.id);
        const prevOwned = p.tier === 0 || save.products.includes(PRODUCTS[p.tier - 1].id);
        const chosen = save.product === p.id;
        const stations = routeFor(p.id, []).length;
        return (
          <li key={p.id} data-at={`product:${p.id}`} className={`product ${chosen ? 'chosen' : ''} ${owned ? 'owned' : prevOwned ? 'next' : 'locked'}`}>
            <span className="product-icon" aria-hidden>
              {p.icon}
            </span>
            <b>{p.name}</b>
            <span className="muted small">{p.blurb}</span>
            <span className="small">
              {money(p.margin)} a set · returns cost {money(p.returnCost)} · {stations} stations
            </span>
            {owned ? (
              <button className={chosen ? 'on' : ''} disabled={chosen} onClick={() => shop.choose(p.id)}>
                {chosen ? 'Building this' : midRun ? 'Switch to this' : 'Build this'}
              </button>
            ) : prevOwned ? (
              <ul className="shop">
                <li>
                  <BuyButton save={save} shop={shop} kind="product" id={p.id} />
                </li>
                <ShortBy save={save} id={p.id} />
              </ul>
            ) : (
              <Locked lock={whyLocked(ownedOf(save), 'product', p.id)!} onGo={shop.go} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** How much of each kind of defect the next run's tests would catch. */
function Coverage({ save }: { save: Save }) {
  const rows = useMemo(() => coverageReport(plantOf(save)), [save]);
  const tier = PRODUCT[save.product].tier;
  const fixFor = (cls: DefectClass) =>
    SHOP_STATIONS.filter((s) => s.kind === 'test' && s.tier <= tier && !save.installed.includes(s.id) && (s.covers?.[cls] ?? 0) > 0).sort(
      (a, b) => (b.covers![cls]! - a.covers![cls]!) || a.price! - b.price!,
    )[0];
  return (
    <div className="coverage">
      <h3>
        Test coverage for {PRODUCT[save.product].icon} {PRODUCT[save.product].name}
      </h3>
      <p className="muted small">Share of each kind of defect the line's tests catch before it ships (from the last station that can cause it).</p>
      <ul>
        {rows.map((r) => {
          const fix = r.caughtPct < 50 ? fixFor(r.cls) : undefined;
          const level = r.caughtPct >= 75 ? 'ok' : r.caughtPct >= 40 ? 'warn' : 'bad';
          return (
            <li key={r.cls} className={level} title={`Made at: ${r.sources.map((s) => STATION[s].name).join(', ')}`}>
              <span className="cov-name">{r.label}</span>
              <span className="cov-bar">
                <span style={{ width: `${r.caughtPct}%` }} />
              </span>
              <b className="cov-pct">{r.caughtPct}%</b>
              {fix && (
                <span className="cov-fix muted small">
                  → {fix.icon} {fix.name}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stations({ save, shop, kind }: { save: Save; shop: ShopActions; kind: 'test' | 'aid' }) {
  // The aids tab also has the process steps you can buy (a patina bench, gift wrap, conformal coat...).
  const mine = (s: Station) => s.kind === kind || (kind === 'aid' && s.kind === 'process');
  const owned = ownedOf(save);
  const list = SHOP_STATIONS.filter((s) => mine(s) && stationOpen(owned, s));
  const hidden = SHOP_STATIONS.filter((s) => mine(s) && !stationOpen(owned, s)).length;
  const areas = [...new Set(list.map((s) => s.area))];
  const productTier = PRODUCT[save.product].tier;
  return (
    <div className="stations">
      {areas.map((area) => (
        <section key={area}>
          <h4 style={{ '--area': AREA_COLOR[area] } as CSSProperties}>{AREA_LABEL[area]}</h4>
          <ul className="shop">
            {list
              .filter((s) => s.area === area)
              .map((s) => {
                const have = save.installed.includes(s.id);
                return (
                  <li key={s.id} className={`upgrade ${have ? 'have' : ''}`}>
                    <span className="upgrade-icon" aria-hidden>
                      {s.icon}
                    </span>
                    <div className="upgrade-text">
                      <b>
                        {s.name}
                        {s.kind === 'process' && <span className="tag">step</span>}
                        {!fitsTier(s, productTier) && <span className="tag">not on {PRODUCT[save.product].name}</span>}
                      </b>
                      <span className="muted small">{s.does}</span>
                      <span className="chips">
                        {s.covers &&
                          Object.entries(s.covers).map(([c, p]) => (
                            <span key={c} className="chip">
                              {CLASS_LABEL[c as DefectClass]} {Math.round(p! * 100)}%
                            </span>
                          ))}
                        {s.aids && (
                          <span className="chip">
                            {s.aids.stations.map((id) => STATION[id].name).join(', ')} −{Math.round(100 * (1 - s.aids.mult))}%
                          </span>
                        )}
                        {s.fx && moduleEffects(s.fx).map((e) => (
                          <span key={e.text} className={`fx ${e.good ? 'good' : 'bad'}`}>
                            {e.text}
                          </span>
                        ))}
                        {s.kind === 'process' && s.defects[0] && <span className="fx bad">Can make: {s.defects[0].label.toLowerCase()}</span>}
                      </span>
                    </div>
                    {have ? (
                      <span className="installed">✓ Installed</span>
                    ) : save.stored.includes(s.id) ? (
                      <button onClick={() => shop.move(s.id, 'line')} title="You own it: put it back on the line for nothing">
                        In storage · put back
                      </button>
                    ) : (
                      <BuyButton save={save} shop={shop} kind="station" id={s.id} />
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      {hidden > 0 && <p className="muted small">{hidden} more open as you tool up for new products and finish runs.</p>}
    </div>
  );
}

/** Which shop tab a deal's item is on. */
function tabOf(d: Deal): ShopTab | null {
  switch (d.kind) {
    case 'level': return WORKSHOP_OF[d.id as UpgradeId] ? 'workshops' : 'improvements';
    case 'station': return STATION[d.id].kind === 'test' ? 'tests' : 'aids';
    case 'mk': return 'workshops';
    case 'material': return 'materials';
    case 'option': return 'parts';
    case 'giga': return 'giga';
    case 'crew': return 'staff';
    case 'robot': return 'robots';
    case 'hire': return 'staff';
    default: return null;
  }
}

function Pips({ n, of, cap }: { n: number; of: number; cap?: number }) {
  return (
    <span className="pips" aria-label={`${n} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={i < n ? 'pip on' : cap !== undefined && i >= cap ? 'pip locked' : 'pip'} />
      ))}
    </span>
  );
}

/** The machine at each station: Mk I-III. A workshop's improvement can only go as far as its Mk allows. */
function Workshops({ save, shop }: { save: Save; shop: ShopActions }) {
  const plant = plantOf(save);
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  const list = WORKSHOPS.filter((w) => w.tier <= top);
  const hidden = WORKSHOPS.length - list.length;
  const areas = [...new Set(list.map((w) => STATION[w.id].area))];
  return (
    <div className="workshops stations">
      <p className="muted small">
        Every step has its own machine with three tiers. A higher Mk makes {Math.round(MK_THROUGHPUT * 100)}% more sets a week, cuts
        that step's defects by 8%, needs fewer people, and unlocks materials and part options. The five workshops with an improvement
        can only level it as far as their Mk allows.
      </p>
      {areas.map((area) => (
        <section key={area}>
          <h4 style={{ '--area': AREA_COLOR[area] } as CSSProperties}>{AREA_LABEL[area]}</h4>
          <ul className="shop">
            {list
              .filter((w) => STATION[w.id].area === area)
              .map((w) => {
                const mk = mkOf(plant, w.id);
                const u = w.upgrade ? UPGRADE[w.upgrade] : null;
                const level = u ? (save.levels[u.id] ?? 0) : 0;
                const now = w.tiers[mk - 1];
                const next = mk < MAX_MK ? w.tiers[mk] : null;
                const unlocks = [
                  ...MATERIALS.filter((m) => m.needs.some((n) => n.workshop === w.id && n.mk === mk + 1)).map((m) => m.name),
                  ...OPTIONS.filter((o) => o.needs.some((n) => n.workshop === w.id && n.mk === mk + 1)).map((o) => o.name),
                ];
                return (
                  <li key={w.id} className="upgrade workshop">
                    <span className="upgrade-icon" aria-hidden>
                      {STATION[w.id].icon}
                    </span>
                    <div className="upgrade-text">
                      <b>
                        {STATION[w.id].name}: {now.name} <span className="tag">Mk {ROMAN[mk]}</span>
                      </b>
                      <Pips n={mk} of={MAX_MK} />
                      {next ? (
                        <span className="small">
                          Next: <b>{next.name}</b>, {next.text.toLowerCase()}
                          {unlocks.length > 0 && <span className="muted"> · unlocks {unlocks.join(', ')}</span>}
                        </span>
                      ) : (
                        <span className="muted small">Top tier: {now.text.toLowerCase()}.</span>
                      )}
                      {u && (
                        <>
                          <span className="small improvement">
                            {u.icon} {u.name}: {u.perLevel}
                          </span>
                          <Pips n={level} of={MAX_LEVEL} cap={improvementCap(mk)} />
                        </>
                      )}
                    </div>
                    <div className="buys">
                      {next ? <BuyButton save={save} shop={shop} kind="mk" id={w.id} /> : <span className="installed">✓ Mk III</span>}
                      {u && (
                        <BuyButton
                          save={save}
                          shop={shop}
                          kind="level"
                          id={u.id}
                          none={level >= MAX_LEVEL ? 'Maxed' : `Needs Mk ${ROMAN[Math.min(MAX_MK, mk + 1)]}`}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      {hidden > 0 && <p className="muted small">{hidden} more machines come with the smarter products.</p>}
    </div>
  );
}

/** Giga projects: big one-off investments, built only while the plant is shut down between runs. */
function Gigas({ save, shop }: { save: Save; shop: ShopActions }) {
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  const list = GIGAS.filter((g) => g.tier <= top);
  return (
    <div className="gigas">
      <p className="muted small">Big projects that change the whole plant. They take a shutdown to build, so they are only sold between runs.</p>
      <ul className="shop">
        {list.map((g) => {
          const have = save.giga.includes(g.id);
          return (
            <li key={g.id} className={`upgrade giga ${have ? 'have' : ''}`}>
              <span className="upgrade-icon" aria-hidden>
                {g.icon}
              </span>
              <div className="upgrade-text">
                <b>{g.name}</b>
                <span className="small">{g.text}</span>
              </div>
              {have ? <span className="installed">✓ Built</span> : <BuyButton save={save} shop={shop} kind="giga" id={g.id} />}
            </li>
          );
        })}
      </ul>
      {GIGAS.length > list.length && <p className="muted small">{GIGAS.length - list.length} more open up with the smarter products.</p>}
    </div>
  );
}

const signed = (n: number) => `${n < 0 ? '−' : '+'}$${Math.abs(n)}`;
const pctOf = (x: number) => `${x >= 1 ? '+' : '−'}${Math.round(Math.abs(x - 1) * 100)}%`;

/** Part options to qualify: what the points, finish, checkers, dice, hardware and lining can be made of. */
function Parts({ save, shop }: { save: Save; shop: ShopActions }) {
  const plant = plantOf(save);
  return (
    <div className="stations">
      {SLOTS.map((sl) => (
        <section key={sl.id}>
          <h4 style={{ '--area': AREA_COLOR.WOOD } as CSSProperties}>
            {sl.name} <span className="muted small">· made at {STATION[sl.station].name}</span>
          </h4>
          <ul className="shop">
            {OPTIONS.filter((o) => o.slot === sl.id).map((o) => {
              const owned = o.unlockCost === 0 || save.options.includes(o.id);
              return (
                <li key={o.id} className={`upgrade ${owned ? 'have' : ''}`}>
                  <span className="upgrade-icon" aria-hidden>
                    {o.icon}
                  </span>
                  <div className="upgrade-text">
                    <b>{o.name}</b>
                    <span className="muted small">{o.blurb}</span>
                    <span className="chips">
                      <span className="chip">part {money2(o.cost)}</span>
                      {o.price !== 0 && <span className="chip">{signed(o.price)} a set</span>}
                      {o.throughput !== 1 && <span className="chip">{pctOf(o.throughput)} sets a week</span>}
                      {o.defects !== 1 && <span className="chip">{pctOf(o.defects)} defects here</span>}
                      {o.needs.map((n) => (
                        <MachineChip key={n.workshop} plant={plant} need={n} shop={shop} />
                      ))}
                    </span>
                  </div>
                  {owned ? (
                    <span className="installed">{o.unlockCost === 0 ? 'Standard' : canUseOption(plant, o.id) ? '✓ Qualified' : '⚠ Needs tools'}</span>
                  ) : (
                    <BuyButton save={save} shop={shop} kind="option" id={o.id} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * The build spec: what next week's sets are made of. Works mid-run (the run's
 * events count) and between runs (for week 1).
 */
function BuildSpec({ run, save, shop }: { run: FactoryRun | null; save: Save; shop: ShopActions }) {
  const [open, setOpen] = useState(false);
  const plant = run?.plant ?? plantOf(save);
  const events = run?.events ?? [];
  const material = run?.material ?? save.material;
  const spec = run?.buildSpec ?? save.spec;
  const kaizens = run?.kaizens ?? [];
  const now = lineFor(plant, kaizens, { material, spec, events });
  const clears = (l: LineSettings) => l.margin - l.materialCost;
  const delta = (l: LineSettings) => {
    const d = Math.round(l.lotSize * clears(l) - now.lotSize * clears(now));
    return d === 0 ? 'same' : `${d > 0 ? '+' : '−'}$${Math.abs(d).toLocaleString()}/wk`;
  };
  const needText = (needs: { workshop: string; mk: number }[]) =>
    needs.filter((n) => mkOf(plant, n.workshop) < n.mk).map((n) => `${STATION[n.workshop].name} Mk ${ROMAN[n.mk]}`).join(', ');
  /**
   * What stands between the plant and a material or option: qualifying it (bought right here), or a machine it needs
   * (a click goes to that machine in the line builder, where its upgrade is, and what else it unlocks).
   */
  const lock = (kind: 'material' | 'option', id: string, owned: boolean, needs: { workshop: string; mk: number }[]) => {
    const o = ownedOf(save);
    if (!owned) {
      const price = priceOf(o, kind, id, save.deals);
      return { label: price === null ? '🔒' : `🔒 Buy ${money(price)}`, price, go: false, buy: () => shop.buy(kind, id), hint: 'Click to qualify it' };
    }
    const missing = needs.find((n) => mkOf(plant, n.workshop) < n.mk);
    if (!missing) return null;
    const price = priceOf(o, 'mk', missing.workshop, save.deals);
    const next = WORKSHOP[missing.workshop]?.tiers[mkOf(plant, missing.workshop)]?.name ?? 'machine';
    return {
      label: `🔧 Needs ${STATION[missing.workshop].name} Mk ${ROMAN[missing.mk]} →`,
      // Going to the machine is always open, whatever the bank holds.
      price: 0, go: true, buy: () => shop.showMachine(missing.workshop),
      hint: `Needs ${needText(needs)}. Click to go to the ${STATION[missing.workshop].name} machine (next: ${next}${price === null ? '' : `, ${money(price)}`})`,
    };
  };
  return (
    <div className="spec">
      <div className="spec-picture">
        <Suspense fallback={<div style={{ width: 330, height: 218 }} />}>
          <Set3D product={plant.product} material={material} spec={spec} width={330} />
        </Suspense>
        <span className="muted small">{run ? 'Next week’s set' : 'Week 1’s set'}</span>
      </div>
      <h3>
        🧩 Build spec <span className="muted small">· what {run ? 'next week’s' : 'week 1’s'} sets are made of · click a 🔒 choice to buy it, a 🔧 one to go to the machine it needs</span>
      </h3>
      <p className="spec-sum">
        About <b>{now.lotSize} sets a week</b> · sells for <b>{money(now.margin)}</b> · parts &amp; materials <b>{money2(now.materialCost)}</b> ·
        clears <b>{money2(clears(now))}</b> a set · wages {money(now.wages)} a week
      </p>
      <Suspense fallback={<section className="bom"><button className="bom-head">▸ 📑 Bill of materials</button></section>}>
        <BillOfMaterials line={now} plant={plant} week={{ material, spec, events }} history={run?.history ?? NO_LOTS} open={open} onToggle={() => setOpen((o) => !o)} />
      </Suspense>
      <div className="spec-row">
        <span className="spec-slot">Board</span>
        <div className="spec-opts">
          {MATERIALS.map((m) => {
            const owned = (plant.materials ?? ['wood']).includes(m.id);
            const blocked = events.find((e) => EVENT[e.id].blocksMaterial && e.material === m.id);
            const tools = needText(m.needs);
            const ok = owned && !tools && !blocked;
            const locked = lock('material', m.id, owned, m.needs);
            const why = locked ? `${m.blurb} ${locked.hint}.` : blocked ? `Supplier down, ${blocked.weeksLeft} more week(s)` : m.blurb;
            const l = ok ? lineFor(plant, kaizens, { material: m.id, spec, events }) : null;
            const cannot = locked ? !locked.go && (locked.price === null || locked.price > save.bank) : !ok;
            return (
              <button
                key={m.id}
                className={`spec-opt ${material === m.id ? 'on' : ''} ${locked ? 'locked' : ''} ${locked?.go ? 'go' : ''}`}
                disabled={cannot}
                title={locked && cannot && locked.price !== null ? `${why} Not enough in the bank.` : why}
                onClick={() => (locked ? locked.buy() : shop.material(m.id))}
              >
                <span>
                  {m.icon} {m.name}
                </span>
                <span className="muted small">{l ? (material === m.id ? `${l.lotSize} sets` : delta(l)) : locked ? locked.label : '🚫 supplier down'}</span>
              </button>
            );
          })}
        </div>
      </div>
      {SLOTS.filter((sl) => now.route.some((st) => st.id === sl.station)).map((sl) => {
        const current = spec[sl.id] ?? OPTIONS.find((o) => o.slot === sl.id)!.id;
        return (
          <div className="spec-row" key={sl.id}>
            <span className="spec-slot">{sl.name}</span>
            <div className="spec-opts">
              {OPTIONS.filter((o) => o.slot === sl.id).map((o) => {
                const owned = o.unlockCost === 0 || (plant.options ?? []).includes(o.id);
                const tools = needText(o.needs);
                const ok = owned && !tools;
                const locked = lock('option', o.id, owned, o.needs);
                const l = ok ? lineFor(plant, kaizens, { material, spec: { ...spec, [sl.id]: o.id }, events }) : null;
                const cannot = locked ? !locked.go && (locked.price === null || locked.price > save.bank) : !ok;
                const facts = `Part ${money2(o.cost)}, ${signed(o.price)} a set.`;
                return (
                  <button
                    key={o.id}
                    className={`spec-opt ${current === o.id ? 'on' : ''} ${locked ? 'locked' : ''} ${locked?.go ? 'go' : ''}`}
                    disabled={cannot}
                    title={locked ? `${o.blurb} ${facts} ${locked.hint}.${cannot && locked.price !== null ? ' Not enough in the bank.' : ''}` : `${o.blurb} ${facts}`}
                    onClick={() => (locked ? locked.buy() : shop.option(o.id))}
                  >
                    <span>
                      {o.icon} {o.name}
                    </span>
                    <span className="muted small">{l ? (current === o.id ? `part ${money2(o.cost)}` : delta(l)) : locked?.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A machine a material or part needs: ✓ when the plant has it, else a button that goes to the machine. */
function MachineChip({ plant, need, shop }: { plant: Plant; need: { workshop: StationId; mk: number }; shop: ShopActions }) {
  const name = `${STATION[need.workshop].name} Mk ${ROMAN[need.mk]}`;
  if (mkOf(plant, need.workshop) >= need.mk) return <span className="chip ok">{name} ✓</span>;
  return (
    <button type="button" className="chip bad go" onClick={() => shop.showMachine(need.workshop)} title={`Go to the ${STATION[need.workshop].name} machine`}>
      🔧 {name} →
    </button>
  );
}

/** Plant-wide improvements (the levelled ones not tied to a workshop machine). */
function Improvements({ save, shop }: { save: Save; shop: ShopActions }) {
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  return (
    <ul className="shop">
      {UPGRADES.filter((u) => u.tier <= top && !WORKSHOP_OF[u.id]).map((u) => {
        const level = save.levels[u.id] ?? 0;
        return (
          <li key={u.id} className="upgrade">
            <span className="upgrade-icon" aria-hidden>
              {u.icon}
            </span>
            <div className="upgrade-text">
              <b>{u.name}</b>
              <span className="muted small">{u.perLevel}</span>
              <Pips n={level} of={MAX_LEVEL} />
            </div>
            <BuyButton save={save} shop={shop} kind="level" id={u.id} />
          </li>
        );
      })}
    </ul>
  );
}

function Materials({ save, shop }: { save: Save; shop: ShopActions }) {
  const plant = plantOf(save);
  return (
    <ul className="shop materials">
      {MATERIALS.map((m) => {
        const owned = save.materials.includes(m.id);
        const tier = PRODUCT[save.product].tier;
        const margin = PRODUCT[save.product].margin + m.price;
        return (
          <li key={m.id} className={`upgrade ${owned ? 'have' : ''}`}>
            <span className="upgrade-icon" aria-hidden>
              {m.icon}
            </span>
            <div className="upgrade-text">
              <b>{m.name}</b>
              <span className="muted small">{m.blurb}</span>
              <span className="chips">
                <span className="chip">{m.throughput === 1 ? 'normal output' : `${m.throughput > 1 ? '+' : '−'}${Math.round(Math.abs(m.throughput - 1) * 100)}% sets a week`}</span>
                <span className="chip">
                  {money(margin)} a set{tier >= 0 && ` (${m.price >= 0 ? '+' : '−'}${money(Math.abs(m.price))})`}
                </span>
                <span className="chip">material {money(m.cost)} a set</span>
                <span className="chip">board defects ×{m.boardDefects}</span>
                {m.needs.map((n) => (
                  <MachineChip key={n.workshop} plant={plant} need={n} shop={shop} />
                ))}
              </span>
            </div>
            {owned ? (
              <span className="installed">{canUse(plant, m.id) ? '✓ Qualified' : '⚠ Needs machines'}</span>
            ) : (
              <BuyButton save={save} shop={shop} kind="material" id={m.id} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Not a <button>: the soak bots press every button in the shop, and letting people go is not a purchase. */
function LetGo({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  if (disabled) return null;
  return (
    <span
      className="letgo"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      Let one go
    </span>
  );
}

function Staff({ save, shop }: { save: Save; shop: ShopActions }) {
  const plant = plantOf(save);
  const need = staffNeeded(plant);
  const stations = routeFor(save.product, save.installed).length;
  const eff = staffEffect(save.workers, need);
  const line = lineFor(plant, []);
  const pct = (x: number) => `${Math.round(Math.abs(x - 1) * 100)}%`;
  const count = (id: RoleId) => save.crew[id] ?? 0;
  const managed = Math.floor(save.workers / 4);
  return (
    <div className="staff">
      <p>
        <b>On the payroll: {staffSummary({ need, workers: save.workers, onSite: save.workers }, save.crew)}.</b> Wages{' '}
        {money(line.payroll.operators + line.payroll.crew)} a week on {PRODUCT[save.product].name}.
      </p>
      <ul className="shop">
        <li className="upgrade">
          <span className="upgrade-icon" aria-hidden>
            🧑‍🏭
          </span>
          <div className="upgrade-text">
            <b>
              Operators <span className="count">{save.workers}</span> <span className="muted small">· line needs {need}</span>
            </b>
            <span className="small">They man the {stations} stations. Cobots and higher-Mk machines lower what the line needs.</span>
            <span className={save.workers < need ? 'bad small' : 'muted small'}>
              {save.workers < need
                ? `Short-handed: ${pct(eff.throughput)} fewer sets a week and ${pct(eff.defects)} more defects.`
                : eff.throughput > 1
                  ? `Extra hands: ${pct(eff.throughput)} more sets a week (no more past ${STAFF.maxExtra}× the need).`
                  : 'Fully staffed.'}
            </span>
          </div>
          <div className="buys">
            <BuyButton save={save} shop={shop} kind="hire" id="worker" none="No room for more" />
            <LetGo disabled={save.workers <= 1} onClick={() => shop.letGo('worker')} />
          </div>
        </li>
        {ROLES.map((r) => {
          const n = count(r.id);
          const cap = roleCap(r.id, stations);
          const idle = r.id === 'manager' && n > managed;
          return (
            <li key={r.id} className="upgrade">
              <span className="upgrade-icon" aria-hidden>
                {r.icon}
              </span>
              <div className="upgrade-text">
                <b>
                  {r.plural} <span className="count">{n}</span> <span className="muted small">· room for {cap} on this line</span>
                </b>
                <span className="small">{r.text}</span>
                {idle && <span className="bad small">Only {managed} of them have 4 operators to manage: the rest add nothing.</span>}
              </div>
              <div className="buys">
                <BuyButton save={save} shop={shop} kind="crew" id={r.id} none="No room for more" />
                <LetGo disabled={n === 0} onClick={() => shop.letGo(r.id)} />
              </div>
            </li>
          );
        })}
        <BossRow save={save} shop={shop} />
      </ul>
      <p className="muted small">
        Every hire costs {Math.round((STAFF.hireGrowth - 1) * 100)}% more than the last of its kind, and everyone is paid every week
        (more on the smarter products). Letting someone go stops the wage; the hiring cost is not refunded.
      </p>
    </div>
  );
}

/**
 * The boss in the Staff tab: the one the plant has (with its runs left) and the levels it can hire, each with the
 * runs it restarts by itself. A level the plant has not tooled for shows what opens it.
 */
function BossRow({ save, shop }: { save: Save; shop: ShopActions }) {
  const cur = save.boss && save.boss.runs > 0 ? save.boss : null;
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  return (
    <li className="upgrade boss-row">
      <span className="upgrade-icon" aria-hidden>
        {BOSS_ICON}
      </span>
      <div className="upgrade-text">
        <b>
          Boss{' '}
          <span className="count">{cur ? `${BOSS_LEVELS[cur.level - 1].name} · ${cur.runs} run${cur.runs === 1 ? '' : 's'} left` : 'none'}</span>
        </b>
        <span className="small">
          Auto-restart for a set number of runs: when a run ends, the boss hires the operators the line needs and starts the next one. When its runs
          are used up it retires. A shareholder does the same for ever. A higher level can replace a lower one.
        </span>
        <span className="boss-levels">
          {BOSS_LEVELS.map((b) => {
            if (b.tier > top) {
              return (
                <Locked key={b.level} className="mini" lock={{ ...whyLocked(ownedOf(save), 'boss', String(b.level))!, label: `${b.name}: ${b.runs} runs` }} onGo={shop.go} />
              );
            }
            const price = priceOf(ownedOf(save), 'boss', String(b.level), save.deals);
            return (
              <button key={b.level} type="button" className="mini" disabled={price === null || price > save.bank} onClick={() => shop.buy('boss', String(b.level))}
                title={price === null ? (cur && b.level <= cur.level ? 'Your boss is this level or higher' : '') : `${b.name}: restarts ${b.runs} runs by itself`}>
                {b.name}: {b.runs} runs{price !== null ? ` · ${money(price)}` : ''}
              </button>
            );
          })}
        </span>
      </div>
    </li>
  );
}

const OUTSIDE: { label: string; bet: Bet; cls?: string }[] = [
  { label: 'Red', bet: { kind: 'red' }, cls: 'red' },
  { label: 'Black', bet: { kind: 'black' }, cls: 'black' },
  { label: 'Odd', bet: { kind: 'odd' } },
  { label: 'Even', bet: { kind: 'even' } },
  { label: '1-18', bet: { kind: 'low' } },
  { label: '19-36', bet: { kind: 'high' } },
  { label: '1-12', bet: { kind: 'dozen', dozen: 1 } },
  { label: '13-24', bet: { kind: 'dozen', dozen: 2 } },
  { label: '25-36', bet: { kind: 'dozen', dozen: 3 } },
];

/** A company holiday stops the line and asks: the works-outing casino, or the cash prize. */
function HolidayPrompt({ bank, onCasino, onCash }: { bank: number; onCasino: () => void; onCash: () => void }) {
  return (
    <div className="holiday-backdrop">
      <div className="holiday-prompt" role="dialog" aria-modal="true" aria-labelledby="holiday-title">
        <h2 id="holiday-title">🏖️ Company holiday!</h2>
        <p>
          The plant shuts for the holiday week (half the usual sets). The works outing is at the casino, and the line waits for
          your call.
        </p>
        <div className="holiday-choices">
          <button type="button" className="primary big" onClick={onCasino} autoFocus>
            🎰 Go to the casino
            <span className="small">up to {SPINS_PER_HOLIDAY} spins of roulette with the bank ({money(bank)})</span>
          </button>
          <button type="button" className="big" onClick={onCash}>
            💵 Take the {money(HOLIDAY_CASH)} cash prize
            <span className="small">safe, and straight back to work</span>
          </button>
        </div>
        <p className="muted small">An HR manager (shop, Staff) keeps the company away from the casino: the cash prize, with no stop.</p>
      </div>
    </div>
  );
}

/** The works-outing roulette table: bank money on a single-zero wheel, a few spins per holiday. */
function Roulette({ table }: { table: Table }) {
  const [stake, setStake] = useState(100);
  const [bet, setBet] = useState<Bet>({ kind: 'red' });
  const [last, setLast] = useState<{ n: number; delta: number } | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const max = Math.floor(table.bank);
  const amount = Math.max(1, Math.min(stake, max));
  const same = (a: Bet, b: Bet) => JSON.stringify(a) === JSON.stringify(b);
  const canSpin = table.spinsLeft > 0 && max >= 1;
  const spin = () => {
    const r = table.play(bet, amount);
    if (!r) return;
    setLast(r);
    setHistory((h) => [r.n, ...h].slice(0, 12));
  };
  return (
    <div className="roulette">
      <p>
        The plant is shut for the holiday, and the works outing has a roulette table. You are playing with the <b>bank</b>: {money(max)}.
        Even chances pay 1:1, a dozen 2:1, a single number 35:1. One green zero, so the house wins a little on average.{' '}
        <b>{table.spinsLeft}</b> of {SPINS_PER_HOLIDAY} spins left this holiday.
      </p>
      <div className="r-row">
        <span className="spec-slot">Stake</span>
        {[50, 100, 500, 1000, 5000].map((v) => (
          <button key={v} className={amount === v ? 'on' : ''} disabled={v > max} onClick={() => setStake(v)}>
            {money(v)}
          </button>
        ))}
        <button className={amount === max && max > 0 ? 'on' : ''} disabled={max < 1} onClick={() => setStake(max)}>
          All in
        </button>
        <label className="r-stake">
          or{' '}
          <input type="number" min={1} max={max} value={amount} onChange={(e) => setStake(Math.max(1, Math.floor(Number(e.target.value) || 1)))} aria-label="Stake in dollars" />
        </label>
      </div>
      <div className="r-row">
        <span className="spec-slot">Bet on</span>
        {OUTSIDE.map((o) => (
          <button key={o.label} className={`${o.cls ?? ''} ${same(bet, o.bet) ? 'on' : ''}`} onClick={() => setBet(o.bet)}>
            {o.label}
          </button>
        ))}
      </div>
      <div className="r-numbers" role="group" aria-label="Single numbers">
        {Array.from({ length: 37 }, (_, n) => (
          <button key={n} className={`pocket ${colourOf(n)} ${bet.kind === 'number' && bet.n === n ? 'on' : ''}`} onClick={() => setBet({ kind: 'number', n })}>
            {n}
          </button>
        ))}
      </div>
      <div className="r-row r-go">
        <button className="primary big" disabled={!canSpin} onClick={spin}>
          🎰 Spin: {money(amount)} on {betName(bet)}
        </button>
        {last && (
          <span className="r-result" aria-live="polite">
            <span className={`pocket big ${colourOf(last.n)}`}>{last.n}</span>
            <b className={last.delta > 0 ? 'won' : 'bad'}>{last.delta > 0 ? `Won ${money(last.delta)}` : `Lost ${money(-last.delta)}`}</b>
          </span>
        )}
        {!canSpin && <span className="muted small">{max < 1 ? 'The bank is empty.' : 'No spins left: back to work after the holiday.'}</span>}
        {table.backToWork && (
          <button type="button" className="primary back-to-work" onClick={table.backToWork}>
            🏭 Back to work ▶
          </button>
        )}
      </div>
      {history.length > 0 && (
        <p className="r-history muted small">
          Last spins:{' '}
          {history.map((n, i) => (
            <span key={i} className={`pocket ${colourOf(n)}`}>
              {n}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Under the beerbot: what it pours, the overtime, next week's odds of a tipsy week or a hangover day, and the next brew. */
function BeerTap({ save, shop }: { save: Save; shop: ShopActions }) {
  const beer = beerOf(plantOf(save));
  const next = BREWS[beer.brew.tier];
  const price = next ? priceOf(ownedOf(save), 'brew', String(next.tier), save.deals) : null;
  const hr = (save.crew.hr ?? 0) > 0;
  return (
    <div className="beer-tap small">
      <span>
        {beer.brew.icon} Pouring <b>{beer.brew.name}</b>: +{(beer.brew.overtime * 100).toFixed(1)}% sets a week each in overtime, wages +{(beer.brew.wage * 100).toFixed(1)}% each.
      </span>
      {beer.bots > 0 && (
        <span>
          {beer.poured} pouring{hr && beer.bots > beer.poured ? ` (HR allows one: ${beer.bots - beer.poured} parked in the store room)` : ''} · overtime +
          {((beer.brew.overtime * beer.poured) * 100).toFixed(0)}% sets ·{' '}
          <span className={beer.chance > 0.25 ? 'beer-risk bad' : beer.chance > 0 ? 'beer-risk warn' : 'beer-risk'}>
            {beer.chance > 0 ? `${Math.round(beer.chance * 100)}% chance a week of a tipsy week or a hangover day` : `no hangovers up to ${BEER_SAFE} beerbots`}
          </span>
        </span>
      )}
      {hr && <span className="muted">🙅 Your HR manager allows one beerbot on the line.</span>}
      {next && (
        <span className="beer-next">
          Next brew: {next.icon} <b>{next.name}</b> ({next.text}) +{(next.overtime * 100).toFixed(1)}% each, risk ×{next.risk}{' '}
          {price === null ? (
            <Locked className="mini" lock={whyLocked(ownedOf(save), 'brew', String(next.tier))!} onGo={shop.go} />
          ) : (
            <button className="mini" disabled={price > save.bank} onClick={() => shop.buy('brew', String(next.tier))}>
              {money(price)}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

function Robots({ save, shop }: { save: Save; shop: ShopActions }) {
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  const list = ROBOTS.filter((r) => r.tier <= top);
  const upkeep = ROBOTS.reduce((sum, r) => sum + (save.robots[r.id] ?? 0) * r.upkeep, 0);
  const plant = plantOf(save);
  const cap = (id: RobotId) => beerCap(plant, id);
  return (
    <div className="staff">
      <p>
        Robots are bought by the unit. No wages, no sick days: just upkeep every week (<b>{money(upkeep)}</b> a week now).
      </p>
      <ul className="shop">
        {list.map((r) => {
          const n = save.robots[r.id] ?? 0;
          return (
            <li key={r.id} data-at={`robot:${r.id}`} className="upgrade">
              <span className="upgrade-icon" aria-hidden>
                {r.icon}
              </span>
              <div className="upgrade-text">
                <b>
                  {r.name} <span className="count">{n}</span> <span className="muted small">of {cap(r.id)}</span>
                </b>
                <span className="small">{r.text}</span>
                <span className="muted small">Upkeep {money(r.upkeep)} a week each.</span>
                <Pips n={n} of={cap(r.id)} />
                {r.id === 'beerbot' && <BeerTap save={save} shop={shop} />}
              </div>
              <BuyButton save={save} shop={shop} kind="robot" id={r.id} none="Fleet full" />
            </li>
          );
        })}
      </ul>
      {ROBOTS.length > list.length && <p className="muted small">{ROBOTS.length - list.length} more robots come with the smarter products.</p>}
    </div>
  );
}
