// The game: press Go and watch backgammon sets move down the line. Every few
// lots you pick one of three kaizen cards (they last until the shutdown). When
// the failure rate over the last three lots gets too high the factory shuts
// down; its capital goes to the bank, to spend between runs on upgrades, on
// test and process stations, and on smarter products to build.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AREA_LABEL,
  BASE,
  CLASS_LABEL,
  DEFECT_LABEL,
  KAIZEN,
  LOOKBACK_LOTS,
  MAX_LEVEL,
  PRODUCT,
  PRODUCTS,
  SHOP_STATIONS,
  STATION,
  UPGRADES,
  routeFor,
  type Area,
  type DefectClass,
  type KaizenId,
  type ProductId,
  type Station,
  type StationId,
  type UpgradeId,
} from '../factory/content.ts';
import { defectRate, detectChance, FactoryRun, type Line as LineSettings, type LotResult, type SetResult } from '../factory/sim.ts';
import { buy, buyProduct, buyStation, coverageReport, nextCost, totalLevels } from '../factory/progress.ts';
import { measure } from '../factory/measure.ts';
import { makeRng, randomSeed } from '../factory/rng.ts';
import { report } from '../telemetry/client.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { addScore, loadSave, plantOf, storeSave, type Save, type Score } from './save.ts';

const BEAT_MS = 420;
/** Shortest wait between two screen updates; faster lines move several stations per update. */
const MIN_TICK_MS = 30;
const SPEEDS = [1, 2, 4, 8] as const;
/** Routes longer than this are drawn as a dense grid. */
const DENSE_AFTER = 9;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString()}`;

/** One colour per area of the plant, readable on light and dark. */
const AREA_COLOR: Record<Area, string> = {
  WOOD: '#a0703c', PCBA: '#2f8a6e', SMART: '#3a7bd5', TRACK: '#7a5cc7', CASE: '#6b7480', MECHA: '#c0508a',
  ASSY: '#b5532f', SEAL: '#2a8fa8', ENV: '#8a8f2a', FINAL: '#c98a12', PACK: '#7d6a55',
};

type Phase = 'between' | 'running' | 'kaizen';

interface Anim {
  lot: LotResult;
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
}

export function FactoryView({ active }: { active: boolean }) {
  const [save, setSave] = useState<Save>(loadSave);
  const [phase, setPhase] = useState<Phase>('between');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(2);
  const [offer, setOffer] = useState<KaizenId[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lastLot, setLastLot] = useState<LotResult | null>(null);
  const [totals, setTotals] = useState<Totals>(NO_TOTALS);
  const [, setFrame] = useState(0);
  const runRef = useRef<FactoryRun | null>(null);
  const animRef = useRef<Anim | null>(null);

  useEffect(() => storeSave(save), [save]);

  const say = (line: string) => setLog((l) => [line, ...l].slice(0, 9));

  function startRun() {
    const seed = randomSeed();
    const run = new FactoryRun({ runId: crypto.randomUUID(), seed, plant: plantOf(save), rng: makeRng(seed), source: 'web' });
    runRef.current = run;
    animRef.current = null;
    report([run.start(Date.now())]);
    setTotals(NO_TOTALS);
    setLastLot(null);
    setSummary(null);
    const p = PRODUCT[save.product];
    setLog([
      `Run ${save.runs + 1}: ${p.icon} ${p.name}, ${run.line.route.length} stations, ${totalLevels(save.levels)} upgrade levels. Lots of ${run.line.lotSize} sets.`,
    ]);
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
    const by: Partial<Record<StationId, number>> = {};
    const escaped = new Map<string, number>();
    for (const l of run.history) {
      for (const s of l.sets) {
        if (s.defectAt) by[s.defectAt] = (by[s.defectAt] ?? 0) + 1;
        if (s.outcome === 'ESCAPED' && s.cls) escaped.set(s.cls, (escaped.get(s.cls) ?? 0) + 1);
      }
    }
    const top = (Object.keys(by) as StationId[]).sort((a, b) => (by[b] ?? 0) - (by[a] ?? 0))[0];
    setSave((s) => ({ ...s, bank: s.bank + run.capital, scores }));
    setSummary({
      reason: run.over ?? 'STOPPED',
      product: run.plant.product,
      lots: run.lotsDone,
      shipped: run.shipped,
      capital: run.capital,
      rollingPct,
      topDefect: top ? STATION[top].name : null,
      escapedClasses: [...escaped].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${CLASS_LABEL[c as DefectClass]} (${n})`),
      rank,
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
    setTotals((t) => {
      const defectsBy = { ...t.defectsBy };
      for (const s of l.sets) if (s.defectAt) defectsBy[s.defectAt] = (defectsBy[s.defectAt] ?? 0) + 1;
      return {
        good: t.good + l.good, reworked: t.reworked + l.reworked, scrapped: t.scrapped + l.scrapped,
        returns: t.returns + l.escaped, capital: t.capital + l.capital, defectsBy,
      };
    });
    const parts = [`${l.good} good`, l.reworked && `${l.reworked} reworked`, l.scrapped && `${l.scrapped} scrapped`, l.escaped && `${l.escaped} came back from customers`];
    say(`Lot ${l.lotNo}: ${parts.filter(Boolean).join(', ')}. ${money(l.capital)}.`);
    if (l.shutdown) {
      say(`🛑 Quality hold: ${l.rollingPct}% of the last ${LOOKBACK_LOTS} lots failed (limit ${run.line.shutdownPct}%). Line shut down.`);
      endRun(run, l.rollingPct);
      return;
    }
    if (l.warning) say(`⚠️ Quality warning: failure rate ${l.rollingPct}% over the last ${LOOKBACK_LOTS} lots.`);
    animRef.current = null;
    if (run.kaizenDue()) {
      setOffer(run.offer());
      setPhase('kaizen');
    }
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
        const { lot, events } = run.nextLot(Date.now());
        animRef.current = { lot, events, beat: 0, startedAt: Date.now() };
      } else if (anim.beat + 1 >= anim.lot.sets.length + run.line.route.length) {
        finishLot(anim);
      } else {
        anim.beat = Math.min(anim.beat + beatsPerTick, anim.lot.sets.length + run.line.route.length - 1);
      }
      setFrame((f) => f + 1);
    }, tickMs);
    return () => clearTimeout(t);
  });

  function pickKaizen(id: KaizenId) {
    const run = runRef.current;
    if (!run || phase !== 'kaizen') return;
    report([run.pickKaizen(id, Date.now())]);
    say(`${KAIZEN[id].icon} Kaizen: ${KAIZEN[id].name} (${KAIZEN[id].text}).`);
    setOffer([]);
    setPhase('running');
  }

  // Nobody has to watch: the card on the left is picked after a short wait.
  useEffect(() => {
    if (phase !== 'kaizen' || offer.length === 0) return;
    const t = setTimeout(() => pickKaizen(offer[0]), save.autoPick ? 2500 : 20000);
    return () => clearTimeout(t);
  });

  function stopRun() {
    const run = runRef.current;
    if (!run) return;
    const e = run.stop(Date.now());
    if (e) report([e]);
    say('Run stopped by the plant manager.');
    endRun(run, lastLot?.rollingPct ?? 0);
  }

  const shop: ShopActions = {
    level(id) {
      const b = buy(save.levels, id, save.bank);
      if (b) setSave((s) => ({ ...s, bank: s.bank - b.cost, levels: b.levels }));
    },
    station(id) {
      const b = buyStation(save.installed, id, save.bank);
      if (b) setSave((s) => ({ ...s, bank: s.bank - b.cost, installed: b.installed }));
    },
    product(id) {
      const b = buyProduct(save.products, id, save.bank);
      // A newly tooled product is the one the next run builds.
      if (b) setSave((s) => ({ ...s, bank: s.bank - b.cost, products: b.products, product: id }));
    },
    choose(id) {
      if (save.products.includes(id)) setSave((s) => ({ ...s, product: id }));
    },
  };

  const run = runRef.current;
  const anim = animRef.current;

  return (
    <section className="view factory" hidden={!active}>
      {phase === 'between' ? (
        <Between save={save} summary={summary} onStart={startRun} shop={shop} />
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
              autoPick={save.autoPick}
              onPause={() => setPaused((p) => !p)}
              onSpeed={setSpeed}
              onStop={stopRun}
              onAutoPick={() => setSave((s) => ({ ...s, autoPick: !s.autoPick }))}
            />
            <Line run={run} anim={anim} totals={totals} />
            {phase === 'kaizen' && <KaizenPick offer={offer} auto={save.autoPick} onPick={pickKaizen} />}
            <div className="below">
              <ul className="log" aria-live="polite">
                {log.map((l, i) => (
                  <li key={log.length - i}>{l}</li>
                ))}
              </ul>
              <TestBench run={run} anim={anim} />
              <div className="kaizen-held">
                <h3>Kaizens this run</h3>
                {run.kaizens.length === 0 ? (
                  <p className="muted">One is offered after every 3 lots.</p>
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
          </>
        )
      )}
    </section>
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
  autoPick: boolean;
  onPause: () => void;
  onSpeed: (s: (typeof SPEEDS)[number]) => void;
  onStop: () => void;
  onAutoPick: () => void;
}) {
  const line = p.run.line;
  const rolling = p.lastLot?.rollingPct ?? 0;
  const scale = line.shutdownPct * 1.5;
  const level = rolling >= line.shutdownPct ? 'bad' : rolling >= line.warnPct ? 'warn' : 'ok';
  return (
    <div className="hud">
      <Stat label="Building" value={`${line.product.icon} ${line.product.name}`} small />
      <Stat label="Lot" value={String(p.run.lotsDone)} />
      <Stat label="Sets shipped" value={String(p.totals.good + p.totals.reworked)} />
      <Stat label="Run capital" value={money(Math.max(0, p.totals.capital))} />
      <Stat label="Bank" value={money(p.bank)} />
      <div className="gauge" title={`Shutdown at ${line.shutdownPct}%, warning at ${line.warnPct}%`}>
        <span className="stat-label">
          Failure rate, last {LOOKBACK_LOTS} lots {p.run.lotsDone < LOOKBACK_LOTS && <span className="muted">(warming up)</span>}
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
        <button className="quiet" onClick={p.onStop}>
          ⏹ Stop run
        </button>
        <label className="toggle">
          <input type="checkbox" checked={p.autoPick} onChange={p.onAutoPick} /> Auto-pick kaizens
        </label>
      </div>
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

function Line({ run, anim, totals }: { run: FactoryRun; anim: Anim | null; totals: Totals }) {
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
    <div className="line-wrap">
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
              className={`station ${st.kind} ${hit ? 'hit' : ''} ${failed ? 'caught' : ''}`}
              style={{ '--area': AREA_COLOR[st.area] } as CSSProperties}
              title={`${st.name} (${AREA_LABEL[st.area]}): ${st.does}`}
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

function KaizenPick({ offer, auto, onPick }: { offer: KaizenId[]; auto: boolean; onPick: (id: KaizenId) => void }) {
  return (
    <div className="modal-back">
      <div className="modal" role="dialog" aria-labelledby="kaizen-title">
        <h2 id="kaizen-title">Kaizen: pick one improvement</h2>
        <p className="muted">It lasts until this run shuts down. {auto ? 'Auto-pick takes the first card in a moment.' : 'The first card is picked if you wait.'}</p>
        <div className="cards3">
          {offer.map((id) => (
            <button key={id} className="kaizen-card" onClick={() => onPick(id)}>
              <span className="kaizen-icon">{KAIZEN[id].icon}</span>
              <b>{KAIZEN[id].name}</b>
              <span>{KAIZEN[id].text}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- between runs -------------------------------------------------------------

interface ShopActions {
  level: (id: UpgradeId) => void;
  station: (id: StationId) => void;
  product: (id: ProductId) => void;
  choose: (id: ProductId) => void;
}

type ShopTab = 'tests' | 'aids' | 'upgrades';

function Between({ save, summary, onStart, shop }: { save: Save; summary: Summary | null; onStart: () => void; shop: ShopActions }) {
  const [tab, setTab] = useState<ShopTab>('tests');
  const product = PRODUCT[save.product];
  const route = routeFor(save.product, save.installed);
  return (
    <div className="between">
      {summary ? (
        <div className={`summary ${summary.reason === 'QUALITY_HOLD' ? 'hold' : ''}`}>
          <h2>{summary.reason === 'QUALITY_HOLD' ? '🛑 Quality hold: factory shut down' : 'Run stopped'}</h2>
          <p>
            {PRODUCT[summary.product].icon} {PRODUCT[summary.product].name}: {summary.lots} lots, <b>{summary.shipped} sets shipped</b>,{' '}
            {money(summary.capital)} earned
            {summary.reason === 'QUALITY_HOLD' && <> · failure rate {summary.rollingPct}% at shutdown</>}
            {summary.topDefect && <> · most defects came from <b>{summary.topDefect}</b></>}
          </p>
          {summary.escapedClasses.length > 0 && (
            <p>
              Customers sent back mostly <b>{summary.escapedClasses.join(', ')}</b> faults: see the test coverage below.
            </p>
          )}
          {summary.rank && <p className="rank">🏆 #{summary.rank} on your high-score table</p>}
        </div>
      ) : (
        <div className="intro">
          <h2>Run a backgammon-set factory</h2>
          <p>
            Start with classic wooden sets. Every station can put a defect into a set, and defects get more common every lot as
            demand and wear build up. Test stations catch the kinds of defect they test for; rework saves some, and anything no
            test catches reaches a customer and comes back as a return.
          </p>
          <p>
            When more than {BASE.shutdownPct}% of the sets in the last {LOOKBACK_LOTS} lots fail, the factory shuts down. Spend what it
            earned on upgrades, test stations and smarter products (LED boards, GPS trackers, mil-spec sealed cases, magnetic AI
            sets), then go again. A new product earns more per set but brings new kinds of defect: buy the tests to catch them.
          </p>
        </div>
      )}

      <div className="start-row">
        <button className="primary big" onClick={onStart}>
          ▶ {summary ? 'Start next run' : 'Go'}
        </button>
        <span className="bank">
          Bank: <b>{money(save.bank)}</b>
        </span>
        <span className="muted">
          Next run: {product.icon} <b>{product.name}</b> · {route.length} stations · {money(product.margin)} a set
        </span>
      </div>

      <Products save={save} shop={shop} />

      <div className="between-grid">
        <Coverage save={save} />
        <div>
          <h3>High scores</h3>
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
      <div className="shop-col">
        <div className="shop-tabs" role="tablist">
          {(
            [
              ['tests', 'Test stations'],
              ['aids', 'Process aids'],
              ['upgrades', 'Upgrades'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'upgrades' ? <Upgrades save={save} shop={shop} /> : <Stations save={save} shop={shop} kind={tab === 'tests' ? 'test' : 'aid'} />}
      </div>
    </div>
  );
}

function Products({ save, shop }: { save: Save; shop: ShopActions }) {
  return (
    <ol className="products">
      {PRODUCTS.map((p) => {
        const owned = save.products.includes(p.id);
        const prevOwned = p.tier === 0 || save.products.includes(PRODUCTS[p.tier - 1].id);
        const chosen = save.product === p.id;
        const stations = routeFor(p.id, []).length;
        return (
          <li key={p.id} className={`product ${chosen ? 'chosen' : ''} ${owned ? 'owned' : prevOwned ? 'next' : 'locked'}`}>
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
                {chosen ? 'Building this' : 'Build this'}
              </button>
            ) : prevOwned ? (
              <ul className="shop">
                <li>
                  <button disabled={p.unlockCost > save.bank} onClick={() => shop.product(p.id)}>
                    Tool up · {money(p.unlockCost)}
                  </button>
                </li>
              </ul>
            ) : (
              <button disabled>🔒 Unlock {PRODUCTS[p.tier - 1].name} first</button>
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
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  const list = SHOP_STATIONS.filter((s) => s.kind === kind && s.tier <= top);
  const hidden = SHOP_STATIONS.filter((s) => s.kind === kind && s.tier > top).length;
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
                        {s.tier > productTier && <span className="tag">not on {PRODUCT[save.product].name}</span>}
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
                      </span>
                    </div>
                    {have ? (
                      <span className="installed">✓ Installed</span>
                    ) : (
                      <button disabled={s.price! > save.bank} onClick={() => shop.station(s.id)}>
                        {money(s.price!)}
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      {hidden > 0 && <p className="muted small">{hidden} more become available as you tool up for new products.</p>}
    </div>
  );
}

function Upgrades({ save, shop }: { save: Save; shop: ShopActions }) {
  const top = Math.max(...save.products.map((p) => PRODUCT[p].tier));
  return (
    <ul className="shop">
      {UPGRADES.filter((u) => u.tier <= top).map((u) => {
        const level = save.levels[u.id] ?? 0;
        const cost = nextCost(save.levels, u.id);
        return (
          <li key={u.id} className="upgrade">
            <span className="upgrade-icon" aria-hidden>
              {u.icon}
            </span>
            <div className="upgrade-text">
              <b>{u.name}</b>
              <span className="muted small">{u.perLevel}</span>
              <span className="pips" aria-label={`Level ${level} of ${MAX_LEVEL}`}>
                {Array.from({ length: MAX_LEVEL }, (_, i) => (
                  <span key={i} className={i < level ? 'pip on' : 'pip'} />
                ))}
              </span>
            </div>
            <button disabled={cost === null || cost > save.bank} onClick={() => shop.level(u.id)}>
              {cost === null ? 'Maxed' : money(cost)}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
