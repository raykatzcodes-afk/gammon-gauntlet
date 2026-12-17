// The game: press Go and watch backgammon sets move down the line. Every few
// lots you pick one of three kaizen cards (they last until the shutdown). When
// the failure rate over the last three lots gets too high the factory shuts
// down; its capital goes to the bank, to spend on permanent upgrades before
// the next run.

import { useEffect, useRef, useState } from 'react';
import {
  BASE,
  DEFECT_LABEL,
  KAIZEN,
  LOOKBACK_LOTS,
  MAX_LEVEL,
  STATIONS,
  UPGRADES,
  type KaizenId,
  type StationId,
} from '../factory/content.ts';
import { defectRate, FactoryRun, type LotResult, type SetResult } from '../factory/sim.ts';
import { buy, nextCost, totalLevels } from '../factory/progress.ts';
import { makeRng, randomSeed } from '../factory/rng.ts';
import { report } from '../telemetry/client.ts';
import type { RunEvent } from '../telemetry/events.ts';
import { addScore, loadSave, storeSave, type Save, type Score } from './save.ts';

const BEAT_MS = 420;
const SPEEDS = [1, 2, 4, 8] as const;
const TEST_AT = STATIONS.findIndex((s) => s.id === 'TEST');
const PACK_AT = STATIONS.findIndex((s) => s.id === 'PACK');
const stationIndex = (id: StationId) => STATIONS.findIndex((s) => s.id === id);
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString()}`;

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
  lots: number;
  shipped: number;
  capital: number;
  rollingPct: number;
  topDefect: string | null;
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
    const run = new FactoryRun({ runId: crypto.randomUUID(), seed, levels: save.levels, rng: makeRng(seed), source: 'web' });
    runRef.current = run;
    animRef.current = null;
    report([run.start(Date.now())]);
    setTotals(NO_TOTALS);
    setLastLot(null);
    setSummary(null);
    setLog([`Run ${save.runs + 1} started with ${totalLevels(save.levels)} upgrade levels. Lots of ${run.line.lotSize} sets.`]);
    setSave((s) => ({ ...s, runs: s.runs + 1 }));
    setPaused(false);
    setPhase('running');
  }

  function endRun(run: FactoryRun, rollingPct: number) {
    const score: Score = { shipped: run.shipped, lots: run.lotsDone, capital: run.capital, upgradeLevels: totalLevels(run.levels), at: Date.now() };
    const { scores, rank } = addScore(save.scores, score);
    // From the run itself: the totals state may not include the final lot yet.
    const by: Partial<Record<StationId, number>> = {};
    for (const l of run.history) for (const s of l.sets) if (s.defectAt) by[s.defectAt] = (by[s.defectAt] ?? 0) + 1;
    const top = (Object.keys(by) as StationId[]).sort((a, b) => (by[b] ?? 0) - (by[a] ?? 0))[0];
    setSave((s) => ({ ...s, bank: s.bank + run.capital, scores }));
    setSummary({
      reason: run.over ?? 'STOPPED',
      lots: run.lotsDone,
      shipped: run.shipped,
      capital: run.capital,
      rollingPct,
      topDefect: top ? STATIONS[stationIndex(top)].name : null,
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

  // The line's clock: one beat moves every set one station along.
  useEffect(() => {
    if (phase !== 'running' || paused) return;
    const t = setTimeout(() => {
      const run = runRef.current;
      if (!run) return;
      const anim = animRef.current;
      if (!anim) {
        const { lot, events } = run.nextLot(Date.now());
        animRef.current = { lot, events, beat: 0, startedAt: Date.now() };
      } else if (anim.beat + 1 >= anim.lot.sets.length + STATIONS.length) {
        finishLot(anim);
      } else {
        anim.beat++;
      }
      setFrame((f) => f + 1);
    }, BEAT_MS / speed);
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

  function buyLevel(id: (typeof UPGRADES)[number]['id']) {
    const b = buy(save.levels, id, save.bank);
    if (b) setSave((s) => ({ ...s, bank: s.bank - b.cost, levels: b.levels }));
  }

  const run = runRef.current;
  const anim = animRef.current;

  return (
    <section className="view factory" hidden={!active}>
      {phase === 'between' ? (
        <Between save={save} summary={summary} onStart={startRun} onBuy={buyLevel} />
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  );
}

/** What a set looks like at a station: what a watcher can see, including defects the line does not know about yet. */
function setLook(s: SetResult, at: number): 'ok' | 'defect' | 'rework' | 'scrap' {
  if (s.caughtAt === 'TEST' && at >= TEST_AT) return s.outcome === 'SCRAPPED' ? 'scrap' : 'rework';
  if (s.caughtAt === 'PACK' && at >= PACK_AT) return 'rework';
  if (s.defectAt && stationIndex(s.defectAt) <= at) return 'defect';
  return 'ok';
}

function Line({ run, anim, totals }: { run: FactoryRun; anim: Anim | null; totals: Totals }) {
  const line = run.line;
  const lotNo = anim?.lot.lotNo ?? run.lotsDone + 1;
  const sets = anim?.lot.sets ?? [];
  const beat = anim?.beat ?? -1;
  // Sets that left the line in this lot, by where they ended up.
  const bins = { good: totals.good, reworked: totals.reworked, scrapped: totals.scrapped, shippedDefective: 0 };
  sets.forEach((s, j) => {
    const leftAt = s.outcome === 'SCRAPPED' ? TEST_AT : PACK_AT;
    if (beat - leftAt > j) {
      if (s.outcome === 'GOOD') bins.good++;
      else if (s.outcome === 'REWORKED') bins.reworked++;
      else if (s.outcome === 'SCRAPPED') bins.scrapped++;
      else bins.shippedDefective++;
    }
  });

  return (
    <div className="line-wrap">
      <ol className="line">
        {STATIONS.map((st, i) => {
          const j = beat - i;
          const set = j >= 0 && j < sets.length ? sets[j] : null;
          // A scrapped set leaves at the test fixture and never reaches packing.
          const shown = set && !(i > TEST_AT && set.outcome === 'SCRAPPED') ? set : null;
          const look = shown ? setLook(shown, i) : null;
          const hit = shown && shown.defectAt === st.id;
          const rate = defectRate(line, st.id, lotNo);
          return (
            <li key={st.id} className={`station ${hit ? 'hit' : ''}`} title={st.does}>
              <div className="station-head">
                <span className="station-icon" aria-hidden>
                  {st.icon}
                </span>
                <span className="station-name">{st.name}</span>
              </div>
              <p className="station-does">{st.does}</p>
              <div className="slot">
                {shown ? (
                  <span className={`set ${look}`} title={shown.code ? DEFECT_LABEL[shown.code] : 'No defect'}>
                    {shown.serial}
                    {hit && <em>{DEFECT_LABEL[shown.code!]}</em>}
                    {i === TEST_AT && shown.caughtAt === 'TEST' && <em>{shown.outcome === 'SCRAPPED' ? 'Scrapped' : 'Reworked'}</em>}
                    {i === PACK_AT && shown.caughtAt === 'PACK' && <em>Repacked</em>}
                  </span>
                ) : (
                  <span className="set empty">idle</span>
                )}
              </div>
              <dl className="station-stats">
                {st.id === 'TEST' ? (
                  <>
                    <dt>Catches</dt>
                    <dd>{Math.round(line.detection * 100)}%</dd>
                    <dt>False fails</dt>
                    <dd>{(rate * 100).toFixed(1)}%</dd>
                  </>
                ) : (
                  <>
                    <dt>Defect rate</dt>
                    <dd>{(rate * 100).toFixed(1)}%</dd>
                    {st.id === 'PACK' && line.packCheck > 0 && (
                      <>
                        <dt>Label scan</dt>
                        <dd>{Math.round(line.packCheck * 100)}%</dd>
                      </>
                    )}
                  </>
                )}
                <dt>Defects this run</dt>
                <dd>{totals.defectsBy[st.id] ?? 0}</dd>
              </dl>
            </li>
          );
        })}
      </ol>
      <div className="bins">
        <Bin label="Shipped" value={bins.good + bins.reworked + bins.shippedDefective} sub={`${bins.reworked} after rework`} kind="good" />
        <Bin label="Scrapped" value={bins.scrapped} sub={`rework saves ${Math.round(line.reworkSuccess * 100)}%`} kind="scrap" />
        <Bin label="Customer returns" value={totals.returns} sub="defects the line missed" kind="bad" />
      </div>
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

function Between({ save, summary, onStart, onBuy }: { save: Save; summary: Summary | null; onStart: () => void; onBuy: (id: (typeof UPGRADES)[number]['id']) => void }) {
  return (
    <div className="between">
      {summary ? (
        <div className={`summary ${summary.reason === 'QUALITY_HOLD' ? 'hold' : ''}`}>
          <h2>{summary.reason === 'QUALITY_HOLD' ? '🛑 Quality hold: factory shut down' : 'Run stopped'}</h2>
          <p>
            {summary.lots} lots, <b>{summary.shipped} sets shipped</b>, {money(summary.capital)} earned
            {summary.reason === 'QUALITY_HOLD' && <> · failure rate {summary.rollingPct}% at shutdown</>}
            {summary.topDefect && <> · most defects came from <b>{summary.topDefect}</b></>}
          </p>
          {summary.rank && <p className="rank">🏆 #{summary.rank} on your high-score table</p>}
        </div>
      ) : (
        <div className="intro">
          <h2>Run a backgammon-set factory</h2>
          <p>
            Each set goes through sourcing, CNC routing, carving, finishing, assembly, a test fixture and packing.
            Defects creep in at every station, and they get more common every lot as demand and wear build up. The
            test fixture catches some, rework saves some, and the rest reach customers and come back as returns.
          </p>
          <p>
            When more than {BASE.shutdownPct}% of the sets in the last {LOOKBACK_LOTS} lots fail, the factory shuts down.
            Spend what it earned on upgrades, then go again. Every 3 lots you also get to pick a kaizen card for the run.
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
      </div>

      <div className="between-grid">
        <div>
          <h3>Upgrades</h3>
          <ul className="shop">
            {UPGRADES.map((u) => {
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
                  <button disabled={cost === null || cost > save.bank} onClick={() => onBuy(u.id)}>
                    {cost === null ? 'Maxed' : money(cost)}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <h3>High scores</h3>
          {save.scores.length === 0 ? (
            <p className="muted">No runs yet.</p>
          ) : (
            <table className="scores">
              <thead>
                <tr>
                  <th>#</th>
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
  );
}
