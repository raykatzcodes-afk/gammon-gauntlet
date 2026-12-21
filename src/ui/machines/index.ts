// Every station's machine, and what is fitted to it: `buildMachine` gives the kit the 3D line puts on a station's
// bed, built for the plant as it stands (the machine's Mk, the week's build spec and material, the improvements
// bought, the upgrade path taken, the rival standing in, the parts fitted).

import {
  GIGA, OPTION, SLOTS, STANDARD, UPGRADES, WORKSHOP,
  type GigaId, type Levels, type MaterialId, type Mk, type Spec, type Station, type UpgradeId,
} from '../../factory/content.ts';
import { BOARD } from './board.ts';
import { ELECTRONICS } from './electronics.ts';
import { FAB } from './fab.ts';
import { RUGGED } from './rugged.ts';
import { GIGA_PROPS, optionProp, UPGRADE_HOSTS, UPGRADE_PROPS } from './extras.ts';
import { fitCharms, type PartLook } from './charms.ts';
import { CYAN, GLASS, GLOW, Kit, MET, ORANGE, YEL, type Build } from './rig.ts';

export { Kit, FX, type FxKind, type FxOpts, type FxSink } from './rig.ts';
export { OPTION_COLOURS, STOCK } from './board.ts';
export { OPTION_BURST, OPTION_PROPS, UPGRADE_PROPS, UPGRADE_HOSTS, GIGA_PROPS } from './extras.ts';
export { CHARMS, MAX_CHARMS, charmStyle, fitCharms, type PartLook } from './charms.ts';

/** A machine for every station on the line, by station id. */
export const MACHINES: Record<string, Build> = { ...FAB, ...BOARD, ...ELECTRONICS, ...RUGGED };

/** What the plant looks like this week: everything the machines are dressed from. */
export interface PlantLook {
  mk: Mk;
  levels: Levels;
  spec: Spec;
  material: MaterialId;
  giga: readonly GigaId[];
  /** The upgrade path bought at each station: 'a' and 'b' for each level ('ab' = level 1 path a, level 2 path b). */
  tune: Partial<Record<string, string>>;
  /** The icon of the rival standing in at a station. */
  rival: Partial<Record<string, string>>;
  /** The parts fitted to each station (a bare icon is drawn with the plain gadget). */
  parts: Partial<Record<string, readonly (string | PartLook)[]>>;
  /** Dollars spent on each station (glory.ts): the gold trim and the celebration when something is installed scale with it. */
  worth?: Partial<Record<string, number>>;
  /** The icons of the upgrade cards picked this run. */
  cards: readonly string[];
}

export const NO_LOOK: PlantLook = { mk: {}, levels: {}, spec: {}, material: 'wood', giga: [], tune: {}, rival: {}, parts: {}, cards: [] };

/** The part slot each station makes, if any. */
const SLOT_AT: Record<string, (typeof SLOTS)[number]> = Object.fromEntries(SLOTS.map((s) => [s.station, s]));

/** The station on this line that carries each improvement's prop. */
export function upgradeHosts(route: readonly Station[]): Partial<Record<string, UpgradeId[]>> {
  const on = new Set(route.map((s) => s.id));
  const out: Partial<Record<string, UpgradeId[]>> = {};
  for (const u of UPGRADES) {
    const host = (UPGRADE_HOSTS[u.id] ?? []).find((id) => on.has(id));
    if (host) (out[host] ??= []).push(u.id);
  }
  return out;
}

/**
 * The machines are measured for a bed 1.02 across (an aid's: 0.62) and drawn this much bigger, on a bed that much
 * wider, so they read at a glance from across the floor.
 */
export const MACHINE_SCALE = 1.3;
/** The bed a station's machine stands on (an aid's is small). "plan" is the side its machine was measured for. */
export const bedOf = (st: Pick<Station, 'kind'>) => (st.kind === 'aid' ? { size: 0.78, height: 0.22, plan: 0.62 } : { size: 1.26, height: 0.34, plan: 1.02 });

/**
 * Builds a station's machine. `hosted` is the improvements whose prop stands here (upgradeHosts), `colour` its
 * area's colour and `seed` a number that sets its clock apart from its neighbours'.
 */
export function buildMachine(st: Station, look: PlantLook, colour: number, seed: number, hosted: readonly UpgradeId[] = []): Kit {
  const bed = bedOf(st);
  const k = new Kit(-(bed.height + 0.04) / MACHINE_SCALE, bed.plan / 2, seed);
  const mk = Math.max(1, Math.min(3, look.mk[st.id] ?? 1));
  const spec: Record<string, string> = { ...STANDARD, ...look.spec };
  const build = MACHINES[st.id];
  if (build) build(k, { mk, mat: look.material, spec, col: colour });
  else {
    // A station nobody has drawn yet: its icon on a post, so the line still shows what it is.
    k.b(colour, 0.04, 0.7, 0.04, 0, 0.35, -0.3);
    k.bob(k.sign(st.icon, 0.34, 0, 0.9, -0.3), 'y', 0.04, 0.5);
  }
  const S = k.S;

  // Every bed is dressed the same way, so the line reads as one plant: rollers that carry the set across, hazard
  // stripes along the front, bolts at the corners and a stack light at the back.
  if (st.kind !== 'aid') {
    for (let i = 0; i < 9; i++) k.c(MET(i % 2 ? 0x9aa3ad : 0x7d8791), 0.022, 0.5, -0.4 + i * 0.1, 0.012, 0, 'z');
    // A gleam that runs along the rollers the way the set goes.
    const gleam = k.b(GLASS(0xffffff, 0.3), 0.05, 0.004, 0.5, 0, 0.036, 0);
    k.on((t) => (gleam.position.x = (((t * 0.6 + seed * 0.37) % 1) - 0.5) * 0.84));
    for (const z of [-0.27, 0.27]) k.b(0x39424c, 0.92, 0.03, 0.02, 0, 0.015, z);
    for (let i = 0; i < 6; i++) k.b(YEL, 0.085, 0.012, 0.03, -0.4675 + i * 0.17, 0.004, S - 0.02);
    k.b(0x17191c, 1, 0.01, 0.03, 0, 0.003, S - 0.02);
  }
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) k.c(MET(0xb8c0c8), 0.014, 0.012, x * (S - 0.03), 0.006, z * (S - 0.03));
  // The stack light: green while it runs, amber in step with the work.
  k.b(0x4a5059, 0.016, 0.34, 0.016, -S + 0.03, 0.17, -S + 0.03);
  k.s(0x7a2f2a, 0.022, -S + 0.03, 0.37, -S + 0.03);
  k.s(0x8a742a, 0.022, -S + 0.03, 0.415, -S + 0.03);
  k.lamp(0x4cb05b, 0.022, -S + 0.03, 0.46, -S + 0.03, 0.7, seed);

  // The machine's Mk: gold chevrons on the front of the bed.
  if (WORKSHOP[st.id]) {
    for (let i = 0; i < mk; i++) {
      const v = k.g(-S + 0.1 + i * 0.09, k.F + 0.17, S + 0.006, k.b(GLOW(YEL, 0.9), 0.012, 0.07, 0.01, -0.02, 0, 0), k.b(GLOW(YEL, 0.9), 0.012, 0.07, 0.01, 0.02, 0, 0));
      v.children[0].rotation.z = -0.6;
      v.children[1].rotation.z = 0.6;
    }
  }
  // The upgrade path bought here: a lamp for each level, orange for path a, blue for path b.
  [...(look.tune[st.id] ?? '')].forEach((p, i) => k.s(GLOW(p === 'a' ? ORANGE : CYAN), 0.026, S - 0.08 - i * 0.07, k.F + 0.17, S + 0.01));

  // The week's part option, at the station that makes that part.
  const slot = SLOT_AT[st.id];
  if (slot) {
    const id = spec[slot.id];
    if (OPTION[id]) optionProp(k, id, OPTION[id].icon);
  }
  // The improvements whose prop stands here, along the bed's front edge from the right.
  hosted.forEach((u, i) => {
    const level = Math.min(5, look.levels[u] ?? 0);
    if (level > 0) UPGRADE_PROPS[u]?.(k, 0.36 - i * 0.24, 0.42, level);
  });
  // Every improvement that cuts this station's defects: a row of small lamps on the bed's side, one a level.
  let row = 0;
  for (const u of UPGRADES) {
    const level = Math.min(5, look.levels[u.id] ?? 0);
    const cuts = u.cut && ((u.cut.stations ?? []).includes(st.id) || (u.cut.areas ?? []).includes(st.area));
    if (!level || !(cuts || (u.id === 'firmware' && st.kind === 'test'))) continue;
    for (let i = 0; i < level; i++) k.s(GLOW(TINT[u.id] ?? YEL), 0.016, S + 0.008, k.F + 0.1 + row * 0.06, S - 0.08 - i * 0.05);
    row++;
  }
  // A rival standing in: its icon turning over the machine, on a brass ring.
  const rival = look.rival[st.id];
  if (rival) {
    const halo = k.g(0, 1.42, -0.3, k.t0(MET(0xc9a23a), 0.17, 0.012, 0, 0, 0, 'y'));
    k.spin(halo, 'y', 1);
    k.bob(k.sign(rival, 0.26, 0, 1.44, -0.3), 'y', 0.03, 0.6);
  }
  // The parts fitted here: each a working gadget of its own, going round the machine (charms.ts).
  fitCharms(k, look.parts[st.id] ?? []);
  // The first frame's poses, before anything moves.
  k.tick(0, 0, null);
  return k;
}

/** A lamp colour for each improvement. */
const TINT: Record<string, number> = {
  sourcing: 0x9a6a3a, cnc: 0xf08a2c, carving: 0xd9c98a, finishing: 0xff6fb1, assembly: 0x9b6cff, pieces: 0xffffff, firmware: 0x35d6e0,
  quality: 0x3fd06a, packaging: 0xb98a4a, lean: 0xf5c542, electronics: 0x4aff8a, sealing: 0x3b8bea, mechatronics: 0xe2574a,
};

/** A giga project's landmark, ready to stand on the floor. */
export function buildGiga(id: GigaId, seed: number): Kit {
  const k = new Kit(0, 0.8, seed);
  GIGA_PROPS[id]?.(k);
  k.bob(k.sign(GIGA[id].icon, 0.3, 0, 2.3, 0), 'y', 0.05, 0.4);
  k.tick(0, 0, null);
  return k;
}
