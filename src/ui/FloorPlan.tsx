// The line builder: the whole line as a strip of slots (and the plant row at its end),
// a parts bin with two drawers (stations, and the parts that modify them), and an
// inspector that says everything about what you point at. All three have a fixed size
// and a fixed place: nothing here appears, disappears or moves when a week ends or
// something is bought.
//
//   drag a station from the bin onto the line   buys it (or puts a stored one back)
//   drag a bought station off the line          takes it off, into storage (free to put back)
//   drag a part onto a lit station              buys a copy and fits it in one of that station's sockets (Parts.tsx)
//   drag a part's pip off the line              back on the shelf
//   click anything                              the inspector shows it; its buttons do the same as dragging
//   on a touch screen                           no dragging: tap, and the inspector (scrolled to) has the buttons

import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from 'react';
import { AREA_LABEL, DEFECT_LABEL, FAB_FEEDS, STATION, MATERIALS, MAX_MK, OPTIONS, PRODUCT, PRODUCTS, SHOP_STATIONS, type Area, type MaterialId, type ProductId, type Station, type StationId } from '../factory/content.ts';
import { floorSlots, moduleEffects, stationFacts, type FloorSlot } from '../factory/floor.ts';
import { isTouch, useNarrow } from './narrow.ts';
import { placedOf, powerOf, rivalAt, type StationHealth } from '../factory/sim.ts';
import { MODULE, PLANT_ROW, type ModuleId } from '../factory/modules.ts';
import { fitBlock, fittedCount, partsOf, placesFor, slotsOf, stationOpen, weekFigures, type Supplier } from '../factory/progress.ts';
import { StationShop } from './StationShop.tsx';
import { whyLocked } from '../factory/shortcut.ts';
import { glory, gloryTier, stationWorth as spentOn } from '../factory/glory.ts';
import './Owned.css';
import { Locked } from './Locked.tsx';
import { PartBin, PartInspector, Pips, PlantTile, SocketsBox, type PartFilter, type PartsProps } from './Parts.tsx';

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
  /** Parts: the modifiers fitted to stations and the plant row. */
  parts?: PartsProps;
}

type Filter = 'all' | 'process' | 'test' | 'aid' | 'afford';
const KIND_MARK: Record<Station['kind'], string> = { process: '', test: 'TEST', aid: 'AID' };
/** A process step you buy is marked STEP; one that comes with the product needs no mark. */
const kindMark = (st: Station) => (st.kind === 'process' && st.price !== undefined ? 'STEP' : KIND_MARK[st.kind]);

export function FloorPlan(p: FloorPlanProps) {
  const owned = p.parts?.owned;
  /** A wafer-fab step whose step before it is not bought yet: the station it waits for. */
  const waitsFor = (st: Station) => (st.after && !p.installed.includes(st.after) && !p.stored.includes(st.after) ? STATION[st.after] : undefined);
  // Tests and aids of a higher tier that finished runs have opened for this product.
  const opened = useMemo(
    () => (owned ? SHOP_STATIONS.filter((s) => s.tier > PRODUCT[p.product].tier && stationOpen(owned, s)).map((s) => s.id) : []),
    [owned, p.product],
  );
  const slots = useMemo(() => floorSlots(p.product, p.installed, p.stored, p.material, opened), [p.product, p.installed, p.stored, p.material, opened]);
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
  // Parts: which drawer the bin shows, its filters, the part in the inspector, the part being dragged.
  const pp = p.parts;
  const [drawer, setDrawer] = useState<'stations' | 'parts'>('stations');
  const [partFilter, setPartFilter] = useState<PartFilter>({ cat: 'all', gain: 'any', here: false });
  const [part, setPart] = useState<{ id: ModuleId; uid?: string } | null>(null);
  const [partDrag, setPartDrag] = useState<{ id: ModuleId; uid?: string } | null>(null);
  const plant = pp?.owned.plant;
  // What has been spent on each station: its tile wears gold for it, and flares when more is spent (not when the builder opens).
  const spent = useMemo(() => (plant ? spentOn(plant) : {}), [plant]);
  const [spentAtFirst] = useState(spent);
  const placedParts = useMemo(() => (plant ? placedOf(plant) : []), [plant]);
  const power = useMemo(() => (plant ? powerOf(plant) : null), [plant]);
  // Where the part in hand (dragged, or picked and not fitted) could go: those places light up.
  const inHand = partDrag ?? (part && !partsOf(plant ?? { product: p.product, levels: {}, installed: [] }).some((x) => x.uid === part.uid && x.at) ? part : null);
  const lit = useMemo(() => {
    if (!plant || !inHand) return new Set<string>();
    const loose = { ...plant, slots: 25 };
    if (inHand.uid && partsOf(plant).some((x) => x.uid === inHand.uid)) {
      const at = [PLANT_ROW, ...onLine];
      return new Set(at.filter((a) => !fitBlock(loose, inHand.uid!, a)));
    }
    return new Set(placesFor(loose, inHand.id));
  }, [plant, inHand, onLine]);
  const pickPart = (id: ModuleId, uid?: string) => {
    setPart({ id, uid });
    if (pp && !pp.seen.includes(id) && !partsOf(pp.owned.plant).some((x) => x.id === id)) pp.onSeen(id);
    showInspector();
  };
  /** A part's missing layer (an MES, a host...): the bin opens at the part that supplies it, in the inspector to buy or fit. */
  const goNeed = (s: Supplier) => {
    setDrawer('parts');
    setPartFilter({ cat: MODULE[s.id].cat, gain: 'any', here: false });
    pickPart(s.id, 'uid' in s ? s.uid : undefined);
  };
  const partDragStart = (id: ModuleId, uid?: string) => (e: DragEvent) => {
    e.dataTransfer.setData('text/plain', `part:${id}`);
    e.dataTransfer.effectAllowed = 'move';
    setPartDrag({ id, uid });
    pickPart(id, uid);
  };
  /** Puts the part in hand at a place: moves or fits an owned copy, else buys one there. */
  const dropPart = (at: string) => (e: DragEvent) => {
    if (!partDrag || !pp) return;
    e.preventDefault();
    e.stopPropagation();
    const { id, uid } = partDrag;
    setPartDrag(null);
    setOver(null);
    if (!lit.has(at)) return;
    if (uid) pp.onFit(uid, at);
    else pp.onBuy(id, at);
    if (at !== PLANT_ROW) setPlaced(at);
  };
  const allowPart = (at: string) => (e: DragEvent) => {
    if (partDrag && lit.has(at)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
    }
  };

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
    setPart(null);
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
    // The station's card, not the part that was in hand (a part's "It fits" shortcut comes through here).
    setPart(null);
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
    setPartDrag(null);
    setOver(null);
  };
  const allow = (zone: 'line' | 'bin') => (e: DragEvent) => {
    // A fitted part dragged to the bin goes back on the shelf.
    if (zone === 'bin' && partDrag?.uid && plant && partsOf(plant).some((x) => x.uid === partDrag.uid && x.at)) {
      e.preventDefault();
      if (over !== 'bin') setOver('bin');
      return;
    }
    if (!drag || (zone === 'line') !== (drag.from === 'bin')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (over !== zone) setOver(zone);
  };
  const drop = (zone: 'line' | 'bin') => (e: DragEvent) => {
    e.preventDefault();
    if (partDrag) {
      if (zone === 'bin' && partDrag.uid) pp?.onFit(partDrag.uid, null);
      endDrag();
      return;
    }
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
          {plant && power && (
            <span className="floor-count parts-count">
              🧩 <b>{fittedCount(plant)}</b>/{slotsOf(plant)} parts
              <span className={power.over ? 'short' : ''} title="Parts draw power; generators, solar and substations supply it. Over the supply the line browns out: fewer sets, more defects.">
                {' '}· ⚡ <b>{power.draw}</b>/{power.supply}
                {power.over > 0 && ' brownout!'}
              </span>
              {pp && fittedCount(plant) >= slotsOf(plant) && pp.price('slot', 'line') !== null && (
                <button type="button" className="mini" disabled={pp.price('slot', 'line')! > pp.bank} onClick={pp.onBuySlot} title="The line can carry one more part">
                  🔓 +1 · {money(pp.price('slot', 'line')!)}
                </button>
              )}
            </span>
          )}
          <span className="floor-hint">{partDrag ? 'Drop it on a lit station (or the plant row).' : p.running ? 'Changes stand on the line at once; sets go through them from next week.' : touch ? 'Tap a station or a part to see it; its buttons put it on the line.' : 'Drag stations onto the line and parts onto stations. Click anything to inspect it.'}</span>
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
              lit.has(st.id) ? 'fit' : '',
              placed === st.id ? 'placed' : '',
              h && h.level !== 'ok' ? h.level : '',
              p.busy?.has(st.id) ? 'busy' : '',
              on && spent[st.id] ? `g${gloryTier(spent[st.id])}` : '',
            ].join(' ');
            const gain = (spent[st.id] ?? 0) - (spentAtFirst[st.id] ?? 0);
            return (
              <div key={st.id} className={`slot ${firstOfArea ? 'area-start' : ''}`} style={{ '--area': p.colours[st.area] } as CSSProperties} role="listitem">
                <span className="area-tag">{firstOfArea ? (st.area === 'FAB' ? `${AREA_LABEL.FAB} → ${STATION[FAB_FEEDS].name.toLowerCase()}` : AREA_LABEL[st.area]) : '\u00a0'}</span>
                <button
                  type="button"
                  className={cls}
                  data-slot={st.id}
                  draggable={!touch && s.state === 'installed'}
                  onDragStart={s.state === 'installed' ? startDrag(st.id, 'line') : undefined}
                  onDragEnd={endDrag}
                  onDragOver={on ? allowPart(st.id) : undefined}
                  onDrop={on ? dropPart(st.id) : undefined}
                  onClick={() => {
                    setPart(null);
                    setPicked(st.id);
                    showInspector();
                  }}
                  onDoubleClick={() => (on ? undefined : place(st.id))}
                  aria-pressed={selected?.station.id === st.id}
                  title={on ? `${st.name}: ${st.does}` : s.state === 'stored' ? `${st.name} is in storage: drop it here to put it back` : `Empty socket for ${st.name}`}
                >
                  {on && gain > 0.5 && <i key={spent[st.id]} className="flare" style={{ '--p': glory(gain) } as CSSProperties} aria-hidden />}
                  <span className="tile-top">
                    <span className="step">{on ? s.step : '+'}</span>
                    {kindMark(st) && <span className="kind">{kindMark(st)}</span>}
                    {on && p.health && <span className={`dot ${h?.level ?? 'ok'}`} aria-label={h?.issue ?? 'running normally'} />}
                  </span>
                  <span className="tile-icon" aria-hidden>
                    {(plant && rivalAt(plant, st.id)?.icon) || st.icon}
                  </span>
                  <span className="tile-name">{(plant && rivalAt(plant, st.id)?.name) || st.name}</span>
                  <span className="tile-foot">
                    {s.state === 'socket' && waitsFor(st) ? (
                      <span className="price short" title={`Opens once ${waitsFor(st)!.name} is bought`}>🔒 locked</span>
                    ) : s.state === 'socket' ? (
                      <span className={(cost(s) ?? Infinity) <= p.bank ? 'price' : 'price short'}>{money(cost(s) ?? st.price ?? 0)}</span>
                    ) : s.state === 'stored' ? (
                      <span className="price">stored</span>
                    ) : (
                      <>
                        {st.kind !== 'aid' && st.kind !== 'test' && <span className="mk">Mk {ROMAN[mk]}</span>}
                        {plant?.tune?.[st.id] && <span className="tune" title="Upgrade paths bought">{plant.tune[st.id]!.toUpperCase().split('').join('·')}</span>}
                        {h && h.thisRun > 0 && <span className="hits" title={`${h.thisRun} ${st.kind === 'test' ? 'good sets failed' : 'defects'} this run`}>{h.thisRun}</span>}
                      </>
                    )}
                  </span>
                  {on && plant && <Pips plant={plant} at={st.id} placed={placedParts} dragStart={partDragStart} touch={touch} onPick={pickPart} />}
                </button>
              </div>
            );
          })}
          {pp && (
            <PlantTile
              pp={pp}
              sel={part === null && picked === PLANT_ROW}
              lit={lit.has(PLANT_ROW)}
              onClick={() => {
                setPart(null);
                setPicked(PLANT_ROW);
                showInspector();
              }}
              onDragOver={allowPart(PLANT_ROW)}
              onDrop={dropPart(PLANT_ROW)}
              dragStart={partDragStart}
              touch={touch}
              onPick={pickPart}
            />
          )}
        </div>
      </section>

      <section className={`floor-bin ${over === 'bin' ? 'over' : ''}`} onDragOver={allow('bin')} onDragLeave={() => setOver(null)} onDrop={drop('bin')}>
        <header className="floor-head">
          <h3>🧰 Parts bin</h3>
          {pp && (
            <div className="bin-filter drawer" role="tablist" aria-label="Drawer">
              <button type="button" role="tab" className={drawer === 'stations' ? 'on' : ''} aria-selected={drawer === 'stations'} onClick={() => setDrawer('stations')}>
                🏗️ Stations
              </button>
              <button type="button" role="tab" data-tour="drawer-parts" className={drawer === 'parts' ? 'on' : ''} aria-selected={drawer === 'parts'} onClick={() => setDrawer('parts')}>
                🧩 Parts
                {newParts(pp) > 0 && <span className="new-dot" aria-label={`${newParts(pp)} new`} />}
              </button>
            </div>
          )}
          {drawer === 'stations' && (
          <div className="bin-filter" role="group" aria-label="Show">
            {(
              [
                ['all', `All ${bin.length}`],
                ['process', `Steps ${bin.filter((s) => s.station.kind === 'process').length}`],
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
          )}
          <span className="floor-hint">{drag?.from === 'line' ? 'Drop here to take it off the line (it stays yours).' : partDrag?.uid ? 'Drop here to put it back on the shelf.' : `Bank ${money(p.bank)}`}</span>
        </header>
        {pp && drawer === 'parts' && (
          <PartBin
            pp={pp}
            filter={partFilter}
            setFilter={setPartFilter}
            station={picked && picked !== PLANT_ROW && onLine.includes(picked) ? picked : null}
            picked={part?.id ?? null}
            onPick={(id) => pickPart(id)}
            dragStart={partDragStart}
            touch={touch}
          />
        )}
        {drawer === 'stations' && (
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
                  title={ok ? `Drag onto the line, or double-click, to ${s.state === 'stored' ? 'put it back' : 'install it'}` : waitsFor(st) ? `Opens once ${waitsFor(st)!.name} is bought` : `You need ${money((c ?? 0) - p.bank)} more`}
                >
                  <span className="bc-icon" aria-hidden>
                    {st.icon}
                  </span>
                  <span className="bc-text">
                    <b>{st.name}</b>
                    <span className="bc-sub">
                      {kindMark(st)} · {AREA_LABEL[st.area]}
                    </span>
                  </span>
                  <span className={`bc-price ${ok ? '' : 'short'}`}>{s.state === 'stored' ? 'stored' : waitsFor(st) ? '🔒 locked' : money(c ?? st.price ?? 0)}</span>
                </button>
              );
            })
          )}
        </div>
        )}
      </section>

      {pp && part && MODULE[part.id] ? (
        <PartInspector pp={pp} id={part.id} uid={part.uid} station={picked && onLine.includes(picked) ? picked : null} onPickStation={select} onNeed={goNeed} />
      ) : pp && picked === PLANT_ROW ? (
        <aside ref={inspector} className="floor-inspect plant-inspect" aria-live="polite">
          <header className="ins-head">
            <span className="ins-icon" aria-hidden>
              🏭
            </span>
            <div>
              <h3>The plant row</h3>
              <span className="ins-tags">
                <span className="taga">Whole line</span>
              </span>
            </div>
          </header>
          <div className="ins-body">
            <p className="ins-does">Parts here act on every station: the software stack (a SECS/GEM host, then an MES on it, then an ERP and BI on that), power, clean air, schedulers.</p>
            <SocketsBox pp={pp} at={PLANT_ROW} onPick={pickPart} onShowParts={() => setDrawer('parts')} />
            <button type="button" onClick={() => { setDrawer('parts'); setPartFilter({ cat: 'software', gain: 'any', here: false }); }}>
              💾 Show the software parts
            </button>
          </div>
        </aside>
      ) : selected && (
        <Inspector
          worth={plant && selected.state !== 'standard' ? stationWorth(plant, selected.station.id) : null}
          sockets={
            pp && selected.step !== null ? (
              <>
                <SocketsBox
                  pp={pp}
                  at={selected.station.id}
                  onPick={pickPart}
                  onShowParts={() => {
                    setDrawer('parts');
                    setPartFilter({ ...partFilter, here: true, cat: 'all' });
                  }}
                />
                <StationShop
                  at={selected.station.id}
                  sp={{
                    owned: pp.owned,
                    bank: pp.bank,
                    price: pp.price,
                    onBuy: pp.onBuy2,
                    onBuyPart: pp.onBuy,
                    onFit: pp.onFit,
                    onChooseRival: pp.onChooseRival,
                    onPickPart: pickPart,
                    onNeed: goNeed,
                  }}
                />
              </>
            ) : null
          }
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

function Inspector({ boxRef, machineAsked, slot, line, p, canPlace, cost, onPlace, onTakeOff, onSelect, sockets, worth }: {
  boxRef: RefObject<HTMLElement | null>;
  /** What the station adds to a week of this line (dollars, rough), when it can come off or go on. */
  worth?: Worth | null;
  /** The station's parts (on the line only). */
  sockets?: ReactNode;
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
  const stationLock = slot.state === 'socket' && p.parts ? whyLocked(p.parts.owned, 'station', st.id) : null;
  const mkLock = f.machine && mk < MAX_MK && mkPrice === null && p.parts ? whyLocked(p.parts.owned, 'mk', st.id) : null;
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
          {p.parts && rivalAt(p.parts.owned.plant, st.id) && (
            <span className="small">
              Done by the {rivalAt(p.parts.owned.plant, st.id)!.icon} {rivalAt(p.parts.owned.plant, st.id)!.name}
            </span>
          )}
          <span className="ins-tags">
            <span className={`tagk ${st.kind}`}>{f.kind}</span>
            <span className="taga">{AREA_LABEL[st.area]}</span>
            <span className="muted">{on ? `step ${slot.step} of ${line.length}` : slot.state === 'stored' ? 'in storage' : 'not built'}</span>
          </span>
        </div>
      </header>

      <div className="ins-body">
        <p className="ins-does">{st.does}</p>
        {st.fx && (
          <p className="chips-inline">
            {moduleEffects(st.fx).map((e) => (
              <span key={e.text} className={`fx ${e.good ? 'good' : 'bad'}`}>
                {e.text}
              </span>
            ))}
          </p>
        )}
        <p className="muted small">{f.role}</p>
        {f.fab && (
          <p className={`fab-note ${f.fab.whole ? 'whole' : ''}`}>
            💿 <b>Wafer fab, step {f.fab.step} of {f.fab.of}.</b>{' '}
            {f.fab.whole
              ? 'The whole fab is on the line: the plant makes its own chips. Every set sells for 60% more and its parts cost 40% less.'
              : `${f.fab.built} of ${f.fab.of} steps on the line. With all ${f.fab.of}, the plant makes its own chips: every set sells for 60% more and its parts cost 40% less.`}
          </p>
        )}

        <div className="ins-actions">
          {slot.state === 'socket' &&
            (stationLock ? (
              // Waits for something the plant can get (the fab step before it, a product's tooling): a shortcut to it.
              <Locked className="primary" lock={stationLock} onGo={p.parts?.onGo} />
            ) : (
              <button type="button" className="primary" disabled={!canPlace} onClick={onPlace}>
                Install · {money(cost ?? st.price ?? 0)}
              </button>
            ))}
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
          {slot.state === 'socket' && !canPlace && cost !== null && <span className="short small">You need {money(cost - p.bank)} more.</span>}
        </div>
        {worth && (
          <section className="ins-worth small" title="This line in week 10 of a run, with and without it: sets, parts, wages, and the returns its catches save. Rough: it leaves out events.">
            <h4>What it brings to this line</h4>
            <p>
              By week {WORTH_WEEK}: <b className={worth.dollars >= 0 ? 'good' : 'bad'}>{worth.dollars >= 0 ? '+' : '−'}{money(Math.abs(worth.dollars))}</b> a week
              {st.kind === 'test' ? ' (returns it saves, less the good sets it fails)' : st.kind === 'aid' ? ' (the defects it saves, less its parts)' : ''}, and sets failing{' '}
              <b>{worth.without.toFixed(1)}%</b> → <b className={worth.with <= worth.without ? 'good' : 'bad'}>{worth.with.toFixed(1)}%</b> with it. The quality hold comes at 20%.
            </p>
          </section>
        )}
        {sockets}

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
            {mkLock ? (
              <Locked className="primary" lock={mkLock} onGo={p.parts?.onGo} />
            ) : mk < MAX_MK ? (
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
                    {PRODUCT[p.product].tier < c.station.tier && p.parts?.onGo ? (
                      // A test of a later product: the shortcut goes to that product.
                      <button
                        type="button"
                        className="linkish shortcut"
                        title={`Comes with the ${PRODUCTS.find((q) => q.tier === c.station.tier)?.name}. Click to go to Products.`}
                        onClick={() => p.parts!.onGo!({ to: 'product', id: PRODUCTS.find((q) => q.tier === c.station.tier)!.id })}
                      >
                        {c.station.icon} {c.station.name} →
                      </button>
                    ) : (
                      <button type="button" className="linkish" onClick={() => onSelect(c.station.id)} disabled={PRODUCT[p.product].tier < c.station.tier}>
                        {c.station.icon} {c.station.name}
                      </button>
                    )}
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

/** The week of a run the worth figures are for: defects have climbed by then, as they do in a run that lasts. */
export const WORTH_WEEK = 10;

interface Worth {
  /** Dollars a week it adds. */
  dollars: number;
  /** Sets failing (scrap + returns), % of sets, with and without it. */
  with: number;
  without: number;
}

/** What a bought station brings to this plant's line by WORTH_WEEK (rough): the week with it against the week without. */
function stationWorth(plant: NonNullable<FloorPlanProps['parts']>['owned']['plant'], id: StationId): Worth | null {
  const on = plant.installed.includes(id);
  const other = { ...plant, installed: on ? plant.installed.filter((x) => x !== id) : [...plant.installed, id] };
  const [w, wo] = on ? [weekFigures(plant, WORTH_WEEK), weekFigures(other, WORTH_WEEK)] : [weekFigures(other, WORTH_WEEK), weekFigures(plant, WORTH_WEEK)];
  if (!Number.isFinite(w.value) || !Number.isFinite(wo.value)) return null;
  return { dollars: Math.round(w.value - wo.value), with: w.failPct, without: wo.failPct };
}

/** Parts unlocked that the player has not looked at yet. */
function newParts(pp: PartsProps): number {
  const have = new Set(partsOf(pp.owned.plant).map((x) => x.id));
  return Object.values(MODULE).filter((x) => !have.has(x.id) && !pp.seen.includes(x.id) && (pp.owned.runs ?? 0) >= x.unlock.runs && Math.max(...pp.owned.products.map((id) => PRODUCT[id].tier)) >= x.unlock.tier).length;
}

function FragmentRow({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
}
