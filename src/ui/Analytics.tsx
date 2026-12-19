// Draws the analytics pages of the MES dashboard from their descriptions
// (analyticsData.ts). Four chart forms, all plain SVG or HTML:
//
//   bars    ranked categories: one hue, the value at the end of every bar
//   trend   an ordered axis (weeks, grades): a line, columns or stacked columns,
//           with a legend for two or more series and a tooltip for every position
//   share   one bar split into its parts, with a legend that carries the figures
//   heat    a grid of counts: one hue, the darker the more, the count in the cell
//
// Every chart can be read as a table (the "Table" switch under it), so no figure
// is in colour alone.

import { useState, type ReactNode } from 'react';
import { fmt, type BarRow, type Chart, type Section } from './analyticsData.ts';

type TrendChart = Extract<Chart, { type: 'trend' }>;

const W = 460;
const H = 230;
const M = { top: 14, right: 14, bottom: 40, left: 46 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

/** A round number at or above x for the top of an axis. */
function niceTop(x: number): number {
  if (x <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(x));
  const m = x / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
const compact = (f: (v: number) => string, v: number) => {
  const a = Math.abs(v);
  if (a < 10_000) return f(v);
  const unit = a >= 1e6 ? [1e6, 'M'] as const : [1e3, 'k'] as const;
  const s = f(v);
  return `${v < 0 ? '−' : ''}${s.includes('$') ? '$' : ''}${+(a / unit[0]).toFixed(1)}${unit[1]}${s.endsWith('%') ? '%' : ''}`;
};

/** The series colours, in the palette's fixed order; the four outcomes of a set wear the status colours. */
const seriesClass = (i: number, outcomes?: boolean) => (outcomes ? `o${i + 1}` : `s${i + 1}`);

function Legend({ names, outcomes }: { names: string[]; outcomes?: boolean }) {
  return (
    <ul className="an-legend">
      {names.map((name, i) => (
        <li key={name}>
          <i className={`an-key ${seriesClass(i, outcomes)}`} />
          {name}
        </li>
      ))}
    </ul>
  );
}

function Empty() {
  return <p className="muted an-empty">Nothing on record for this yet.</p>;
}

/** Ranked bars: the label, a bar from zero, the value at its end. */
function Bars({ rows, f, whole }: { rows: BarRow[]; f: (v: number) => string; whole?: boolean }) {
  if (rows.length === 0) return <Empty />;
  const max = whole ? 100 : Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return (
    <ul className="an-bars">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${f(r.value)}${r.note ? ` (${r.note})` : ''}`}>
          <span className="an-bar-label">{r.label}</span>
          <span className={`an-bar-track ${whole ? 'whole' : ''}`}>
            <i className={r.value < 0 ? 'neg' : ''} style={{ width: `${Math.max(0.5, (100 * Math.abs(r.value)) / max)}%` }} />
          </span>
          <span className="an-bar-value">{f(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A column with a rounded data end and a square foot; `up` false hangs it below the baseline. */
function column(x: number, y0: number, y1: number, w: number, round: boolean): string {
  const top = Math.min(y0, y1);
  const h = Math.abs(y1 - y0);
  if (h <= 0) return '';
  if (!round) return `M${x},${top} h${w} v${h} h${-w} Z`;
  const r = Math.min(4, h, w / 2);
  return y1 <= y0
    ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`
    : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

function Trend({ c }: { c: TrendChart }) {
  const [at, setAt] = useState<number | null>(null);
  const f = fmt[c.fmt];
  const count = c.x.length;
  if (count === 0 || c.series.every((s) => s.values.every((v) => v === 0))) return <Empty />;
  const stacked = c.kind === 'stack';
  const totals = c.x.map((_, i) => c.series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const all = stacked ? totals : c.series.flatMap((s) => s.values);
  // Shares of a whole stop at 100%.
  const hi = c.outcomes && c.fmt === 'pct' ? 100 : niceTop(Math.max(...all, c.ref?.value ?? 0, 1e-9));
  const lowest = Math.min(0, ...all);
  const lo = lowest < 0 ? -niceTop(-lowest) : 0;
  const y = (v: number) => M.top + PH - ((v - lo) / (hi - lo)) * PH;
  const step = PW / count;
  const line = c.kind === 'line';
  const x = (i: number) => (line ? M.left + (count === 1 ? PW / 2 : (i / (count - 1)) * PW) : M.left + i * step + step / 2);
  const ticks = [0, 1, 2, 3, 4].map((i) => lo + ((hi - lo) * i) / 4);
  // A label for every position while they fit, else the first, the middle and the last.
  const every = Math.max(1, Math.ceil(count / 12));
  const labelled = c.x.map((_, i) => i % every === 0 || i === count - 1).map((on, i) => on && !(i === count - 1 && (count - 1) % every !== 0 && (count - 1) % every < every / 2 && count > 12));
  const bw = Math.max(2, Math.min(24, step - 2));
  const tipLeft = at === null ? 0 : (x(at) / W) * 100;
  return (
    <div className="an-plot" onMouseLeave={() => setAt(null)}>
      {c.series.length > 1 && <Legend names={c.series.map((s) => s.name)} outcomes={c.outcomes} />}
      <svg viewBox={`0 0 ${W} ${H}`} className="chart an-chart" role="img" aria-label={`${c.title}. ${c.sub}`}>
        <g className="axis">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className={Math.abs(t) < 1e-9 ? 'baseline' : 'grid'} />
              <text x={M.left - 6} y={y(t) + 4} textAnchor="end">
                {compact(f, t)}
              </text>
            </g>
          ))}
          {c.x.map((label, i) => labelled[i] && (
            <text key={i} x={x(i)} y={H - 22} textAnchor="middle">
              {label}
            </text>
          ))}
          <text x={M.left + PW / 2} y={H - 4} textAnchor="middle" className="axis-title">
            {c.xTitle}
          </text>
        </g>
        {line
          ? c.series.map((s, si) => (
              <g key={s.name} className={seriesClass(si, c.outcomes)}>
                <path d={s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} className="an-line" />
                {count <= 2 && s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={4} className="an-dot" />)}
              </g>
            ))
          : c.x.map((_, i) => {
              let base = 0;
              return (
                <g key={i}>
                  {c.series.map((s, si) => {
                    const v = s.values[i] ?? 0;
                    if (v === 0) return null;
                    const from = stacked ? base : 0;
                    const to = from + v;
                    base = to;
                    // A stack's segments are parted by a gap of the surface; only the top one is rounded.
                    const gap = stacked && si > 0 ? 2 : 0;
                    const last = !stacked || c.series.slice(si + 1).every((n) => (n.values[i] ?? 0) === 0);
                    const each = stacked ? bw : Math.max(2, bw / c.series.length);
                    const left = stacked ? x(i) - bw / 2 : x(i) - bw / 2 + si * each;
                    return <path key={s.name} d={column(left, y(from) - gap, y(to), stacked ? bw : each - (c.series.length > 1 ? 2 : 0), last)} className={`an-fill ${seriesClass(si, c.outcomes)}`} />;
                  })}
                </g>
              );
            })}
        {c.ref && (
          <g className="ref">
            <line x1={M.left} x2={W - M.right} y1={y(c.ref.value)} y2={y(c.ref.value)} />
            <text x={M.left + 4} y={y(c.ref.value) - 5} textAnchor="start">
              {c.ref.label} {f(c.ref.value)}
            </text>
          </g>
        )}
        {at !== null && (
          <g className="crosshair" pointerEvents="none">
            <line x1={x(at)} x2={x(at)} y1={M.top} y2={M.top + PH} />
            {line && c.series.map((s, si) => <circle key={s.name} cx={x(at)} cy={y(s.values[at] ?? 0)} r={4} className={`an-dot ${seriesClass(si, c.outcomes)}`} />)}
          </g>
        )}
        {c.x.map((_, i) => (
          <rect key={i} x={line ? x(i) - PW / Math.max(1, count - 1) / 2 : x(i) - step / 2} y={M.top} width={line ? PW / Math.max(1, count - 1) : step} height={PH} className="hit" onMouseEnter={() => setAt(i)} />
        ))}
      </svg>
      {at !== null && (
        <div className="an-tip" style={tipLeft > 60 ? { right: `${100 - tipLeft + 2}%` } : { left: `${tipLeft + 2}%` }}>
          <b>
            {c.xTitle}: {c.x[at]}
          </b>
          {c.series.map((s, si) => (
            <span key={s.name}>
              <i className={`an-key ${seriesClass(si, c.outcomes)}`} />
              {s.name} <em>{f(s.values[at] ?? 0)}</em>
            </span>
          ))}
          {stacked && c.series.length > 1 && !c.outcomes && (
            <span>
              Total <em>{f(totals[at])}</em>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Share({ c }: { c: Extract<Chart, { type: 'share' }> }) {
  const f = fmt[c.fmt];
  const total = c.parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (total <= 0) return <Empty />;
  return (
    <div className="an-share">
      <div className="an-share-bar" role="img" aria-label={c.parts.map((p) => `${p.name} ${Math.round((100 * p.value) / total)}%`).join(', ')}>
        {c.parts.map((p, i) => p.value > 0 && <i key={p.name} className={seriesClass(i, c.outcomes)} style={{ flexGrow: p.value }} title={`${p.name}: ${f(p.value)}`} />)}
      </div>
      <ul className="an-share-list">
        {c.parts.map((p, i) => (
          <li key={p.name}>
            <i className={`an-key ${seriesClass(i, c.outcomes)}`} />
            <span>{p.name}</span>
            <b>{Math.round((1000 * Math.max(0, p.value)) / total) / 10}%</b>
            <em>{f(p.value)}</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Heat({ c }: { c: Extract<Chart, { type: 'heat' }> }) {
  const max = Math.max(...c.cells.flat(), 0);
  if (max === 0) return <Empty />;
  return (
    <div className="an-heat-wrap">
      <table className="an-heat">
        <thead>
          <tr>
            <th scope="col">
              {c.rowTitle} ↓ · {c.colTitle} →
            </th>
            {c.cols.map((col) => (
              <th key={col} scope="col">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {c.rows.map((row, r) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {c.cells[r].map((v, i) => {
                // Five steps of one hue: the darker, the more.
                const step = v === 0 ? 0 : Math.min(5, 1 + Math.floor((4 * v) / max));
                return (
                  <td key={i} className={`h${step}`} title={`${c.rowTitle} ${row}, ${c.colTitle.toLowerCase()} ${c.cols[i]}: ${v}`}>
                    {v > 0 ? v : ''}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Table({ head, body }: { head: string[]; body: string[][] }) {
  if (body.length === 0) return <Empty />;
  return (
    <div className="an-table-wrap">
      <table className="an-table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The figures of a chart as a table: what the "Table" switch shows. */
function asTable(c: Chart): { head: string[]; body: string[][] } | null {
  const f = 'fmt' in c ? fmt[c.fmt] : String;
  switch (c.type) {
    case 'bars':
      return { head: ['', 'Value', 'Note'], body: c.rows.map((r) => [r.label, f(r.value), r.note ?? '']) };
    case 'trend':
      return { head: [c.xTitle, ...c.series.map((s) => s.name)], body: c.x.map((label, i) => [label, ...c.series.map((s) => f(s.values[i] ?? 0))]) };
    case 'share':
      return { head: ['', 'Amount'], body: c.parts.map((p) => [p.name, f(p.value)]) };
    default:
      return null;
  }
}

function ChartCard({ c }: { c: Chart }) {
  const [table, setTable] = useState(false);
  const rows = asTable(c);
  let body: ReactNode;
  if (table && rows) body = <Table head={rows.head} body={rows.body} />;
  else if (c.type === 'bars') body = <Bars rows={c.rows} f={fmt[c.fmt]} whole={c.whole} />;
  else if (c.type === 'trend') body = <Trend c={c} />;
  else if (c.type === 'share') body = <Share c={c} />;
  else if (c.type === 'heat') body = <Heat c={c} />;
  else body = <Table head={c.head} body={c.body} />;
  return (
    <div className={`card an-card ${c.type === 'table' || c.type === 'heat' ? 'wide' : ''}`}>
      <header>
        <div>
          <h3>{c.title}</h3>
          <p className="card-sub">{c.sub}</p>
        </div>
        {rows && rows.body.length > 0 && (
          <button type="button" className="an-switch" aria-pressed={table} onClick={() => setTable((t) => !t)}>
            {table ? 'Chart' : 'Table'}
          </button>
        )}
      </header>
      {body}
    </div>
  );
}

export function AnalyticsSection({ s }: { s: Section }) {
  return (
    <div className="an-section">
      <p className="card-sub dash-section-sub">{s.sub}</p>
      <div className="tiles">
        {s.stats.map((t) => (
          <div className="stat" key={t.label}>
            <span className="tile-label">{t.label}</span>
            <span className="tile-value">{t.value}</span>
            <span className="tile-sub">{t.sub}</span>
          </div>
        ))}
      </div>
      <div className="cards">
        {s.charts.map((c) => (
          <ChartCard key={c.title} c={c} />
        ))}
      </div>
    </div>
  );
}
