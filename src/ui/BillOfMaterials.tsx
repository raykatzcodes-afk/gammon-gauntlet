// Build spec's bill of materials: every part of a set, where it comes from, its price against list and why, its share
// of a set, a week's spend, and the defects made at its station this run. Loaded lazily (FactoryView).

import { useMemo, useState } from 'react';
import { billOfMaterials, SOURCE_LABEL, tallyRun } from '../factory/bom.ts';
import { costReasons, type Line as LineSettings, type LotResult, type Plant, type Week } from '../factory/sim.ts';

const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString()}`;
const money2 = (n: number) => `$${n.toFixed(2)}`;
/** Rows shown before "show all". */
const BOM_ROWS = 12;

/** A set's cost week by week, as a small line. */
function Spark({ values }: { values: readonly number[] }) {
  if (values.length < 2) return <span className="muted small">after week 2</span>;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => (hi === lo ? 10 : 18 - ((v - lo) / (hi - lo)) * 16);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 118 + 1).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" width="120" height="20" viewBox="0 0 120 20" role="img" aria-label={`From ${money2(values[0])} to ${money2(values.at(-1)!)} a set`}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/** Build spec's bill of materials: every part of a set, its source, its price against list and why, and its station's run. */
export function BillOfMaterials({ line, plant, week, history, open, onToggle }: {
  line: LineSettings;
  /** The plant and the week `line` was worked out for: the names of what moves each price come from them. */
  plant: Plant;
  week: Week;
  history: readonly LotResult[];
  open: boolean;
  onToggle: () => void;
}) {
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<'cost' | 'vsList' | 'defects'>('cost');
  // The run is tallied once a week (its history only grows), and only while the bill is open; the header needs neither
  // the tally nor the reasons. (This pane stays mounted and renders on every beat of the line.)
  const weeks = history.length;
  // `weeks` is the key that counts: the run adds to the same history array week by week.
  const tally = useMemo(() => (open ? tallyRun(history) : undefined), [open, history, weeks]); // eslint-disable-line react-hooks/exhaustive-deps
  const bom = billOfMaterials(line, open ? costReasons(plant, week) : undefined, tally);
  const off = bom.listPerSet > 0 ? ((bom.perSet - bom.listPerSet) / bom.listPerSet) * 100 : 0;
  const sorted = open ? [...bom.rows].sort((a, b) => (sort === 'cost' ? b.cost - a.cost : sort === 'vsList' ? b.vsList - a.vsList : b.defects - a.defects)) : [];
  const rows = all ? sorted : sorted.slice(0, BOM_ROWS);
  const signed = (v: number) => (Math.abs(v) < 0.5 ? 'list' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}%`);
  return (
    <section className={`bom ${open ? 'open' : ''}`}>
      <button className="bom-head" aria-expanded={open} onClick={onToggle}>
        <span>{open ? '▾' : '▸'} 📑 Bill of materials</span>
        <span className="muted small">
          {bom.rows.length} parts · {money2(bom.perSet)} a set ({signed(off)} against list){bom.ownSilicon ? ' · 💿 own silicon' : ''}
        </span>
      </button>
      {open && (
        <>
          <div className="bom-stats">
            <div>
              <span className="stat-label">A set now</span>
              <b>{money2(bom.perSet)}</b>
              <span className="muted small">list {money2(bom.listPerSet)}</span>
            </div>
            <div>
              <span className="stat-label">A week</span>
              <b>{money(Math.round(bom.perWeek))}</b>
              <span className="muted small">at {line.lotSize} sets</span>
            </div>
            <div>
              <span className="stat-label">This run so far</span>
              <b>{money(bom.spent)}</b>
              <span className="muted small">{bom.started} sets started</span>
            </div>
            <div>
              <span className="stat-label">A set, week by week</span>
              <Spark values={bom.trend} />
            </div>
          </div>
          {bom.common.length > 0 && (
            <p className="bom-common small">
              <b>On every part this week:</b> {bom.common.join(', ')}
            </p>
          )}
          {bom.commonParts.length > 0 && (
            <p className="bom-common small">
              <b>On every part but the board stock:</b> {bom.commonParts.join(', ')}
            </p>
          )}
          <div className="bom-sort small">
            Sort by{' '}
            {(
              [
                ['cost', 'cost'],
                ['vsList', 'price against list'],
                ['defects', 'defects made there'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} className={`chip ${sort === k ? 'on' : ''}`} aria-pressed={sort === k} onClick={() => setSort(k)}>
                {label}
              </button>
            ))}
          </div>
          <div className="bom-table">
            <table>
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Used at</th>
                  <th>Source</th>
                  <th className="num">A set</th>
                  <th className="num">vs list</th>
                  <th>Share of a set</th>
                  <th className="num">A week</th>
                  <th className="num" title="Sets that picked up a defect at the station that uses the part, this run">Defects there</th>
                  <th>What moves the price</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.station ?? 'stock'} className={`src-${r.source}`}>
                    <td>{r.part}</td>
                    <td className="muted">{r.usedAt}</td>
                    <td>
                      <span className={`bom-src ${r.source}`}>{SOURCE_LABEL[r.source]}</span>
                    </td>
                    <td className="num">{money2(r.cost)}</td>
                    <td className={`num ${r.vsList > 0.5 ? 'up' : r.vsList < -0.5 ? 'down' : ''}`}>{signed(r.vsList)}</td>
                    <td>
                      <span className="bom-share" title={`${r.share.toFixed(1)}% of a set's parts and materials`}>
                        <span style={{ width: `${Math.min(100, r.share)}%` }} />
                      </span>
                      <span className="small muted"> {r.share.toFixed(0)}%</span>
                    </td>
                    <td className="num">{money(Math.round(r.perWeek))}</td>
                    <td className="num">{r.station ? (history.length ? `${r.defects} · ${r.defectPct.toFixed(1)}%` : '—') : '—'}</td>
                    <td className="small">{r.why.length ? r.why.join(', ') : <span className="muted">{bom.common.length || (r.station && bom.commonParts.length) ? 'only the ones above' : 'list price'}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bom.rows.length > BOM_ROWS && (
            <button className="link" onClick={() => setAll((a) => !a)}>
              {all ? `show the top ${BOM_ROWS}` : `show all ${bom.rows.length} parts`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
