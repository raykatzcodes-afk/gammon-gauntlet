// The line builder: the whole line as a strip of slots, a parts bin to drag
// stations from, and an inspector that says everything about the machine you
// point at. All three have a fixed size and a fixed place: nothing here appears,
// disappears or moves when a week ends or something is bought.
//
//   drag a card from the bin onto the line   buys the station (or puts a stored one back)
//   drag a bought station off the line       takes it off, into storage (free to put back)
//   click anything                           the inspector shows it; its buttons do the same as dragging
//   on a touch screen                        no dragging: tap a station, and the inspector (scrolled to) has the buttons

import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from 'react';
import { AREA_LABEL, DEFECT_LABEL, MATERIALS, MAX_MK, OPTIONS, PRODUCT, type Area, type MaterialId, type ProductId, type Station, type StationId } from '../factory/content.ts';
import { floorSlots, stationFacts, type FloorSlot } from '../factory/floor.ts';
import { isTouch, useNarrow } from './narrow.ts';
import type { StationHealth } from '../factory/sim.ts';

const ROMAN = ['', 'I', 'II', 'III'];
const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;

export interface FloorPlanProps {
  product: ProductId;
  material: MaterialId;
  installed: readonly StationId[];
  stored: readonly StationId[];
  /** Mk tier of each machine (1 when absent). */
  mk: Partial<Record<StationId, number>>;
  bank: number;
  colours: Record<Area, string>;
  /** What buying this would cost now (sales included); null when it cannot be bought. */
  price: (kind: 'station' | 'mk', id: StationId) => number | null;
  onBuy: (kind: 'station' | 'mk', id: StationId) => void;
  onMove: (id: StationId, to: 'line' | 'storage') => void;
  /** While a run is going: how each station is doing, and where the sets are right now. */
  health?: ReadonlyMap<StationId, StationHealth>;
  busy?: ReadonlySet<StationId>;
  /** A run is going: what changes here is on the line from next week. */
  running?: boolean;
  /** Repair and service buttons for a station, while a run is going. */
  maintain?: (id: StationId) => ReactNode;
  /** Show this station in the inspector (a new `n` each time it is asked for). */
  focus?: { id: StationId; n: number; machine?: boolean } | null;
}

type Filter = 'all' | 'test' | 'aid' | 'afford';
const KIND_MARK: Record<Station['kind'], string> = { process: '', test: 'TEST', aid: 'AID' };

export function FloorPlan(p: FloorPlanProps) {
  const slots = useMemo(() => floorSlots(p.product, p.installed, p.stored, p.material), [p.product, p.installed, p.stored, p.material]);
  const onLine = useMemo(() => slots.filter((s) => s.step !== null).map((s) => s.station.id), [slots]);
  const bin = slots.filter((s) => s.state === 'socket' || s.state === 'stored');
  const narrow = useNarrow();
  // No dragging with a finger: HTML drag and drop does not work on touch screens.
  const [touch] = useState(isTouch);
  const [picked, setPicked] = useState<StationId | null>(null);
  const [drag, setDrag] = useState<{ id: StationId; from: 'bin' | 'line' } | null>(null);
  const [over, setOver] = useState<'line' | 'bin' | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [placed, setPlaced] = useState<StationId | null>(null);
  const belt = useRef<HTMLDivElement>(null);

  // The inspector always shows something: what was clicked, else the first empty socket, else the first station.
  const selected = (picked && slots.find((s) => s.station.id === picked)) || bin[0] || slots[0];
  const cost = (s: FloorSlot) => (s.state === 'socket' ? p.price('station', s.station.id) : null);
  const canPlace = (s: FloorSlot) => s.state === 'stored' || (s.state === 'socket' && (cost(s) ?? Infinity) <= p.bank);

  const showInBelt = (id: StationId) => belt.current?.querySelector(`[data-slot="${id}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  const inspector = useRef<HTMLElement>(null);
  /** On a phone the inspector is under the line: a tap brings it into view, with its Install / Take off button. */
  const showInspector = () => {
    if (narrow) requestAnimationFrame(() => inspector.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const select = (id: StationId) => {
    setPicked(id);
    showInBelt(id);
    showInspector();
  };

  function place(id: StationId) {
    const s = slots.find((x) => x.station.id === id);
    if (!s || !canPlace(s)) return;
    if (s.state === 'stored') p.onMove(id, 'line');
    else p.onBuy('station', id);
    setPicked(id);
    setPlaced(id);
  }
  function takeOff(id: StationId) {
    const s = slots.find((x) => x.station.id === id);
    if (s?.state !== 'installed') return;
    p.onMove(id, 'storage');
    setPicked(id);
  }

  // A station picked elsewhere (on the 3D line) is shown here.
  const focusId = p.focus?.id;
  const focusN = p.focus?.n;
  const [seenFocus, setSeenFocus] = useState<number | undefined>(undefined);
  if (focusId && focusN !== seenFocus) {
    setSeenFocus(focusN);
    setPicked(focusId);
  }
  useEffect(() => {
    if (focusId) showInBelt(focusId);
  }, [focusId, focusN]);

  // The tile that was just placed flashes once, where it now stands.
  useEffect(() => {
    if (!placed) return;
    showInBelt(placed);
    const t = setTimeout(() => setPlaced(null), 900);
    return () => clearTimeout(t);
  }, [placed]);

  const startDrag = (id: StationId, from: 'bin' | 'line') => (e: DragEvent) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDrag({ id, from });
    setPicked(id);
    if (from === 'bin') showInBelt(id);
  };
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const allow = (zone: 'line' | 'bin') => (e: DragEvent) => {
    if (!drag || (zone === 'line') !== (drag.from === 'bin')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (over !== zone) setOver(zone);
  };
  const drop = (zone: 'line' | 'bin') => (e: DragEvent) => {
    e.preventDefault();
    const id = drag?.id ?? e.dataTransfer.getData('text/plain');
    if (id) {
      if (zone === 'line') place(id);
      else takeOff(id);
    }
    endDrag();
  };

  const shown = bin.filter((s) => filter === 'all' || (filter === 'afford' ? canPlace(s) : s.station.kind === filter));
  const sockets = bin.filter((s) => s.state === 'socket').length;
  const tier = PRODUCT[p.product];

  return (
    <div className={`floor ${drag ? `dragging from-${drag.from}` : ''}`}>
      <section className="floor-belt">
        <header className="floor-head">
          <h3>
            🏭 The line <span className="muted">· {tier.icon} {tier.name}</span>
          </h3>
          <span className="floor-count">
            <b>{onLine.length}</b> steps · <b>{sockets}</b> empty {sockets === 1 ? 'socket' : 'sockets'}
            {p.stored.length > 0 && (
              <>
                {' '}
                · <b>{bin.length - sockets}</b> in storage
              </>
            )}
          </span>
          <span className="floor-hint">{p.running ? 'It stands on the line at once; sets go through it from next week.' : touch ? 'Tap a station to see it; its Install button puts it on the line.' : 'Drag a station from the bin onto the line. Click one to inspect it.'}</span>
        </header>
        <div className={`belt ${over === 'line' ? 'over' : ''}`} ref={belt} onDragOver={allow('line')} onDragLeave={() => setOver(null)} onDrop={drop('line')} role="list" aria-label="Stations of the line, in order">
          {slots.map((s, i) => {
            const st = s.station;
            const h = p.health?.get(st.id);
            const mk = p.mk[st.id] ?? 1;
            const firstOfArea = i === 0 || slots[i - 1].station.area !== st.area;
            const on = s.step !== null;
            const cls = [
              'tile', s.state, st.kind,
              selected?.station.id === st.id ? 'sel' : '',
              drag?.id === st.id && drag.from === 'bin' ? 'target' : '',
              placed === st.id ? 'placed' : '',
              h && h.level !== 'ok' ? h.level : '',
              p.busy?.has(st.id) ? 'busy' : '',
            ].join(' ');
            return (
              <div key={st.id} className={`slot ${firstOfArea ? 'area-start' : ''}`} style={{ '--area': p.colours[st.area] } as CSSProperties} role="listitem">
                <span className="area-tag">{firstOfArea ? AREA_LABEL[st.area] : '\u00a0'}</span>
                <button
                  type="button"
                  className={cls}
                  data-slot={st.id}
                  draggable={!touch && s.state === 'installed'}
                  onDragStart={s.state === 'installed' ? startDrag(st.id, 'line') : undefined}
                  onDragEnd={endDrag}
                  onClick={() => {
                    setPicked(st.id);
                    showInspector();
                  }}
                  onDoubleClick={() => (on ? undefined : place(st.id))}
                  aria-pressed={selected?.station.id === st.id}
                  title={on ? `${st.name}: ${st.does}` : s.state === 'stored' ? `${st.name} is in storage: drop it here to put it back` : `Empty socket for ${st.name}`}
                >
                  <span className="tile-top">
                    <span className="step">{on ? s.step : '+'}</span>
                    {KIND_MARK[st.kind] && <span className="kind">{KIND_MARK[st.kind]}</span>}
                    {on && p.health && <span className={`dot ${h?.level ?? 'ok'}`} aria-label={h?.issue ?? 'running normally'} />}
                  </span>
                  <span className="tile-icon" aria-hidden>
                    {st.icon}
                  </span>
                  <span className="tile-name">{st.name}</span>
                  <span className="tile-foot">
                    {s.state === 'socket' ? (
                      <span className={(cost(s) ?? Infinity) <= p.bank ? 'price' : 'price short'}>{money(cost(s) ?? st.price ?? 0)}</span>
                    ) : s.state === 'stored' ? (
                      <span className="price">stored</span>
                    ) : (
                      <>
                        {st.kind !== 'aid' && st.kind !== 'test' && <span className="mk">Mk {ROMAN[mk]}</span>}
                        {h && h.thisRun > 0 && <span className="hits" title={`${h.thisRun} ${st.kind === 'test' ? 'good sets failed' : 'defects'} this run`}>{h.thisRun}</span>}
                      </>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className={`floor-bin ${over === 'bin' ? 'over' : ''}`} onDragOver={allow('bin')} onDragLeave={() => setOver(null)} onDrop={drop('bin')}>
        <header className="floor-head">
          <h3>🧰 Parts bin</h3>
          <div className="bin-filter" role="group" aria-label="Show">
            {(
              [
                ['all', `All ${bin.length}`],
                ['test', `Tests ${bin.filter((s) => s.station.kind === 'test').length}`],
                ['aid', `Aids ${bin.filter((s) => s.station.kind === 'aid').length}`],
                ['afford', `Can place ${bin.filter(canPlace).length}`],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <button key={id} type="button" className={filter === id ? 'on' : ''} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                {label}
              </button>
            ))}
          </div>
          <span className="floor-hint">{drag?.from === 'line' ? 'Drop here to take it off the line (it stays yours).' : `Bank ${money(p.bank)}`}</span>
        </header>
        <div className="bin-grid">
          {shown.length === 0 ? (
            <p className="bin-empty muted">{bin.length === 0 ? `Every station this product can have is on the line. Tool up for the next product to unlock more.` : 'Nothing here under this filter.'}</p>
          ) : (
            shown.map((s) => {
              const st = s.station;
              const c = cost(s);
              const ok = canPlace(s);
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`bin-card ${st.kind} ${ok ? '' : 'short'} ${selected?.station.id === st.id ? 'sel' : ''}`}
                  style={{ '--area': p.colours[st.area] } as CSSProperties}
                  draggable={!touch && ok}
                  onDragStart={ok ? startDrag(st.id, 'bin') : undefined}
                  onDragEnd={endDrag}
                  onClick={() => select(st.id)}
                  onDoubleClick={() => place(st.id)}
                  title={ok ? `Drag onto the line, or double-click, to ${s.state === 'stored' ? 'put it back' : 'install it'}` : `You need ${money((c ?? 0) - p.bank)} more`}
                >
                  <span className="bc-icon" aria-hidden>
                    {st.icon}
                  </span>
                  <span className="bc-text">
                    <b>{st.name}</b>
                    <span className="bc-sub">
                      {KIND_MARK[st.kind]} · {AREA_LABEL[st.area]}
                    </span>
                  </span>
                  <span className={`bc-price ${ok ? '' : 'short'}`}>{s.state === 'stored' ? 'stored' : money(c ?? st.price ?? 0)}</span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {selected && (
        <Inspector
          boxRef={inspector}
          machineAsked={p.focus?.machine ? p.focus.n : undefined}
          slot={selected}
          line={onLine}
          p={p}
          canPlace={canPlace(selected)}
          cost={cost(selected)}
          onPlace={() => place(selected.station.id)}
          onTakeOff={() => takeOff(selected.station.id)}
          onSelect={select}
        />
      )}
    </div>
  );
}

function Inspector({ boxRef, machineAsked, slot, line, p, canPlace, cost, onPlace, onTakeOff, onSelect }: {
  boxRef: RefObject<HTMLElement | null>;
  /** Set (to a new number each time) when something sent the player here for this station's machine. */
  machineAsked?: number;
  slot: FloorSlot; line: readonly StationId[]; p: FloorPlanProps; canPlace: boolean; cost: number | null;
  onPlace: () => void; onTakeOff: () => void; onSelect: (id: StationId) => void;
}) {
  const st = slot.station;
  const f = useMemo(() => stationFacts(st.id, line), [st.id, line]);
  const h = p.health?.get(st.id);
  const mk = p.mk[st.id] ?? 1;
  const mkPrice = f.machine && mk < MAX_MK ? p.price('mk', st.id) : null;
  // What the next Mk of this machine lets the plant use.
  const unlocks = [
    ...MATERIALS.filter((m) => m.needs.some((n) => n.workshop === st.id && n.mk === mk + 1)).map((m) => `${m.icon} ${m.name}`),
    ...OPTIONS.filter((o) => o.needs.some((n) => n.workshop === st.id && n.mk === mk + 1)).map((o) => `${o.icon} ${o.name}`),
  ];
  // Sent here for the machine (a locked choice's 🔧): bring its upgrade into view and light it up for a moment.
  const machineBox = useRef<HTMLElement>(null);
  useEffect(() => {
    if (machineAsked !== undefined) requestAnimationFrame(() => machineBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }, [machineAsked]);
  const on = slot.step !== null;
  return (
    <aside ref={boxRef} className="floor-inspect" style={{ '--area': p.colours[st.area] } as CSSProperties} aria-live="polite">
      <header className="ins-head">
        <span className="ins-icon" aria-hidden>
          {st.icon}
        </span>
        <div>
          <h3>{st.name}</h3>
          <span className="ins-tags">
            <span className={`tagk ${st.kind}`}>{f.kind}</span>
            <span className="taga">{AREA_LABEL[st.area]}</span>
            <span className="muted">{on ? `step ${slot.step} of ${line.length}` : slot.state === 'stored' ? 'in storage' : 'not built'}</span>
          </span>
        </div>
      </header>

      <div className="ins-body">
        <p className="ins-does">{st.does}</p>
        <p className="muted small">{f.role}</p>

        <div className="ins-actions">
          {slot.state === 'socket' && (
            <button type="button" className="primary" disabled={!canPlace} onClick={onPlace}>
              Install · {money(cost ?? st.price ?? 0)}
            </button>
          )}
          {slot.state === 'stored' && (
            <button type="button" className="primary" onClick={onPlace}>
              Put back on the line · free
            </button>
          )}
          {slot.state === 'installed' && (
            <button type="button" onClick={onTakeOff} title="It stays yours: put it back any time for nothing">
              Take off the line
            </button>
          )}
          {slot.state === 'standard' && <span className="muted small">Comes with the product: it cannot leave the line.</span>}
          {slot.state === 'socket' && !canPlace && <span className="short small">You need {money((cost ?? 0) - p.bank)} more.</span>}
        </div>

        {on && h && (
          <section className={`ins-live ${h.level}`}>
            <h4>Right now</h4>
            <p className="ins-issue">{h.issue ? `${h.level === 'bad' ? '🛑' : '⚠️'} ${h.issue}` : '✓ Running normally'}</p>
            {st.kind !== 'aid' && (
              <dl className="ins-stats">
                <dt>{st.kind === 'test' ? 'Good sets it fails' : 'Sets that pick up a defect'}</dt>
                <dd>
                  {pct1(h.rate)} <span className="muted">({h.timesNew.toFixed(1)}× week 1)</span>
                </dd>
                <dt>Wear</dt>
                <dd>{h.wearWeeks} weeks</dd>
                <dt>Last week / this run</dt>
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
            {p.maintain?.(st.id)}
          </section>
        )}

        {f.base !== null && (
          <dl className="ins-stats">
            <dt>{st.kind === 'test' ? 'Fails a good set' : 'Defect chance, new'}</dt>
            <dd>{pct1(f.base)} of sets</dd>
            {f.parts && (
              <>
                <dt>Parts used</dt>
                <dd>
                  ${f.parts.cost.toFixed(2)} a set <span className="muted">({f.parts.what})</span>
                </dd>
              </>
            )}
            {f.materials && (
              <>
                <dt>Only for</dt>
                <dd>{f.materials.join(', ')}</dd>
              </>
            )}
          </dl>
        )}
        {f.seals && <p className="ins-note warn">🔒 Electronics are sealed in from here. A fault in them found after this step can rarely be reworked: test before it.</p>}

        {f.machine && (
          <section key={machineAsked ?? 'machine'} ref={machineBox} className={`ins-machine ${machineAsked !== undefined ? 'lit' : ''}`}>
            <h4>The machine</h4>
            <ol className="ins-mk">
              {f.machine.map((t, i) => (
                <li key={t.name} className={i + 1 === mk ? 'now' : i + 1 < mk ? 'done' : ''}>
                  <span className="mk-n">Mk {ROMAN[i + 1]}</span>
                  <span className="mk-t">
                    <b>{t.name}</b>
                    <span className="muted small">{t.text}</span>
                  </span>
                  <span className="mk-c">{i + 1 <= mk ? (i + 1 === mk ? 'yours' : '✓') : money(t.cost)}</span>
                </li>
              ))}
            </ol>
            {mk < MAX_MK && unlocks.length > 0 && <p className="small">Mk {ROMAN[mk + 1]} unlocks: <b>{unlocks.join(', ')}</b></p>}
            {mk < MAX_MK ? (
              <button type="button" className="primary" disabled={mkPrice === null || mkPrice > p.bank} onClick={() => p.onBuy('mk', st.id)}>
                Upgrade to Mk {ROMAN[mk + 1]} · {mkPrice === null ? '—' : money(mkPrice)}
                {mkPrice !== null && mkPrice > p.bank && ` (${money(mkPrice - p.bank)} short)`}
              </button>
            ) : (
              <span className="muted small">Top tier.</span>
            )}
          </section>
        )}

        {f.makes.length > 0 && (
          <section>
            <h4>What can go wrong here</h4>
            <ul className="ins-list">
              {f.makes.map((d) => (
                <li key={d.code}>
                  {d.label}
                  {d.cls && <span className="chipc">{d.cls}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {st.kind === 'process' && (
          <section>
            <h4>Who catches its faults</h4>
            {f.uncovered.length > 0 && on && (
              <p className="ins-note bad">
                Nothing on the line looks for <b>{f.uncovered.join(', ')}</b> faults after this step: they reach customers.
              </p>
            )}
            {f.caughtBy.length === 0 ? (
              <p className="muted small">No test station looks for these. Only the final check stands between them and the customer.</p>
            ) : (
              <ul className="ins-catch">
                {f.caughtBy.slice(0, 8).map((c) => (
                  <li key={`${c.station.id}-${c.cls}`}>
                    <button type="button" className="linkish" onClick={() => onSelect(c.station.id)} disabled={PRODUCT[p.product].tier < c.station.tier}>
                      {c.station.icon} {c.station.name}
                    </button>
                    <span className="muted">{c.pct}%</span>
                    <span className={c.onLine ? 'yes' : 'no'}>{c.onLine ? '✓ on the line' : PRODUCT[p.product].tier < c.station.tier ? 'later product' : 'not built'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {f.catches.length > 0 && (
          <section>
            <h4>What it catches</h4>
            <ul className="ins-bars">
              {f.catches.map((c) => (
                <li key={c.cls}>
                  <span>{c.label}</span>
                  <span className="bar">
                    <i style={{ width: `${c.pct}%` }} />
                  </span>
                  <b>{c.pct}%</b>
                </li>
              ))}
            </ul>
            {f.readings.length > 0 && (
              <>
                <h4>What it measures</h4>
                <dl className="ins-stats">
                  {f.readings.map((r) => (
                    <FragmentRow key={r.name} name={r.name} value={r.limits} />
                  ))}
                </dl>
              </>
            )}
          </section>
        )}

        {f.helps && (
          <section>
            <h4>What it helps</h4>
            <p>
              Cuts the defects of <b>{f.helps.stations.join(', ')}</b> by <b>{f.helps.pct}%</b>.
            </p>
          </section>
        )}

        {f.betterWith.length > 0 && (
          <section>
            <h4>Gets better with</h4>
            <ul className="ins-better">
              {f.betterWith.slice(0, 7).map((b) => (
                <li key={`${b.kind}-${b.name}`}>
                  <span aria-hidden>{b.icon}</span>
                  <span>
                    <b>{b.name}</b> <span className="tagb">{b.kind}</span>
                    <span className="muted small">{b.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}

function FragmentRow({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
}
