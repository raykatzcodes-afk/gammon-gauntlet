// A part fitted to a station (src/factory/modules.ts), on the 3D line: a small working gadget of its own going
// round the machine, under the part's shop icon. Every category has its gadget (a gear for tooling, a lens and beam
// for patterning, a plasma jar for etch...), and every part its own colour, speed and particles, taken from its
// id, so two parts never look the same and a newly fitted one always adds something new to watch.

import type * as THREE from 'three';
import { BLACK, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, MET, ORANGE, PINK, PURPLE, RED, STEEL, WHITE, YEL, type FxKind, type Kit } from './rig.ts';

/** A fitted part, as the 3D line needs it. A bare icon is drawn with the plain gadget. */
export interface PartLook {
  icon: string;
  /** Its category (modules.ts ModuleCategory). */
  cat?: string;
  id?: string;
}

/** A small, even hash of a part's id: its colour, speed and particles come from this. */
export function charmSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

const HUES = [CYAN, PINK, GREEN, ORANGE, PURPLE, YEL, RED, 0x4aff8a, 0x8fe9ff, 0xff9d5c, 0xb48cff, WHITE] as const;

/** What a part's gadget looks like: decided by its id alone, so it is the same every time. */
export function charmStyle(part: PartLook): { colour: number; speed: number; variant: number; cat: string } {
  const h = charmSeed(part.id ?? part.icon);
  return { colour: HUES[h % HUES.length], speed: 0.6 + ((h >>> 8) % 11) / 10, variant: (h >>> 16) % 3, cat: part.cat ?? 'plain' };
}

/** A gadget: built at the kit's origin, it gives back its pieces to be hung on the ring. */
type Gadget = (k: Kit, c: number, speed: number, v: number) => THREE.Object3D[];
const pick = <T,>(v: number, ...of: T[]) => of[v % of.length];

export const CHARMS: Record<string, Gadget> = {
  // Tooling: a brass gear turning, throwing a spark when a set lands.
  tool: (k, c, s, v) => {
    const gear = k.gear(MET(pick(v, BRASS, STEEL, 0xb87333)), 0.085, 0, 0, 0, 'z', 2.2 * s, 6 + v * 2);
    return [gear, k.s(GLOW(c, 1.4), 0.018, 0, 0, 0.04), k.fx(pick<FxKind>(v, 'spark', 'chip', 'spark'), 6, 0, -0.05, 0, { c, work: true })];
  },
  // Patterning: a lens over a beam of light.
  litho: (k, c, s, v) => {
    const lens = k.throb(k.s(GLASS(c, 0.55), 0.06, 0, 0, 0, 0.6), 0.12, 0.7 * s);
    const scan = k.g(0, 0, 0, k.beam(c, 0.34, 0, -0.2, 0, 'y', 0.008 + v * 0.003));
    k.swing(scan, 'z', 0.25 + v * 0.1, 0.5 * s);
    return [lens, scan, k.t0(MET(STEEL), 0.065, 0.008, 0, 0, 0, 'y'), k.fx('glint', 1.2 * s, 0, -0.36, 0, { c })];
  },
  // Etch and finish: a jar of something that glows, bubbles or smokes.
  etch: (k, c, s, v) => [
    k.c(GLASS(c, 0.3), 0.055, 0.13, 0, 0, 0),
    k.c(MET(STEEL), 0.06, 0.016, 0, 0.073, 0),
    k.c(MET(STEEL), 0.06, 0.016, 0, -0.073, 0),
    k.throb(k.s(GLOW(c, 1.8), 0.028, 0, -0.02, 0), 0.3, 1.1 * s),
    k.fx(pick<FxKind>(v, 'fire', 'bubble', 'smoke'), 2.5 * s, 0, 0.02, 0, { c }),
  ],
  // Metrology: a dial and a laser line sweeping.
  metro: (k, c, s, v) => {
    const sweep = k.g(0, -0.06, 0, k.beam(pick(v, RED, GREEN, CYAN), 0.26, 0, -0.13, 0, 'y', 0.006));
    k.swing(sweep, 'x', 0.5, 0.9 * s);
    return [k.gauge(0, 0.01, 0, 0.5 * s, 0.065, c), sweep];
  },
  // Test and probe: a probe that comes down on every set, under a lamp.
  test: (k, c, s, v) => {
    const probe = k.g(0, 0, 0, k.c(MET(STEEL), 0.012, 0.14, 0, -0.07, 0), k.s(GLOW(c, 1.6), 0.02, 0, -0.145, 0));
    k.strike(probe, 0.1);
    return [k.b(DARK, 0.12, 0.04, 0.08, 0, 0.02, 0), probe, k.lamp(pick(v, GREEN, c, YEL), 0.022, 0.04, 0.055, 0, 1.5 * s), k.fx('zap', 5, 0, -0.16, 0, { c, work: true })];
  },
  // Automation: a carrier running to and fro on a rail.
  amhs: (k, c, s, v) => {
    const car = k.g(0, 0, 0, k.b(c, 0.07, 0.05, 0.06, 0, -0.035, 0), k.s(GLOW(YEL, 1.4), 0.012, 0.03, -0.03, 0.032));
    k.bob(car, 'x', 0.09, 0.5 * s);
    return [k.b(MET(STEEL), 0.28, 0.014, 0.022, 0, 0, 0), car, ...(v ? [k.fxOn(car, 'glint', 0.8, { c })] : [])];
  },
  // Quality systems: a ring that turns and pulses, with a green lamp.
  quality: (k, c, s, v) => [
    k.spin(k.t0(GLOW(c, 1.2), 0.07, 0.009, 0, 0, 0, 'z'), 'y', 1.4 * s),
    k.lamp(GREEN, 0.026, 0, 0, 0, 0.8 * s),
    k.wave(pick(v, GREEN, c, WHITE), 0, 0, 0, 'y', 0.5 * s, 2, 0.22),
  ],
  // Software: a screen that flickers and gives off bits.
  software: (k, c, s, v) => [k.b(BLACK, 0.16, 0.115, 0.016, 0, 0, -0.012), k.panel(c, 0.14, 0.095, 0, 0, 0, 2 + v), k.fx('bit', 2 * s, 0, 0.07, 0, { c })],
  // Facilities: a fan pushing clean, cold air.
  fab: (k, c, s, v) => [k.t0(MET(STEEL), 0.085, 0.01, 0, 0, 0, 'y'), k.fan(WHITE, 0.075, 0, 0, 0, 'y', 7 * s, 3 + v), k.fx(pick<FxKind>(v, 'snow', 'mist', 'steam'), 2 * s, 0, -0.05, 0, { c })],
  // Experimental: a core inside rings turning on two axes, crackling.
  scifi: (k, c, s, v) => [
    k.throb(k.s(GLOW(c, 2.2), 0.034, 0, 0, 0), 0.35, 1.3 * s),
    k.spin(k.t0(GLOW(pick(v, PURPLE, CYAN, PINK), 1.3), 0.075, 0.006, 0, 0, 0, 'x'), 'y', 2.4 * s),
    k.spin(k.t0(GLOW(c, 1.3), 0.095, 0.005, 0, 0, 0, 'z'), 'x', -1.7 * s),
    k.fx('zap', 2.5 * s, 0, 0, 0, { c }),
  ],
  // A part with no category given: a plain glowing ring.
  plain: (k, c, s) => [k.spin(k.t0(GLOW(c, 1.2), 0.06, 0.008, 0, 0, 0, 'x'), 'y', 1.5 * s), k.s(GLOW(c, 1.6), 0.02, 0, 0, 0)],
};

/** How many parts are drawn round one machine. */
export const MAX_CHARMS = 8;

/** Hangs the fitted parts round a machine: each gadget under its icon, the whole ring turning slowly. */
export function fitCharms(k: Kit, parts: readonly (string | PartLook)[]): void {
  const list = parts.slice(0, MAX_CHARMS).map((p) => (typeof p === 'string' ? { icon: p } : p));
  if (!list.length) return;
  const ring = k.g(0, 1.22, 0);
  list.forEach((part, i) => {
    const a = (i / list.length) * Math.PI * 2;
    const style = charmStyle(part);
    const kids = (CHARMS[style.cat] ?? CHARMS.plain)(k, style.colour, style.speed, style.variant);
    const charm = k.g(0, 0, 0, ...kids, k.sign(part.icon, 0.13, 0, 0.17, 0));
    charm.position.set(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6);
    // Each one rides up and down in its own time, so a full ring ripples.
    k.bob(charm, 'y', 0.03, 0.35 + style.speed * 0.2, i * 1.3);
    ring.add(charm);
  });
  k.spin(ring, 'y', 0.45);
}
