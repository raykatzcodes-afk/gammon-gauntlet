// What a station offers in the line builder's inspector: which station stands in the step (the standard one or
// a rival), its upgrade paths (two choices a level), and the parts that can be bought for it. Everything a
// player can buy for a station is here, where they clicked it.

import { STATION, type StationId } from '../factory/content.ts';
import { moduleEffects, type CardEffect } from '../factory/floor.ts';
import { GROUP_LABEL, TRAIT, fitsStation, withTrait, type ModuleId } from '../factory/modules.ts';
import { MAX_COPIES, fitBlock, fittedCount, moduleUnlocks, needMet, nextTrait, partsOf, rivalUnlocks, slotsOf, weekFigures, type Owned, type Supplier } from '../factory/progress.ts';
import { NeedLink } from './Parts.tsx';
import { Have } from './Have.tsx';
import { RIVALS_OF, treeFor, type Rival, type RivalId } from '../factory/rivals.ts';
import { rivalAt, socketsAt, placedOf, type Plant } from '../factory/sim.ts';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
/** The week the inspector's before-and-after is taken at, as for the stations' worth. */
const WEEK = 10;

export interface StationShopProps {
  owned: Owned;
  bank: number;
  price: (kind: 'module' | 'rival' | 'tune', id: string) => number | null;
  onBuy: (kind: 'rival' | 'tune', id: string) => void;
  onBuyPart: (id: ModuleId, at: string) => void;
  onFit: (uid: string, at: string | null) => void;
  onChooseRival: (station: StationId, rival: RivalId | null) => void;
  onPickPart: (id: ModuleId, uid?: string) => void;
  /** Goes to the part that supplies a layer a part needs (an MES, a host...). */
  onNeed: (s: Supplier) => void;
}

function Chips({ fx }: { fx: CardEffect[] }) {
  return (
    <span className="chips-inline">
      {fx.map((e) => (
        <span key={e.text} className={`fx ${e.good ? 'good' : 'bad'}`}>
          {e.text}
        </span>
      ))}
    </span>
  );
}

/** What a change does to week 10 of this line, in dollars and in failing sets. */
function Delta({ before, after }: { before: Plant; after: Plant }) {
  const a = weekFigures(before, WEEK);
  const b = weekFigures(after, WEEK);
  const d = b.value - a.value;
  const f = b.failPct - a.failPct;
  return (
    <span className={`delta ${d >= 0 ? 'up' : 'down'}`} title={`Week ${WEEK} of a run on this line: what a week clears, and the share of sets that fail`}>
      {d >= 0 ? '+' : '−'}
      {money(Math.abs(d))}/wk · fails {f <= 0 ? '' : '+'}
      {f.toFixed(1)} pts
    </span>
  );
}

export function StationShop({ sp, at }: { sp: StationShopProps; at: StationId }) {
  const o = sp.owned;
  const plant = o.plant;
  const st = STATION[at];
  const rivals = RIVALS_OF[at] ?? [];
  const { open } = rivalUnlocks(o);
  const openSet = new Set(open.map((x) => x.id));
  const cur = rivalAt(plant, at);
  const tree = treeFor(st);
  const tune = plant.tune?.[at] ?? '';
  const owns = (x: Rival) => (plant.rivals ?? []).includes(x.id);

  // Parts for this station: those open that could sit here, and copies on the shelf that fit.
  const n = socketsAt(plant, at);
  const here = placedOf(plant).filter((p) => p.at === at).length;
  const full = fittedCount(plant) >= slotsOf(plant);
  const parts = (() => {
    const unl = moduleUnlocks(o).open.filter((x) => x.scope === 'station');
    const probe = (id: ModuleId): Plant => ({ ...plant, parts: [...partsOf(plant), { uid: '?', id, trait: 'standard' }] });
    return unl
      .map((x) => {
        if (!fitsStation(x, st)) return null;
        const blocked = fitBlock(probe(x.id), '?', at);
        const shelf = partsOf(plant).find((p) => p.id === x.id && !p.at);
        const fitted = partsOf(plant).find((p) => p.id === x.id && p.at === at);
        return { x, shelf, blocked, fitted };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      // What is fitted here first, then what is on the shelf, then the rest by price.
      .sort((a, b) => Number(!!b.fitted) - Number(!!a.fitted) || Number(!!b.shelf) - Number(!!a.shelf) || (sp.price('module', a.x.id) ?? 1e9) - (sp.price('module', b.x.id) ?? 1e9));
  })();

  return (
    <div className="station-shop">
      {rivals.length > 0 && (
        <section className="ss-rivals">
          <h4>
            Which station stands here <span className="muted">· swap any week, free once bought</span>
          </h4>
          <ul>
            <li className={!cur ? 'on' : ''}>
              <span className="ss-name">
                {st.icon} {st.name} <span className="muted small">(standard)</span>
              </span>
              <span className="muted small">What the line came with.</span>
              {cur ? (
                <>
                  <Have state="shelf">Owned · not in use</Have>
                  <button type="button" className="mini" onClick={() => sp.onChooseRival(at, null)}>
                    Use it
                  </button>
                </>
              ) : (
                <Have state="on">✓ In use</Have>
              )}
            </li>
            {rivals.map((x) => {
              const mine = owns(x);
              const isOpen = openSet.has(x.id);
              const price = sp.price('rival', x.id);
              const after: Plant = { ...plant, rivals: [...new Set([...(plant.rivals ?? []), x.id])], chosen: { ...plant.chosen, [at]: x.id } };
              return (
                <li key={x.id} className={`${cur?.id === x.id ? 'on' : ''} ${isOpen ? '' : 'locked'}`}>
                  <span className="ss-name">
                    {x.icon} {x.name}
                  </span>
                  {isOpen ? (
                    <>
                      <span className="small">{x.text}</span>
                      <Chips fx={moduleEffects(x)} />
                      {cur?.id !== x.id && <Delta before={plant} after={after} />}
                      {cur?.id === x.id ? (
                        <Have state="on">✓ In use</Have>
                      ) : mine ? (
                        <>
                          <Have state="shelf">Owned · not in use</Have>
                          <button type="button" className="mini" onClick={() => sp.onChooseRival(at, x.id)}>
                            Use it
                          </button>
                        </>
                      ) : (
                        <button type="button" className="mini" disabled={price === null || price > sp.bank} onClick={() => sp.onBuy('rival', x.id)}>
                          Buy {price === null ? '' : money(price)}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="muted small">🔒 Opens after {x.runs} finished {x.runs === 1 ? 'run' : 'runs'}.</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="ss-tree">
        <h4>
          Upgrades <span className="muted">· one path a level; pay again to switch</span>
        </h4>
        <ol>
          {tree.map((l, i) => {
            const reached = i <= tune.length;
            return (
              <li key={l.level} className={reached ? '' : 'locked'}>
                <span className="ss-lvl">Lv {l.level}</span>
                {([l.a, l.b] as const).map((path) => {
                  const mine = tune[i] === path.key;
                  const id = `${at}:${l.level}${path.key}`;
                  const price = sp.price('tune', id);
                  const after: Plant = { ...plant, tune: { ...plant.tune, [at]: tune.slice(0, i) + path.key + tune.slice(i + 1) } };
                  return (
                    <div key={path.key} className={`ss-path ${mine ? 'on' : ''}`}>
                      <b>
                        {path.icon} {path.name}
                      </b>
                      <span className="small muted">{path.text}</span>
                      <Chips fx={moduleEffects(path.fx)} />
                      {mine ? (
                        <Have state="on">✓ Installed</Have>
                      ) : reached ? (
                        <>
                          <Delta before={plant} after={after} />
                          <button type="button" className="mini" disabled={price === null || price > sp.bank} onClick={() => sp.onBuy('tune', id)}>
                            {tune[i] ? 'Switch' : 'Buy'} {price === null ? '' : money(price)}
                          </button>
                        </>
                      ) : null}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ol>
      </section>

      {st.kind !== 'aid' && (
        <section className="ss-parts">
          <h4>
            Parts for this station{' '}
            <span className="muted">
              · {here} of {n} {n === 1 ? 'socket' : 'sockets'} used{full ? ' · the line carries all it can: buy capacity' : ''}
            </span>
          </h4>
          {parts.length === 0 && <p className="muted small">No part open for this station yet: more unlock as runs finish and products are tooled.</p>}
          <ul>
            {parts.slice(0, 12).map(({ x, shelf, blocked, fitted }) => {
              const trait = fitted?.trait ?? shelf?.trait ?? nextTrait(o, x.id);
              const price = sp.price('module', x.id);
              const copies = partsOf(plant).filter((p) => p.id === x.id).length;
              const after: Plant = { ...plant, slots: 99, parts: [...partsOf(plant).filter((p) => p.uid !== shelf?.uid), { uid: '?', id: x.id, trait, at }] };
              return (
                <li key={x.id} className={fitted ? 'on' : ''}>
                  <button type="button" className="linkish ss-name" onClick={() => sp.onPickPart(x.id, fitted?.uid ?? shelf?.uid)}>
                    {x.icon} {x.name}
                  </button>
                  {trait !== 'standard' && <span className={`trait t-${trait}`} title={TRAIT[trait].text}>{TRAIT[trait].icon} {TRAIT[trait].name}</span>}
                  <Chips fx={moduleEffects(withTrait(x, trait)).slice(0, 3)} />
                  {!fitted && !blocked && <Delta before={plant} after={after} />}
                  {x.needs && needMet(plant, x) === false && (
                    <span className="need-row small">
                      Needs {GROUP_LABEL[x.needs]} in the plant row: <NeedLink o={o} group={x.needs} onGo={sp.onNeed} price={(id) => sp.price('module', id)} />
                    </span>
                  )}
                  {fitted ? (
                    <>
                      <Have state="on">✓ Fitted here</Have>
                      <button type="button" className="mini" onClick={() => sp.onFit(fitted.uid, null)} title="Back on the shelf (free to fit again)">
                        Take off
                      </button>
                    </>
                  ) : blocked ? (
                    <span className="muted small">{blocked}</span>
                  ) : shelf ? (
                    <>
                      <Have state="shelf">Owned · on shelf</Have>
                      <button type="button" className="mini" onClick={() => sp.onFit(shelf.uid, at)}>
                        Fit it here
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="mini"
                      disabled={price === null || price > sp.bank || copies >= MAX_COPIES}
                      onClick={() => sp.onBuyPart(x.id, at)}
                    >
                      Buy & fit {price === null ? '' : money(price)}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {parts.length > 12 && <p className="muted small">{parts.length - 12} more in the 🧩 Parts drawer (📍 Fits here).</p>}
        </section>
      )}
    </div>
  );
}
