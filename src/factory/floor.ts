// The factory floor as the player builds it: every place a station can stand
// on the line of a product (standing there or not), moving a bought station
// between the line and storage, and everything there is to say about a machine.
// No UI here: FloorPlan.tsx draws it, the tests check it.

import {
  AREA_LABEL, CLASS_LABEL, KAIZEN, KAIZENS, MATERIAL, PRODUCT, STATION, STATIONS, UPGRADES, WORKSHOP,
  type DefectClass, type KaizenId, type MaterialId, type ProductId, type Station, type StationId,
} from './content.ts';

/**
 * standard: comes with the product, always on the line.
 * installed: bought, on the line. stored: bought, taken off the line, free to put back.
 * socket: not bought yet; this is where it would stand.
 */
export type SlotState = 'standard' | 'installed' | 'stored' | 'socket';

export interface FloorSlot {
  station: Station;
  state: SlotState;
  /** Its place among the stations a set goes through now (1 = first); null when it is not on the line. */
  step: number | null;
}

/** Every station of the product's line for this board material, in process order, with what state it is in. */
export function floorSlots(product: ProductId, installed: readonly StationId[], stored: readonly StationId[], material: MaterialId = 'wood'): FloorSlot[] {
  const tier = PRODUCT[product].tier;
  let step = 0;
  return STATIONS.filter((s) => s.tier <= tier && (!s.materials || s.materials.includes(material))).map((station) => {
    const state: SlotState =
      station.price === undefined ? 'standard' : installed.includes(station.id) ? 'installed' : stored.includes(station.id) ? 'stored' : 'socket';
    const on = state === 'standard' || state === 'installed';
    return { station, state, step: on ? ++step : null };
  });
}

export interface Placement {
  installed: StationId[];
  stored: StationId[];
}

/**
 * Takes a bought station off the line into storage, or puts a stored one back. Null when that cannot be done:
 * a standard station cannot leave the line, and a station that was never bought cannot be placed (buy it).
 */
export function moveStation(p: Placement, id: StationId, to: 'line' | 'storage'): Placement | null {
  if (STATION[id]?.price === undefined) return null;
  if (to === 'storage') {
    if (!p.installed.includes(id)) return null;
    return { installed: p.installed.filter((x) => x !== id), stored: [...p.stored.filter((x) => x !== id), id] };
  }
  if (!p.stored.includes(id)) return null;
  // The line's order is the process order, whatever order things were bought in.
  const installed = STATIONS.filter((s) => s.id === id || p.installed.includes(s.id)).map((s) => s.id);
  return { installed, stored: p.stored.filter((x) => x !== id) };
}

export interface Catcher {
  station: Station;
  cls: DefectClass;
  /** Chance of catching that class, before upgrades. */
  pct: number;
  /** After the station on the line: a test before it never sees its faults. */
  downstream: boolean;
  onLine: boolean;
}

export interface Facts {
  kind: 'Process step' | 'Test station' | 'Process aid';
  /** What it is for, in a sentence. */
  role: string;
  /** process: the chance a set picks up a defect here in week 1. test: the chance it fails a good set. */
  base: number | null;
  /** process: what can go wrong here. */
  makes: { code: string; label: string; cls: string | null }[];
  /** test: what it catches, best first. */
  catches: { cls: DefectClass; label: string; pct: number }[];
  /** test: what it measures on every set. */
  readings: { name: string; limits: string }[];
  /** aid: the stations it helps and by how much. */
  helps: { stations: string[]; pct: number } | null;
  /** process: the tests that can catch this station's faults. */
  caughtBy: Catcher[];
  /** Classes of fault made here that no test on the line can catch: these reach customers. */
  uncovered: string[];
  parts: { what: string; cost: number } | null;
  /** Electronics are sealed in from here: faults in them can no longer be reworked. */
  seals: boolean;
  /** Board materials it is used for; null = all of them. */
  materials: string[] | null;
  /** Its machine and the three tiers it comes in. */
  machine: { name: string; cost: number; text: string }[] | null;
  /** What makes it better: improvements, process aids and upgrade cards that name it. */
  betterWith: { icon: string; name: string; text: string; kind: 'improvement' | 'aid' | 'card' }[];
}

const pctOf = (x: number) => Math.round(x * 100);

function limits(r: NonNullable<Station['readings']>[number]): string {
  const f = (v: number) => v.toFixed(r.dp);
  const unit = r.unit ? ` ${r.unit}` : '';
  if (r.lo !== null && r.hi !== null) return `${f(r.lo)} to ${f(r.hi)}${unit}`;
  if (r.lo !== null) return `at least ${f(r.lo)}${unit}`;
  if (r.hi !== null) return `at most ${f(r.hi)}${unit}`;
  return `about ${f(r.nom)}${unit}`;
}

/** Everything there is to say about a station, given what stands on the line. */
export function stationFacts(id: StationId, line: readonly StationId[] = []): Facts {
  const st = STATION[id];
  const order = new Map(STATIONS.map((s, i) => [s.id, i]));
  const at = order.get(id)!;
  const onLine = new Set(line);
  const kind = st.kind === 'process' ? 'Process step' : st.kind === 'test' ? 'Test station' : 'Process aid';
  const role =
    st.kind === 'process'
      ? 'Builds part of the set. Every set goes through it, and some pick up a defect here.'
      : st.kind === 'test'
        ? 'Checks every set for the kinds of fault it is built to find. A set it fails goes to rework. It builds nothing, and now and then it fails a good set.'
        : 'Makes other stations better. No set goes through it, and it cannot cause a defect.';

  const classes = [...new Set(st.defects.map((d) => d.cls).filter((c): c is DefectClass => !!c))];
  const caughtBy: Catcher[] =
    st.kind === 'process'
      ? STATIONS.filter((t) => t.kind === 'test' && t.covers)
          .flatMap((t) => classes.filter((c) => t.covers![c]).map((cls) => ({ station: t, cls, pct: pctOf(t.covers![cls]!), downstream: order.get(t.id)! > at, onLine: onLine.has(t.id) })))
          .filter((c) => c.downstream)
          .sort((a, b) => Number(b.onLine) - Number(a.onLine) || b.pct - a.pct)
      : [];
  const uncovered = st.kind === 'process' ? classes.filter((c) => !caughtBy.some((k) => k.cls === c && k.onLine)).map((c) => CLASS_LABEL[c]) : [];

  const betterWith: Facts['betterWith'] = [];
  if (st.kind !== 'aid') {
    for (const u of UPGRADES) {
      if (u.cut && (u.cut.stations?.includes(id) || u.cut.areas?.includes(st.area)) && st.kind === 'process') betterWith.push({ icon: u.icon, name: u.name, text: `${u.perLevel} a level`, kind: 'improvement' });
    }
    if (st.kind === 'test') {
      const fw = UPGRADES.find((u) => u.id === 'firmware');
      if (fw) betterWith.push({ icon: fw.icon, name: fw.name, text: `${fw.perLevel} a level`, kind: 'improvement' });
    }
    for (const a of STATIONS) {
      if (a.aids?.stations.includes(id)) betterWith.push({ icon: a.icon, name: a.name, text: `Its defects −${pctOf(1 - a.aids.mult)}%${onLine.has(a.id) ? ' (on the line)' : ''}`, kind: 'aid' });
    }
    for (const k of KAIZENS) {
      if (k.cut?.some((c) => c.stations?.includes(id) && c.mult < 1)) betterWith.push({ icon: k.icon, name: k.name, text: k.text, kind: 'card' });
    }
  }

  return {
    kind,
    role,
    base: st.kind === 'aid' ? null : st.baseDefect,
    makes: st.kind === 'process' ? st.defects.map((d) => ({ code: d.code, label: d.label, cls: d.cls ? CLASS_LABEL[d.cls] : null })) : [],
    catches: Object.entries(st.covers ?? {})
      .map(([cls, p]) => ({ cls: cls as DefectClass, label: CLASS_LABEL[cls as DefectClass], pct: pctOf(p!) }))
      .sort((a, b) => b.pct - a.pct),
    readings: (st.readings ?? []).map((r) => ({ name: r.name, limits: limits(r) })),
    helps: st.aids ? { stations: st.aids.stations.map((s) => STATION[s].name), pct: pctOf(1 - st.aids.mult) } : null,
    caughtBy,
    uncovered,
    parts: st.cost ? { what: st.parts ?? st.name, cost: st.cost } : null,
    seals: !!st.seals,
    materials: st.materials ? st.materials.map((m) => MATERIAL[m].name) : null,
    machine: WORKSHOP[id]?.tiers.map((t) => ({ ...t })) ?? null,
    betterWith,
  };
}

export interface CardEffect {
  text: string;
  /** Good for the plant, or the price of the card. */
  good: boolean;
}

const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;

/** What an upgrade card does, effect by effect, read from its numbers (so the chips on the card cannot disagree with the rules). */
export function cardEffects(id: KaizenId): CardEffect[] {
  const k = KAIZEN[id];
  const out: CardEffect[] = [];
  for (const c of k.cut ?? []) {
    const pct = Math.round((c.mult - 1) * 100);
    const names = [...(c.stations ?? []).map((s) => STATION[s].name), ...(c.areas ?? []).map((a) => AREA_LABEL[a])];
    const what = c.tests ? 'Tests failing good sets' : c.all ? 'All defects' : `${names.join(', ')} defects`;
    out.push({ text: `${what} ${signed(pct)}%`, good: c.mult < 1 });
  }
  if (k.detect) out.push({ text: `Tests catch ${signed(Math.round(k.detect * 100))}%`, good: k.detect > 0 });
  if (k.classDetect) out.push({ text: `${k.classDetect.classes.map((c) => CLASS_LABEL[c]).join(', ')} tests catch ${signed(Math.round(k.classDetect.add * 100))}%`, good: k.classDetect.add > 0 });
  if (k.rework) out.push({ text: `Rework saves ${signed(Math.round(k.rework * 100))}%`, good: k.rework > 0 });
  if (k.lotSize) out.push({ text: `${signed(k.lotSize)} ${Math.abs(k.lotSize) === 1 ? 'set' : 'sets'} a week`, good: k.lotSize > 0 });
  if (k.marginMult) out.push({ text: `Margin ${signed(Math.round((k.marginMult - 1) * 100))}%`, good: k.marginMult > 1 });
  if (k.returnMult) out.push({ text: `Returns cost ${signed(Math.round((k.returnMult - 1) * 100))}%`, good: k.returnMult < 1 });
  if (k.shutdown) out.push({ text: `Shutdown limit ${signed(k.shutdown)} ${Math.abs(k.shutdown) === 1 ? 'point' : 'points'}`, good: k.shutdown > 0 });
  return out;
}

/** A card with a price: at least one of its effects hurts. */
export const isTradeOff = (id: KaizenId) => cardEffects(id).some((e) => !e.good);
