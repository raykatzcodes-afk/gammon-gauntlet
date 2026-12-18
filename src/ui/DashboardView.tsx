// The MES dashboard: every run from browsers and production lines, as a plant
// would see it. Charts are plain SVG. One series each, so no legends; values
// live in the hover tooltips and in the tables, never in colour alone.

import { useEffect, useState, type ReactNode } from 'react';
import { AREA_LABEL, DEFECT_LABEL, KAIZEN, PRODUCT, STATION, type Area, type KaizenId, type ProductId, type StationId } from '../factory/content.ts';

// Mirrors server/mes/store.ts (the API contract).
interface RunRow {
  runId: string;
  source: 'web' | 'tool';
  toolId: string | null;
  status: 'RUNNING' | 'QUALITY_HOLD' | 'STOPPED';
  product: string;
  upgradeLevels: number;
  lots: number;
  shipped: number;
  capital: number;
  startedAt: number;
}

interface Dashboard {
  kpis: {
    runsStarted: number;
    runsActive: number;
    lotsCompleted: number;
    setsStarted: number;
    setsShipped: number;
    firstPassYieldPct: number;
    lineYieldPct: number;
    rtyPct: number;
    escapePct: number;
    avgLotsPerRun: number;
  };
  stationYield: { station: string; sets: number; defects: number; yieldPct: number }[];
  products: { product: string; runs: number; setsShipped: number; capital: number }[];
  defectPareto: { code: string; count: number; cumulativePct: number }[];
  spc: { points: { value: number; label: string }[]; mean: number; ucl: number; lcl: number };
  kaizens: { kaizen: string; runs: number; avgLots: number }[];
  equipment: { toolId: string; mdln: string; softrev: string; state: 'ONLINE' | 'OFFLINE'; lastSeen: number; runs: number; activeAlarms: string[] }[];
  recentRuns: RunRow[];
  highScores: RunRow[];
  /** Absent from an MES older than this page. */
  insights?: {
    outcomes: { good: number; reworked: number; scrapped: number; escaped: number };
    capital: number;
    throughput: { minute: number; sets: number; shipped: number }[];
    runLengths: { from: number; to: number; runs: number }[];
    endReasons: { reason: 'QUALITY_HOLD' | 'STOPPED'; runs: number }[];
    investment: { from: number; to: number; runs: number; avgShipped: number; avgLots: number }[];
    lines: { toolId: string; runs: number; shipped: number; capital: number }[];
  };
}

const REFRESH_MS = 3000;
const stationName = (id: string) => STATION[id as StationId]?.name ?? id;
const productName = (id: string) => (PRODUCT[id as ProductId] ? `${PRODUCT[id as ProductId].icon} ${PRODUCT[id as ProductId].name}` : id);
/** The yield chart shows at most this many stations: the lowest yields, kept in process order. */
const YIELD_BARS = 12;
const STATUS: Record<RunRow['status'], string> = { RUNNING: 'Running', QUALITY_HOLD: 'Quality hold', STOPPED: 'Stopped' };

export function DashboardView({ active }: { active: boolean }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = (await res.json()) as Dashboard;
        if (!stop) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [active]);

  return (
    <section className="view dash viz-root" hidden={!active}>
      <header className="dash-head">
        <h2>MES dashboard</h2>
        <p className="muted">
          Every run of the factory, from this browser and from the headless production lines. Lines report over
          SECS/GEM (HSMS), browsers over HTTP; both land in the same MES tables. Refreshes every 3 s.
        </p>
      </header>
      {error && !data && (
        <p className="note">
          No MES server reachable ({error}). Start it with <code>npm run server</code>, then a production line or two with{' '}
          <code>npm run line</code>.
        </p>
      )}
      {data && <Body d={data} />}
    </section>
  );
}

function RunTable({ rows, empty }: { rows: RunRow[]; empty: string }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Run</th>
          <th>Where</th>
          <th>Status</th>
          <th>Product</th>
          <th className="num">Upgrades</th>
          <th className="num">Lots</th>
          <th className="num">Sets shipped</th>
          <th className="num">Earned</th>
          <th>Started</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.runId}>
            <td>
              <code>{r.runId.slice(0, 8)}</code>
            </td>
            <td>{r.source === 'tool' ? r.toolId : 'Browser'}</td>
            <td>{STATUS[r.status] ?? r.status}</td>
            <td title={productName(r.product)}>{PRODUCT[r.product as ProductId]?.icon ?? r.product}</td>
            <td className="num">{r.upgradeLevels}</td>
            <td className="num">{r.lots}</td>
            <td className="num">{r.shipped}</td>
            <td className="num">${r.capital.toLocaleString()}</td>
            <td>{new Date(r.startedAt).toLocaleTimeString()}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={9} className="muted">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Body({ d }: { d: Dashboard }) {
  const k = d.kpis;
  const worst = d.stationYield.length ? d.stationYield.reduce((a, b) => (b.yieldPct < a.yieldPct ? b : a)) : null;
  // With dozens of stations, only the weakest are worth a bar; they stay in process order.
  const lowest = new Set([...d.stationYield].sort((a, b) => a.yieldPct - b.yieldPct).slice(0, YIELD_BARS).map((r) => r.station));
  const yieldRows = d.stationYield.filter((r) => lowest.has(r.station));
  const totalCapital = d.products.reduce((s, p) => s + p.capital, 0);
  return (
    <>
      <div className="tiles">
        <Tile label="Line yield" value={`${k.lineYieldPct}%`} sub={`${k.setsShipped} of ${k.setsStarted} sets shipped good`} />
        <Tile label="First-pass yield" value={`${k.firstPassYieldPct}%`} sub="no defect, no rework" />
        <Tile label="Rolled throughput yield" value={`${k.rtyPct}%`} sub="product of the station yields" />
        <Tile label="Escapes" value={`${k.escapePct}%`} sub="defective sets that reached customers" />
        <Tile label="Runs" value={String(k.runsStarted)} sub={`${k.runsActive} running · ${k.lotsCompleted} lots made`} />
        <Tile label="Avg. weeks per run" value={String(k.avgLotsPerRun)} sub="before the quality hold" />
        {d.insights && (
          <>
            <Tile label="Profit booked" value={dollars(d.insights.capital)} sub={`${dollars(k.setsShipped ? d.insights.capital / k.setsShipped : 0)} a set shipped`} />
            <Tile
              label="Output now"
              value={`${ratePerMin(d.insights.throughput)}/min`}
              sub={d.insights.throughput.length ? `sets shipped, last ${d.insights.throughput.length} min with production` : 'no production yet'}
            />
          </>
        )}
      </div>

      {d.insights && <Performance d={d} insights={d.insights} />}

      <div className="cards">
        <Card
          title="Yield by station"
          subtitle={
            worst
              ? `Worst: ${stationName(worst.station)} (${worst.yieldPct}%, ${worst.defects} defects)` +
                (d.stationYield.length > YIELD_BARS ? ` · the ${YIELD_BARS} lowest of ${d.stationYield.length} stations` : '')
              : 'No lots yet'
          }
        >
          <YieldChart rows={yieldRows} worst={worst?.station ?? null} />
        </Card>
        <Card title="Defect Pareto" subtitle="Defects by cause, biggest first, with the running share">
          <ParetoChart rows={d.defectPareto.slice(0, 8)} />
        </Card>
        <Card title="Lot failure rate (I-chart)" subtitle={`Last ${d.spc.points.length} lots · mean ${d.spc.mean}% · limits ±3σ`}>
          <ControlChart spc={d.spc} />
        </Card>
        <Card title="Kaizen effect" subtitle="Average lots a run lasted when it picked the card (top 10)">
          <table className="data">
            <thead>
              <tr>
                <th>Kaizen</th>
                <th className="num">Runs</th>
                <th>Avg. lots</th>
              </tr>
            </thead>
            <tbody>
              {d.kaizens.slice(0, 10).map((r) => {
                const max = Math.max(...d.kaizens.map((x) => x.avgLots), 1);
                return (
                  <tr key={r.kaizen}>
                    <td>{KAIZEN[r.kaizen as KaizenId]?.name ?? r.kaizen}</td>
                    <td className="num">{r.runs}</td>
                    <td>
                      <span className="inline-bar">
                        <span style={{ width: `${(100 * r.avgLots) / max}%` }} />
                      </span>{' '}
                      {r.avgLots}
                    </td>
                  </tr>
                );
              })}
              {d.kaizens.length === 0 && (
                <tr>
                  <td colSpan={3} className="muted">
                    No finished runs with kaizens yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Output by product" subtitle="Every run, by what it built">
        <table className="data">
          <thead>
            <tr>
              <th>Product</th>
              <th className="num">Runs</th>
              <th className="num">Sets shipped</th>
              <th>Earned</th>
            </tr>
          </thead>
          <tbody>
            {d.products.map((p) => (
              <tr key={p.product}>
                <td>{productName(p.product)}</td>
                <td className="num">{p.runs}</td>
                <td className="num">{p.setsShipped.toLocaleString()}</td>
                <td>
                  <span className="inline-bar">
                    <span style={{ width: `${totalCapital ? (100 * p.capital) / totalCapital : 0}%` }} />
                  </span>{' '}
                  ${p.capital.toLocaleString()}
                </td>
              </tr>
            ))}
            {d.products.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  No runs yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="High scores" subtitle="Finished runs with the most sets shipped">
        <RunTable rows={d.highScores} empty="No finished runs yet" />
      </Card>

      <Card title="Equipment" subtitle="Production lines connected to the MES over HSMS (SEMI E37)">
        <table className="data">
          <thead>
            <tr>
              <th>Line</th>
              <th>Model / rev</th>
              <th>Comm state</th>
              <th className="num">Runs</th>
              <th>Alarms</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {d.equipment.map((t) => (
              <tr key={t.toolId}>
                <td>{t.toolId}</td>
                <td>
                  {t.mdln} {t.softrev}
                </td>
                <td>
                  <span className={`status-pill ${t.state === 'ONLINE' ? 'good' : 'off'}`}>
                    {t.state === 'ONLINE' ? '● Online' : '○ Offline'}
                  </span>
                </td>
                <td className="num">{t.runs}</td>
                <td>
                  {t.activeAlarms.length === 0 ? (
                    <span className="muted">None</span>
                  ) : (
                    t.activeAlarms.map((a) => (
                      <span key={a} className="status-pill critical">
                        ⚠ {a}
                      </span>
                    ))
                  )}
                </td>
                <td>{new Date(t.lastSeen).toLocaleTimeString()}</td>
              </tr>
            ))}
            {d.equipment.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No lines yet. Run <code>npm run line</code> to connect one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="Recent runs">
        <RunTable rows={d.recentRuns} empty="No runs yet" />
      </Card>
    </>
  );
}

const dollars = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString()}`;
const share = (n: number, of: number) => (of ? `${Math.round((1000 * n) / of) / 10}%` : '0%');
/** Sets shipped per minute over the minutes shown. */
const ratePerMin = (t: { shipped: number }[]) => (t.length ? Math.round(t.reduce((s, m) => s + m.shipped, 0) / t.length).toLocaleString() : '0');

/** What the MES can say about the plant beyond yield: where sets went, the pace, the areas, how runs end, and whether investment pays. */
function Performance({ d, insights }: { d: Dashboard; insights: NonNullable<Dashboard['insights']> }) {
  const o = insights.outcomes;
  const total = o.good + o.reworked + o.scrapped + o.escaped;
  const parts = [
    { key: 'good', label: '✓ Good first time', n: o.good },
    { key: 'rework', label: '↻ Shipped after rework', n: o.reworked },
    { key: 'scrap', label: '✗ Scrapped', n: o.scrapped },
    { key: 'escape', label: '↩ Returned by customers', n: o.escaped },
  ];
  // An area's yield is the product of its stations' yields: what share of sets cross it clean.
  const areas = new Map<Area, { yield: number; defects: number; stations: number }>();
  for (const s of d.stationYield) {
    const area = STATION[s.station as StationId]?.area;
    if (!area) continue;
    const a = areas.get(area) ?? { yield: 1, defects: 0, stations: 0 };
    a.yield *= s.yieldPct / 100;
    a.defects += s.defects;
    a.stations++;
    areas.set(area, a);
  }
  const areaRows = [...areas].map(([area, a]) => ({ area, ...a, pct: Math.round(a.yield * 1000) / 10 })).sort((a, b) => a.pct - b.pct);
  const maxMinute = Math.max(1, ...insights.throughput.map((m) => m.sets));
  const maxLen = Math.max(1, ...insights.runLengths.map((b) => b.runs));
  const maxShip = Math.max(1, ...insights.investment.map((b) => b.avgShipped));
  const maxLine = Math.max(1, ...insights.lines.map((l) => l.shipped));
  const ended = insights.endReasons.reduce((s, r) => s + r.runs, 0);
  return (
    <div className="cards">
      <Card title="Where every set went" subtitle={`${total.toLocaleString()} sets started`}>
        <div className="seg-bar" role="img" aria-label={parts.map((p) => `${p.label}: ${share(p.n, total)}`).join(', ')}>
          {parts.map((p) => p.n > 0 && <span key={p.key} className={p.key} style={{ flexGrow: p.n }} title={`${p.label}: ${p.n.toLocaleString()} (${share(p.n, total)})`} />)}
        </div>
        <table className="data seg-legend">
          <tbody>
            {parts.map((p) => (
              <tr key={p.key}>
                <td>
                  <span className={`swatch ${p.key}`} /> {p.label}
                </td>
                <td className="num">{p.n.toLocaleString()}</td>
                <td className="num">{share(p.n, total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Throughput" subtitle="Sets started each minute, last half hour of production (hover for the numbers)">
        {insights.throughput.length === 0 ? (
          <p className="muted">No production yet.</p>
        ) : (
          <div className="mini-bars" role="img" aria-label={`Sets per minute, ${insights.throughput.length} minutes`}>
            {insights.throughput.map((m) => (
              <span
                key={m.minute}
                style={{ height: `${Math.max(3, (100 * m.sets) / maxMinute)}%` }}
                title={`${new Date(m.minute).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${m.sets.toLocaleString()} started, ${m.shipped.toLocaleString()} shipped`}
              />
            ))}
          </div>
        )}
        <p className="card-sub">
          Peak {maxMinute.toLocaleString()} sets a minute · average {ratePerMin(insights.throughput)} shipped a minute
        </p>
      </Card>

      <Card title="Yield by plant area" subtitle="Share of sets that cross each area with no defect made there, weakest first">
        <table className="data">
          <thead>
            <tr>
              <th>Area</th>
              <th>Yield</th>
              <th className="num">Defects</th>
              <th className="num">Stations</th>
            </tr>
          </thead>
          <tbody>
            {areaRows.map((a) => (
              <tr key={a.area}>
                <td>{AREA_LABEL[a.area]}</td>
                <td>
                  <span className="inline-bar">
                    <span style={{ width: `${a.pct}%` }} />
                  </span>{' '}
                  {a.pct}%
                </td>
                <td className="num">{a.defects.toLocaleString()}</td>
                <td className="num">{a.stations}</td>
              </tr>
            ))}
            {areaRows.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  No lots yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card
        title="How long runs last"
        subtitle={
          ended
            ? insights.endReasons.map((r) => `${share(r.runs, ended)} ${r.reason === 'QUALITY_HOLD' ? 'ended on a quality hold' : 'were stopped by hand'}`).join(' · ')
            : 'No finished runs yet'
        }
      >
        <table className="data">
          <thead>
            <tr>
              <th>Weeks</th>
              <th>Runs</th>
            </tr>
          </thead>
          <tbody>
            {insights.runLengths.map((b) => (
              <tr key={b.from}>
                <td>
                  {b.from}–{b.to}
                </td>
                <td>
                  <span className="inline-bar">
                    <span style={{ width: `${(100 * b.runs) / maxLen}%` }} />
                  </span>{' '}
                  {b.runs.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Does investment pay?" subtitle="Finished runs by upgrade levels owned at the start">
        <table className="data">
          <thead>
            <tr>
              <th>Levels</th>
              <th className="num">Runs</th>
              <th>Avg. sets shipped</th>
              <th className="num">Avg. weeks</th>
            </tr>
          </thead>
          <tbody>
            {insights.investment.map((b) => (
              <tr key={b.from}>
                <td>
                  {b.from}–{b.to}
                </td>
                <td className="num">{b.runs.toLocaleString()}</td>
                <td>
                  <span className="inline-bar">
                    <span style={{ width: `${(100 * b.avgShipped) / maxShip}%` }} />
                  </span>{' '}
                  {b.avgShipped.toLocaleString()}
                </td>
                <td className="num">{b.avgLots}</td>
              </tr>
            ))}
            {insights.investment.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  No finished runs yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="Output by line" subtitle="Headless production lines, by sets shipped (top 10)">
        <table className="data">
          <thead>
            <tr>
              <th>Line</th>
              <th className="num">Runs</th>
              <th>Sets shipped</th>
              <th className="num">Earned</th>
            </tr>
          </thead>
          <tbody>
            {insights.lines.slice(0, 10).map((l) => (
              <tr key={l.toolId}>
                <td>{l.toolId}</td>
                <td className="num">{l.runs.toLocaleString()}</td>
                <td>
                  <span className="inline-bar">
                    <span style={{ width: `${(100 * l.shipped) / maxLine}%` }} />
                  </span>{' '}
                  {l.shipped.toLocaleString()}
                </td>
                <td className="num">{dollars(l.capital)}</td>
              </tr>
            ))}
            {insights.lines.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  No lines yet. Run <code>npm run line</code> to connect one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="tile-sub">{sub}</span>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="card">
      <h3>{title}</h3>
      {subtitle && <p className="card-sub">{subtitle}</p>}
      {children}
    </div>
  );
}

// ---- charts ---------------------------------------------------------------

const W = 460;
const H = 220;
const M = { top: 14, right: 12, bottom: 34, left: 40 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

interface Tip {
  x: number;
  y: number;
  lines: string[];
}

/** Tooltip state + the box it draws, positioned inside the SVG. */
function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = tip && (
    <g className="tip" transform={`translate(${Math.min(tip.x + 10, W - 170)},${Math.max(tip.y - 10 - 18 * tip.lines.length, 2)})`} pointerEvents="none">
      <rect width={160} height={10 + 17 * tip.lines.length} rx={6} />
      {tip.lines.map((l, i) => (
        <text key={i} x={10} y={20 + 17 * i} className={i === 0 ? 'tip-title' : ''}>
          {l}
        </text>
      ))}
    </g>
  );
  return { tip, setTip, box };
}

function YAxis({ max, ticks, fmt = (v: number) => String(v) }: { max: number; ticks: number[]; fmt?: (v: number) => string }) {
  return (
    <g className="axis">
      {ticks.map((t) => {
        const y = M.top + PH - (t / max) * PH;
        return (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y} y2={y} className={t === 0 ? 'baseline' : 'grid'} />
            <text x={M.left - 6} y={y + 4} textAnchor="end">
              {fmt(t)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** A bar whose data end is rounded (4px) and whose base sits square on the baseline. */
function Bar({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  if (h <= 0) return null;
  const r = Math.min(4, h, w / 2);
  const d = `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
  return <path d={d} className="bar" />;
}

function YieldChart({ rows, worst }: { rows: Dashboard['stationYield']; worst: string | null }) {
  const { setTip, box } = useTip();
  if (rows.length === 0) return <p className="muted">No lots yet.</p>;
  // Yields sit in the 90s, so the axis starts at 80% to make the differences visible (labelled, not hidden).
  const lo = Math.min(80, Math.floor(Math.min(...rows.map((r) => r.yieldPct)) / 10) * 10);
  const span = 100 - lo;
  const slot = PW / rows.length;
  const bw = Math.min(34, slot - 10);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * span);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Yield by station" onMouseLeave={() => setTip(null)}>
      <YAxis max={span} ticks={ticks} fmt={(v) => `${Math.round(lo + v)}%`} />
      {rows.map((r, i) => {
        const cx = M.left + slot * (i + 0.5);
        const h = (Math.max(0, r.yieldPct - lo) / span) * PH;
        const y = M.top + PH - h;
        return (
          <g key={r.station}>
            <Bar x={cx - bw / 2} y={y} w={bw} h={h} />
            {r.station === worst && (
              <text x={cx} y={y - 6} textAnchor="middle" className="label">
                {r.yieldPct}%
              </text>
            )}
            <text x={cx} y={H - M.bottom + 16} textAnchor="middle" className="tick">
              {rows.length > 8 ? (STATION[r.station as StationId]?.icon ?? r.station) : `${STATION[r.station as StationId]?.icon ?? ''} ${r.station}`}
            </text>
            <rect
              x={cx - slot / 2}
              y={M.top}
              width={slot}
              height={PH}
              className="hit"
              onMouseEnter={() =>
                setTip({ x: cx, y, lines: [stationName(r.station), `Yield ${r.yieldPct}%`, `${r.defects} defects in ${r.sets} sets`] })
              }
            />
          </g>
        );
      })}
      <text x={M.left + PW / 2} y={H - 4} textAnchor="middle" className="axis-title">
        Station, in process order (axis starts at {lo}%)
      </text>
      {box}
    </svg>
  );
}

/** Horizontal bars, so the defect names fit. */
function ParetoChart({ rows }: { rows: Dashboard['defectPareto'] }) {
  const { setTip, box } = useTip();
  if (rows.length === 0) return <p className="muted">No defects yet.</p>;
  const left = 130;
  const right = 70;
  const rowH = Math.min(24, (H - 16) / rows.length);
  const max = Math.max(...rows.map((r) => r.count));
  const bw = W - left - right;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Defects by cause" onMouseLeave={() => setTip(null)}>
      {rows.map((r, i) => {
        const y = 8 + i * rowH;
        const w = Math.max(2, (r.count / max) * bw);
        return (
          <g key={r.code}>
            <text x={left - 8} y={y + rowH / 2 + 4} textAnchor="end" className="tick">
              {DEFECT_LABEL[r.code] ?? r.code}
            </text>
            <rect x={left} y={y + 3} width={w} height={rowH - 6} rx={3} className="bar" />
            <text x={left + w + 6} y={y + rowH / 2 + 4} className="tick">
              {r.count} · {r.cumulativePct}%
            </text>
            <rect
              x={0}
              y={y}
              width={W}
              height={rowH}
              className="hit"
              onMouseEnter={() => setTip({ x: left + w, y: y + rowH / 2, lines: [DEFECT_LABEL[r.code] ?? r.code, `${r.count} defects`, `${r.cumulativePct}% cumulative`] })}
            />
          </g>
        );
      })}
      {box}
    </svg>
  );
}

function ControlChart({ spc }: { spc: Dashboard['spc'] }) {
  const { tip, setTip, box } = useTip();
  const pts = spc.points;
  if (pts.length < 2) return <p className="muted">Needs a few more lots.</p>;
  const max = Math.max(spc.ucl, ...pts.map((p) => p.value), 10) * 1.1;
  const top = Math.ceil(max / 10) * 10;
  const x = (i: number) => M.left + (i / (pts.length - 1)) * PW;
  const y = (v: number) => M.top + PH - (v / top) * PH;
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const out = (v: number) => v > spc.ucl || v < spc.lcl;
  const step = PW / (pts.length - 1);
  const ticks = [0, top / 4, top / 2, (3 * top) / 4, top];
  const ref = (v: number, name: string) => (
    <g className="ref">
      <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
      <text x={W - M.right} y={y(v) - 4} textAnchor="end">
        {name} {v}%
      </text>
    </g>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Failure rate per lot with control limits" onMouseLeave={() => setTip(null)}>
      <YAxis max={top} ticks={ticks} fmt={(v) => `${v}%`} />
      {ref(spc.ucl, 'UCL')}
      {ref(spc.mean, 'Mean')}
      {spc.lcl > 0 && ref(spc.lcl, 'LCL')}
      <path d={path} className="line" />
      {tip && (
        <g className="crosshair" pointerEvents="none">
          <line x1={tip.x} x2={tip.x} y1={M.top} y2={M.top + PH} />
          <circle cx={tip.x} cy={tip.y} r={4} />
        </g>
      )}
      {pts.map((p, i) =>
        out(p.value) ? (
          <g key={i} className="ooc">
            <circle cx={x(i)} cy={y(p.value)} r={5} />
            <text x={x(i)} y={y(p.value) - 9} textAnchor="middle">
              ▲
            </text>
          </g>
        ) : null,
      )}
      {pts.map((p, i) => (
        <rect
          key={`h${i}`}
          x={x(i) - step / 2}
          y={M.top}
          width={step}
          height={PH}
          className="hit"
          onMouseEnter={() =>
            setTip({ x: x(i), y: y(p.value), lines: [p.label, `${p.value}% failed`, out(p.value) ? '⚠ Outside control limits' : 'In control'] })
          }
        />
      ))}
      <text x={M.left + PW / 2} y={H - 4} textAnchor="middle" className="axis-title">
        Lots, oldest to newest
      </text>
      {box}
    </svg>
  );
}
