// The line's tool slots and the line modules that go in them (src/factory/modules.ts).
// Same shape as the line builder (FloorPlan.tsx): a strip of slots on top, a parts bin
// under it, an inspector on the right, all of a fixed size and in a fixed place.
//
//   drag a module from the bin onto a slot   buys it if need be and puts it in (onto a full slot: swaps)
//   drag a module out of its slot            takes it out (it stays yours, free to put back)
//   click anything                           the inspector shows it, with its pros and cons and what it would change
//   touch screens                            no dragging: tap, then the inspector's buttons
//
// Only modules that have unlocked are shown; the rest are a count and the next unlock.
// Newly unlocked ones wear a NEW tag until they are looked at.

import { useMemo, useState, type CSSProperties, type DragEvent } from 'react';
import { CATEGORIES, CATEGORY, GROUP_LABEL, MAX_SLOTS, MODULE, START_SLOTS, type LineModule, type ModuleCategory, type ModuleId } from '../factory/modules.ts';
import { GAINS, moduleEffects, type GainId } from '../factory/floor.ts';
import { fitBlock, moduleUnlocks, slotsOf, type Owned } from '../factory/progress.ts';
import { fittedOf, lineFor, powerOf, type Plant } from '../factory/sim.ts';
import { PRODUCTS } from '../factory/content.ts';
import { isTouch } from './narrow.ts';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** Each category's colour, for the card edge and the slot. */
export const CAT_COLOUR: Record<ModuleCategory, string> = {
  litho: '#8e5bd8', etch: '#d0743a', metro: '#2e93c9', test: '#3aa865', amhs: '#c9a227', software: '#4b6fd8', fab: '#7c8794', scifi: '#d64fa0',
};

export interface ModulesProps {
  owned: Owned;
  bank: number;
  /** Price now (sales included), or null when it cannot be bought. */
  price: (kind: 'module' | 'slot', id: string) => number | null;
  onBuy: (kind: 'module' | 'slot', id: string) => void;
  /** Buys a module and puts it in a slot: a free one, or in place of `out`. */
  onBuyModule: (id: ModuleId, out?: ModuleId) => void;
  onFit: (id: ModuleId, on: boolean) => void;
  onSwap: (out: ModuleId, inn: ModuleId) => void;
  /** Modules looked at since they unlocked. */
  seen: readonly ModuleId[];
  onSeen: (id: ModuleId) => void;
  running?: boolean;
}

type Show = 'open' | 'owned' | 'fitted';

/** What the line would look like with this module in a slot (a free one, or in place of `out`). */
function withIt(plant: Plant, id: ModuleId, out?: ModuleId): Plant {
  const fitted = (plant.fitted ?? []).filter((f) => f !== out && f !== id);
  return { ...plant, modules: [...new Set([...(plant.modules ?? []), id])], fitted: [...fitted, id], slots: Math.max(slotsOf(plant), fitted.length + 1) };
}

/** A few figures of the line, for the before-and-after in the inspector. */
function figures(plant: Plant) {
  const l = lineFor(plant, []);
  const defects = l.route.reduce((s, st) => s + (st.kind === 'process' ? st.baseDefect * (l.defectMult[st.id] ?? 1) : 0), 0);
  return {
    sets: l.lotSize,
    price: l.margin,
    parts: l.materialCost,
    week: l.wages,
    defects: defects * 100,
    staff: l.staff.need,
    power: `${l.modules.power.draw}/${l.modules.power.supply}`,
  };
}

export function Modules(p: ModulesProps) {
  const plant = p.owned.plant;
  const owned = plant.modules ?? [];
  const fitted = plant.fitted ?? [];
  const slots = slotsOf(plant);
  const { open, next } = useMemo(() => moduleUnlocks(p.owned), [p.owned]);
  const work = useMemo(() => fittedOf(plant), [plant]);
  const power = useMemo(() => powerOf(plant), [plant]);
  const upkeep = work.reduce((s, f) => s + (f.module.upkeep ?? 0), 0);
  const [touch] = useState(isTouch);
  const [cat, setCat] = useState<ModuleCategory | 'all'>('all');
  const [gain, setGain] = useState<GainId | 'any'>('any');
  const [show, setShow] = useState<Show>('open');
  const [picked, setPicked] = useState<ModuleId | null>(null);
  const [drag, setDrag] = useState<{ id: ModuleId; from: 'bin' | 'slot' } | null>(null);

  const isNew = (id: ModuleId) => !owned.includes(id) && !p.seen.includes(id);
  const pool = open.filter((x) => (show === 'open' ? true : show === 'owned' ? owned.includes(x.id) : fitted.includes(x.id)));
  const inCat = (c: ModuleCategory | 'all') => pool.filter((x) => c === 'all' || x.cat === c);
  const list = inCat(cat).filter((x) => gain === 'any' || GAINS.find((g) => g.id === gain)!.has(x));
  const sel = picked ? MODULE[picked] : (MODULE[fitted[0]] ?? list[0] ?? null);

  const pick = (id: ModuleId) => {
    setPicked(id);
    if (isNew(id)) p.onSeen(id);
  };
  /** Buy if need be, then into a slot (or in place of `out`). */
  const place = (id: ModuleId, out?: ModuleId) => {
    if (!owned.includes(id)) {
      const c = p.price('module', id);
      if (c === null || c > p.bank) return;
      p.onBuyModule(id, out);
      return;
    }
    if (out && out !== id) p.onSwap(out, id);
    else if (!fitted.includes(id)) p.onFit(id, true);
  };

  const dragStart = (id: ModuleId, from: 'bin' | 'slot') => (e: DragEvent) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDrag({ id, from });
    pick(id);
  };
  const allow = (e: DragEvent) => {
    if (drag) e.preventDefault();
  };
  const dropOnSlot = (out?: ModuleId) => (e: DragEvent) => {
    e.preventDefault();
    if (drag?.from === 'bin') place(drag.id, out);
    setDrag(null);
  };
  const dropOnBin = (e: DragEvent) => {
    e.preventDefault();
    if (drag?.from === 'slot') p.onFit(drag.id, false);
    setDrag(null);
  };

  const slotPrice = p.price('slot', 'line');
  const topTier = Math.max(...p.owned.products.map((id) => PRODUCTS.find((x) => x.id === id)!.tier));
  const nextText = next
    ? `${next.count} more ${next.count === 1 ? 'module unlocks' : 'modules unlock'} ${
        next.tier > topTier ? `when you tool up for ${PRODUCTS.find((x) => x.tier === next.tier)!.name}` : ''
      }${next.tier > topTier && next.runs > (p.owned.runs ?? 0) ? ' and ' : ''}${next.runs > (p.owned.runs ?? 0) ? `after ${next.runs} runs (${p.owned.runs ?? 0} so far)` : ''}.`
    : 'Every module has unlocked.';

  return (
    <div className={`floor modfloor ${drag ? `dragging from-${drag.from === 'bin' ? 'bin' : 'line'}` : ''}`} onDragEnd={() => setDrag(null)}>
      <section className="floor-belt">
        <header className="floor-head">
          <h3>🧩 Tool slots</h3>
          <span className="floor-count">
            <b>{fitted.length}</b> of <b>{slots}</b> in use · <b>{MAX_SLOTS}</b> at most
          </span>
          <span className={`floor-count ${power.over ? 'short' : ''}`} title="Modules draw power; generators, solar and substations supply it. Over the supply, the line browns out: fewer sets and more defects for every ⚡ over.">
            ⚡ <b>{power.draw}</b> / {power.supply}
            {power.over > 0 && ' brownout!'}
          </span>
          <span className="floor-count">
            upkeep <b>{money(upkeep)}</b> a week
          </span>
          <span className="floor-hint">{p.running ? 'Changes are on the line from next week.' : touch ? 'Tap a module, then its button.' : 'Drag a module onto a slot. Drag it out to take it off.'}</span>
        </header>
        <div className="belt modbelt" role="list" aria-label="Tool slots">
          {Array.from({ length: MAX_SLOTS }, (_, i) => {
            const id = fitted[i];
            const x = id ? MODULE[id] : null;
            const f = x ? work.find((w) => w.module.id === id) : null;
            if (x) {
              return (
                <button
                  key={i}
                  type="button"
                  role="listitem"
                  className={`tile modslot ${sel?.id === id ? 'sel' : ''} ${f && !f.active ? 'warn' : ''}`}
                  style={{ '--area': CAT_COLOUR[x.cat] } as CSSProperties}
                  draggable={!touch}
                  onDragStart={dragStart(id, 'slot')}
                  onDragOver={allow}
                  onDrop={dropOnSlot(id)}
                  onClick={() => pick(id)}
                  title={f && !f.active ? `${x.name}: does nothing without ${GROUP_LABEL[x.needs!]} in a slot` : x.name}
                >
                  <span className="tile-top">
                    <span className="step">{i + 1}</span>
                    {f && !f.active && <span className="kind">IDLE</span>}
                  </span>
                  <span className="tile-icon" aria-hidden>
                    {x.icon}
                  </span>
                  <span className="tile-name">{x.name}</span>
                </button>
              );
            }
            if (i < slots) {
              return (
                <div key={i} role="listitem" className="tile modslot socket empty" onDragOver={allow} onDrop={dropOnSlot()}>
                  <span className="tile-top">
                    <span className="step">{i + 1}</span>
                  </span>
                  <span className="tile-icon" aria-hidden>
                    ＋
                  </span>
                  <span className="tile-name">Empty slot</span>
                </div>
              );
            }
            if (i === slots) {
              const ok = slotPrice !== null && slotPrice <= p.bank;
              return (
                <button key={i} type="button" role="listitem" className="tile modslot socket buyslot" disabled={!ok} onClick={() => p.onBuy('slot', 'line')} title="Another tool slot on the line">
                  <span className="tile-top">
                    <span className="step">{i + 1}</span>
                  </span>
                  <span className="tile-icon" aria-hidden>
                    🔓
                  </span>
                  <span className="tile-name">Buy slot</span>
                  <span className="tile-foot">
                    <span className={ok ? 'price' : 'price short'}>{slotPrice === null ? '' : money(slotPrice)}</span>
                  </span>
                </button>
              );
            }
            return (
              <div key={i} role="listitem" className="tile modslot locked" aria-label="A slot not bought yet">
                <span className="tile-top">
                  <span className="step">{i + 1}</span>
                </span>
                <span className="tile-icon" aria-hidden>
                  🔒
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="floor-bin" onDragOver={allow} onDrop={dropOnBin}>
        <header className="floor-head mod-filters">
          <div className="bin-filter" role="group" aria-label="Category">
            <button type="button" className={cat === 'all' ? 'on' : ''} aria-pressed={cat === 'all'} onClick={() => setCat('all')}>
              All <span className="n">{inCat('all').length}</span>
            </button>
            {CATEGORIES.map((c) => {
              const n = inCat(c.id).length;
              return (
                <button key={c.id} type="button" className={cat === c.id ? 'on' : ''} aria-pressed={cat === c.id} disabled={n === 0} onClick={() => setCat(c.id)} title={c.blurb}>
                  {c.icon} {c.name} <span className="n">{n}</span>
                  {open.some((x) => x.cat === c.id && isNew(x.id)) && <span className="new-dot" aria-label="new" />}
                </button>
              );
            })}
          </div>
          <div className="bin-filter" role="group" aria-label="What it gives">
            <button type="button" className={gain === 'any' ? 'on' : ''} aria-pressed={gain === 'any'} onClick={() => setGain('any')}>
              Any gain
            </button>
            {GAINS.map((g) => (
              <button key={g.id} type="button" className={gain === g.id ? 'on' : ''} aria-pressed={gain === g.id} onClick={() => setGain(g.id)}>
                {g.icon} {g.label}
              </button>
            ))}
            <span className="sep" />
            {(['open', 'owned', 'fitted'] as const).map((s) => (
              <button key={s} type="button" className={show === s ? 'on' : ''} aria-pressed={show === s} onClick={() => setShow(s)}>
                {s === 'open' ? 'All unlocked' : s === 'owned' ? 'Owned' : 'In slots'}
              </button>
            ))}
          </div>
        </header>
        <div className="bin-grid modgrid">
          {list.length === 0 && <p className="bin-empty muted">Nothing here under these filters.</p>}
          {list.map((x) => {
            const have = owned.includes(x.id);
            const inSlot = fitted.includes(x.id);
            const c = have ? null : p.price('module', x.id);
            const ok = have || (c !== null && c <= p.bank);
            const fx = moduleEffects(x);
            const good = fx.find((e) => e.good);
            const bad = fx.find((e) => !e.good);
            return (
              <button
                key={x.id}
                type="button"
                className={`bin-card modcard ${ok ? '' : 'short'} ${sel?.id === x.id ? 'sel' : ''} ${inSlot ? 'inslot' : ''}`}
                style={{ '--area': CAT_COLOUR[x.cat] } as CSSProperties}
                draggable={!touch && ok && !inSlot}
                onDragStart={dragStart(x.id, 'bin')}
                onClick={() => pick(x.id)}
                onDoubleClick={() => place(x.id)}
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
                  </span>
                </span>
                <span className={`bc-price ${ok ? '' : 'short'}`}>{inSlot ? 'in slot' : have ? 'owned' : money(c ?? x.price)}</span>
              </button>
            );
          })}
        </div>
        <p className="mod-next muted small">🔒 {nextText}</p>
      </section>

      {sel ? <Inspector x={sel} {...p} /> : <aside className="floor-inspect" />}
    </div>
  );
}

function Inspector({ x, owned: o, bank, price, onBuyModule, onFit, onSwap, running }: ModulesProps & { x: LineModule }) {
  const plant = o.plant;
  const have = (plant.modules ?? []).includes(x.id);
  const fitted = plant.fitted ?? [];
  const inSlot = fitted.includes(x.id);
  const cost = have ? null : price('module', x.id);
  const block = inSlot ? null : fitBlock(plant, x.id);
  const fx = moduleEffects(x);
  const same = x.group ? fitted.find((f) => f !== x.id && MODULE[f]?.group === x.group) : undefined;
  const full = !inSlot && fitted.length >= slotsOf(plant);
  const idle = inSlot && !fittedOf(plant).find((f) => f.module.id === x.id)?.active;
  // Before and after: the line as it is, and with this module in (or out, if it is in).
  const before = figures(plant);
  const after = figures(inSlot ? { ...plant, fitted: fitted.filter((f) => f !== x.id) } : withIt(plant, x.id, same));
  const rows: [string, number | string, number | string, boolean | null][] = [
    ['Sets a week', before.sets, after.sets, after.sets > before.sets],
    ['Price of a set', money(before.price), money(after.price), after.price > before.price],
    ['Parts per set', `$${before.parts.toFixed(2)}`, `$${after.parts.toFixed(2)}`, after.parts < before.parts],
    ['Wages & upkeep a week', money(before.week), money(after.week), after.week < before.week],
    ['Process defects (week 1)', `${before.defects.toFixed(2)}%`, `${after.defects.toFixed(2)}%`, after.defects < before.defects],
    ['Operators needed', before.staff, after.staff, after.staff < before.staff],
    ['Power ⚡ used / supply', before.power, after.power, null],
  ];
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
            <span className="muted">{inSlot ? `in slot ${fitted.indexOf(x.id) + 1}` : have ? 'owned, not in a slot' : money(cost ?? x.price)}</span>
          </span>
        </div>
      </header>
      <div className="ins-body">
        <p className="ins-does">{x.text}</p>
        <div className="mod-fx">
          <h4>Gains</h4>
          <p>{fx.filter((e) => e.good).map((e) => <span key={e.text} className="fx good">{e.text}</span>)}</p>
          <h4>Costs</h4>
          <p>{fx.filter((e) => !e.good).map((e) => <span key={e.text} className="fx bad">{e.text}</span>)}</p>
        </div>
        {x.group && <p className="ins-note">One {x.group === 'erp' ? 'ERP' : x.group === 'mes' ? 'MES' : x.group === 'host' ? 'SECS/GEM host' : 'BI tool'} at a time.</p>}
        {x.needs && (
          <p className={`ins-note ${idle ? 'warn' : ''}`}>
            {idle ? '⚠️ Idle: ' : 'Needs '}
            {GROUP_LABEL[x.needs]} in a slot{idle ? ', so only its costs apply.' : '. Without one it does nothing but cost.'}
          </p>
        )}
        <div className="ins-actions">
          {!have && (
            <button type="button" className="primary" disabled={cost === null || cost > bank || (full && !same)} onClick={() => onBuyModule(x.id, same)}>
              Buy {same ? `and swap for ${MODULE[same].name}` : 'and fit'} · {money(cost ?? x.price)}
            </button>
          )}
          {have && !inSlot && !same && (
            <button type="button" className="primary" disabled={!!block} onClick={() => onFit(x.id, true)}>
              Put in a slot
            </button>
          )}
          {have && !inSlot && same && (
            <button type="button" className="primary" onClick={() => onSwap(same, x.id)}>
              Swap for {MODULE[same].name}
            </button>
          )}
          {inSlot && (
            <button type="button" onClick={() => onFit(x.id, false)}>
              Take out of its slot
            </button>
          )}
        </div>
        {!have && cost !== null && cost > bank && <p className="short small">You need {money(cost - bank)} more.</p>}
        {block && !same && have && <p className="muted small">{block}</p>}
        {full && !same && !inSlot && (
          <div className="mod-swap">
            <p className="muted small">Every slot is full. Swap it for:</p>
            {fitted.map((f) => (
              <button key={f} type="button" disabled={!have && (cost === null || cost > bank)} onClick={() => (have ? onSwap(f, x.id) : onBuyModule(x.id, f))}>
                {MODULE[f].icon} {MODULE[f].name}
              </button>
            ))}
          </div>
        )}
        <table className="mod-diff">
          <thead>
            <tr>
              <th />
              <th>Now</th>
              <th>{inSlot ? 'Without it' : 'With it'}</th>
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
        {running && <p className="muted small">Bought or moved now, it is on the line from next week.</p>}
        <p className="muted small">Line modules stay with the plant from run to run. You start with {START_SLOTS} slots.</p>
      </div>
    </aside>
  );
}
