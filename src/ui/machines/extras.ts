// What stands on a machine besides the machine: the part option picked for the week (a small rig of its own at the
// station that makes that part), the plant improvements bought (one prop each, growing with its level), and the giga
// projects (buildings behind the line). Built from the kit in rig.ts.

import { BLACK, BLUE, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, IRON, lit, MET, ORANGE, PINK, PURPLE, RED, STEEL, TAU, WHITE, WOOD, YEL, type FxKind, type Kit } from './rig.ts';
import { OPTION_COLOURS } from './board.ts';

/** A corner prop: built round (x, z) on the bed, low, so the lane stays clear. */
type Prop = (k: Kit, x: number, z: number, a: number, b: number) => void;

/** What a set gives off as it takes each option on (Stage3D bursts it at the slot's station). */
export const OPTION_BURST: Record<string, FxKind> = {
  pt_spray: 'mist', pt_screen: 'drop', pt_veneer: 'chip', pt_uv: 'glint', pt_stone: 'glint',
  fin_lacquer: 'mist', fin_oil: 'drop', fin_poly: 'bubble', fin_cerakote: 'smoke', fin_piano: 'glint',
  ch_acrylic: 'chip', ch_wood: 'chip', ch_urea: 'steam', ch_alu: 'spark', ch_pearl: 'glint',
  di_acrylic: 'chip', di_precision: 'glint', di_brass: 'spark', di_gem: 'glint',
  hw_brass: 'spark', hw_steel: 'spark', hw_stainless: 'glint', hw_magnetic: 'zap', hw_titanium: 'fire',
  ln_felt: 'chip', ln_cork: 'chip', ln_suede: 'snow', ln_leather: 'chip',
};

export const OPTION_PROPS: Record<string, Prop> = {
  // ---- points ----
  pt_spray: (k, x, z, a, b) => {
    for (const [dx, c] of [[-0.05, a], [0.05, b]] as const) {
      k.c(c, 0.03, 0.12, x + dx, 0.06, z);
      k.c(WHITE, 0.012, 0.03, x + dx, 0.135, z);
      k.fx('mist', 1.5, x + dx, 0.16, z, { c, d: [0, 0.6, -0.5] });
    }
  },
  pt_screen: (k, x, z, a) => {
    k.b(WOOD, 0.2, 0.02, 0.012, x, 0.1, z - 0.06);
    k.b(WOOD, 0.2, 0.02, 0.012, x, 0.1, z + 0.06);
    k.b(GLASS(0xffffff, 0.4), 0.2, 0.004, 0.12, x, 0.1, z);
    k.bob(k.b(a, 0.02, 0.05, 0.12, x, 0.13, z), 'x', 0.08, 0.8);
  },
  pt_veneer: (k, x, z, a, b) => {
    for (let i = 0; i < 5; i++) k.swing(k.g(x - 0.08, 0.02 + i * 0.012, z, k.b(i % 2 ? a : b, 0.18, 0.006, 0.08, 0.09, 0, 0)), 'y', 0.25, 0.4, i);
    k.fx('chip', 1, x, 0.1, z, { c: b });
  },
  pt_uv: (k, x, z) => {
    k.b(DARK, 0.2, 0.03, 0.05, x, 0.16, z);
    k.throb(k.b(GLOW(0x9b4cff, 2.5), 0.18, 0.012, 0.04, x, 0.14, z), 0.1, 3);
    [0xff3a3a, 0xf5e642, 0x4aff8a, 0x4a7aff].forEach((c, i) => k.b(GLOW(c, 1), 0.04, 0.006, 0.08, x - 0.07 + i * 0.045, 0.004, z));
    for (const dx of [-0.09, 0.09]) k.b(IRON, 0.012, 0.16, 0.012, x + dx, 0.08, z);
    k.fx('glint', 2, x, 0.06, z, { c: [0x9b4cff, 0xff3a3a, 0x4aff8a] });
  },
  pt_stone: (k, x, z, a, b) => {
    for (let i = 0; i < 4; i++) k.throb(k.k(MET(i % 2 ? a : b), 0.035, 0.12, x - 0.08 + i * 0.055, 0.06, z), 0.08, 0.8, i);
    k.fx('glint', 2.5, x, 0.12, z, { c: [a, 0xffffff] });
  },
  // ---- finish ----
  fin_lacquer: (k, x, z, a) => {
    k.c(MET(STEEL), 0.045, 0.1, x, 0.05, z);
    k.c(a, 0.04, 0.01, x, 0.105, z);
    k.swing(k.g(x, 0.11, z, k.b(WOOD, 0.012, 0.14, 0.012, 0.03, 0.06, 0)), 'z', 0.4, 0.7);
    k.fx('drop', 1.2, x + 0.06, 0.12, z, { c: a });
  },
  fin_oil: (k, x, z, a) => {
    k.c(GLASS(a, 0.7), 0.04, 0.1, x - 0.04, 0.05, z);
    k.c(BRASS, 0.02, 0.03, x - 0.04, 0.115, z);
    const rag = k.s(0xf0e6d2, 0.04, x + 0.05, 0.03, z, 0.5);
    k.bob(rag, 'x', 0.04, 1.2);
    k.fx('glint', 1, x + 0.05, 0.05, z, { c: a });
  },
  fin_poly: (k, x, z, a, b) => {
    k.c(a, 0.035, 0.1, x - 0.05, 0.05, z);
    k.c(b, 0.035, 0.1, x + 0.05, 0.05, z);
    k.spin(k.g(x, 0.16, z, k.t0(GLOW(a, 1), 0.04, 0.008, 0, 0, 0, 'y', 4.5)), 'y', 5);
    k.fx('bubble', 2, x, 0.12, z, { c: [a, b] });
  },
  fin_cerakote: (k, x, z, a, b) => {
    k.b(DARK, 0.14, 0.12, 0.1, x, 0.06, z);
    k.b(GLOW(0xff5a1f, 1.2), 0.1, 0.07, 0.006, x, 0.06, z + 0.05);
    const sh = k.g(x, 0.2, z, k.b(MET(b), 0.07, 0.06, 0.012, 0, 0.015, 0), k.k(MET(b), 0.04, 0.05, 0, -0.035, 0, '-y'));
    sh.children[1].scale.z = 0.008;
    k.spin(sh, 'y', 1.5);
    k.fx('smoke', 0.8, x, 0.14, z, { c: a });
  },
  fin_piano: (k, x, z) => {
    for (let i = 0; i < 7; i++) {
      const key = k.b(WHITE, 0.024, 0.02, 0.1, x - 0.08 + i * 0.027, 0.02, z);
      k.on((t) => (key.position.y = 0.02 - 0.008 * Math.max(0, Math.sin(t * 5 - i * 0.9))));
      if (i % 7 !== 2 && i !== 6) k.b(BLACK, 0.014, 0.022, 0.06, x - 0.066 + i * 0.027, 0.034, z - 0.02);
    }
    k.fx('glint', 2.5, x, 0.06, z);
    k.sign('🎵', 0.1, x, 0.24, z);
  },
  // ---- checkers ----
  ch_acrylic: (k, x, z, a, b) => {
    k.stack([a, b], 5, 0.04, 0.02, x, 0, z);
    k.fx('glint', 0.8, x, 0.12, z);
  },
  ch_wood: (k, x, z, a, b) => {
    k.stack([a, b], 4, 0.04, 0.022, x - 0.04, 0, z);
    k.spin(k.c(a, 0.03, 0.12, x + 0.06, 0.05, z, 'x'), 'x', 14);
    k.fx('chip', 2, x + 0.06, 0.08, z, { c: a });
  },
  ch_urea: (k, x, z, a, b) => {
    k.stack([a, b], 5, 0.04, 0.02, x - 0.04, 0, z);
    k.strike(k.b(MET(STEEL), 0.08, 0.03, 0.08, x + 0.06, 0.14, z), 0.1);
    k.c(b, 0.035, 0.02, x + 0.06, 0.01, z);
    k.fx('steam', 1.2, x + 0.06, 0.04, z);
  },
  ch_alu: (k, x, z, a, b) => {
    for (let i = 0; i < 5; i++) k.c(MET(i % 2 ? a : b), 0.04, 0.017, x - 0.04, 0.01 + i * 0.02, z);
    k.spin(k.c(MET(a), 0.04, 0.02, x + 0.06, 0.06, z, 'z'), 'z', 9);
    k.fx('spark', 2, x + 0.06, 0.06, z, { c: [a, 0xffffff] });
  },
  ch_pearl: (k, x, z, a) => {
    const shell = k.g(x, 0.03, z, k.s(0xf0e0d0, 0.07, 0, 0, 0, 0.4));
    const lid = k.g(0, 0.01, -0.06, k.s(0xf0e0d0, 0.07, 0, 0, 0.06, 0.4));
    shell.add(lid);
    k.on((t) => (lid.rotation.x = -0.5 - 0.4 * Math.sin(t * 1.2)));
    const pearl = k.lamp(a, 0.03, x, 0.06, z);
    k.on((t) => lit(pearl).emissive.setHSL((t * 0.2) % 1, 0.5, 0.6));
    k.fx('glint', 2.5, x, 0.1, z, { c: [0xffd9f0, 0xd9f6ff, 0xffffff] });
  },
  // ---- dice ----
  di_acrylic: (k, x, z, a, b) => {
    const d = k.b(a, 0.07, 0.07, 0.07, x - 0.04, 0.035, z);
    k.on((t) => (d.rotation.y = Math.floor(t) * 1.57));
    k.bob(k.c(b, 0.008, 0.1, x - 0.04, 0.16, z), 'y', 0.03, 2);
    k.c(b, 0.03, 0.04, x + 0.06, 0.02, z);
  },
  di_precision: (k, x, z, a, b) => {
    const d = k.b(GLASS(a, 0.75), 0.075, 0.075, 0.075, x, 0.06, z);
    k.on((t) => d.rotation.set(t * 0.8, t * 1.1, 0));
    k.b(MET(STEEL), 0.2, 0.012, 0.02, x, 0.006, z);
    k.bob(k.b(MET(STEEL), 0.012, 0.06, 0.03, x + 0.06, 0.04, z), 'x', 0.015, 2);
    k.b(MET(STEEL), 0.012, 0.06, 0.03, x - 0.07, 0.04, z);
    k.fx('glint', 2, x, 0.1, z, { c: [a, b] });
  },
  di_brass: (k, x, z, a) => {
    k.spin(k.b(MET(a), 0.07, 0.07, 0.07, x, 0.06, z), 'x', 12);
    k.b(DARK, 0.03, 0.1, 0.06, x - 0.08, 0.05, z);
    k.b(MET(STEEL), 0.03, 0.02, 0.02, x + 0.07, 0.06, z);
    k.fx('spark', 2.5, x + 0.04, 0.06, z, { c: [a, 0xffe27a] });
  },
  di_gem: (k, x, z, a) => {
    const gem = k.g(x, 0.1, z, k.k(GLOW(a, 0.9), 0.05, 0.06, 0, 0.03, 0), k.k(GLOW(a, 0.9), 0.05, 0.08, 0, -0.04, 0, '-y'));
    k.spin(gem, 'y', 2);
    k.bob(gem, 'y', 0.015, 0.8);
    k.spin(k.c(MET(STEEL), 0.07, 0.012, x, 0.006, z), 'y', 9);
    k.fx('glint', 3, x, 0.12, z, { c: [a, 0xffffff] });
  },
  // ---- hardware ----
  hw_brass: (k, x, z, a) => {
    k.b(MET(a), 0.08, 0.008, 0.08, x - 0.04, 0.006, z);
    const leaf = k.g(x, 0.01, z, k.b(MET(a), 0.08, 0.008, 0.08, 0.04, 0, 0));
    k.on((t) => (leaf.rotation.z = 1.3 * (0.5 + 0.5 * Math.sin(t * 2))));
    k.c(MET(a), 0.01, 0.09, x, 0.012, z, 'z');
  },
  hw_steel: (k, x, z, a) => {
    for (let i = 0; i < 5; i++) k.swing(k.t0(MET(a), 0.025, 0.007, x - 0.08 + i * 0.04, 0.05 + Math.sin(i * 0.8) * 0.02, z, i % 2 ? 'z' : 'y'), 'x', 0.3, 1.2, i);
  },
  hw_stainless: (k, x, z, a) => {
    k.gear(MET(a), 0.06, x, 0.07, z, 'z', 2.5, 8);
    k.fx('glint', 2, x, 0.1, z);
  },
  hw_magnetic: (k, x, z, a, b) => {
    for (const sx of [-1, 1]) {
      const m = k.g(x + sx * 0.06, 0.04, z, k.b(sx < 0 ? a : BLUE, 0.05, 0.05, 0.05, 0, 0, 0), k.b(MET(b), 0.012, 0.05, 0.05, -sx * 0.03, 0, 0));
      k.on((t) => (m.position.x = x + sx * (0.035 + 0.04 * Math.abs(Math.sin(t * 2.5)))));
    }
    k.fx('zap', 2, x, 0.05, z, { c: [0xff8a8a, 0x8ab8ff] });
  },
  hw_titanium: (k, x, z, a, b) => {
    const rocket = k.g(x, 0.1, z, k.c(MET(a), 0.03, 0.12, 0, 0, 0), k.k(RED, 0.03, 0.06, 0, 0.09, 0), k.b(RED, 0.09, 0.03, 0.008, 0, -0.05, 0));
    k.bob(rocket, 'y', 0.03, 1.3);
    k.fxOn(rocket, 'fire', 4, { c: [0xffb02e, b], d: [0, -1, 0] });
  },
  // ---- lining ----
  ln_felt: (k, x, z, a, b) => {
    k.b(a, 0.18, 0.012, 0.1, x, 0.006, z);
    for (let i = 0; i < 5; i++) k.throb(k.s(b, 0.014, x - 0.07 + i * 0.035, 0.02, z + (i % 2 ? 0.02 : -0.02)), 0.3, 1, i);
  },
  ln_cork: (k, x, z, a, b) => {
    for (let i = 0; i < 3; i++) {
      const cork = k.c(i % 2 ? a : b, 0.022, 0.05, x - 0.06 + i * 0.06, 0.025, z, 'y', 0.8);
      k.on((t) => (cork.position.y = 0.025 + 0.08 * Math.max(0, Math.sin(t * 2 + i * 2)) ** 6));
    }
  },
  ln_suede: (k, x, z, a, b) => {
    k.b(a, 0.18, 0.012, 0.1, x, 0.006, z);
    const brush = k.g(x, 0.04, z, k.b(WOOD, 0.07, 0.02, 0.03, 0, 0.02, 0), k.b(b, 0.07, 0.025, 0.03, 0, -0.005, 0));
    k.bob(brush, 'x', 0.05, 1.1);
    k.fxOn(brush, 'snow', 1.2, { c: b });
  },
  ln_leather: (k, x, z, a, b) => {
    k.b(a, 0.18, 0.016, 0.1, x, 0.008, z);
    for (let i = 0; i < 6; i++) k.b(b, 0.014, 0.004, 0.006, x - 0.07 + i * 0.028, 0.018, z + 0.035);
    const needle = k.g(x, 0.1, z + 0.035, k.c(MET(STEEL), 0.004, 0.12, 0, 0, 0));
    k.on((t) => {
      needle.position.y = 0.08 + 0.04 * Math.abs(Math.sin(t * 6));
      needle.position.x = x - 0.07 + ((t * 0.5) % 1) * 0.14;
    });
  },
};

/** Builds the week's option for a slot on its station (front left corner), with the option's icon over it. */
export function optionProp(k: Kit, id: string, icon: string) {
  const [a, b] = OPTION_COLOURS[id] ?? [WHITE, DARK];
  OPTION_PROPS[id]?.(k, -0.34, 0.41, a, b);
  const s = k.sign(icon, 0.15, -0.5, 0.42, 0.5);
  k.bob(s, 'y', 0.03, 0.5);
}

/** A plant improvement's prop: `n` is its level (1 to 5), and there is more of it at every level. */
type Improve = (k: Kit, x: number, z: number, n: number) => void;

export const UPGRADE_PROPS: Record<string, Improve> = {
  sourcing: (k, x, z, n) => {
    for (let i = 0; i < n; i++) k.b(i % 2 ? 0x8a5a2b : 0x9a6a3a, 0.16, 0.018, 0.07, x, 0.01 + i * 0.022, z).rotation.y = i * 0.12;
    k.lamp(GREEN, 0.016, x + 0.07, 0.03 + n * 0.022, z, 0.6);
  },
  cnc: (k, x, z, n) => {
    k.b(DARK, 0.18, 0.03, 0.06, x, 0.015, z);
    for (let i = 0; i < n; i++) k.spin(k.c(MET(BRASS), 0.01, 0.09, x - 0.07 + i * 0.035, 0.075, z), 'y', 8 + i * 2);
    k.lamp(ORANGE, 0.012, x + 0.08, 0.04, z + 0.035, 2);
  },
  carving: (k, x, z, n) => {
    for (let i = 0; i < n; i++) {
      const saw = k.g(x - 0.07 + i * 0.035, 0.05, z, k.c(MET(0xd9dee2), 0.04, 0.006, 0, 0, 0, 'x'), k.b(IRON, 0.008, 0.08, 0.008, 0, 0, 0));
      k.spin(saw, 'x', 10 + i * 3);
    }
  },
  finishing: (k, x, z, n) => {
    [RED, BLUE, YEL, GREEN, PINK].slice(0, n).forEach((c, i) => {
      k.c(MET(STEEL), 0.022, 0.05, x - 0.07 + i * 0.035, 0.025, z + (i % 2 ? 0.02 : -0.02));
      k.c(c, 0.02, 0.006, x - 0.07 + i * 0.035, 0.052, z + (i % 2 ? 0.02 : -0.02));
    });
    k.fan(STEEL, 0.03, x, 0.12, z, 'y', 6 + n * 3, 3);
  },
  assembly: (k, x, z, n) => {
    k.b(0x5a3fbf, 0.18, 0.02, 0.07, x, 0.01, z);
    for (let i = 0; i < n; i++) {
      k.c(YEL, 0.012, 0.05, x - 0.07 + i * 0.035, 0.045, z);
      k.lamp(GREEN, 0.01, x - 0.07 + i * 0.035, 0.08, z, 1.2, -i);
    }
  },
  pieces: (k, x, z, n) => {
    for (let i = 0; i < n; i++) {
      const px = x - 0.07 + i * 0.035, c = i % 2 ? BLACK : WHITE;
      k.c(c, 0.016, 0.012, px, 0.006, z);
      k.c(c, 0.008, 0.04, px, 0.03, z, 'y', 0.6);
      k.bob(k.s(c, 0.012, px, 0.058, z), 'y', 0.006, 1, i);
    }
  },
  firmware: (k, x, z, n) => {
    k.b(0x1f7a4a, 0.16, 0.012, 0.08, x, 0.006, z);
    k.b(BLACK, 0.06, 0.02, 0.05, x - 0.04, 0.02, z);
    for (let i = 0; i < n; i++) k.lamp(CYAN, 0.01, x + 0.01 + i * 0.016, 0.02, z, 3 + i, i);
    k.fx('bit', 0.6 * n, x - 0.04, 0.04, z);
  },
  quality: (k, x, z, n) => {
    k.b(WHITE, 0.18, 0.14, 0.008, x, 0.09, z);
    for (let i = 0; i < n; i++) k.b(GLOW(0x3fd06a, 1), 0.02, 0.02 + i * 0.022, 0.006, x - 0.065 + i * 0.032, 0.035 + i * 0.011, z + 0.006);
    k.bob(k.k(GLOW(0x3fd06a, 1.4), 0.016, 0.03, x + 0.075, 0.14, z + 0.006), 'y', 0.01, 1.5);
    k.b(IRON, 0.01, 0.03, 0.01, x, 0.012, z);
  },
  packaging: (k, x, z, n) => {
    for (let i = 0; i < n; i++) {
      k.b(0xb98a4a, 0.05, 0.045, 0.05, x - 0.05 + (i % 3) * 0.052, 0.024 + Math.floor(i / 3) * 0.048, z);
      k.b(0xe9dfc8, 0.052, 0.046, 0.012, x - 0.05 + (i % 3) * 0.052, 0.024 + Math.floor(i / 3) * 0.048, z);
    }
  },
  lean: (k, x, z, n) => {
    k.c(MET(STEEL), 0.06, 0.02, x, 0.07, z, 'z');
    k.c(WHITE, 0.052, 0.022, x, 0.07, z, 'z');
    k.c(MET(STEEL), 0.012, 0.03, x, 0.14, z);
    k.spin(k.g(x, 0.07, z + 0.013, k.b(RED, 0.006, 0.045, 0.004, 0, 0.022, 0)), '-z', 1 + n * 1.5);
  },
  electronics: (k, x, z, n) => {
    k.b(WHITE, 0.07, 0.07, 0.03, x - 0.05, 0.04, z);
    for (const dx of [-0.015, 0.015]) k.b(MET(STEEL), 0.008, 0.03, 0.008, x - 0.05 + dx, 0.09, z);
    for (let i = 0; i < n; i++) k.lamp(GREEN, 0.01, x + 0.01 + i * 0.018, 0.03, z, 1.5, -i);
    k.fx('zap', 0.5 * n, x - 0.05, 0.11, z);
  },
  sealing: (k, x, z, n) => {
    const sh = k.g(x, 0.08, z, k.b(0x3b6fbf, 0.12, 0.08, 0.012, 0, 0.02, 0), k.k(0x3b6fbf, 0.07, 0.07, 0, -0.055, 0, '-y'));
    sh.children[1].scale.z = 0.008;
    for (let i = 0; i < n; i++) sh.add(k.s(MET(BRASS), 0.008, -0.04 + i * 0.02, 0.045, 0.008));
    k.throb(sh, 0.05, 0.8);
  },
  mechatronics: (k, x, z, n) => {
    k.t0(RED, 0.035, 0.014, x, 0.06, z, 'z', Math.PI);
    const orbit = k.g(x, 0.06, z);
    for (let i = 0; i < n; i++) orbit.add(k.s(MET(0xd9dee2), 0.01, Math.cos((i / n) * TAU) * 0.075, 0, Math.sin((i / n) * TAU) * 0.075));
    k.spin(orbit, 'y', 3);
  },
};

/** The station that carries each improvement's prop: the first of these on the line. */
export const UPGRADE_HOSTS: Record<string, readonly string[]> = {
  sourcing: ['SOURCE'], cnc: ['CNC'], carving: ['CARVE'], finishing: ['FINISH', 'PAINT', 'SAND'], assembly: ['ASSY'],
  pieces: ['CHECKERS', 'DICE', 'FASTEN', 'FELT'], firmware: ['TEST'], quality: ['ASSY', 'TEST'], packaging: ['PACK'], lean: ['PACK', 'ASSY'],
  electronics: ['PNP', 'PASTE', 'KIT'], sealing: ['GASKET', 'MACH', 'TORQUE'], mechatronics: ['GANTRY', 'MAGNET'],
};

/** A giga project: a building or a landmark on the floor behind the line (origin on the floor, about 1.6 wide). */
type Landmark = (k: Kit) => void;

export const GIGA_PROPS: Record<string, Landmark> = {
  sawmill: (k) => {
    k.b(0x7a4a2a, 1.2, 0.5, 0.7, 0, 0.25, 0);
    const roof = k.b(0x4a2f1f, 0.9, 0.06, 0.8, 0, 0.62, 0);
    roof.rotation.z = 0.25;
    const blade = k.g(0.3, 0.42, 0.37, k.c(MET(0xd9dee2), 0.26, 0.02, 0, 0, 0, 'z'), k.b(IRON, 0.5, 0.03, 0.025, 0, 0, 0), k.b(IRON, 0.03, 0.5, 0.025, 0, 0, 0));
    k.spin(blade, 'z', 9);
    for (let i = 0; i < 4; i++) {
      const log = k.c(0x8a5a2b, 0.07, 0.5, 0, 0.14, 0.5, 'x');
      k.on((t) => (log.position.x = -0.9 + (((t * 0.25 + i / 4) % 1) * 1.1)));
    }
    for (let i = 0; i < 3; i++) k.k(0x2f6f3f, 0.16, 0.5, -0.8 - i * 0.2, 0.45 + (i % 2) * 0.1, -0.2 + i * 0.2);
    for (let i = 0; i < 3; i++) k.c(0x5a3a1f, 0.03, 0.2, -0.8 - i * 0.2, 0.1, -0.2 + i * 0.2);
    k.fx('chip', 8, 0.3, 0.3, 0.42, { c: 0xe9c98a, d: [0.6, 0.8, 0.5] });
    k.fx('smoke', 1, -0.4, 0.8, -0.2);
  },
  second_shift: (k) => {
    k.b(IRON, 0.05, 1.6, 0.05, 0, 0.8, 0);
    const moon = k.g(0, 1.8, 0, k.s(GLOW(0xfff1b0, 1.8), 0.2, 0, 0, 0), k.s(0x17191c, 0.17, 0.09, 0.04, 0.08));
    k.swing(moon, 'y', 0.5, 0.15);
    for (let i = 0; i < 5; i++) k.throb(k.s(GLOW(0xffffff, 2), 0.02, -0.5 + i * 0.25, 1.5 + ((i * 7) % 3) * 0.2, (i % 2) * 0.2), 0.5, 0.7, i * 1.3);
    const clock = k.g(0, 1.1, 0.04, k.c(WHITE, 0.14, 0.03, 0, 0, 0, 'z'), k.c(DARK, 0.15, 0.02, 0, 0, -0.008, 'z'));
    clock.add(k.spin(k.g(0, 0, 0.02, k.b(BLACK, 0.012, 0.1, 0.006, 0, 0.05, 0)), '-z', 1.2), k.spin(k.g(0, 0, 0.022, k.b(RED, 0.012, 0.07, 0.006, 0, 0.035, 0)), '-z', 0.1));
    for (const sx of [-1, 1]) k.throb(k.b(GLOW(0xffe9a0, 1.5), 0.3, 0.03, 0.06, sx * 0.25, 1.5, 0), 0.05, 0.4);
  },
  foundry: (k) => {
    k.b(0x5a3f3a, 1, 0.5, 0.7, 0, 0.25, 0);
    k.c(0x6a4a44, 0.12, 1.1, -0.3, 0.9, -0.1, 'y', 0.75);
    k.fx('smoke', 4, -0.3, 1.5, -0.1);
    k.fx('fire', 3, -0.3, 1.45, -0.1);
    const ladle = k.g(0.2, 0.75, 0.4, k.c(DARK, 0.12, 0.16, 0, 0, 0, 'y', 0.8), k.c(GLOW(0xffb02e, 2.5), 0.1, 0.02, 0, 0.08, 0));
    k.on((t) => (ladle.rotation.z = 0.7 * Math.max(0, Math.sin(t * 0.8))));
    k.b(IRON, 0.04, 0.9, 0.04, 0.5, 0.45, 0.4);
    k.b(IRON, 0.4, 0.04, 0.04, 0.33, 0.9, 0.4);
    k.throb(k.b(GLOW(0xff5a1f, 1.8), 0.4, 0.2, 0.01, 0.1, 0.2, 0.355), 0.04, 1.3);
    k.fx('spark', 7, 0.1, 0.55, 0.42, { c: [0xffb02e, 0xffe27a, 0xff5a1f] });
    k.fx('drop', 3, 0.1, 0.7, 0.42, { c: 0xffb02e });
  },
  resin_plant: (k) => {
    [0x3a6f9f, 0x9f3a6f, 0x6f9f3a].forEach((c, i) => {
      k.c(MET(0xb8c0c8), 0.2, 0.9, -0.45 + i * 0.45, 0.45, 0);
      k.s(MET(0xb8c0c8), 0.2, -0.45 + i * 0.45, 0.9, 0, 0.5);
      k.t0(c, 0.205, 0.03, -0.45 + i * 0.45, 0.5, 0, 'y');
      k.fx('bubble', 2, -0.45 + i * 0.45, 1.02, 0, { c });
    });
    k.pipe(MET(STEEL), 0.03, -0.45, 0.95, 0, 0.45, 0.95, 0);
    const valve = k.g(0, 0.95, 0.06, k.t0(RED, 0.07, 0.014, 0, 0, 0, 'z'), k.b(RED, 0.14, 0.014, 0.014, 0, 0, 0));
    k.spin(valve, 'z', 1.5);
    const barrel = k.c(0x2a2f3a, 0.12, 0.3, 0.75, 0.15, 0.3);
    k.throb(barrel, 0.03, 0.6);
    k.fx('steam', 2, 0, 1.1, 0);
  },
  academy: (k) => {
    k.b(0xd9c9a0, 1.1, 0.5, 0.6, 0, 0.25, 0);
    const roof = k.k(0x8a3a2a, 0.75, 0.3, 0, 0.65, 0);
    roof.rotation.y = Math.PI / 4;
    k.b(IRON, 0.02, 0.6, 0.02, 0.45, 1.0, 0);
    const flag = k.g(0.45, 1.24, 0, k.b(RED, 0.22, 0.12, 0.01, 0.11, 0, 0));
    k.swing(flag, 'y', 0.4, 1.2);
    const cap = k.g(0, 1.05, 0, k.b(BLACK, 0.26, 0.02, 0.26, 0, 0, 0), k.c(BLACK, 0.08, 0.07, 0, -0.04, 0), k.b(YEL, 0.01, 0.12, 0.01, 0.13, -0.06, 0.13));
    k.spin(cap, 'y', 0.8);
    k.bob(cap, 'y', 0.06, 0.5);
    for (let i = 0; i < 4; i++) k.b(GLOW(0xffe9a0, 1), 0.12, 0.16, 0.01, -0.36 + i * 0.24, 0.28, 0.305);
    k.fx('confetti', 1.5, 0, 1.1, 0);
  },
  warehouse: (k) => {
    for (const px of [-0.6, 0, 0.6]) k.b(BLUE, 0.04, 1.4, 0.04, px, 0.7, -0.2);
    for (let s = 0; s < 4; s++) {
      k.b(ORANGE, 1.24, 0.03, 0.3, 0, 0.3 + s * 0.32, -0.1);
      for (let b = 0; b < 5; b++) if ((s * 3 + b) % 4) k.b(b % 2 ? 0xb98a4a : 0xc9a36a, 0.18, 0.18, 0.2, -0.48 + b * 0.24, 0.42 + s * 0.32, -0.1);
    }
    const crane = k.g(0, 0, 0.2, k.b(YEL, 0.06, 1.5, 0.06, 0, 0.75, 0));
    const fork = k.g(0, 0.5, -0.08, k.b(DARK, 0.22, 0.03, 0.2, 0, 0, 0), k.b(0xb98a4a, 0.16, 0.16, 0.16, 0, 0.1, 0));
    crane.add(fork);
    k.on((t) => {
      crane.position.x = Math.sin(t * 0.7) * 0.5;
      fork.position.y = 0.75 + Math.sin(t * 1.3) * 0.5;
    });
    k.lamp(ORANGE, 0.04, 0, 1.55, 0.2, 2);
  },
  flagship: (k) => {
    k.b(0xe9dfc8, 1.1, 0.7, 0.6, 0, 0.35, 0);
    for (let i = 0; i < 6; i++) k.b(i % 2 ? WHITE : RED, 0.19, 0.03, 0.3, -0.47 + i * 0.19, 0.6, 0.4).rotation.x = 0.4;
    k.b(GLASS(0x9fd6ff, 0.45), 0.5, 0.36, 0.01, -0.2, 0.26, 0.305);
    k.b(0x5a3a1f, 0.2, 0.44, 0.01, 0.32, 0.22, 0.305);
    k.throb(k.panel(0xff4fb1, 0.7, 0.14, 0, 0.86, 0.3, 1.2), 0.03, 1.2);
    k.sign('🎲', 0.3, -0.2, 0.3, 0.36);
    for (let i = 0; i < 6; i++) k.lamp([YEL, PINK, CYAN][i % 3], 0.025, -0.45 + i * 0.18, 0.96, 0.3, 2, -i);
    k.fx('confetti', 1.5, 0.32, 0.5, 0.4);
  },
  clean_room: (k) => {
    k.b(GLASS(0xd8f6ff, 0.22), 1.1, 0.8, 0.6, 0, 0.4, 0);
    for (const [px, pz] of [[-0.55, -0.3], [0.55, -0.3], [-0.55, 0.3], [0.55, 0.3]] as const) k.b(WHITE, 0.04, 0.8, 0.04, px, 0.4, pz);
    k.b(WHITE, 1.14, 0.06, 0.64, 0, 0.83, 0);
    for (let i = 0; i < 3; i++) k.fan(0x9fd6ff, 0.12, -0.35 + i * 0.35, 0.88, 0, 'y', 7);
    const coat = k.g(0, 0, 0.1, k.b(WHITE, 0.16, 0.34, 0.08, 0, 0.3, 0), k.s(0xe0ad82, 0.07, 0, 0.56, 0), k.b(0x7ad6ff, 0.1, 0.04, 0.02, 0, 0.53, 0.06));
    k.swing(coat, 'y', 0.7, 0.3);
    k.fx('snow', 6, 0, 0.78, 0, { c: 0xd8f6ff });
  },
  recall_insurance: (k) => {
    k.b(IRON, 0.04, 1.2, 0.04, 0, 0.6, 0);
    const brolly = k.g(0, 1.2, 0, k.k(0xd6336c, 0.6, 0.26, 0, 0.1, 0));
    for (let i = 0; i < 8; i++) brolly.add(k.b(i % 2 ? 0xf5c542 : 0xd6336c, 0.02, 0.02, 0.6, 0, 0, 0)).rotation.y = (i / 8) * Math.PI;
    k.spin(brolly, 'y', 1.2);
    k.t0(IRON, 0.05, 0.016, 0.05, 0.03, 0, 'z', Math.PI);
    k.fx('drop', 9, 0, 2, 0, { c: 0x7ab8ff, d: [0.3, -1, 0.2] });
    k.fx('drop', 6, 0.5, 1.9, 0.2, { c: 0x7ab8ff });
    k.fx('drop', 6, -0.5, 1.9, -0.2, { c: 0x7ab8ff });
    k.b(0xb98a4a, 0.3, 0.24, 0.3, 0, 0.12, 0.3);
  },
  ai_quality: (k) => {
    const cloud = k.g(0, 1.5, 0, k.s(WHITE, 0.26, 0, 0, 0), k.s(WHITE, 0.2, 0.28, -0.04, 0), k.s(WHITE, 0.18, -0.28, -0.04, 0), k.s(WHITE, 0.16, 0.12, 0.14, 0.05));
    k.bob(cloud, 'y', 0.06, 0.3);
    k.bob(cloud, 'x', 0.1, 0.17);
    cloud.add(k.lamp(CYAN, 0.03, -0.1, 0, 0.24, 1.5), k.lamp(CYAN, 0.03, 0.1, 0, 0.24, 1.5, 1));
    k.fxOn(cloud, 'bit', 9, { c: [0x4affd9, 0x7ad6ff], d: [0, -1, 0] });
    k.fxOn(cloud, 'zap', 2, { c: [0xffffff, 0x7ad6ff] });
    k.b(0x23262b, 0.5, 0.7, 0.3, 0, 0.35, 0);
    for (let i = 0; i < 5; i++) k.leds(6, [GREEN, CYAN, GREEN, YEL], -0.2, 0.12 + i * 0.12, 0.155, 0.08, 2 + i, 0.016);
  },
  lights_out: (k) => {
    k.b(0x17191c, 0.6, 1.5, 0.5, 0, 0.75, 0);
    for (let i = 0; i < 6; i++) k.b(GLOW(0x4affd9, 0.9), 0.5, 0.012, 0.01, 0, 0.2 + i * 0.22, 0.255);
    const beam = k.g(0, 1.55, 0, k.beam(0x4affd9, 1.6, 0.8, 0, 0, 'x', 0.012), k.s(GLOW(0x4affd9, 2), 0.06, 0, 0, 0));
    k.spin(beam, 'y', 1.4);
    const moon = k.s(0x2a2f3a, 0.2, 0.6, 1.9, 0);
    k.bob(moon, 'y', 0.05, 0.2);
    const A = k.arm(0x39424c, -0.55, 0, 0.2, 0.4, 0.36, 0.06);
    A.root.add(k.t0(GLOW(0x4affd9, 1.5), 0.08, 0.01, 0, 0.09, 0, 'y'));
    k.reach(A, 0.8, 0.8, 0.25);
    k.fxOn(A.tip, 'glint', 3, { c: 0x4affd9 });
  },
};

void PURPLE;
