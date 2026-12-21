// Parts in the line builder (FloorPlan.tsx): the modifiers that go on stations and in the
// plant row (src/factory/modules.ts). This file has the bin's parts view, the inspector for
// a part, and the sockets box in a station's inspector; FloorPlan places them, so the
// builder keeps one belt, one bin and one inspector, each of a fixed size and place.
//
//   drag a part from the bin onto a lit station   buys a copy (or takes one off the shelf) and fits it there
//   drag a part's pip off a station               back on the shelf, free to fit again
//   drag a pip onto another lit station           moves it
//   touch screens                                 tap a part, then a "Fit on ..." button in the inspector

import { useMemo, type CSSProperties, type DragEvent } from 'react';
import { CATEGORIES, CATEGORY, COMBOS, GROUP_LABEL, MAX_SLOTS, MODULE, MODULES, PLANT_ROW, TRAIT, copyPrice, withTrait, type LineModule, type ModuleCategory, type ModuleGroup, type ModuleId, type TraitId } from '../factory/modules.ts';
import { AREA_LABEL, STATION, type StationId } from '../factory/content.ts';
import { GAINS, moduleEffects, type GainId } from '../factory/floor.ts';
import { partHomes, type Go } from '../factory/shortcut.ts';
import { Locked } from './Locked.tsx';
import { Have } from './Have.tsx';
import { gloryTier } from '../factory/glory.ts';
import { placeName } from './placeName.ts';
import { MAX_COPIES, fitBlock, fittedCount, moduleUnlocks, needMet, nextTrait, partsOf, placesFor, slotsOf, supplierFor, weekValue, type Owned, type Supplier } from '../factory/progress.ts';
import { lineFor, placedOf, socketsAt, type OwnedPart, type Plant } from '../factory/sim.ts';
import { PRODUCTS } from '../factory/content.ts';
import type { RivalId } from '../factory/rivals.ts';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** Each category's colour, for card edges and pips. */
export const CAT_COLOUR: Record<ModuleCategory, string> = {
  tool: '#9b7a4e', litho: '#8e5bd8', etch: '#d0743a', metro: '#2e93c9', test: '#3aa865', amhs: '#c9a227', quality: '#c2453d', software: '#4b6fd8', fab: '#7c8794', scifi: '#d64fa0',
};

export interface PartsProps {
  owned: Owned;
  bank: number;
  /** Price now (sales and the next copy's trait included), or null when it cannot be bought. */
  price: (kind: 'module' | 'slot' | 'rival' | 'tune', id: string) => number | null;
  /** Buys a copy, fitted at `at` if it can go there (else on the shelf). */
  onBuy: (id: ModuleId, at?: string) => void;
  /** Fits an owned copy at a station or the plant row, or (null) puts it back on the shelf. */
  onFit: (uid: string, at: string | null) => void;
  onSwap: (out: string, inn: string) => void;
  onBuySlot: () => void;
  /** Buys a rival station or an upgrade path. */
  onBuy2: (kind: 'rival' | 'tune', id: string) => void;
  onChooseRival: (station: StationId, rival: RivalId | null) => void;
  /** Opens the Products tab, where tooling for the next product unlocks more parts. */
  onShowProducts?: () => void;
  /** A shortcut (shortcut.ts): goes to where a station, a machine's Mk, a product or a robot is bought. */
  onGo?: (g: Go) => void;
  /** Parts looked at since they unlocked (the rest wear a NEW tag). */
  seen: readonly ModuleId[];
  onSeen: (id: ModuleId) => void;
}

// (placeName lives in placeName.ts: FactoryView uses it, and importing it from here pulled this whole file into the first load.)
export { placeName };
const traitChip = (t: TraitId) => (t === 'standard' ? null : <span className={`trait t-${t}`} title={TRAIT[t].text}>{TRAIT[t].icon} {TRAIT[t].name}</span>);

/** Where a station part fits, in words. */
export function fitsText(x: LineModule): string {
  if (x.scope === 'plant') return 'the plant row';
  const f = x.fits!;
  const kind = f.kind === 'test' ? 'test stations' : 'process steps';
  const at = [...(f.stations ?? []).map((s) => STATION[s]?.name ?? s), ...(f.areas ?? []).map((a) => `${AREA_LABEL[a]} area`)];
  return at.length ? `${kind}: ${at.join(', ')}` : `any of the ${kind}`;
}

// ---- the bin ----------------------------------------------------------------------------

export type PartFilter = { cat: ModuleCategory | 'all'; gain: GainId | 'any'; here: boolean };

export function PartBin({ pp, filter, setFilter, station, picked, onPick, dragStart, touch }: {
  pp: PartsProps;
  filter: PartFilter;
  setFilter: (f: PartFilter) => void;
  /** The station shown in the inspector: "fits here" filters by it. */
  station: StationId | null;
  picked: ModuleId | null;
  onPick: (id: ModuleId) => void;
  dragStart: (id: ModuleId, uid?: string) => (e: DragEvent) => void;
  touch: boolean;
}) {
  const o = pp.owned;
  const parts = partsOf(o.plant);
  const collected = new Set(parts.map((p) => p.id)).size;
  const { open, next } = useMemo(() => moduleUnlocks(o), [o]);
  const isNew = (id: ModuleId) => !parts.some((p) => p.id === id) && !pp.seen.includes(id);
  const stationPlaces = useMemo(() => new Map(open.map((x) => [x.id, placesFor({ ...o.plant, slots: MAX_SLOTS }, x.id)])), [open, o.plant]);
  const fitsHere = (x: LineModule) => (station ? (stationPlaces.get(x.id) ?? []).includes(station) || parts.some((p) => p.id === x.id && p.at === station) : true);
  const pool = open.filter((x) => !filter.here || fitsHere(x));
  const inCat = (c: ModuleCategory | 'all') => pool.filter((x) => c === 'all' || x.cat === c);
  const list = inCat(filter.cat).filter((x) => filter.gain === 'any' || GAINS.find((g) => g.id === filter.gain)!.has(x));
  const topTier = Math.max(...o.products.map((id) => PRODUCTS.find((x) => x.id === id)!.tier));
  const nextText = next
    ? `${next.count} more ${next.count === 1 ? 'part unlocks' : 'parts unlock'} ${next.tier > topTier ? `when you tool up for ${PRODUCTS.find((x) => x.tier === next.tier)!.name}` : ''}${
        next.tier > topTier && next.runs > (o.runs ?? 0) ? ' and ' : ''
      }${next.runs > (o.runs ?? 0) ? `after ${next.runs} runs (${o.runs ?? 0} so far)` : ''}.`
    : 'Every part has unlocked.';
  return (
    <>
      <div className="part-filters">
        <div className="bin-filter" role="group" aria-label="Category">
          <button type="button" className={filter.cat === 'all' ? 'on' : ''} aria-pressed={filter.cat === 'all'} onClick={() => setFilter({ ...filter, cat: 'all' })}>
            All <span className="n">{inCat('all').length}</span>
          </button>
          {CATEGORIES.map((c) => {
            const n = inCat(c.id).length;
            return (
              <button key={c.id} type="button" className={filter.cat === c.id ? 'on' : ''} aria-pressed={filter.cat === c.id} disabled={n === 0} onClick={() => setFilter({ ...filter, cat: c.id })} title={c.blurb}>
                {c.icon} {c.name} <span className="n">{n}</span>
                {open.some((x) => x.cat === c.id && isNew(x.id)) && <span className="new-dot" aria-label="new" />}
              </button>
            );
          })}
        </div>
        <div className="bin-filter" role="group" aria-label="What it gives">
          <button type="button" className={filter.gain === 'any' ? 'on' : ''} aria-pressed={filter.gain === 'any'} onClick={() => setFilter({ ...filter, gain: 'any' })}>
            Any gain
          </button>
          {GAINS.map((g) => (
            <button key={g.id} type="button" className={filter.gain === g.id ? 'on' : ''} aria-pressed={filter.gain === g.id} onClick={() => setFilter({ ...filter, gain: g.id })}>
              {g.icon} {g.label}
            </button>
          ))}
          <span className="sep" />
          <button type="button" className={filter.here ? 'on' : ''} aria-pressed={filter.here} disabled={!station} onClick={() => setFilter({ ...filter, here: !filter.here })} title="Only parts that fit the station in the inspector">
            📍 Fits {station ? STATION[station].name : 'the station'}
          </button>
        </div>
      </div>
      {/* The collection, and what the three states on a card mean. */}
      <div className="collect" title="Every different part you own counts once. Fit one and it starts working on the 3D line, with an animation of its own.">
        <b>
          🏆 Parts collected {collected} / {MODULES.length}
        </b>
        <span className="collect-bar" aria-hidden>
          <i style={{ width: `${(collected / MODULES.length) * 100}%` }} />
        </span>
        <span className="legend">
          <Have state="on">✓ Fitted</Have> working on the line <Have state="shelf">Owned</Have> on the shelf, free to fit <Have state="buy">$</Have> not bought yet
        </span>
      </div>
      <div className="bin-grid partgrid">
        {list.length === 0 && <p className="bin-empty muted">Nothing here under these filters.</p>}
        {list.map((x) => {
          const mine = parts.filter((p) => p.id === x.id);
          const shelf = mine.find((p) => !p.at);
          const fitted = mine.filter((p) => p.at);
          const c = pp.price('module', x.id);
          const ok = !!shelf || (c !== null && c <= pp.bank);
          const t = shelf ? shelf.trait : nextTrait(o, x.id);
          const fx = moduleEffects(withTrait(x, t));
          const good = fx.find((e) => e.good);
          const bad = fx.find((e) => !e.good);
          return (
            <button
              key={x.id}
              type="button"
              className={`bin-card partcard ${ok ? '' : 'short'} ${picked === x.id ? 'sel' : ''} ${fitted.length ? `fitted g${gloryTier(copyPrice(x, fitted[0].trait))}` : shelf ? 'owned' : ''}`}
              style={{ '--area': CAT_COLOUR[x.cat] } as CSSProperties}
              draggable={!touch && ok}
              onDragStart={dragStart(x.id, shelf?.uid)}
              onClick={() => onPick(x.id)}
              title={x.text}
            >
              <span className="bc-icon" aria-hidden>
                {x.icon}
              </span>
              <span className="bc-text">
                <b>
                  {isNew(x.id) && <span className="new-tag">NEW</span>}
                  {x.name}
                </b>
                <span className="bc-fx">
                  {good && <span className="fx good">{good.text}</span>}
                  {bad && <span className="fx bad">{bad.text}</span>}
                  {needMet(o.plant, x) === false && (
                    <span className="fx need" title={`Does nothing without ${GROUP_LABEL[x.needs!]} in the plant row: click it to see where to get one`}>
                      needs {GROUP_LABEL[x.needs!].replace(/^an? /, '')}
                    </span>
                  )}
                </span>
              </span>
              <span className={`bc-price ${ok ? '' : 'short'}`}>
                {fitted.length > 0 && (
                  <Have state="on" title={`Working on ${fitted.map((p) => placeName(p.at!)).join(', ')}`}>
                    ✓ Fitted{fitted.length > 1 ? ` ×${fitted.length}` : ''}
                  </Have>
                )}
                {shelf && (
                  <Have state="shelf" title="Bought and on the shelf: free to fit">
                    {fitted.length ? '+1 on shelf' : 'Owned · on shelf'}
                  </Have>
                )}
                {!shelf && c !== null && (fitted.length ? <span className="again">another {money(c)}</span> : money(c))}
                {traitChip(t)}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mod-next muted small">
        🔒 {nextText}
        {next && next.tier > topTier && pp.onShowProducts && (
          <>
            {' '}
            <button type="button" className="linkish" onClick={pp.onShowProducts}>
              See the products →
            </button>
          </>
        )}
      </p>
    </>
  );
}

// ---- a missing layer, and where to get it --------------------------------------------------

/** When a tier and run count is reached, in words ("when you tool up for Smart LED and after 3 runs"). */
export function unlockText(o: Owned, tier: number, runs: number): string {
  const top = Math.max(...o.products.map((id) => PRODUCTS.find((x) => x.id === id)!.tier));
  const parts = [
    tier > top ? `when you tool up for ${PRODUCTS.find((x) => x.tier === tier)?.name ?? `tier ${tier}`}` : '',
    runs > (o.runs ?? 0) ? `after ${runs} runs (${o.runs ?? 0} so far)` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'now';
}

/** What the link to a supplier says, or (locked) why there is none to go to yet. */
export function needText(o: Owned, group: ModuleGroup, s: Supplier | null, price: number | null): { go: string | null; note: string } {
  const what = GROUP_LABEL[group].replace(/^an? /, '');
  if (!s) return { go: null, note: `No ${what} exists in the parts list.` };
  const name = MODULE[s.id].name;
  switch (s.kind) {
    case 'fitted': return { go: `Open ${name} →`, note: `Your ${what} (${name}) is in the plant row but missing a layer of its own.` };
    case 'shelf': return { go: `Fit ${name} from the shelf →`, note: '' };
    case 'buy': return { go: `Get ${name}${price === null ? '' : ` · ${money(price)}`} →`, note: '' };
    case 'locked': return { go: null, note: `🔒 The first ${what} (${name}) unlocks ${unlockText(o, s.tier, s.runs)}.` };
  }
}

/** "Needs an MES" made clickable: opens the part that supplies the missing layer, where it can be bought or fitted. */
export function NeedLink({ o, group, onGo, price }: { o: Owned; group: ModuleGroup; onGo?: (s: Supplier) => void; price?: (id: ModuleId) => number | null }) {
  const s = supplierFor(o, group);
  // A fitted copy that works needs no link: the part is idle for some other reason.
  if (s?.kind === 'fitted' && placedOf(o.plant).find((p) => p.part.uid === s.uid)?.active) return null;
  const t = needText(o, group, s, s?.kind === 'buy' && price ? price(s.id) : null);
  if (!t.go || !onGo || !s) return t.note ? <span className="need-note">{t.note}</span> : null;
  return (
    <button type="button" className="linkish need-link" data-tour="need-link" onClick={() => onGo(s)} title={t.note || undefined}>
      {t.go}
    </button>
  );
}

// ---- pips on a station tile -------------------------------------------------------------

/** A station's sockets as small pips: a fitted part's icon, or an empty dot. */
export function Pips({ plant, at, placed, dragStart, touch, onPick }: {
  plant: Plant;
  at: string;
  placed: ReturnType<typeof placedOf>;
  dragStart: (id: ModuleId, uid?: string) => (e: DragEvent) => void;
  touch: boolean;
  onPick: (id: ModuleId, uid: string) => void;
}) {
  const n = socketsAt(plant, at);
  const here = placed.filter((p) => p.at === at);
  if (!n) return null;
  return (
    <span className="pips">
      {Array.from({ length: n }, (_, i) => {
        const p = here[i];
        if (!p) return <i key={i} className="pip empty" title="A free socket: drop a part here" />;
        return (
          <i
            key={p.part.uid}
            className={`pip ${p.active ? '' : 'idle'}`}
            style={{ '--cat': CAT_COLOUR[p.module.cat] } as CSSProperties}
            draggable={!touch}
            onDragStart={(e) => {
              e.stopPropagation();
              dragStart(p.module.id, p.part.uid)(e);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onPick(p.module.id, p.part.uid);
            }}
            title={`${p.module.name}${p.part.trait !== 'standard' ? ` (${TRAIT[p.part.trait].name})` : ''}${p.active ? '' : `: idle, ${p.why}`}`}
          >
            {p.module.icon}
          </i>
        );
      })}
    </span>
  );
}

// ---- a station's sockets, in its inspector ---------------------------------------------

export function SocketsBox({ pp, at, onPick, onShowParts }: { pp: PartsProps; at: string; onPick: (id: ModuleId, uid: string) => void; onShowParts: () => void }) {
  const plant = pp.owned.plant;
  const n = socketsAt(plant, at);
  const placed = useMemo(() => placedOf(plant), [plant]);
  const here = placed.filter((p) => p.at === at);
  const st = STATION[at];
  return (
    <section className="ins-sockets">
      <h4>
        Parts here <span className="muted">· {here.length} of {n} {n === 1 ? 'socket' : 'sockets'}</span>
      </h4>
      {here.length === 0 && <p className="muted small">{at === PLANT_ROW ? 'Nothing in the plant row yet: the software stack, power and the building go here.' : `Nothing fitted. ${st?.kind === 'test' ? 'A test takes two parts: metrology to teach it new classes, test parts to catch more or fail fewer good sets.' : 'A part changes this step: fewer defects, cheaper parts, slower wear, fewer people... each at a price.'}`}</p>}
      <ul className="ins-parts">
        {here.map((p) => (
          <li key={p.part.uid} className={p.active ? '' : 'idle'}>
            <button type="button" className="linkish" onClick={() => onPick(p.module.id, p.part.uid)}>
              {p.module.icon} {p.module.name}
            </button>
            {traitChip(p.part.trait)}
            {!p.active && <span className="short small"> idle: {p.why}</span>}
            <button type="button" className="mini" onClick={() => pp.onFit(p.part.uid, null)} title="Back on the shelf (free to fit again)">
              ✕
            </button>
          </li>
        ))}
      </ul>
      {at !== PLANT_ROW && st && st.kind !== 'aid' && (
        <button type="button" onClick={onShowParts}>
          🧩 Parts that fit here
        </button>
      )}
      {st?.kind === 'process' && n < 3 && <p className="muted small">A machine gets a socket per Mk: upgrade it for more.</p>}
    </section>
  );
}

// ---- the inspector for a part -----------------------------------------------------------

/** A few figures of the line, for the before-and-after. */
function figures(plant: Plant) {
  const l = lineFor(plant, []);
  const defects = l.route.reduce((s, st) => s + (st.kind === 'process' ? st.baseDefect * (l.defectMult[st.id] ?? 1) : 0), 0);
  return { sets: l.lotSize, parts: l.materialCost, week: l.wages, defects: defects * 100, staff: l.staff.need, power: `${l.modules.power.draw}/${l.modules.power.supply}`, value: weekValue(plant, 10) };
}

export function PartInspector({ pp, id, uid, station, onPickStation, onNeed }: {
  pp: PartsProps; id: ModuleId; uid?: string; station: StationId | null; onPickStation: (id: StationId) => void;
  /** Goes to the part that supplies a missing layer (see NeedLink). */
  onNeed: (s: Supplier) => void;
}) {
  const x = MODULE[id];
  const o = pp.owned;
  const plant = o.plant;
  const mine = partsOf(plant).filter((p) => p.id === id);
  const copy: OwnedPart | undefined = (uid && mine.find((p) => p.uid === uid)) || mine.find((p) => !p.at);
  const trait: TraitId = copy?.trait ?? nextTrait(o, id);
  const fx = moduleEffects(withTrait(x, trait));
  const cost = pp.price('module', id);
  const full = fittedCount(plant) >= slotsOf(plant);
  // Places it could go: every free socket it fits (the capacity aside, which the button says).
  const loose = { ...plant, slots: MAX_SLOTS };
  const places = useMemo(() => placesFor(loose, id), [plant, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const homes = useMemo(() => (places.length === 0 ? partHomes(o, id) : []), [o, id, places.length]);
  const placed = useMemo(() => placedOf(plant), [plant]);
  const me = copy?.at ? placed.find((p) => p.part.uid === copy.uid) : undefined;
  // The before-and-after: the line now, and with this copy at the place in question.
  const target = copy?.at ?? (station && places.includes(station) ? station : (places[0] ?? null));
  const probeUid = copy?.uid ?? `${id}#probe`;
  const probe: Plant = copy ? plant : { ...plant, parts: [...partsOf(plant), { uid: probeUid, id, trait }] };
  const withIt: Plant | null = copy?.at
    ? { ...plant, parts: partsOf(plant).map((p) => (p.uid === copy.uid ? { ...p, at: undefined } : p)) }
    : target
      ? { ...probe, slots: MAX_SLOTS, parts: partsOf(probe).map((p) => (p.uid === probeUid ? { ...p, at: target } : p)) }
      : null;
  const before = figures(copy?.at ? withIt! : plant);
  const after = withIt ? figures(copy?.at ? plant : withIt) : null;
  const combos = lineFor(plant, []).modules.combos.filter((c) => copy && c.uids.includes(copy.uid));
  const rows: [string, string | number, string | number, boolean | null][] = after
    ? [
        ['A week by week 10, roughly', money(before.value), money(after.value), after.value > before.value],
        ['Sets a week', before.sets, after.sets, after.sets > before.sets],
        ['Parts per set', `$${before.parts.toFixed(2)}`, `$${after.parts.toFixed(2)}`, after.parts < before.parts],
        ['Wages & upkeep', money(before.week), money(after.week), after.week < before.week],
        ['Process defects (week 1)', `${before.defects.toFixed(2)}%`, `${after.defects.toFixed(2)}%`, after.defects < before.defects],
        ['Operators needed', before.staff, after.staff, after.staff < before.staff],
        ['Power ⚡ used / supply', before.power, after.power, null],
      ]
    : [];
  const place = (at: string) => (copy && !copy.at ? pp.onFit(copy.uid, at) : pp.onBuy(id, at));
  const blockAt = (at: string) => (copy && !copy.at ? fitBlock(plant, copy.uid, at) : full ? `The line carries ${slotsOf(plant)} parts: buy more capacity first` : null);
  return (
    <aside className="floor-inspect" style={{ '--area': CAT_COLOUR[x.cat] } as CSSProperties} aria-live="polite">
      <header className="ins-head">
        <span className="ins-icon" aria-hidden>
          {x.icon}
        </span>
        <div>
          <h3>{x.name}</h3>
          <span className="ins-tags">
            <span className="taga">
              {CATEGORY[x.cat].icon} {CATEGORY[x.cat].name}
            </span>
            <span className="muted">{copy?.at ? `on ${placeName(copy.at)}` : copy ? 'on the shelf' : cost === null ? '' : money(cost)}</span>
          </span>
        </div>
      </header>
      <div className="ins-body">
        {/* Every copy you have of it, and whether it is working. */}
        <ul className="have-list">
          {mine.length === 0 && (
            <li>
              <Have state="buy">Not owned</Have> {cost === null ? '' : `${money(cost)} for a copy`}
            </li>
          )}
          {mine.map((p) => {
            const at = p.at ? placed.find((q) => q.part.uid === p.uid) : undefined;
            return (
              <li key={p.uid}>
                {p.at ? <Have state={at && !at.active ? 'idle' : 'on'}>{at && !at.active ? '⚠ Fitted, idle' : '✓ In use'}</Have> : <Have state="shelf">Owned · not in use</Have>}{' '}
                {p.at ? `on ${placeName(p.at)}` : 'on the shelf, free to fit'} {traitChip(p.trait)}
              </li>
            );
          })}
        </ul>
        <p className="ins-does">{x.text}</p>
        <p className="small">
          Goes on <b>{fitsText(x)}</b>.
        </p>
        <p className="ins-trait small">
          {copy ? 'This copy' : 'The next copy'}: <b>{TRAIT[trait].icon} {TRAIT[trait].name}</b> <span className="muted">· {TRAIT[trait].text}</span>
        </p>
        <div className="mod-fx">
          <h4>Gains</h4>
          <p>{fx.filter((e) => e.good).map((e) => <span key={e.text} className="fx good">{e.text}</span>)}</p>
          <h4>Costs</h4>
          <p>{fx.filter((e) => !e.good).map((e) => <span key={e.text} className="fx bad">{e.text}</span>)}</p>
        </div>
        {x.group && <p className="ins-note">One {GROUP_LABEL[x.group].replace(/^an? /, '')} at a time in the plant row.</p>}
        {x.needs && (
          <p className={`ins-note ${me && !me.active ? 'warn' : ''}`}>
            {me && !me.active ? `⚠️ Idle: ${me.why}, so only its costs apply.` : `Needs ${GROUP_LABEL[x.needs]} in the plant row. Without one it does nothing but cost.`}{' '}
            <NeedLink o={o} group={x.needs} onGo={onNeed} price={(m) => pp.price('module', m)} />
          </p>
        )}
        {me && !me.active && !x.needs && <p className="ins-note warn">⚠️ Idle: {me.why}.</p>}
        {combos.map((c) => (
          <p key={c.id} className="ins-note good">
            {c.icon} In a combo: <b>{c.name}</b>
          </p>
        ))}

        <div className="ins-actions">
          {copy?.at ? (
            <button type="button" onClick={() => pp.onFit(copy.uid, null)}>
              Take it off (back on the shelf)
            </button>
          ) : places.length === 0 ? (
            <div className="part-places">
              <span className="muted small">{x.scope === 'plant' ? 'The plant row has no room for it (one of each software layer).' : 'No free socket on this line fits it.'}</span>
              {/* What it would fit, if the plant had it: each a shortcut to that station. */}
              {homes.length > 0 && <span className="muted small">It fits:</span>}
              {homes.map((h) => (
                <Locked key={h.station} lock={h.lock} onGo={pp.onGo} />
              ))}
            </div>
          ) : (
            <div className="part-places">
              <span className="muted small">{copy ? 'Fit it on:' : `Buy${cost === null ? '' : ` · ${money(cost)}`} and fit on:`}</span>
              {places.slice(0, 10).map((at) => {
                const why = blockAt(at) ?? (!copy && (cost === null || cost > pp.bank) ? (cost === null ? `At most ${MAX_COPIES} copies` : `${money(cost - pp.bank)} short`) : null);
                return (
                  <button key={at} type="button" className={at === target ? 'primary' : ''} disabled={!!why} title={why ?? undefined} onClick={() => place(at)}>
                    {at === PLANT_ROW ? '🏭 Plant row' : `${STATION[at].icon} ${STATION[at].name}`}
                  </button>
                );
              })}
              {places.length > 10 && <span className="muted small">+{places.length - 10} more: drag it onto a lit station.</span>}
            </div>
          )}
          {full && !copy?.at && (
            <button type="button" onClick={pp.onBuySlot} disabled={(pp.price('slot', 'line') ?? Infinity) > pp.bank}>
              🔓 More capacity · {pp.price('slot', 'line') === null ? 'max' : money(pp.price('slot', 'line')!)}
            </button>
          )}
        </div>

        {after && target && (
          <table className="mod-diff">
            <thead>
              <tr>
                <th />
                <th>{copy?.at ? 'Without it' : 'Now'}</th>
                <th>{copy?.at ? 'With it' : `On ${target === PLANT_ROW ? 'plant row' : STATION[target].name}`}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, a, b, better]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{a}</td>
                  <td className={a === b || better === null ? '' : better ? 'good' : 'bad'}>{b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {copy?.at && copy.at !== PLANT_ROW && (
          <button type="button" className="linkish small" onClick={() => onPickStation(copy.at as StationId)}>
            Show {placeName(copy.at)}
          </button>
        )}
        {mine.length > 1 && (
          <p className="muted small">
            Your copies:{' '}
            {mine.map((p) => `${TRAIT[p.trait].icon} ${p.at ? placeName(p.at) : 'shelf'}`).join(' · ')}
          </p>
        )}
        <details className="combo-list small">
          <summary>Combos it can be part of</summary>
          <ul>
            {COMBOS.filter((c) => comboMentions(c.id, x)).map((c) => (
              <li key={c.id}>
                {c.icon} <b>{c.name}</b>: {c.text}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </aside>
  );
}

/** Whether a combo can involve this part (for the list in its inspector). */
function comboMentions(id: string, x: LineModule): boolean {
  switch (id) {
    case 'matched_set': return x.scope === 'station';
    case 'closed_loop': return ['metro', 'litho', 'etch', 'tool'].includes(x.cat);
    case 'cross_check': return x.cat === 'test' || x.cat === 'metro';
    case 'bucket_brigade': return x.cat === 'amhs' && x.scope === 'station';
    case 'full_stack': return x.group === 'host' || x.group === 'mes' || x.group === 'erp';
    case 'bi_on_erp': return x.group === 'bi' || x.group === 'erp' || x.group === 'mes';
    case 'recipe_apc': return x.id === 'recipe_server' || x.id === 'apc_r2r';
    case 'e84_transport': return ['e84_handoff', 'oht_rail', 'amr_fleet'].includes(x.id);
    case 'clean_patterning': return x.cat === 'litho' || x.id === 'hepa_room' || x.id === 'iso3_room';
    case 'green_grid': return ['solar_roof', 'wind_turbine', 'ups_bank', 'grid_battery'].includes(x.id);
    case 'lean_line': return ['kanban_cards', 'andon_cord', 'poka_yoke'].includes(x.id);
    case 'quality_culture': return x.cat === 'quality';
    case 'calibration_lab': return true;
    case 'resonance': return x.cat === 'scifi';
    default: return false;
  }
}

/** The plant row, as the last tile on the belt. */
export function PlantTile({ pp, sel, lit, onClick, onDragOver, onDrop, dragStart, touch, onPick }: {
  pp: PartsProps; sel: boolean; lit: boolean;
  onClick: () => void; onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void;
  dragStart: (id: ModuleId, uid?: string) => (e: DragEvent) => void; touch: boolean; onPick: (id: ModuleId, uid: string) => void;
}) {
  const plant = pp.owned.plant;
  const placed = useMemo(() => placedOf(plant), [plant]);
  const here = placed.filter((p) => p.at === PLANT_ROW);
  return (
    <div className="slot area-start plant-slot" style={{ '--area': '#4b6fd8' } as CSSProperties} role="listitem">
      <span className="area-tag">Plant row</span>
      <button type="button" className={`tile plant-tile ${sel ? 'sel' : ''} ${lit ? 'fit' : ''}`} data-slot={PLANT_ROW} onClick={onClick} onDragOver={onDragOver} onDrop={onDrop} title="The plant row: software, power and the building act on the whole line">
        <span className="tile-top">
          <span className="step">🏭</span>
          <span className="kind">PLANT</span>
        </span>
        <span className="tile-icon" aria-hidden>
          {here.length ? here.slice(0, 3).map((p) => p.module.icon).join('') : '🏭'}
        </span>
        <span className="tile-name">ERP · MES · power</span>
        <span className="tile-foot">
          <span className="muted">{here.length}/{socketsAt(plant, PLANT_ROW)}</span>
        </span>
        <Pips plant={plant} at={PLANT_ROW} placed={placed} dragStart={dragStart} touch={touch} onPick={onPick} />
      </button>
    </div>
  );
}
