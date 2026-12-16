// The fab dashboard: the MES's view of every run, from browsers and tools.
// Charts are plain SVG. One series each, so no legends; values live in the
// hover tooltips and in the tables, never in colour alone.

import { useEffect, useState, type ReactNode } from 'react';
import { RELICS, type RelicId } from '../rogue/content.ts';

// Mirrors server/mes/store.ts (the API contract).
interface Dashboard {
  kpis: {
    lotsStarted: number;
    lotsActive: number;
    lotsCleared: number;
    lotsScrapped: number;
    lineYieldPct: number;
    firstPassYieldPct: number;
    avgFloorReached: number;
    matches: number;
  };
  stepYield: { floor: number; opponent: string; attempts: number; passes: number; yieldPct: number }[];
  lossPareto: { code: string; count: number; cumulativePct: number }[];
  spc: { points: { turns: number; result: 'PASS' | 'FAIL' }[]; mean: number; ucl: number; lcl: number };
  relics: { relic: string; lots: number; cleared: number; clearRatePct: number }[];
  equipment: { toolId: string; mdln: string; softrev: string; state: 'ONLINE' | 'OFFLINE'; lastSeen: number; lots: number; activeAlarms: string[] }[];
  recentLots: { runId: string; source: 'web' | 'tool'; toolId: string | null; status: string; floor: number; chips: number; startedAt: number }[];
}

const REFRESH_MS = 3000;

const LOSS_LABEL: Record<string, string> = {
  LOST: 'Single loss',
  GAMMONED: 'Gammoned',
  BACKGAMMONED: 'Backgammoned',
  DROPPED: 'Dropped a double',
};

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
        <h2>Fab dashboard</h2>
        <p className="muted">
          Each run is a <b>lot</b>, each floor a <b>process step</b>. A win passes the step; a loss sends the lot to
          rework; 0 HP scraps it. Tools report over SECS/GEM, browsers over HTTP. Refreshes every 3 s.
        </p>
      </header>
      {error && !data && (
        <p className="note">
          No MES server reachable ({error}). Start it with <code>npm run server</code>, then a tool or two with{' '}
          <code>npm run tool</code>.
        </p>
      )}
      {data && <Body d={data} />}
    </section>
  );
}

function Body({ d }: { d: Dashboard }) {
  const k = d.kpis;
  const bottleneck = d.stepYield.length ? d.stepYield.reduce((a, b) => (b.yieldPct < a.yieldPct ? b : a)) : null;
  return (
    <>
      <div className="tiles">
        <Tile label="Line yield" value={`${k.lineYieldPct}%`} sub={`${k.lotsCleared} cleared · ${k.lotsScrapped} scrapped`} />
        <Tile label="First-pass yield" value={`${k.firstPassYieldPct}%`} sub="steps passed on the first try" />
        <Tile label="Lots started" value={String(k.lotsStarted)} sub={`${k.lotsActive} in progress`} />
        <Tile label="Avg. floor reached" value={String(k.avgFloorReached)} sub={`${k.matches} matches played`} />
      </div>

      <div className="cards">
        <Card
          title="Yield by step"
          subtitle={bottleneck ? `Bottleneck: floor ${bottleneck.floor}, ${bottleneck.opponent} (${bottleneck.yieldPct}%)` : 'No steps yet'}
        >
          <YieldChart rows={d.stepYield} bottleneck={bottleneck?.floor ?? null} />
        </Card>
        <Card title="Loss Pareto" subtitle="Why lots fail a step, biggest cause first">
          <ParetoChart rows={d.lossPareto} />
        </Card>
        <Card title="Turns per match (I-chart)" subtitle={`Last ${d.spc.points.length} matches · mean ${d.spc.mean} · limits ±3σ`}>
          <ControlChart spc={d.spc} />
        </Card>
        <Card title="Relic clear rate" subtitle="Share of lots holding the relic that cleared all nine floors">
          <table className="data">
            <thead>
              <tr>
                <th>Relic</th>
                <th className="num">Lots</th>
                <th className="num">Cleared</th>
                <th>Clear rate</th>
              </tr>
            </thead>
            <tbody>
              {d.relics.map((r) => (
                <tr key={r.relic}>
                  <td>{RELICS[r.relic as RelicId]?.name ?? r.relic}</td>
                  <td className="num">{r.lots}</td>
                  <td className="num">{r.cleared}</td>
                  <td>
                    <span className="inline-bar">
                      <span style={{ width: `${r.clearRatePct}%` }} />
                    </span>{' '}
                    {r.clearRatePct}%
                  </td>
                </tr>
              ))}
              {d.relics.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    No relics picked yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Equipment" subtitle="Tools connected to the MES over HSMS (SEMI E37)">
        <table className="data">
          <thead>
            <tr>
              <th>Tool</th>
              <th>Model / rev</th>
              <th>Comm state</th>
              <th className="num">Lots</th>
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
                <td className="num">{t.lots}</td>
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
                  No tools yet. Run <code>npm run tool</code> to connect one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="Recent lots">
        <table className="data">
          <thead>
            <tr>
              <th>Lot</th>
              <th>Source</th>
              <th>Status</th>
              <th className="num">Floor</th>
              <th className="num">Chips</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {d.recentLots.map((l) => (
              <tr key={l.runId}>
                <td>
                  <code>{l.runId.slice(0, 8)}</code>
                </td>
                <td>{l.source === 'tool' ? l.toolId : 'Browser'}</td>
                <td>{l.status.charAt(0) + l.status.slice(1).toLowerCase()}</td>
                <td className="num">{l.floor}</td>
                <td className="num">{l.chips}</td>
                <td>{new Date(l.startedAt).toLocaleTimeString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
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

function YieldChart({ rows, bottleneck }: { rows: Dashboard['stepYield']; bottleneck: number | null }) {
  const { setTip, box } = useTip();
  if (rows.length === 0) return <p className="muted">No matches yet.</p>;
  const slot = PW / 9;
  const bw = Math.min(28, slot - 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Yield percentage by floor" onMouseLeave={() => setTip(null)}>
      <YAxis max={100} ticks={[0, 25, 50, 75, 100]} fmt={(v) => `${v}%`} />
      {rows.map((r) => {
        const cx = M.left + slot * (r.floor - 0.5);
        const h = (r.yieldPct / 100) * PH;
        const y = M.top + PH - h;
        return (
          <g key={r.floor}>
            <Bar x={cx - bw / 2} y={y} w={bw} h={h} />
            {r.floor === bottleneck && (
              <text x={cx} y={y - 6} textAnchor="middle" className="label">
                {r.yieldPct}%
              </text>
            )}
            <text x={cx} y={H - M.bottom + 16} textAnchor="middle" className="tick">
              {r.floor}
            </text>
            <rect
              x={cx - slot / 2}
              y={M.top}
              width={slot}
              height={PH}
              className="hit"
              onMouseEnter={() =>
                setTip({ x: cx, y: y, lines: [`Floor ${r.floor}: ${r.opponent}`, `Yield ${r.yieldPct}%`, `${r.passes} of ${r.attempts} attempts passed`] })
              }
            />
          </g>
        );
      })}
      <text x={M.left + PW / 2} y={H - 4} textAnchor="middle" className="axis-title">
        Floor (process step)
      </text>
      {box}
    </svg>
  );
}

function ParetoChart({ rows }: { rows: Dashboard['lossPareto'] }) {
  const { setTip, box } = useTip();
  if (rows.length === 0) return <p className="muted">No failures yet.</p>;
  const max = Math.max(...rows.map((r) => r.count));
  const top = Math.max(4, Math.ceil(max / 4) * 4);
  const slot = PW / rows.length;
  const bw = Math.min(56, slot - 16);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Failures by cause" onMouseLeave={() => setTip(null)}>
      <YAxis max={top} ticks={[0, top / 4, top / 2, (3 * top) / 4, top]} />
      {rows.map((r, i) => {
        const cx = M.left + slot * (i + 0.5);
        const h = (r.count / top) * PH;
        const y = M.top + PH - h;
        return (
          <g key={r.code}>
            <Bar x={cx - bw / 2} y={y} w={bw} h={h} />
            <text x={cx} y={H - M.bottom + 16} textAnchor="middle" className="tick">
              {LOSS_LABEL[r.code] ?? r.code}
            </text>
            {/* Running share as a quiet label under the category, instead of a second axis. */}
            <text x={cx} y={H - M.bottom + 29} textAnchor="middle" className="tick muted-tick">
              cum. {r.cumulativePct}%
            </text>
            <rect
              x={cx - slot / 2}
              y={M.top}
              width={slot}
              height={PH}
              className="hit"
              onMouseEnter={() => setTip({ x: cx, y, lines: [LOSS_LABEL[r.code] ?? r.code, `${r.count} failures`, `${r.cumulativePct}% cumulative`] })}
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
  if (pts.length < 2) return <p className="muted">Needs a few more matches.</p>;
  const max = Math.max(spc.ucl, ...pts.map((p) => p.turns)) * 1.1;
  const top = Math.ceil(max / 20) * 20;
  const x = (i: number) => M.left + (i / (pts.length - 1)) * PW;
  const y = (v: number) => M.top + PH - (v / top) * PH;
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.turns).toFixed(1)}`).join(' ');
  const out = (v: number) => v > spc.ucl || v < spc.lcl;
  const step = PW / (pts.length - 1);
  const ticks = [0, top / 4, top / 2, (3 * top) / 4, top];
  const ref = (v: number, name: string) => (
    <g className="ref">
      <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
      <text x={W - M.right} y={y(v) - 4} textAnchor="end">
        {name} {v}
      </text>
    </g>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Turns per match with control limits" onMouseLeave={() => setTip(null)}>
      <YAxis max={top} ticks={ticks} />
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
        out(p.turns) ? (
          <g key={i} className="ooc">
            <circle cx={x(i)} cy={y(p.turns)} r={5} />
            <text x={x(i)} y={y(p.turns) - 9} textAnchor="middle">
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
            setTip({
              x: x(i),
              y: y(p.turns),
              lines: [`Match ${i + 1} of ${pts.length}`, `${p.turns} turns · ${p.result === 'PASS' ? 'won' : 'lost'}`, out(p.turns) ? '⚠ Outside control limits' : 'In control'],
            })
          }
        />
      ))}
      <text x={M.left + PW / 2} y={H - 4} textAnchor="middle" className="axis-title">
        Matches, oldest to newest
      </text>
      {box}
    </svg>
  );
}
