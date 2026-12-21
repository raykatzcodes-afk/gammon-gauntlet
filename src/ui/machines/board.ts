// The board shop, the piece shop, assembly, final test and packing: one machine for each station, and for the
// stations with a workshop (content.ts WORKSHOPS) a different machine for each Mk. Built from the kit in rig.ts.

import { BLACK, BLUE, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, IRON, lit, MET, ORANGE, PURPLE, RED, STEEL, TAU, WHITE, WOOD, YEL, type Build, type Kit } from './rig.ts';

/** The colours of the board stock, by material. */
export const STOCK: Record<string, number> = { wood: 0x8a5a2b, bamboo: 0xd8c27a, mahogany: 0x6b2e1e, plastic: 0xe9e4d8, metal: 0xb9c2cc, carbon: 0x2a2d33, gemstone: 0x1f8f6a };
/** What each part option looks like: its two colours (or one). Shared with the sets on the belt (Stage3D). */
export const OPTION_COLOURS: Record<string, readonly [number, number]> = {
  pt_spray: [0xa8241c, 0xf0e6d2], pt_screen: [0x1c4a74, 0xf0e6d2], pt_veneer: [0x35200f, 0xe2c294], pt_uv: [0xd44a86, 0x2fb0aa], pt_stone: [0x1c4a9c, 0xe6e6e6],
  fin_lacquer: [0xe8b25a, 0xfff1c9], fin_oil: [0xb9772f, 0xe9c98a], fin_poly: [0x9fe3ff, 0xffffff], fin_cerakote: [0x4a5059, 0x8d96a0], fin_piano: [0x101114, 0xffffff],
  ch_acrylic: [0xf4f0e6, 0x1f1d1a], ch_wood: [0xc79a5b, 0x452a15], ch_urea: [0xfbfbf3, 0x851c1c], ch_alu: [0xc6d0d8, 0x27468a], ch_pearl: [0xf3ede2, 0x9fd8e8],
  di_acrylic: [0xfbfbf5, 0x1f1d1a], di_precision: [0xd22a3a, 0xffffff], di_brass: [0xc9a23a, 0x2a2010], di_gem: [0x26b077, 0xffffff],
  hw_brass: [0xc9a23a, 0xe8cf7a], hw_steel: [0x8f989f, 0x6a7279], hw_stainless: [0xd9dee2, 0xffffff], hw_magnetic: [0xe2574a, 0xb8c0c8], hw_titanium: [0x77818e, 0xb48cff],
  ln_felt: [0x2a6a3c, 0x3f8f55], ln_cork: [0xb08a5a, 0x8a6a40], ln_suede: [0x54447f, 0x7a66b0], ln_leather: [0x5f321c, 0x8a5230],
};
const opt = (id: string | undefined, fallback: string) => OPTION_COLOURS[id ?? fallback] ?? OPTION_COLOURS[fallback];

/** A pile of the week's board stock on a pallet. */
function stockPile(k: Kit, mat: string, x: number, z: number) {
  const c = STOCK[mat] ?? STOCK.wood;
  k.b(WOOD, 0.4, 0.04, 0.2, x, 0.02, z);
  if (mat === 'plastic') {
    k.b(0xd8d2c0, 0.16, 0.2, 0.14, x - 0.1, 0.14, z);
    k.b(0xc9c3b0, 0.16, 0.14, 0.14, x + 0.09, 0.11, z);
    for (let i = 0; i < 6; i++) k.s(c, 0.03, x - 0.1 + (i % 3) * 0.05, 0.26, z - 0.03 + Math.floor(i / 3) * 0.05);
  } else if (mat === 'metal') {
    for (let i = 0; i < 3; i++) k.c(MET(c), 0.06, 0.34, x, 0.1 + (i === 2 ? 0.1 : 0), z - 0.06 + (i === 2 ? 0.06 : i * 0.12), 'x');
  } else if (mat === 'carbon') {
    for (let i = 0; i < 2; i++) {
      k.c(c, 0.075, 0.32, x, 0.12, z - 0.07 + i * 0.14, 'x');
      k.c(0xd9c9a0, 0.025, 0.34, x, 0.12, z - 0.07 + i * 0.14, 'x');
    }
  } else if (mat === 'gemstone') {
    k.s(c, 0.1, x - 0.08, 0.11, z, 0.8);
    k.s(0x16202a, 0.08, x + 0.09, 0.1, z + 0.02, 0.9);
    k.s(GLOW(0x35e0a0, 0.5), 0.035, x + 0.01, 0.2, z, 1);
  } else if (mat === 'bamboo') {
    for (let i = 0; i < 6; i++) k.c(c, 0.028, 0.36, x, 0.07 + Math.floor(i / 3) * 0.055, z - 0.06 + (i % 3) * 0.06, 'x');
  } else {
    for (let i = 0; i < 3; i++) {
      const y = 0.1 + (i === 2 ? 0.1 : 0), zz = z - 0.06 + (i === 2 ? 0.06 : i * 0.12);
      k.c(c, 0.06, 0.34, x, y, zz, 'x');
      k.c(0xd9b98a, 0.045, 0.345, x, y, zz, 'x');
    }
  }
}

export const BOARD: Record<string, Build> = {
  // ---- stock in ----
  SOURCE: (k, x) => {
    stockPile(k, x.mat, -0.22, -0.4);
    if (x.mk === 1) {
      // Hand goods-in: a clipboard on a post, and an eye that looks the stock over.
      k.b(IRON, 0.04, 0.7, 0.04, 0.3, 0.35, -0.44);
      const board = k.b(0xc9a36a, 0.2, 0.26, 0.02, 0.3, 0.78, -0.42);
      board.rotation.x = -0.3;
      k.b(WHITE, 0.16, 0.2, 0.01, 0.3, 0.78, -0.405).rotation.x = -0.3;
      const eye = k.g(0.05, 0.62, -0.42, k.s(WHITE, 0.07, 0, 0, 0), k.s(BLACK, 0.035, 0, 0, 0.05));
      k.swing(eye, 'y', 0.7, 0.4);
      k.b(IRON, 0.03, 0.56, 0.03, 0.05, 0.28, -0.42);
      // A sack truck by the pallet.
      k.b(RED, 0.03, 0.4, 0.03, -0.46, 0.2, -0.3).rotation.x = -0.25;
      k.c(BLACK, 0.045, 0.03, -0.46, 0.045, -0.24, 'x');
    } else if (x.mk === 2) {
      // Barcoded goods-in: an arch whose red line sweeps every lot, and a label printer.
      const arch = k.portal(YEL, -0.3, 0.92);
      const scan = k.g(0, -0.05, 0, k.b(DARK, 0.1, 0.07, 0.3, 0, 0, 0));
      arch.add(scan);
      const line = k.beam(0xff2a2a, 0.75, 0, -0.42, 0, 'y', 0.006);
      scan.add(line);
      k.swing(scan, 'z', 0.5, 0.9);
      k.cab(WHITE, 0.3, 0.28, 0.3);
      k.panel(0x35e0a0, 0.14, 0.09, 0.3, 0.2, -0.325, 3);
      const label = k.b(WHITE, 0.1, 0.012, 0.12, 0.3, 0.29, -0.36);
      k.bob(label, 'z', 0.04, 0.8);
      k.leds(4, [RED, YEL, GREEN, GREEN], 0.2, 0.31, -0.33, 0.06, 1.5);
    } else {
      // Automated store: a high rack with a crane that runs up and down it.
      for (const px of [-0.45, 0, 0.45]) k.b(BLUE, 0.035, 1.35, 0.035, px, 0.675, -0.47);
      for (let s = 0; s < 4; s++) {
        k.b(ORANGE, 0.95, 0.025, 0.14, 0, 0.3 + s * 0.3, -0.44);
        for (let b = 0; b < 4; b++) if ((s + b) % 3) k.b(b % 2 ? 0xb98a4a : STOCK[x.mat] ?? WOOD, 0.14, 0.16, 0.1, -0.33 + b * 0.22, 0.4 + s * 0.3, -0.44);
      }
      const mast = k.g(0, 0, -0.33, k.b(YEL, 0.05, 1.4, 0.05, 0, 0.7, 0));
      const lift = k.g(0, 0.5, 0.05, k.b(DARK, 0.2, 0.04, 0.12, 0, 0, 0), k.b(STOCK[x.mat] ?? WOOD, 0.14, 0.12, 0.1, 0, 0.08, 0));
      mast.add(lift);
      k.on((t) => {
        mast.position.x = Math.sin(t * 0.9) * 0.36;
        lift.position.y = 0.72 + Math.sin(t * 1.7) * 0.5;
      });
      k.lamp(ORANGE, 0.03, 0, 1.43, -0.33, 2);
    }
  },
  GRADE: (k) => {
    // A camera on the lintel grades every board: a fan of green light and a knot map on the screen.
    k.b(DARK, 0.16, 0.12, 0.16, 0, 0.88, 0);
    k.c(BLACK, 0.05, 0.08, 0, 0.8, 0);
    const fan = k.g(0, 0.76, 0);
    for (let i = -2; i <= 2; i++) fan.add(k.beam(0x7dff6a, 0.6, i * 0.08, -0.3, 0, 'y', 0.005)).rotation.z = i * 0.13;
    k.swing(fan, 'x', 0.25, 0.7);
    k.panel(0x1f3a26, 0.26, 0.18, -0.32, 0.5, -0.44);
    for (let i = 0; i < 4; i++) k.lamp(i % 2 ? 0x7a4a22 : 0xd9b98a, 0.02, -0.4 + i * 0.05, 0.5 + (i % 2) * 0.04, -0.42, 0.6 + i * 0.3, i);
    k.b(IRON, 0.03, 0.42, 0.03, -0.32, 0.21, -0.45);
    k.fx('glint', 5, 0, 0.3, 0, { work: true, c: 0x7dff6a });
  },
  MOIST: (k) => {
    // A pin meter stabs the blank; a drop-shaped lamp and a dial read it out.
    const probe = k.g(0, 0.78, 0, k.b(BLUE, 0.14, 0.2, 0.08, 0, 0, 0), k.c(MET(STEEL), 0.008, 0.26, -0.03, -0.22, 0), k.c(MET(STEEL), 0.008, 0.26, 0.03, -0.22, 0));
    probe.add(k.panel(0x9fe3ff, 0.09, 0.06, 0, 0.03, 0.045, 2));
    k.strike(probe, 0.28);
    k.pipe(DARK, 0.012, 0, 0.9, 0, -0.3, 0.6, -0.42);
    const drop = k.g(-0.32, 0.62, -0.42, k.s(GLOW(0x4aa8ff, 1), 0.07, 0, 0, 0), k.k(GLOW(0x4aa8ff, 1), 0.058, 0.1, 0, 0.09, 0));
    k.throb(drop, 0.12, 0.8);
    k.b(IRON, 0.03, 0.54, 0.03, -0.32, 0.27, -0.44);
    k.gauge(0.32, 0.5, -0.4, 0.45, 0.085, BLUE);
    k.b(IRON, 0.03, 0.44, 0.03, 0.32, 0.22, -0.44);
    k.fx('drop', 1.5, -0.32, 0.54, -0.42);
  },
  ACCLIM: (k, x) => {
    // Boards resting on stickers under a hygrometer, with a slow fan.
    for (let i = 0; i < 4; i++) {
      k.b(STOCK[x.mat] ?? WOOD, 0.34, 0.03, 0.12, 0, 0.03 + i * 0.07, -0.42 - 0);
      k.b(0xd9c9a0, 0.03, 0.03, 0.12, -0.12, 0.065 + i * 0.07, -0.42);
      k.b(0xd9c9a0, 0.03, 0.03, 0.12, 0.12, 0.065 + i * 0.07, -0.42);
    }
    k.b(IRON, 0.03, 0.9, 0.03, 0.27, 0.45, -0.44);
    k.gauge(0.27, 0.8, -0.42, 0.15, 0.07, GREEN);
    k.fan(0xbfc8d0, 0.11, -0.25, 0.62, -0.42, 'z', 2.2, 3);
    k.b(IRON, 0.03, 0.55, 0.03, -0.25, 0.27, -0.45);
    k.fx('steam', 0.8, 0, 0.36, -0.42);
  },
  KILN: (k, x) => {
    const wood = STOCK[x.mat] ?? WOOD;
    if (x.mk === 1) {
      // Solar kiln: a little glasshouse with a sun over it.
      k.b(WOOD, 0.8, 0.22, 0.16, 0, 0.11, -0.41);
      const glass = k.b(GLASS(0x9fd6ff, 0.4), 0.8, 0.02, 0.26, 0, 0.3, -0.38);
      glass.rotation.x = 0.55;
      for (let i = 0; i < 3; i++) k.b(wood, 0.6, 0.03, 0.1, 0, 0.25 + i * 0.01, -0.44 + i * 0.01);
      const sun = k.g(0.3, 1.15, -0.42, k.s(GLOW(0xffd24a, 2), 0.1, 0, 0, 0));
      for (let i = 0; i < 8; i++) sun.add(k.b(GLOW(0xffb02e, 1.5), 0.02, 0.07, 0.02, Math.cos((i / 8) * TAU) * 0.16, Math.sin((i / 8) * TAU) * 0.16, 0)).rotation.z = (i / 8) * TAU - Math.PI / 2;
      k.spin(sun, 'z', 0.5);
      k.b(IRON, 0.02, 0.9, 0.02, 0.3, 0.6, -0.46);
      k.fx('steam', 1.2, -0.2, 0.35, -0.4);
    } else if (x.mk === 2) {
      // Dehumidifier kiln: an insulated box, a fan in the wall, water running off.
      k.b(0xd9dee2, 0.86, 0.5, 0.17, 0, 0.25, -0.41);
      k.b(GLOW(0xff7a2a, 0.9), 0.3, 0.2, 0.01, -0.2, 0.26, -0.32);
      for (let i = 0; i < 3; i++) k.b(wood, 0.24, 0.03, 0.02, -0.2, 0.2 + i * 0.06, -0.315);
      k.fan(STEEL, 0.12, 0.24, 0.3, -0.32, 'z', 9);
      k.t0(DARK, 0.13, 0.012, 0.24, 0.3, -0.32, 'z');
      k.pipe(BLUE, 0.02, 0.4, 0.1, -0.33, 0.4, 0.02, -0.25);
      k.fx('drop', 2.5, 0.4, 0.04, -0.24);
      k.gauge(-0.2, 0.6, -0.36, 0.3, 0.06);
      k.leds(3, [ORANGE, ORANGE, GREEN], 0.16, 0.56, -0.32, 0.07, 0.8);
    } else {
      // Vacuum kiln: a steel vessel on its side with a wheel on the door and a pump that thumps.
      k.c(MET(0xa8b2bc), 0.22, 0.8, 0, 0.26, -0.36, 'x');
      for (const px of [-0.3, 0, 0.3]) k.t0(MET(IRON), 0.225, 0.014, px, 0.26, -0.36, 'x');
      const wheel = k.g(0.42, 0.26, -0.36, k.t0(RED, 0.12, 0.015, 0, 0, 0, 'x'), k.b(RED, 0.02, 0.24, 0.02, 0, 0, 0), k.b(RED, 0.02, 0.02, 0.24, 0, 0, 0));
      k.spin(wheel, 'x', 1.2);
      const piston = k.c(MET(STEEL), 0.03, 0.2, -0.36, 0.62, -0.42);
      k.bob(piston, 'y', 0.06, 2.4);
      k.c(DARK, 0.05, 0.14, -0.36, 0.52, -0.42);
      k.gauge(-0.1, 0.6, -0.36, 1.1, 0.07);
      k.lamp(0xff7a2a, 0.035, 0.12, 0.56, -0.36, 1.4);
      k.fx('steam', 2.2, -0.36, 0.75, -0.42);
    }
    k.fx('fire', 1.5, -0.2, 0.2, -0.3, { work: true });
  },
  GLUE: (k) => {
    // Three bar clamps squeeze the panel; a glue bottle drips, a brush wipes the squeeze-out.
    for (let i = 0; i < 3; i++) {
      const cx = -0.3 + i * 0.3;
      k.b(MET(STEEL), 0.03, 0.03, 0.9, cx, 0.72, 0);
      k.b(RED, 0.05, 0.4, 0.05, cx, 0.52, -0.43);
      const jaw = k.g(cx, 0.52, 0.42, k.b(RED, 0.05, 0.4, 0.05, 0, 0, 0));
      const screw = k.c(MET(STEEL), 0.012, 0.18, cx, 0.72, 0.47, 'z');
      k.spin(screw, 'z', 5 + i);
      k.on((t, w) => (jaw.position.z = 0.42 - 0.07 * (0.5 + 0.5 * Math.sin(t * 1.4 + i)) - 0.05 * w));
    }
    const bottle = k.g(0.42, 0.34, -0.42, k.c(WHITE, 0.055, 0.2, 0, 0, 0), k.k(ORANGE, 0.04, 0.09, 0, 0.14, 0));
    bottle.rotation.z = 2.1;
    k.swing(bottle, 'z', 0.15, 0.6);
    k.fx('drop', 3, 0.28, 0.26, -0.42, { c: 0xf2e6b0 });
    k.b(0xf2e6b0, 0.3, 0.01, 0.04, 0, 0.005, -0.36);
  },
  RESIN: (k) => {
    // A mixing vat with a stirrer, pigment hoppers above it, coloured bubbles coming up.
    k.c(MET(0xa8b2bc), 0.2, 0.34, -0.12, 0.17, -0.34);
    k.c(GLOW(0xff6fb1, 0.5), 0.185, 0.02, -0.12, 0.335, -0.34);
    const stir = k.g(-0.12, 0.36, -0.34, k.c(MET(STEEL), 0.012, 0.5, 0, 0.2, 0), k.b(MET(STEEL), 0.26, 0.03, 0.02, 0, -0.02, 0));
    k.spin(stir, 'y', 4);
    k.b(DARK, 0.1, 0.1, 0.1, -0.12, 0.84, -0.34);
    k.b(IRON, 0.03, 0.9, 0.03, -0.38, 0.45, -0.45);
    k.b(IRON, 0.3, 0.03, 0.03, -0.25, 0.86, -0.4);
    [0xe2574a, 0x3b8bea, 0xf5c542].forEach((c, i) => {
      k.k(c, 0.07, 0.14, 0.18 + i * 0.13, 0.6, -0.42, '-y');
      k.pipe(c, 0.012, 0.18 + i * 0.13, 0.52, -0.42, -0.02, 0.4, -0.36);
      k.b(IRON, 0.02, 0.56, 0.02, 0.18 + i * 0.13, 0.28, -0.47);
    });
    k.fx('bubble', 5, -0.12, 0.35, -0.34, { c: [0xff6fb1, 0x3b8bea, 0xf5c542, 0xe2574a] });
    k.fx('steam', 0.7, -0.12, 0.4, -0.34);
  },
  MOULD: (k) => {
    // The chimney of its icon smokes over every Mk, and a hopper of pellets feeds it (the presses are below).
    k.c(IRON, 0.05, 0.9, 0.42, 0.45, -0.44);
    k.fx('smoke', 1.3, 0.42, 0.95, -0.44);
    k.k(BLUE, 0.09, 0.16, -0.38, 0.62, -0.42, '-y');
    k.b(IRON, 0.02, 0.5, 0.02, -0.38, 0.25, -0.46);
    k.fx('chip', 2, -0.38, 0.74, -0.42, { c: STOCK.plastic, d: [0, -0.3, 0] });
  },
  BILLET: (k, x) => {
    k.b(MET(0xb9c2cc), 0.4, 0.1, 0.14, 0.2, 0.05, -0.41);
    if (x.mk === 1) {
      // Band saw: two wheels, a blade running round them.
      const top = k.g(-0.22, 0.86, -0.42, k.c(RED, 0.13, 0.03, 0, 0, 0, 'z'), k.b(DARK, 0.2, 0.02, 0.035, 0, 0, 0));
      const low = k.g(-0.22, 0.3, -0.42, k.c(RED, 0.13, 0.03, 0, 0, 0, 'z'), k.b(DARK, 0.2, 0.02, 0.035, 0, 0, 0));
      k.spin(top, 'z', 9);
      k.spin(low, 'z', 9);
      k.b(MET(STEEL), 0.008, 0.56, 0.01, -0.09, 0.58, -0.42);
      k.b(MET(STEEL), 0.008, 0.56, 0.01, -0.35, 0.58, -0.42);
      k.b(IRON, 0.05, 1, 0.05, -0.42, 0.5, -0.47);
      k.fx('spark', 7, -0.09, 0.2, -0.38, { d: [0.6, 0.4, 0.6] });
    } else if (x.mk === 2) {
      // CNC plate saw: a big blade that runs along a rail and plunges.
      k.b(BLUE, 0.95, 0.06, 0.06, 0, 0.9, -0.44);
      for (const px of [-0.45, 0.45]) k.b(BLUE, 0.05, 0.9, 0.05, px, 0.45, -0.46);
      const head = k.g(0, 0.72, -0.36, k.b(DARK, 0.16, 0.3, 0.08, 0, 0.06, 0));
      const blade = k.g(0, -0.14, 0.02, k.c(MET(0xd9dee2), 0.17, 0.012, 0, 0, 0, 'z'), k.b(IRON, 0.34, 0.015, 0.014, 0, 0, 0));
      head.add(blade);
      k.spin(blade, 'z', 22);
      k.on((t, w) => {
        head.position.x = Math.sin(t * 1.1) * 0.3;
        head.position.y = 0.72 - 0.2 * w;
      });
      k.fxOn(blade, 'spark', 9, { d: [0.8, 0.3, 0.4] });
      k.panel(0x35e0a0, 0.12, 0.08, 0.42, 0.6, -0.42, 2);
    } else {
      // Waterjet: a needle of water at three times the speed of sound, mist, a tank of dark water.
      k.b(0x1f5a7a, 0.9, 0.18, 0.16, 0, 0.09, -0.41);
      k.b(GLASS(0x4aa8ff, 0.5), 0.86, 0.02, 0.13, 0, 0.19, -0.41);
      const bridge = k.portal(0xd9dee2, 0, 0.92);
      const head = k.g(0, -0.08, 0, k.b(DARK, 0.1, 0.16, 0.1, 0, 0, 0), k.c(MET(STEEL), 0.015, 0.2, 0, -0.16, 0));
      bridge.add(head);
      const jet = k.beam(0x9fe3ff, 0.34, 0, -0.42, 0, 'y', 0.008);
      head.add(jet);
      k.on((t) => {
        bridge.position.x = Math.sin(t * 0.8) * 0.32;
        head.position.z = Math.sin(t * 2.3) * 0.22;
      });
      k.fxOn(head, 'mist', 10, { c: 0xbfe6ff, d: [0, -1, 0] });
      k.pipe(BLUE, 0.02, -0.44, 0.2, -0.45, -0.44, 0.9, -0.45);
      k.fx('drop', 3, 0.3, 0.22, -0.36);
    }
  },
  SLAB: (k, x) => {
    k.s(0x1f8f6a, 0.14, 0.3, 0.12, -0.4, 0.8);
    k.s(0x16202a, 0.1, 0.42, 0.09, -0.36, 0.9);
    if (x.mk === 1) {
      // Wet tile saw: a small blade in a guard, water dribbling on it.
      k.b(BLUE, 0.4, 0.08, 0.16, -0.2, 0.04, -0.41);
      const arm = k.g(-0.4, 0.36, -0.4, k.b(DARK, 0.4, 0.05, 0.05, 0.2, 0, 0));
      const blade = k.g(0.36, -0.04, 0, k.c(MET(0xd9dee2), 0.11, 0.012, 0, 0, 0, 'z'), k.b(IRON, 0.2, 0.014, 0.014, 0, 0, 0));
      arm.add(blade, k.t0(YEL, 0.12, 0.02, 0.36, -0.04, 0, 'z', Math.PI));
      k.spin(blade, 'z', 18);
      k.on((_, w) => (arm.rotation.z = -0.1 - 0.3 * w));
      k.b(IRON, 0.04, 0.4, 0.04, -0.4, 0.2, -0.44);
      k.fx('drop', 6, -0.05, 0.3, -0.4);
    } else if (x.mk === 2) {
      // Diamond wire saw: a loop of wire between two pulleys that comes down through the stone.
      const frame = k.g(-0.15, 0.6, -0.42);
      const p1 = k.g(-0.26, 0, 0, k.c(YEL, 0.09, 0.03, 0, 0, 0, 'z'), k.b(DARK, 0.15, 0.02, 0.035, 0, 0, 0));
      const p2 = k.g(0.26, 0, 0, k.c(YEL, 0.09, 0.03, 0, 0, 0, 'z'), k.b(DARK, 0.15, 0.02, 0.035, 0, 0, 0));
      frame.add(p1, p2, k.b(GLOW(0xd9f6ff, 0.6), 0.52, 0.006, 0.006, 0, -0.09, 0), k.b(MET(STEEL), 0.52, 0.006, 0.006, 0, 0.09, 0), k.b(IRON, 0.6, 0.04, 0.03, 0, 0.16, -0.02));
      k.spin(p1, 'z', 12);
      k.spin(p2, 'z', 12);
      k.bob(frame, 'y', 0.16, 0.35);
      for (const px of [-0.45, 0.15]) k.b(IRON, 0.04, 1, 0.04, px, 0.5, -0.47);
      k.fxOn(frame, 'mist', 5, { c: 0xbfe6ff });
      k.fx('glint', 2, 0.3, 0.26, -0.4, { c: 0x35e0a0 });
    } else {
      // CNC lapping line: three laps turning in slurry until the slab is a mirror.
      k.b(0x39424c, 0.6, 0.1, 0.17, -0.18, 0.05, -0.41);
      for (let i = 0; i < 3; i++) {
        const lap = k.g(-0.38 + i * 0.2, 0.13, -0.41, k.c(MET(0xd9dee2), 0.085, 0.03, 0, 0, 0), k.b(0x1f8f6a, 0.1, 0.012, 0.03, 0, 0.02, 0));
        k.spin(lap, i % 2 ? 'y' : '-y', 5 + i);
        const quill = k.c(MET(STEEL), 0.02, 0.3, -0.38 + i * 0.2, 0.34, -0.41);
        k.bob(quill, 'y', 0.02, 1 + i * 0.3);
      }
      k.b(BLUE, 0.66, 0.08, 0.1, -0.18, 0.55, -0.44);
      for (const px of [-0.48, 0.12]) k.b(BLUE, 0.04, 0.6, 0.04, px, 0.3, -0.47);
      k.fx('glint', 5, -0.18, 0.2, -0.38);
      k.fx('drop', 2, -0.18, 0.5, -0.4, { c: 0xbfc8d0 });
      k.leds(5, CYAN, -0.38, 0.6, -0.385, 0.1, 2);
    }
  },
  LAYUP: (k, x) => {
    const roll = (px: number, y: number) => {
      k.c(0x23262b, 0.07, 0.3, px, y, -0.42, 'x');
      k.c(0xd9c9a0, 0.025, 0.32, px, y, -0.42, 'x');
    };
    if (x.mk === 1) {
      // Hand layup: a roll of prepreg, a squeegee, a small oven with a glowing door.
      roll(-0.25, 0.5);
      for (const px of [-0.42, -0.08]) k.b(IRON, 0.03, 0.5, 0.03, px, 0.25, -0.45);
      const sq = k.g(0, 0.6, 0, k.b(YEL, 0.3, 0.04, 0.04, 0, 0, 0), k.b(DARK, 0.3, 0.1, 0.01, 0, -0.06, 0));
      k.on((t) => {
        sq.position.z = Math.sin(t * 1.6) * 0.18;
        sq.position.y = 0.42 + 0.06 * Math.cos(t * 1.6);
      });
      k.b(0xd9dee2, 0.3, 0.3, 0.16, 0.3, 0.15, -0.41);
      k.panel(0xff7a2a, 0.2, 0.16, 0.3, 0.15, -0.325, 0.7);
      k.fx('steam', 0.8, 0.3, 0.32, -0.4);
    } else if (x.mk === 2) {
      // Vacuum-bag autoclave: a pressure vessel with a door wheel, a vacuum hose and steam when it vents.
      k.c(MET(0x9aa4ae), 0.24, 0.7, -0.08, 0.28, -0.34, 'x');
      for (const px of [-0.4, 0.24]) k.t0(MET(IRON), 0.245, 0.016, px, 0.28, -0.34, 'x');
      const wheel = k.g(0.3, 0.28, -0.34, k.t0(YEL, 0.13, 0.016, 0, 0, 0, 'x'), k.b(YEL, 0.02, 0.26, 0.02, 0, 0, 0), k.b(YEL, 0.02, 0.02, 0.26, 0, 0, 0));
      k.swing(wheel, 'x', 2.2, 0.25);
      k.pipe(BLUE, 0.015, -0.3, 0.52, -0.34, -0.44, 0.9, -0.44);
      k.gauge(-0.05, 0.62, -0.34, 0.4, 0.07);
      k.gauge(0.12, 0.62, -0.34, 0.7, 0.05, BLUE);
      k.fx('steam', 3, 0.4, 0.5, -0.34);
      k.lamp(RED, 0.03, -0.25, 0.6, -0.34, 1);
    } else {
      // Automated fibre placement: a robot lays every tow from a creel of spools.
      for (let i = 0; i < 4; i++) {
        const sp = k.g(0.18 + (i % 2) * 0.16, 0.5 + Math.floor(i / 2) * 0.2, -0.44, k.c(0x23262b, 0.06, 0.05, 0, 0, 0, 'z'), k.b(YEL, 0.11, 0.012, 0.055, 0, 0, 0));
        k.spin(sp, 'z', 2 + i * 0.7);
      }
      k.b(IRON, 0.04, 0.8, 0.04, 0.26, 0.4, -0.47);
      const A = k.arm(ORANGE, -0.25, 0, -0.42, 0.44, 0.4);
      A.tip.add(k.c(DARK, 0.05, 0.1, 0, 0.08, 0, 'x'), k.b(GLOW(0xff7a2a, 1.2), 0.08, 0.02, 0.02, 0, 0.14, 0));
      k.reach(A, 0.7, 0.7, 0.25);
      k.fxOn(A.tip, 'glint', 3, { c: 0xff9a4a });
      k.pipe(0x23262b, 0.006, 0.2, 0.55, -0.44, -0.2, 0.75, -0.3);
    }
  },
  PLANE: (k) => {
    // Planer and jointer: a cutterhead spinning in its guard, shavings curling off, an axe-head sign of its trade.
    k.b(0x2f6f4f, 0.9, 0.16, 0.16, 0, 0.08, -0.41);
    const head = k.g(0, 0.2, -0.41, k.c(MET(STEEL), 0.05, 0.6, 0, 0, 0, 'x'));
    for (let i = 0; i < 3; i++) head.add(k.b(MET(0xd9dee2), 0.6, 0.012, 0.03, 0, Math.cos((i / 3) * TAU) * 0.05, Math.sin((i / 3) * TAU) * 0.05));
    k.spin(head, 'x', 20);
    k.b(YEL, 0.64, 0.03, 0.14, 0, 0.29, -0.41);
    const press = k.portal(0x2f6f4f, 0.3, 0.86);
    const roller = k.c(DARK, 0.05, 0.6, 0, -0.14, 0, 'z');
    press.add(roller);
    k.spin(roller, 'z', 6);
    k.strike(press, 0.06);
    const axe = k.g(-0.38, 0.72, -0.44, k.b(WOOD, 0.03, 0.36, 0.03, 0, 0, 0), k.b(MET(STEEL), 0.14, 0.1, 0.02, 0.06, 0.13, 0));
    k.swing(axe, 'z', 0.5, 0.9);
    k.fx('chip', 9, 0, 0.3, -0.36, { c: 0xe9c98a, d: [-0.5, 1, 0.3] });
  },
  CNC: (k, x) => {
    // The gears of its icon turn behind every Mk.
    k.gear(x.mk === 3 ? CYAN : x.mk === 2 ? BLUE : ORANGE, 0.13, -0.4, 0.26, -0.44, 'z', 1.6, 8);
    k.gear(STEEL, 0.09, -0.24, 0.42, -0.44, 'z', -2.3, 6);
    if (x.mk === 1) {
      // Wood router: a light gantry, a spindle, chips flying.
      const br = k.portal(ORANGE, 0, 0.88, 0.06);
      const z = k.g(0, -0.06, 0, k.b(DARK, 0.12, 0.2, 0.12, 0, 0, 0), k.c(MET(STEEL), 0.035, 0.22, 0, -0.2, 0));
      const bit = k.c(MET(0xd9dee2), 0.012, 0.12, 0, -0.36, 0);
      z.add(bit);
      br.add(z);
      k.spin(bit, 'y', 40);
      k.on((t, w) => {
        br.position.x = Math.sin(t * 1.3) * 0.3;
        z.position.z = Math.sin(t * 2.9) * 0.2;
        z.position.y = -0.06 - 0.1 * w;
      });
      k.fxOn(bit, 'chip', 10, { c: 0xe9c98a });
    } else if (x.mk === 2) {
      // Rigid gantry mill: twin columns, an enclosure of glass, flood coolant.
      const br = k.portal(BLUE, 0, 0.95, 0.1);
      k.b(BLUE, 0.1, 0.95, 0.1, 0, 0.475, -0.45);
      const z = k.g(0, -0.1, 0, k.b(WHITE, 0.16, 0.3, 0.16, 0, 0, 0), k.c(MET(STEEL), 0.045, 0.2, 0, -0.24, 0));
      const bit = k.c(MET(0xd9dee2), 0.018, 0.12, 0, -0.38, 0);
      z.add(bit, k.pipe(CYAN, 0.008, 0.07, -0.1, 0.05, 0.03, -0.36, 0.02));
      br.add(z);
      k.spin(bit, 'y', 50);
      k.on((t, w) => {
        br.position.x = Math.sin(t * 1.7) * 0.28;
        z.position.z = Math.sin(t * 3.7) * 0.2;
        z.position.y = -0.1 - 0.08 * w;
      });
      k.b(GLASS(0x9fd6ff, 0.18), 1, 0.5, 0.01, 0, 0.3, 0.49);
      k.fxOn(bit, 'mist', 8, { c: 0xbff3ff });
      k.fxOn(bit, 'chip', 5, { c: 0xd9dee2 });
      k.panel(0x35e0a0, 0.14, 0.1, 0.4, 0.62, -0.44, 2);
      k.lamp(GREEN, 0.03, 0.4, 0.74, -0.44, 0.7);
    } else {
      // 5-axis diamond mill: a head that tilts and swivels, a tool carousel, blue sparks off the stone.
      const br = k.portal(0xd9dee2, 0, 1, 0.1);
      const tilt = k.g(0, -0.14, 0, k.s(DARK, 0.1, 0, 0, 0), k.c(MET(STEEL), 0.05, 0.26, 0, -0.16, 0));
      const bit = k.c(GLOW(0x9fe9ff, 1.4), 0.014, 0.12, 0, -0.34, 0);
      tilt.add(bit);
      br.add(tilt, k.b(DARK, 0.18, 0.12, 0.2, 0, -0.02, 0));
      k.spin(bit, 'y', 60);
      k.on((t, w) => {
        br.position.x = Math.sin(t * 1.5) * 0.26;
        tilt.rotation.x = Math.sin(t * 2.2) * 0.6;
        tilt.rotation.z = Math.cos(t * 1.7) * 0.5;
        tilt.position.y = -0.14 - 0.06 * w;
      });
      const car = k.g(0.36, 0.7, -0.44, k.c(DARK, 0.13, 0.03, 0, 0, 0, 'z'));
      for (let i = 0; i < 8; i++) car.add(k.c(MET(i % 2 ? 0xd9dee2 : YEL), 0.014, 0.08, Math.cos((i / 8) * TAU) * 0.1, Math.sin((i / 8) * TAU) * 0.1, 0.04, 'z'));
      k.spin(car, 'z', 1.2);
      k.b(IRON, 0.04, 0.7, 0.04, 0.36, 0.35, -0.47);
      k.fxOn(bit, 'spark', 8, { c: [0x9fe9ff, 0xffffff, 0x35d6e0] });
      k.fxOn(bit, 'mist', 5, { c: 0xbff3ff });
      k.leds(6, CYAN, -0.12, 1.06, 0.47, 0.05, 2.5);
    }
  },
  CMM: (k) => {
    // A granite table, a bridge, a ruby-tipped probe that touches point after point.
    k.b(0x39424c, 0.9, 0.06, 0.16, 0, 0.03, -0.41);
    const quill = k.g(0, 0.86, 0, k.b(WHITE, 0.07, 0.4, 0.07, 0, -0.1, 0), k.c(MET(STEEL), 0.008, 0.2, 0, -0.38, 0), k.s(GLOW(0xff2a4a, 1.5), 0.022, 0, -0.5, 0));
    k.on((t, w) => {
      const step = Math.floor(t * 1.5);
      quill.position.x = ((step * 37) % 7) / 7 * 0.5 - 0.25;
      quill.position.z = ((step * 53) % 5) / 5 * 0.36 - 0.18;
      quill.position.y = 0.86 - 0.12 * Math.abs(Math.sin(t * 1.5 * Math.PI)) - 0.1 * w;
    });
    const sq = k.g(0.36, 0.5, -0.44, k.b(YEL, 0.03, 0.3, 0.02, -0.1, 0, 0), k.b(YEL, 0.24, 0.03, 0.02, 0.005, -0.135, 0));
    const hyp = k.b(YEL, 0.03, 0.36, 0.02, 0.005, 0, 0);
    hyp.rotation.z = 0.68;
    sq.add(hyp);
    k.swing(sq, 'y', 0.4, 0.3);
    k.b(IRON, 0.03, 0.4, 0.03, 0.36, 0.2, -0.46);
    k.panel(0x9fe3ff, 0.2, 0.12, -0.32, 0.5, -0.44, 1.5);
    k.b(IRON, 0.03, 0.44, 0.03, -0.32, 0.22, -0.46);
    k.fx('glint', 3, 0, 0.3, 0, { work: true, c: 0xff6a7a });
  },
  DUST: (k) => {
    // A cyclone: a cone that turns the air, a hose that sucks, a bin of dust below.
    k.c(0x2f6f9f, 0.16, 0.26, 0, 0.82, -0.4);
    k.k(0x2f6f9f, 0.16, 0.34, 0, 0.52, -0.4, '-y');
    k.c(DARK, 0.09, 0.2, 0, 0.1 + k.F + 0.26, -0.4);
    k.c(DARK, 0.09, 0.3, 0, k.F + 0.15, -0.4);
    const swirl = k.g(0, 0.82, -0.4);
    for (let i = 0; i < 3; i++) swirl.add(k.s(0xe9c98a, 0.02, Math.cos((i / 3) * TAU) * 0.17, (i - 1) * 0.07, Math.sin((i / 3) * TAU) * 0.17));
    k.spin(swirl, 'y', 9);
    k.pipe(0x8a929c, 0.04, 0.16, 0.86, -0.4, 0.3, 0.86, -0.1);
    k.pipe(0x8a929c, 0.04, 0.3, 0.86, -0.1, 0.3, 0.5, 0);
    k.fan(STEEL, 0.08, 0, 0.98, -0.4, 'y', 14);
    k.fx('chip', 4, 0.3, 0.2, 0, { c: 0xe9c98a, d: [0, 0.7, 0] });
  },
  CARVE: (k, x) => {
    if (x.mk === 1) {
      // Carving bench: a mallet taps a chisel, gouges stand in a rack.
      const chisel = k.g(0.05, 0.42, 0, k.b(WOOD, 0.035, 0.16, 0.035, 0, 0.12, 0), k.b(MET(0xd9dee2), 0.03, 0.2, 0.012, 0, -0.06, 0));
      chisel.rotation.z = -0.5;
      const mallet = k.g(0.36, 0.62, 0, k.b(WOOD, 0.03, 0.3, 0.03, -0.12, 0, 0), k.c(0xc79a5b, 0.06, 0.12, -0.28, 0, 0, 'z'));
      k.on((t) => {
        const hit = Math.max(0, Math.sin(t * 5));
        mallet.rotation.z = -0.9 + hit * 0.8;
        chisel.position.y = 0.42 - hit * 0.03;
      });
      for (let i = 0; i < 5; i++) k.b(i % 2 ? WOOD : 0xc79a5b, 0.025, 0.2 + (i % 3) * 0.04, 0.025, -0.4 + i * 0.07, 0.14, -0.44);
      k.b(WOOD, 0.4, 0.04, 0.06, -0.26, 0.03, -0.44);
      k.fx('chip', 6, 0, 0.3, 0, { c: 0xe9c98a });
    } else if (x.mk === 2) {
      // Laser engraver: a red beam that scans the points in, smoke off the cut.
      const br = k.portal(RED, 0, 0.82, 0.06);
      const head = k.g(0, -0.06, 0, k.b(DARK, 0.1, 0.1, 0.1, 0, 0, 0), k.k(MET(STEEL), 0.03, 0.08, 0, -0.09, 0, '-y'));
      head.add(k.beam(0xff2a2a, 0.38, 0, -0.3, 0, 'y', 0.006));
      br.add(head);
      k.on((t) => {
        br.position.x = ((t * 0.5) % 1) * 0.56 - 0.28;
        head.position.z = Math.sin(t * 9) * 0.2;
      });
      k.fxOn(head, 'smoke', 3);
      k.fxOn(head, 'spark', 4, { c: [0xff5a3a, 0xffd24a] });
      k.c(0xd9dee2, 0.05, 0.5, 0.42, 0.35, -0.44, 'y');
      k.lamp(RED, 0.035, 0.42, 0.64, -0.44, 2.5);
    } else {
      // Diamond-wire inlay cell: an arm with a wire bow cuts stone inlays; gems glint in a tray.
      const A = k.arm(0xd9dee2, -0.28, 0, -0.42, 0.42, 0.38);
      A.tip.add(k.t0(MET(STEEL), 0.07, 0.008, 0, 0.1, 0, 'x', Math.PI), k.b(GLOW(0xd9f6ff, 1), 0.006, 0.006, 0.14, 0, 0.1, 0));
      k.reach(A, 0.9, 0.6, 0.25);
      k.fxOn(A.tip, 'glint', 5, { c: [0x35e0a0, 0x4aa8ff, 0xffffff] });
      k.b(DARK, 0.3, 0.04, 0.12, 0.28, 0.02, -0.42);
      [0x1c4a9c, 0xe6e6e6, 0x1f8f6a, 0xc9a23a].forEach((c, i) => k.throb(k.s(GLOW(c, 0.6), 0.03, 0.17 + i * 0.07, 0.07, -0.42, 0.7), 0.2, 1, i));
      k.b(IRON, 0.03, 0.8, 0.03, 0.42, 0.4, -0.46);
      k.lamp(CYAN, 0.03, 0.42, 0.83, -0.46, 1.2);
    }
  },
  INLAYV: (k) => {
    // A laser line runs along every inlay; a ruler slides beside it.
    const head = k.g(0, 0.86, 0, k.b(DARK, 0.12, 0.08, 0.3, 0, 0, 0));
    const sheet = k.b(GLASS(0xff3a3a, 0.35), 0.004, 0.56, 0.5, 0, -0.32, 0);
    head.add(sheet);
    k.bob(head, 'x', 0.3, 0.5);
    const ruler = k.g(0, 0.06, 0.42, k.b(YEL, 0.7, 0.012, 0.07, 0, 0, 0));
    for (let i = 0; i < 9; i++) ruler.add(k.b(BLACK, 0.008, 0.014, i % 2 ? 0.03 : 0.05, -0.32 + i * 0.08, 0, 0.01));
    k.bob(ruler, 'x', 0.08, 0.5);
    k.panel(0xff6a6a, 0.16, 0.1, 0.34, 0.5, -0.44, 4);
    k.b(IRON, 0.03, 0.44, 0.03, 0.34, 0.22, -0.46);
  },
  SAND: (k, x) => {
    k.pipe(0x8a929c, 0.035, 0.44, 0.1, -0.44, 0.44, 0.8, -0.44);
    if (x.mk === 1) {
      // Orbital sanders: two pads going round in little circles.
      for (let i = 0; i < 2; i++) {
        const pad = k.g(-0.18 + i * 0.36, 0.34, 0, k.c(YEL, 0.09, 0.03, 0, 0, 0), k.b(DARK, 0.1, 0.08, 0.08, 0, 0.06, 0), k.c(0xd9c9a0, 0.095, 0.01, 0, -0.02, 0));
        k.on((t) => {
          pad.position.x = -0.18 + i * 0.36 + Math.cos(t * 9 + i * 2) * 0.05;
          pad.position.z = Math.sin(t * 9 + i * 2) * 0.12;
        });
        k.fxOn(pad, 'smoke', 2, { c: 0xe9d9b0 });
      }
    } else if (x.mk === 2) {
      // Wide-belt sander: a belt running over three rollers above the lane.
      const hood = k.portal(0x2f6f4f, 0, 0.95, 0.08);
      hood.add(k.b(0x2f6f4f, 0.5, 0.16, 0.9, 0, -0.02, 0));
      for (const [rx, ry] of [[-0.16, 0.6], [0.16, 0.6], [0, 0.8]] as const) k.spin(k.c(DARK, 0.05, 0.86, rx, ry, 0, 'z'), 'z', 14);
      const belt = k.b(0xb08a5a, 0.36, 0.012, 0.84, 0, 0.545, 0);
      k.on((t) => (belt.position.x = Math.sin(t * 30) * 0.004));
      for (let i = 0; i < 6; i++) {
        const grit = k.b(0x8a6a40, 0.03, 0.014, 0.84, 0, 0.546, 0);
        k.on((t) => (grit.position.x = (((t * 0.8 + i / 6) % 1) - 0.5) * 0.34));
      }
      k.fx('smoke', 4, 0.2, 0.45, 0, { c: 0xe9d9b0, d: [0.6, 0.4, 0] });
    } else {
      // Robot sanding cell: an arm with a force-controlled spinning pad.
      const A = k.arm(YEL, -0.3, 0, -0.42, 0.44, 0.4);
      const pad = k.g(0, 0.1, 0, k.c(DARK, 0.08, 0.03, 0, 0, 0), k.b(RED, 0.16, 0.012, 0.02, 0, 0.02, 0));
      A.tip.add(pad);
      k.spin(pad, 'y', 30);
      k.reach(A, 0.8, 0.8, 0.22);
      k.fxOn(A.tip, 'smoke', 4, { c: 0xe9d9b0 });
      k.panel(0x35e0a0, 0.12, 0.08, 0.2, 0.4, -0.44, 2);
      k.b(IRON, 0.03, 0.36, 0.03, 0.2, 0.18, -0.46);
    }
    k.fx('chip', 3, 0.44, 0.84, -0.44, { c: 0xe9d9b0, d: [0, 0.4, 0] });
  },
  PAINT: (k, x) => {
    const [a, b] = opt(x.spec.points, 'pt_spray');
    if (x.mk === 1) {
      // Masking and a spray gun: two cups of paint, a gun that sweeps.
      const gun = k.g(0, 0.72, -0.3, k.b(MET(STEEL), 0.06, 0.08, 0.2, 0, 0, 0), k.c(a, 0.045, 0.1, 0, 0.09, -0.04), k.k(DARK, 0.03, 0.06, 0, -0.02, 0.13, 'z'));
      gun.rotation.x = 0.7;
      k.swing(gun, 'y', 0.7, 0.6);
      k.fxOn(gun, 'mist', 9, { c: [a, b], d: [0, -0.8, 0.7] });
      k.b(IRON, 0.03, 0.72, 0.03, 0, 0.36, -0.45);
      k.c(a, 0.06, 0.12, -0.3, 0.06, -0.42);
      k.c(b, 0.06, 0.12, -0.16, 0.06, -0.42);
      k.b(0x4a8fd0, 0.24, 0.01, 0.16, 0.3, 0.005, -0.4);
    } else if (x.mk === 2) {
      // Screen-print table: a frame, a squeegee that pulls the ink across.
      const frame = k.portal(DARK, -0.34, 0.5, 0.05);
      k.portal(DARK, 0.34, 0.5, 0.05);
      k.b(GLASS(0xffffff, 0.3), 0.66, 0.01, 0.8, 0, 0.46, 0);
      const sq = k.g(0, 0.5, 0, k.b(WOOD, 0.05, 0.1, 0.8, 0, 0.06, 0), k.b(a, 0.02, 0.05, 0.8, 0, 0, 0));
      k.bob(sq, 'x', 0.28, 0.6);
      k.fxOn(sq, 'drop', 3, { c: [a, b] });
      k.strike(frame, 0.04);
      k.c(a, 0.05, 0.14, -0.4, 0.07, -0.43);
      k.c(b, 0.05, 0.14, 0.4, 0.07, -0.43);
    } else {
      // UV flatbed printer: a head that shuttles across, four inks, a violet lamp that cures on the spot.
      const br = k.portal(WHITE, 0, 0.8, 0.07);
      const head = k.g(0, -0.06, 0, k.b(DARK, 0.2, 0.12, 0.14, 0, 0, 0), k.b(GLOW(0x9b4cff, 2), 0.04, 0.02, 0.14, 0.13, -0.06, 0), k.b(GLOW(0x9b4cff, 2), 0.04, 0.02, 0.14, -0.13, -0.06, 0));
      [0x35d6e0, 0xff4fb1, 0xf5e642, 0x17191c].forEach((c, i) => head.add(k.b(c, 0.035, 0.07, 0.05, -0.06 + i * 0.04, 0.09, 0)));
      br.add(head);
      k.on((t) => {
        br.position.x = ((t * 0.3) % 1) * 0.5 - 0.25;
        head.position.z = Math.sin(t * 7) * 0.28;
      });
      k.fxOn(head, 'glint', 5, { c: [0x9b4cff, a, b] });
      k.leds(5, PURPLE, -0.1, 0.88, 0.47, 0.05, 3);
    }
  },
  CLEANRM: (k) => {
    // A fan filter unit over the lane, strip curtains, clean air falling.
    k.b(WHITE, 0.6, 0.1, 0.6, 0, 0.95, 0);
    for (const [px, pz] of [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]] as const) k.b(0xbfc8d0, 0.03, 0.95 - k.F, 0.03, px, (0.95 + k.F) / 2, pz);
    k.fan(0x9fd6ff, 0.2, 0, 1.02, 0, 'y', 8, 5);
    for (let i = 0; i < 5; i++) k.swing(k.g(-0.24 + i * 0.12, 0.9, 0.29, k.b(GLASS(0x9fe3ff, 0.3), 0.1, 0.5, 0.008, 0, -0.25, 0)), 'x', 0.1, 0.5, i);
    k.fx('snow', 6, 0, 0.85, 0, { c: 0xd8f6ff });
    k.lamp(CYAN, 0.03, 0.26, 1.02, 0.26, 0.6);
  },
  CURE: (k) => {
    // A climate cabinet: a thermometer, a humidity drop, warm lamps that breathe.
    k.b(0xf0e6d2, 0.5, 0.8, 0.14, 0, 0.4 + k.F / 2, -0.4);
    k.b(GLASS(0xffd9a0, 0.35), 0.4, 0.5, 0.01, 0, 0.42, -0.325);
    for (let i = 0; i < 3; i++) k.throb(k.b(GLOW(0xffb85a, 1), 0.34, 0.02, 0.04, 0, 0.26 + i * 0.16, -0.36), 0.04, 0.3, i);
    const merc = k.b(GLOW(0xff3a3a, 1), 0.025, 0.2, 0.025, 0.3, 0.6, -0.36);
    k.on((t) => {
      merc.scale.y = 0.16 + 0.03 * Math.sin(t * 0.8);
      merc.position.y = 0.52 + merc.scale.y / 2;
    });
    k.b(WHITE, 0.045, 0.34, 0.02, 0.3, 0.66, -0.375);
    k.s(GLOW(0xff3a3a, 1), 0.03, 0.3, 0.5, -0.36);
    k.fx('steam', 0.6, 0, 0.85, -0.4);
  },
  FINISH: (k, x) => {
    const [a, b] = opt(x.spec.finish, 'fin_lacquer');
    // The palette of its icon, turning.
    const pal = k.g(0.38, 0.74, -0.44, k.c(0xe9c98a, 0.12, 0.02, 0, 0, 0, 'z'));
    [0xe2574a, 0x3b8bea, 0xf5c542, 0x4cb05b, a].forEach((c, i) => pal.add(k.s(c, 0.028, Math.cos((i / 5) * TAU) * 0.075, Math.sin((i / 5) * TAU) * 0.075, 0.02, 0.5)));
    k.spin(pal, 'z', 0.8);
    k.b(IRON, 0.03, 0.66, 0.03, 0.38, 0.33, -0.46);
    if (x.mk === 1) {
      // Spray booth: three walls of filter, an exhaust fan, a gun on a hook.
      k.b(0xd9dee2, 0.6, 0.6, 0.03, -0.1, 0.3, -0.47);
      k.fan(STEEL, 0.13, -0.1, 0.4, -0.44, 'z', 10);
      const gun = k.g(-0.1, 0.8, -0.2, k.b(MET(STEEL), 0.05, 0.07, 0.18, 0, 0, 0), k.c(a, 0.04, 0.09, 0, -0.08, -0.03));
      gun.rotation.x = 0.8;
      k.swing(gun, 'y', 0.6, 0.5);
      k.fxOn(gun, 'mist', 9, { c: [a, b], d: [0, -0.8, 0.7] });
      k.b(IRON, 0.03, 0.2, 0.03, -0.1, 0.9, -0.3);
    } else if (x.mk === 2) {
      // Anodise and polish line: a bubbling bath, a hoist that dips, a buffing wheel throwing light.
      k.b(0x39424c, 0.44, 0.2, 0.16, -0.22, 0.1, -0.41);
      k.b(GLASS(a, 0.6), 0.4, 0.02, 0.13, -0.22, 0.2, -0.41);
      k.fx('bubble', 5, -0.22, 0.2, -0.41, { c: [a, b] });
      const hoist = k.col(YEL, -0.22, 0.95, 0.06);
      const rack = k.g(0, -0.3, -0.41, k.b(MET(STEEL), 0.012, 0.4, 0.012, 0, 0.2, 0), k.b(MET(0xb9c2cc), 0.2, 0.14, 0.02, 0, 0, 0));
      hoist.add(rack);
      k.bob(rack, 'y', 0.14, 0.4);
      const buff = k.g(0.14, 0.34, -0.42, k.c(0xf0e6d2, 0.1, 0.05, 0, 0, 0, 'z'));
      k.spin(buff, 'z', 25);
      k.b(DARK, 0.1, 0.24, 0.1, 0.14, 0.12, -0.44);
      k.fx('glint', 5, 0.14, 0.36, -0.36, { c: [0xffffff, b] });
    } else {
      // Robotic finishing cell: an arm with a rotary bell, a mirror gloss you can see yourself in.
      const A = k.arm(WHITE, -0.25, 0, -0.42, 0.44, 0.4);
      const bell = k.g(0, 0.08, 0, k.k(MET(STEEL), 0.05, 0.08, 0, 0, 0));
      A.tip.add(bell);
      k.spin(bell, 'y', 40);
      k.reach(A, 0.6, 0.9, 0.2);
      k.fxOn(A.tip, 'mist', 10, { c: [a, b], d: [0, -0.4, 0.8] });
      k.fx('glint', 6, 0, 0.3, 0, { c: [0xffffff, b] });
      k.b(GLASS(0x9fd6ff, 0.16), 1, 0.6, 0.01, 0, 0.3, 0.49);
      k.leds(4, WHITE, -0.44, 0.9, -0.44, 0.07, 0.5, 0.03);
    }
  },
  PATINA: (k) => {
    // A finisher's bench: bottles of patina, a cloth pad that rubs in circles.
    [0x6b4a2a, 0x2f6f5f, 0x8a3a2a].forEach((c, i) => {
      k.c(GLASS(c, 0.8), 0.045, 0.16, -0.38 + i * 0.12, 0.08, -0.43);
      k.c(DARK, 0.02, 0.05, -0.38 + i * 0.12, 0.18, -0.43);
    });
    const pad = k.g(0, 0.36, 0, k.s(0xf0e6d2, 0.09, 0, 0, 0, 0.5), k.b(0xe0ad82, 0.05, 0.05, 0.14, 0, 0.06, -0.06));
    k.on((t) => {
      pad.position.x = Math.cos(t * 3) * 0.2;
      pad.position.z = Math.sin(t * 3) * 0.14;
    });
    k.fxOn(pad, 'glint', 3, { c: 0xffd9a0 });
    k.c(0xf5e6a0, 0.07, 0.06, 0.34, 0.03, -0.42);
    k.fx('steam', 0.5, 0.34, 0.08, -0.42, { c: 0xfff1c9 });
  },
  BRAND: (k) => {
    // A glowing brass die on a ram: it comes down, there is smoke, the maker's mark stays.
    const ram = k.col(IRON, 0, 0.95, 0.12);
    const die = k.g(0, -0.1, 0, k.c(MET(STEEL), 0.04, 0.3, 0, -0.05, 0), k.b(GLOW(0xff6a1f, 2), 0.16, 0.06, 0.12, 0, -0.24, 0));
    ram.add(die);
    k.strike(die, 0.3);
    k.fx('smoke', 8, 0, 0.3, 0, { work: true });
    k.fx('fire', 6, 0, 0.3, 0, { work: true });
    k.b(DARK, 0.2, 0.26, 0.14, 0.34, 0.13, -0.42);
    k.fx('fire', 4, 0.34, 0.28, -0.42);
    k.b(GLOW(0xff7a2a, 1.2), 0.14, 0.03, 0.1, 0.34, 0.27, -0.42);
  },
  VISION: (k) => {
    // A line-scan camera on the lintel: a strobe that fires on every board, a line of light that sweeps.
    k.b(DARK, 0.2, 0.14, 0.2, 0, 0.86, 0);
    k.c(BLACK, 0.06, 0.1, 0, 0.76, 0);
    k.c(GLASS(0x9fd6ff, 0.6), 0.05, 0.01, 0, 0.705, 0);
    const flash = k.lamp(0xffffff, 0.05, 0.14, 0.8, 0);
    k.on((_, w) => (lit(flash).emissiveIntensity = 0.2 + 5 * w));
    const line = k.b(GLASS(0xffffff, 0.5), 0.01, 0.01, 0.6, 0, 0.3, 0);
    k.bob(line, 'x', 0.3, 0.9);
    k.t0(GLOW(0xffffff, 1.2), 0.12, 0.012, 0, 0.72, 0, 'y');
    k.panel(0x4aa8ff, 0.2, 0.14, -0.33, 0.5, -0.44, 3);
    k.b(IRON, 0.03, 0.44, 0.03, -0.33, 0.22, -0.46);
    k.fx('glint', 6, 0, 0.35, 0, { work: true });
  },
  GLOSS: (k) => {
    // A gloss meter that kisses the board and a roll of cross-hatch tape; sparkles off the finish.
    const meter = k.g(0, 0.7, 0, k.b(0x5a3fbf, 0.18, 0.1, 0.1, 0, 0, 0), k.panel(0xfff3b0, 0.1, 0.05, 0, 0.01, 0.055, 2));
    k.strike(meter, 0.36);
    const tape = k.g(0.34, 0.5, -0.44, k.c(0xf5e6a0, 0.08, 0.04, 0, 0, 0, 'z'), k.c(DARK, 0.04, 0.045, 0, 0, 0, 'z'));
    k.spin(tape, 'z', 1.5);
    k.b(IRON, 0.03, 0.44, 0.03, 0.34, 0.22, -0.46);
    for (let i = 0; i < 4; i++) k.throb(k.s(GLOW(0xfff3b0, 2), 0.022, -0.3 + i * 0.2, 0.3 + (i % 2) * 0.1, 0.3, 1), 0.6, 1.3, i * 1.7);
    k.fx('glint', 5, 0, 0.3, 0);
  },

  // ---- the pieces and the hardware ----
  CHECKERS: (k, x) => {
    const [a, b] = opt(x.spec.checkers, 'ch_acrylic');
    k.stack([a, b], 6, 0.045, 0.03, 0.4, 0, -0.42);
    k.stack([b, a], 4, 0.045, 0.03, 0.3, 0, -0.44);
    if (x.mk === 1) {
      // Hand lathe: a blank spinning between centres, a tool that feeds in, shavings.
      k.b(0x2f6f4f, 0.6, 0.06, 0.14, -0.15, 0.03, -0.41);
      k.b(0x2f6f4f, 0.12, 0.24, 0.14, -0.4, 0.18, -0.41);
      const work = k.c(a, 0.05, 0.3, -0.18, 0.22, -0.41, 'x');
      k.spin(work, 'x', 20);
      k.k(MET(STEEL), 0.025, 0.08, 0.04, 0.22, -0.41, '-x');
      const tool = k.b(MET(0xd9dee2), 0.03, 0.03, 0.14, -0.18, 0.22, -0.3);
      k.bob(tool, 'x', 0.1, 0.8);
      k.fxOn(tool, 'chip', 6, { c: a });
    } else if (x.mk === 2) {
      // Injection press and tumbler: a six-sided drum going round, checkers clattering in it.
      k.b(DARK, 0.18, 0.3, 0.14, -0.38, 0.15, -0.41);
      const ram = k.c(MET(STEEL), 0.03, 0.2, -0.24, 0.2, -0.41, 'x');
      k.bob(ram, 'x', 0.04, 1.5);
      const drum = k.g(0, 0.26, -0.4, k.c(0x2f6f9f, 0.18, 0.16, 0, 0, 0, 'z'));
      for (let i = 0; i < 6; i++) drum.add(k.b(0x1f4f7f, 0.02, 0.18, 0.17, Math.cos((i / 6) * TAU) * 0.17, Math.sin((i / 6) * TAU) * 0.17, 0)).rotation.z = (i / 6) * TAU;
      for (let i = 0; i < 4; i++) drum.add(k.c(i % 2 ? a : b, 0.04, 0.025, Math.cos(i * 1.7) * 0.09, Math.sin(i * 1.7) * 0.09, 0.09, 'z'));
      k.spin(drum, 'z', 2.5);
      k.fx('chip', 3, 0, 0.3, -0.3, { c: [a, b] });
    } else {
      // Multi-cavity cell: a carousel of moulds, thirty checkers a shot popping up in two colours.
      const car = k.g(-0.12, 0.08, -0.38, k.c(MET(0xa8b2bc), 0.2, 0.06, 0, 0, 0));
      for (let i = 0; i < 8; i++) {
        const ch = k.c(i % 2 ? a : b, 0.04, 0.03, Math.cos((i / 8) * TAU) * 0.14, 0.05, Math.sin((i / 8) * TAU) * 0.14);
        car.add(ch);
        k.on((t) => (ch.position.y = 0.05 + Math.max(0, Math.sin(t * 3 + i * 0.8)) * 0.1));
      }
      k.spin(car, 'y', 1.2);
      const press = k.col(BLUE, -0.12, 0.8, 0.08);
      const plat = k.b(MET(STEEL), 0.3, 0.05, 0.14, 0, -0.3, -0.38);
      press.add(plat);
      k.bob(plat, 'y', 0.1, 1.5);
      k.fx('steam', 2, -0.12, 0.3, -0.38);
      k.fx('glint', 3, -0.12, 0.2, -0.38, { c: [a, b] });
    }
  },
  DICE: (k, x) => {
    const [a, b] = opt(x.spec.dice, 'di_acrylic');
    // The die of its icon, turning over the machine.
    const die = k.g(0.36, 0.8, -0.42, k.b(a, 0.14, 0.14, 0.14, 0, 0, 0));
    for (const [px, py] of [[-0.035, -0.035], [0.035, 0.035], [0, 0]] as const) die.add(k.s(b, 0.014, px, py, 0.072, 0.4));
    die.add(k.s(b, 0.014, 0.072, 0, 0, 1), k.s(b, 0.014, 0, 0.072, 0.03, 1), k.s(b, 0.014, 0, 0.072, -0.03, 1));
    k.on((t) => die.rotation.set(t * 1.1, t * 0.7, 0));
    k.b(IRON, 0.02, 0.7, 0.02, 0.36, 0.35, -0.46);
    if (x.mk === 1) {
      // Tumbler: a tilted barrel going round, dice jumping in it.
      const barrel = k.g(-0.15, 0.24, -0.38, k.c(0x9a5a2a, 0.16, 0.3, 0, 0, 0), k.t0(MET(STEEL), 0.165, 0.012, 0, 0.1, 0, 'y'), k.t0(MET(STEEL), 0.165, 0.012, 0, -0.1, 0, 'y'));
      barrel.rotation.z = 0.9;
      k.spin(barrel, 'y', 3);
      for (let i = 0; i < 3; i++) {
        const d = k.b(i % 2 ? a : b, 0.05, 0.05, 0.05, -0.02 + i * 0.05, 0.4, -0.38);
        k.on((t) => {
          d.position.y = 0.42 + Math.abs(Math.sin(t * 5 + i * 2)) * 0.12;
          d.rotation.set(t * 6 + i, t * 5, 0);
        });
      }
    } else if (x.mk === 2) {
      // Precision dice mill: a spindle squares a die that turns face by face.
      const blank = k.b(a, 0.12, 0.12, 0.12, -0.15, 0.14, -0.36);
      k.on((t) => (blank.rotation.y = Math.floor(t * 1.5) * (Math.PI / 2)));
      const sp = k.col(WHITE, -0.15, 0.8, 0.08);
      const bit = k.c(MET(0xd9dee2), 0.014, 0.3, 0, -0.3, -0.36);
      sp.add(bit, k.b(DARK, 0.1, 0.16, 0.1, 0, -0.08, -0.36));
      k.spin(bit, 'y', 50);
      k.bob(bit, 'y', 0.05, 1.5);
      k.fx('chip', 6, -0.15, 0.24, -0.36, { c: a });
    } else {
      // Laser-balanced dice cell: a die floating on air, weighed, trimmed by three beams.
      const d = k.b(a, 0.11, 0.11, 0.11, -0.15, 0.4, -0.36);
      k.on((t) => {
        d.position.y = 0.4 + Math.sin(t * 2) * 0.03;
        d.rotation.set(t * 2, t * 1.4, t);
      });
      k.c(MET(STEEL), 0.1, 0.06, -0.15, 0.03, -0.36);
      k.t0(GLOW(CYAN, 1.5), 0.08, 0.008, -0.15, 0.07, -0.36, 'y');
      for (let i = 0; i < 3; i++) {
        const an = (i / 3) * TAU;
        k.b(DARK, 0.04, 0.3 + i * 0.04, 0.04, -0.15 + Math.cos(an) * 0.26, 0.2, -0.36 + Math.sin(an) * 0.1);
        k.pipe(GLOW(0xff2a4a, 2), 0.004, -0.15 + Math.cos(an) * 0.26, 0.38, -0.36 + Math.sin(an) * 0.1, -0.15, 0.4, -0.36);
      }
      k.fx('glint', 5, -0.15, 0.4, -0.36, { c: [0xff6a7a, b] });
      k.panel(0x35e0a0, 0.12, 0.07, -0.4, 0.6, -0.44, 3);
    }
  },
  DICEBAL: (k) => {
    // A glass of salt water: a die floats in it and spins; the shaker tops it up.
    k.c(GLASS(0x9fe3ff, 0.35), 0.13, 0.36, 0, 0.6, 0);
    k.c(GLASS(0x4aa8ff, 0.45), 0.12, 0.2, 0, 0.53, 0);
    const d = k.b(WHITE, 0.07, 0.07, 0.07, 0, 0.64, 0);
    k.on((t) => {
      d.position.y = 0.63 + Math.sin(t * 2) * 0.015;
      d.rotation.set(Math.sin(t) * 0.4, t * 2.5, 0);
    });
    k.b(GLASS(0x9fe3ff, 0.3), 0.3, 0.01, 0.3, 0, 0.42, 0);
    const shaker = k.g(0.3, 0.86, -0.3, k.c(WHITE, 0.045, 0.12, 0, 0, 0), k.s(MET(STEEL), 0.045, 0, 0.06, 0, 0.6));
    shaker.rotation.z = 2.4;
    k.bob(shaker, 'y', 0.03, 3);
    k.fxOn(shaker, 'snow', 5);
    k.fx('bubble', 2, 0, 0.5, 0);
  },
  FASTEN: (k, x) => {
    const [a] = opt(x.spec.hardware, 'hw_brass');
    // The bolt of its icon, turning itself in.
    const bolt = k.g(0.38, 0.62, -0.43, k.c(MET(a), 0.03, 0.26, 0, 0, 0), k.c(MET(a), 0.06, 0.05, 0, 0.15, 0));
    for (let i = 0; i < 5; i++) bolt.add(k.t0(MET(a), 0.034, 0.006, 0, -0.1 + i * 0.04, 0, 'y'));
    k.spin(bolt, 'y', 4);
    k.bob(bolt, 'y', 0.05, 0.6);
    const bins = [RED, BLUE, YEL, GREEN];
    if (x.mk === 1) {
      // Parts bins: four bins, a hand scoop.
      bins.forEach((c, i) => {
        k.b(c, 0.14, 0.12, 0.14, -0.4 + i * 0.16, 0.06 + (i % 2) * 0.13, -0.42);
        k.s(MET(a), 0.025, -0.4 + i * 0.16, 0.14 + (i % 2) * 0.13, -0.4, 0.6);
      });
      const scoop = k.g(0, 0.5, -0.3, k.b(MET(STEEL), 0.08, 0.03, 0.12, 0, 0, 0));
      k.bob(scoop, 'x', 0.25, 0.4);
    } else if (x.mk === 2) {
      // Pick-to-light: every bin has a lamp, and they light in the order of the kit.
      bins.concat(bins).forEach((c, i) => {
        k.b(c, 0.12, 0.1, 0.13, -0.42 + (i % 4) * 0.14, 0.05 + Math.floor(i / 4) * 0.16, -0.42);
        k.lamp(GREEN, 0.02, -0.42 + (i % 4) * 0.14, 0.13 + Math.floor(i / 4) * 0.16, -0.35, 0.7, -i * 0.8);
      });
      k.b(IRON, 0.6, 0.03, 0.14, -0.21, 0.135, -0.42);
      k.panel(0x35e0a0, 0.2, 0.06, -0.21, 0.4, -0.38, 2);
    } else {
      // Vision kitting robot: a delta picker under a camera that counts every screw.
      bins.forEach((c, i) => k.b(c, 0.12, 0.08, 0.13, -0.42 + i * 0.14, 0.04, -0.42));
      const top = k.col(WHITE, -0.2, 0.9, 0.07);
      const pick = k.g(0, -0.4, -0.3, k.c(DARK, 0.05, 0.03, 0, 0, 0), k.c(MET(a), 0.012, 0.06, 0, -0.04, 0));
      top.add(pick, k.b(DARK, 0.2, 0.06, 0.2, 0, -0.04, -0.3));
      for (let i = 0; i < 3; i++) {
        const rod = k.pipe(MET(STEEL), 0.008, Math.cos((i / 3) * TAU) * 0.08, -0.07, -0.3 + Math.sin((i / 3) * TAU) * 0.08, 0, -0.4, -0.3);
        top.add(rod);
      }
      k.on((t) => {
        pick.position.x = Math.sin(t * 4) * 0.12;
        pick.position.y = -0.4 - 0.08 * Math.abs(Math.sin(t * 8));
      });
      const cam = k.lamp(0xffffff, 0.03, 0.1, -0.04, -0.3, 3);
      top.add(cam);
      k.fx('glint', 3, -0.2, 0.15, -0.4, { c: a });
    }
  },
  FELT: (k, x) => {
    const [a, b] = opt(x.spec.lining, 'ln_felt');
    // A roll of the lining, feeding out.
    const roll = k.g(-0.3, 0.52, -0.43, k.c(a, 0.09, 0.3, 0, 0, 0, 'x'), k.c(0xd9c9a0, 0.03, 0.32, 0, 0, 0, 'x'), k.b(b, 0.3, 0.008, 0.02, 0, 0.09, 0));
    k.spin(roll, 'x', 1.5);
    for (const px of [-0.46, -0.14]) k.b(IRON, 0.02, 0.52, 0.02, px, 0.26, -0.45);
    k.b(a, 0.3, 0.008, 0.3, -0.3, 0.36, -0.3).rotation.x = 0.5;
    // Two dice cups.
    k.c(b, 0.05, 0.1, 0.4, 0.05, -0.42, 'y', 0.8);
    k.c(b, 0.05, 0.1, 0.28, 0.05, -0.44, 'y', 0.8);
    if (x.mk === 1) {
      // Scissors that snip.
      const sc = k.g(0.1, 0.44, -0.1);
      const b1 = k.g(0, 0, 0, k.b(MET(0xd9dee2), 0.03, 0.26, 0.01, 0, 0.1, 0), k.t0(RED, 0.035, 0.01, 0, -0.07, 0, 'z'));
      const b2 = k.g(0, 0, 0.012, k.b(MET(0xd9dee2), 0.03, 0.26, 0.01, 0, 0.1, 0), k.t0(RED, 0.035, 0.01, 0, -0.07, 0, 'z'));
      sc.add(b1, b2);
      sc.rotation.set(0, 0, -1.2);
      k.on((t) => {
        const o = 0.25 * (0.5 + 0.5 * Math.sin(t * 7));
        b1.rotation.z = o;
        b2.rotation.z = -o;
      });
      k.bob(sc, 'x', 0.15, 0.5);
      k.fx('chip', 2, 0.1, 0.36, -0.1, { c: a });
    } else if (x.mk === 2) {
      // Die cutter: a steel-rule die on a press that stamps the shape out.
      const press = k.col(0x2f6f4f, 0.1, 0.9, 0.1);
      const die = k.g(0, -0.2, 0, k.b(MET(STEEL), 0.4, 0.05, 0.34, 0, 0, 0), k.b(0xd9c9a0, 0.36, 0.03, 0.3, 0, -0.04, 0), k.c(MET(STEEL), 0.03, 0.2, 0, 0.12, 0));
      press.add(die);
      k.strike(die, 0.34);
      k.fx('chip', 6, 0.1, 0.3, 0, { c: [a, b], work: true });
    } else {
      // Laser cutter and laminator: a beam that traces the shape, hot rollers that bond it.
      const br = k.portal(WHITE, 0.1, 0.8, 0.06);
      const head = k.g(0, -0.05, 0, k.b(DARK, 0.08, 0.08, 0.08, 0, 0, 0));
      head.add(k.beam(0x4aff8a, 0.36, 0, -0.26, 0, 'y', 0.006));
      br.add(head);
      k.on((t) => {
        br.position.x = 0.1 + Math.cos(t * 2) * 0.2;
        head.position.z = Math.sin(t * 2) * 0.2;
      });
      k.fxOn(head, 'smoke', 2);
      for (const y of [0.3, 0.42]) k.spin(k.c(GLOW(0xff7a2a, 0.6), 0.04, 0.5, 0.38, y, 0, 'z'), 'z', 6);
      k.fx('steam', 1.5, 0.38, 0.5, 0);
    }
  },

  // ---- assembly ----
  ASSY: (k, x) => {
    if (x.mk === 1) {
      // Assembly bench: a wrench that turns, a screwdriver, a tray of pieces.
      const wr = k.g(0, 0.5, 0, k.b(MET(STEEL), 0.04, 0.34, 0.02, 0, 0.15, 0), k.t0(MET(STEEL), 0.045, 0.014, 0, -0.03, 0, 'z', 4.6));
      wr.rotation.x = -Math.PI / 2;
      k.swing(wr, 'y', 0.8, 0.9);
      const drv = k.g(0.25, 0.6, 0.05, k.c(YEL, 0.03, 0.14, 0, 0.08, 0), k.c(MET(STEEL), 0.008, 0.2, 0, -0.08, 0));
      k.spin(drv, 'y', 12);
      k.bob(drv, 'y', 0.06, 1);
      k.b(BLUE, 0.3, 0.05, 0.14, -0.3, 0.03, -0.42);
      for (let i = 0; i < 4; i++) k.c(i % 2 ? WHITE : BLACK, 0.03, 0.02, -0.4 + i * 0.065, 0.07, -0.42);
      k.b(BRASS, 0.05, 0.03, 0.03, -0.18, 0.07, -0.42);
    } else if (x.mk === 2) {
      // Powered assembly line: torque tools on balancers that drop to the work, a tower light.
      k.b(YEL, 0.96, 0.05, 0.05, 0, 1, -0.3);
      for (const px of [-0.46, 0.46]) k.b(YEL, 0.05, 1 - k.F, 0.05, px, (1 + k.F) / 2, -0.46);
      for (let i = 0; i < 3; i++) {
        const tool = k.g(-0.25 + i * 0.25, 0.7, -0.05 + (i % 2) * 0.1, k.c(DARK, 0.03, 0.16, 0, 0, 0), k.c(MET(STEEL), 0.01, 0.12, 0, -0.14, 0), k.b(ORANGE, 0.05, 0.05, 0.08, 0, 0.06, 0.03));
        const cord = k.pipe(BLACK, 0.004, -0.25 + i * 0.25, 1, -0.3, -0.25 + i * 0.25, 0.8, -0.05 + (i % 2) * 0.1);
        k.on((t, w) => {
          const d = 0.12 * Math.max(0, Math.sin(t * 2.5 + i * 2.1)) + 0.1 * w;
          tool.position.y = 0.7 - d;
          tool.rotation.y = t * 20;
          cord.scale.y = 0.32 + d;
        });
      }
      [RED, YEL, GREEN].forEach((c, i) => k.lamp(c, 0.03, 0.46, 1.08 + i * 0.06, -0.46, 0.8, i * 2));
    } else {
      // Cobot assembly cell: two arms that pass the work between them.
      const A = k.arm(0xd9dee2, -0.36, 0, -0.42, 0.42, 0.38);
      const B = k.arm(0xd9dee2, 0.36, 0, -0.42, 0.42, 0.38);
      A.tip.add(k.b(BLUE, 0.1, 0.03, 0.03, 0, 0.07, 0));
      B.tip.add(k.c(MET(STEEL), 0.012, 0.12, 0, 0.1, 0));
      k.reach(A, 0.8, 0.5, 0.25);
      k.reach(B, 0.8, 0.5, 0.25, Math.PI);
      for (const arm of [A, B]) arm.root.add(k.t0(GLOW(CYAN, 1.5), 0.075, 0.01, 0, 0.09, 0, 'y'));
      k.fxOn(B.tip, 'glint', 3, { c: CYAN });
      k.panel(0x35e0a0, 0.16, 0.1, 0, 0.3, -0.45, 2);
    }
  },
  POKAYOKE: (k) => {
    // Jigsaw fixtures: a piece that only fits one way keeps dropping into its place.
    k.b(0x5a3fbf, 0.5, 0.05, 0.14, 0, 0.03 + k.F, -0.42);
    k.b(0x5a3fbf, 0.2, 0.3, 0.14, -0.15, 0.2 + k.F, -0.42);
    k.s(0x5a3fbf, 0.05, -0.05, 0.2 + k.F, -0.42);
    const piece = k.g(0.15, 0.2 + k.F, -0.42, k.b(YEL, 0.2, 0.3, 0.14, 0, 0, 0), k.s(YEL, 0.05, 0.1, 0, 0));
    k.on((t) => {
      const f = (t * 0.5) % 1;
      piece.position.x = 0.15 + 0.12 * Math.max(0, 1 - f * 3);
      piece.position.y = 0.2 + k.F + 0.2 * Math.max(0, 1 - f * 3);
    });
    k.lamp(GREEN, 0.035, 0, 0.5 + k.F, -0.42, 0.5);
    k.b(IRON, 0.02, 0.12, 0.02, 0, 0.42 + k.F, -0.42);
  },
  WEIGH: (k) => {
    // A balance: two pans tipping, and the readout that matters.
    const beam = k.g(0, 0.8, -0.3, k.b(BRASS, 0.7, 0.03, 0.03, 0, 0, 0));
    const pans = [-0.33, 0.33].map((px) => {
      const p = k.g(px, 0, 0, k.c(MET(BRASS), 0.1, 0.015, 0, -0.2, 0), k.b(BRASS, 0.006, 0.2, 0.006, 0, -0.1, 0));
      beam.add(p);
      return p;
    });
    k.on((t, w) => {
      beam.rotation.z = Math.sin(t * 1.3) * 0.12 * (1 - w) + 0.2 * w;
      pans.forEach((p) => (p.rotation.z = -beam.rotation.z));
    });
    k.b(BRASS, 0.04, 0.8 - k.F, 0.04, 0, (0.8 + k.F) / 2, -0.44);
    k.b(BRASS, 0.03, 0.03, 0.16, 0, 0.8, -0.37);
    k.panel(0x35e0a0, 0.2, 0.08, 0.3, 0.3, -0.44, 4);
    k.b(IRON, 0.03, 0.26, 0.03, 0.3, 0.13, -0.46);
  },
  HINGE: (k) => {
    // A door on a hinge, opened and closed fifty times, a torque dial watching.
    k.b(WOOD, 0.05, 0.6, 0.05, -0.25, 0.3, -0.44);
    const door = k.g(-0.22, 0.3, -0.44, k.b(0x8a5a2b, 0.4, 0.56, 0.03, 0.2, 0, 0), k.s(BRASS, 0.025, 0.36, 0, 0.03));
    k.on((t) => (door.rotation.y = -0.1 - 0.6 * (0.5 + 0.5 * Math.sin(t * 2.4))));
    for (const y of [0.12, 0.48]) k.c(MET(BRASS), 0.02, 0.08, -0.22, y, -0.44);
    k.gauge(0.34, 0.6, -0.42, 1.2, 0.08);
    k.b(IRON, 0.03, 0.54, 0.03, 0.34, 0.27, -0.46);
    k.leds(5, GREEN, 0.26, 0.74, -0.42, 0.04, 2.4, 0.015);
  },
  COUNTV: (k) => {
    // A camera over the open box: it counts, and the numbers tick up on its screen.
    k.b(DARK, 0.16, 0.1, 0.16, 0, 0.88, 0);
    const cone = k.k(GLASS(0x7dff6a, 0.2), 0.3, 0.5, 0, 0.55, 0);
    k.throb(cone, 0.04, 1);
    for (let i = 0; i < 6; i++) k.lamp(0x7dff6a, 0.02, -0.2 + (i % 3) * 0.2, 0.3, -0.12 + Math.floor(i / 3) * 0.24, 2, -i);
    k.panel(0x1f3a26, 0.24, 0.16, 0.33, 0.5, -0.44);
    for (let i = 0; i < 3; i++) k.lamp(0x7dff6a, 0.022, 0.27 + i * 0.06, 0.5, -0.42, 3 + i, i);
    k.b(IRON, 0.03, 0.42, 0.03, 0.33, 0.21, -0.46);
  },
  SCREWV: (k) => {
    // Connected drivers on the lintel: each one comes down, turns, and its lamp goes green.
    for (let i = 0; i < 3; i++) {
      const d = k.g(-0.2 + i * 0.2, 0.8, 0, k.c(0x2f6f9f, 0.035, 0.18, 0, 0, 0), k.c(MET(STEEL), 0.008, 0.2, 0, -0.18, 0));
      k.on((t) => {
        d.position.y = 0.8 - 0.14 * Math.max(0, Math.sin(t * 2.6 + i * 2));
        d.rotation.y = t * 16;
      });
      k.lamp(GREEN, 0.025, -0.2 + i * 0.2, 0.96, 0.08, 1.3, i * 2);
    }
    k.wave(CYAN, 0.36, 0.7, -0.44, 'z', 1, 3, 0.16);
    k.b(IRON, 0.03, 0.7, 0.03, 0.36, 0.35, -0.46);
  },

  // ---- final test ----
  TEST: (k) => {
    // The microscope of its icon over the fixture: a turret of lenses, a ring light, pins that lift.
    const scope = k.g(-0.05, 0.9, 0, k.c(WHITE, 0.05, 0.3, 0, 0.02, 0.1), k.b(WHITE, 0.08, 0.1, 0.3, 0, -0.1, 0.02));
    scope.children[0].rotation.x = 0.5;
    const turret = k.g(0, -0.2, 0, k.c(DARK, 0.07, 0.03, 0, 0, 0));
    for (let i = 0; i < 3; i++) turret.add(k.c(MET(STEEL), 0.018, 0.08 + i * 0.02, Math.cos((i / 3) * TAU) * 0.04, -0.05, Math.sin((i / 3) * TAU) * 0.04));
    scope.add(turret, k.t0(GLOW(0xffffff, 1.3), 0.08, 0.01, 0, -0.3, 0, 'y'));
    k.on((t) => (turret.rotation.y = Math.floor(t * 0.8) * ((Math.PI * 2) / 3)));
    for (let i = 0; i < 4; i++) k.strike(k.c(MET(BRASS), 0.012, 0.1, -0.27 + i * 0.18, 0.02, 0.38), -0.06);
    k.panel(0x35e0a0, 0.22, 0.14, 0.33, 0.5, -0.44, 2);
    k.b(IRON, 0.03, 0.44, 0.03, 0.33, 0.22, -0.46);
    k.leds(4, [GREEN, GREEN, YEL, RED], 0.26, 0.62, -0.43, 0.045, 1.6, 0.016);
  },
  FINALQA: (k) => {
    // The big green tick of its icon, stamped on every set that passes; a clipboard, a lamp.
    const tick = k.g(0, 0.86, 0);
    const s1 = k.b(GLOW(0x3fd06a, 1.4), 0.07, 0.2, 0.07, -0.1, -0.04, 0);
    s1.rotation.z = 0.8;
    const s2 = k.b(GLOW(0x3fd06a, 1.4), 0.07, 0.4, 0.07, 0.08, 0.05, 0);
    s2.rotation.z = -0.6;
    tick.add(s1, s2);
    k.on((t, w) => {
      tick.scale.setScalar(0.8 + 0.5 * w);
      tick.rotation.y = Math.sin(t * 0.8) * 0.4;
    });
    const clip = k.b(0xc9a36a, 0.22, 0.3, 0.02, -0.33, 0.5, -0.44);
    clip.rotation.x = -0.2;
    for (let i = 0; i < 4; i++) k.lamp(GREEN, 0.014, -0.4, 0.6 - i * 0.06, -0.415, 0.5, -i);
    k.b(IRON, 0.03, 0.4, 0.03, -0.33, 0.2, -0.46);
    k.fx('confetti', 8, 0, 0.6, 0, { work: true, c: [0x3fd06a, 0xffffff] });
  },
  AUDIT: (k) => {
    // The auditor: a hat, a magnifying glass that goes over the box, a checklist with a grudge.
    const hat = k.g(0.33, 0.78, -0.42, k.c(0x3a3026, 0.13, 0.015, 0, 0, 0), k.c(0x3a3026, 0.075, 0.09, 0, 0.05, 0), k.c(BLACK, 0.078, 0.02, 0, 0.02, 0));
    k.swing(hat, 'y', 0.5, 0.3);
    k.s(0xe0ad82, 0.07, 0.33, 0.68, -0.42);
    k.b(0x6a5a48, 0.16, 0.3, 0.08, 0.33, 0.46, -0.43);
    k.b(IRON, 0.03, 0.3, 0.03, 0.33, 0.15, -0.46);
    const glass = k.g(0, 0.6, 0.1, k.t0(BRASS, 0.1, 0.012, 0, 0, 0, 'y'), k.c(GLASS(0x9fd6ff, 0.35), 0.095, 0.01, 0, 0, 0), k.b(WOOD, 0.03, 0.03, 0.16, 0, 0, 0.17));
    k.on((t) => {
      glass.position.x = Math.cos(t * 1.1) * 0.2;
      glass.position.z = 0.05 + Math.sin(t * 1.7) * 0.12;
    });
    k.fxOn(glass, 'glint', 1.5);
  },

  // ---- pack and ship ----
  LASER: (k) => {
    // A galvo head that writes serials with a beam: a zigzag of red, a wisp of smoke.
    k.b(DARK, 0.2, 0.16, 0.2, 0, 0.86, -0.1);
    k.c(MET(STEEL), 0.05, 0.08, 0, 0.75, -0.1);
    k.b(YEL, 0.04, 0.86 - k.F, 0.04, 0, (0.86 + k.F) / 2, -0.33);
    const b = k.g(0, 0.72, -0.1, k.beam(0xff2a2a, 0.5, 0, -0.25, 0, 'y', 0.006));
    k.on((t) => {
      b.rotation.z = Math.sin(t * 11) * 0.35;
      b.rotation.x = Math.sin(t * 2.3) * 0.25 - 0.2;
    });
    k.fx('smoke', 2.5, 0, 0.25, 0);
    k.fx('spark', 3, 0, 0.25, 0, { c: [0xff5a3a, 0xffd24a] });
    k.lamp(RED, 0.03, 0.08, 0.96, -0.1, 3);
    k.b(0x39424c, 0.3, 0.3, 0.14, 0, k.F + 0.15, -0.42);
    k.panel(0xff6a6a, 0.16, 0.08, 0, k.F + 0.2, -0.345, 4);
    k.t0(GLOW(0xff2a2a, 1.5), 0.06, 0.008, 0, 0.7, -0.1, 'y');
  },
  CARTON: (k) => {
    // A cartoniser: a blade on a rail cuts a box to size; flat board stands waiting.
    for (let i = 0; i < 4; i++) k.b(0xb98a4a, 0.36, 0.5, 0.012, -0.05 + i * 0.01, 0.25 + k.F + 0.1, -0.4 - i * 0.03).rotation.x = -0.15;
    k.b(IRON, 0.6, 0.04, 0.04, 0, 0.8, -0.3);
    for (const px of [-0.29, 0.29]) k.b(IRON, 0.03, 0.8 - k.F, 0.03, px, (0.8 + k.F) / 2, -0.3);
    const knife = k.g(0, 0.74, -0.3, k.b(RED, 0.06, 0.08, 0.05, 0, 0, 0), k.b(MET(0xd9dee2), 0.01, 0.1, 0.03, 0, -0.08, 0));
    k.bob(knife, 'x', 0.24, 0.7);
    const sq = k.g(0.24, 0.5, -0.36, k.b(YEL, 0.02, 0.2, 0.02, 0, 0, 0), k.b(YEL, 0.16, 0.02, 0.02, 0.07, -0.09, 0));
    k.swing(sq, 'z', 0.2, 0.4);
    k.fxOn(knife, 'chip', 2, { c: 0xb98a4a });
  },
  PACK: (k, x) => {
    if (x.mk === 1) {
      // Hand packing: a tape gun that screeches across, a pile of flat boxes, a roll of labels.
      const gun = k.g(0, 0.5, 0, k.c(0xe9dfc8, 0.07, 0.05, 0, 0.05, 0, 'z'), k.b(RED, 0.05, 0.12, 0.05, 0.05, 0, 0), k.b(MET(STEEL), 0.08, 0.01, 0.06, -0.06, -0.02, 0));
      k.on((t) => {
        gun.position.x = (((t * 0.7) % 1) - 0.5) * 0.6;
        (gun.children[0] as { rotation: { z: number } }).rotation.z = t * 9;
      });
      for (let i = 0; i < 5; i++) k.b(0xb98a4a, 0.34, 0.025, 0.14, -0.28, 0.015 + i * 0.03, -0.42);
      const labels = k.g(0.32, 0.2, -0.43, k.c(WHITE, 0.09, 0.05, 0, 0, 0, 'z'), k.c(DARK, 0.03, 0.06, 0, 0, 0, 'z'));
      k.spin(labels, 'z', 1);
      k.b(IRON, 0.02, 0.2, 0.02, 0.32, 0.1, -0.45);
    } else if (x.mk === 2) {
      // Auto bagger and labeller: a film roll, a heated bar that seals, a label that shoots on.
      const film = k.g(-0.3, 0.86, -0.42, k.c(GLASS(0xd8f6ff, 0.6), 0.1, 0.3, 0, 0, 0, 'x'), k.c(DARK, 0.03, 0.32, 0, 0, 0, 'x'));
      k.spin(film, 'x', 2);
      for (const px of [-0.46, -0.14]) k.b(IRON, 0.02, 0.86, 0.02, px, 0.43, -0.45);
      const bar = k.portal(STEEL, 0.1, 0.9, 0.06);
      const seal = k.b(GLOW(0xff5a2a, 1.6), 0.04, 0.04, 0.7, 0, -0.2, 0);
      bar.add(seal);
      k.strike(seal, 0.4);
      k.fx('steam', 5, 0.1, 0.3, 0, { work: true });
      const lab = k.g(0.38, 0.5, -0.2, k.b(WHITE, 0.1, 0.06, 0.005, 0, 0, 0));
      k.on((_, w) => (lab.position.z = -0.4 + 0.3 * w));
      k.b(DARK, 0.16, 0.2, 0.12, 0.38, 0.4, -0.44);
      k.b(IRON, 0.03, 0.3, 0.03, 0.38, 0.15, -0.46);
    } else {
      // Robotic palletiser: an arm that stacks boxes on a pallet that fills and empties.
      const A = k.arm(YEL, -0.3, 0, -0.42, 0.46, 0.42, 0.075);
      A.tip.add(k.b(DARK, 0.14, 0.03, 0.14, 0, 0.07, 0), k.b(0xb98a4a, 0.12, 0.1, 0.12, 0, 0.14, 0));
      k.reach(A, 0.6, 1, 0.25);
      k.b(WOOD, 0.36, 0.04, 0.16, 0.26, 0.02, -0.42);
      for (let i = 0; i < 6; i++) {
        const box = k.b(0xb98a4a, 0.11, 0.1, 0.14, 0.14 + (i % 3) * 0.12, 0.09 + Math.floor(i / 3) * 0.105, -0.42);
        k.on((t) => (box.visible = ((t * 0.6) % 7) > i));
      }
      k.lamp(ORANGE, 0.03, -0.3, 0.06, -0.3, 2);
    }
  },
  GIFT: (k) => {
    // The present of its icon: a ribbon arm ties a bow, an engraver cuts a brass name plate, confetti.
    const box = k.g(0.3, 0.14, -0.4, k.b(0xd6336c, 0.24, 0.2, 0.16, 0, 0, 0), k.b(YEL, 0.25, 0.21, 0.04, 0, 0, 0), k.b(YEL, 0.04, 0.21, 0.17, 0, 0, 0));
    const bow = k.g(0, 0.13, 0, k.t0(YEL, 0.05, 0.012, -0.045, 0, 0, 'z'), k.t0(YEL, 0.05, 0.012, 0.045, 0, 0, 'z'), k.s(YEL, 0.02, 0, 0, 0));
    box.add(bow);
    k.swing(bow, 'z', 0.3, 0.8);
    k.throb(box, 0.03, 0.8);
    const eng = k.col(STEEL, -0.2, 0.86, 0.07);
    const pen = k.g(0, -0.2, 0, k.c(DARK, 0.03, 0.2, 0, 0, 0), k.k(MET(0xd9dee2), 0.012, 0.06, 0, -0.13, 0, '-y'));
    eng.add(pen);
    k.on((t) => {
      pen.position.x = Math.sin(t * 6) * 0.06;
      pen.position.z = Math.cos(t * 9) * 0.03;
    });
    k.b(MET(BRASS), 0.22, 0.012, 0.1, -0.2, 0.01, -0.42);
    k.fx('confetti', 6, 0, 0.4, 0, { work: true });
    k.fx('glint', 2, -0.2, 0.05, -0.42, { c: 0xffe27a });
  },
  SHRINK: (k) => {
    // A heat tunnel over the lane: glowing elements, a curtain of strips, film that tightens.
    for (const z of [-0.4, 0.4]) k.b(0xd9dee2, 0.7, 0.86, 0.04, 0, 0.43, z);
    k.b(0xd9dee2, 0.7, 0.05, 0.84, 0, 0.88, 0);
    for (let i = 0; i < 4; i++) k.throb(k.c(GLOW(0xff5a1f, 1.6), 0.015, 0.74, -0.24 + i * 0.16, 0.8, 0, 'z'), 0.1, 1.2, i);
    for (const px of [-0.35, 0.35]) for (let i = 0; i < 6; i++) k.swing(k.g(px, 0.86, -0.3 + i * 0.12, k.b(0x5a3020, 0.008, 0.3, 0.1, 0, -0.15, 0)), 'z', 0.2, 0.7, i + px);
    k.fx('steam', 3, 0.36, 0.5, 0, { c: 0xffe9d9 });
    k.fx('bubble', 2, -0.36, 0.5, 0);
    k.fan(STEEL, 0.1, 0, 0.94, 0, 'y', 12);
  },
  LABELV: (k) => {
    // A scanner on the lintel: a red line reads the barcode; the tag of its icon swings beside it.
    k.b(DARK, 0.18, 0.1, 0.12, 0, 0.88, 0);
    const scan = k.g(0, 0.82, 0, k.b(GLASS(0xff2a2a, 0.5), 0.5, 0.56, 0.004, 0, -0.28, 0));
    k.swing(scan, 'x', 0.35, 1.6);
    const tag = k.g(0.34, 0.74, -0.44, k.b(0xf2d9a0, 0.16, 0.24, 0.015, 0, -0.14, 0), k.t0(DARK, 0.02, 0.006, 0, -0.04, 0.01, 'z'));
    for (let i = 0; i < 6; i++) tag.add(k.b(BLACK, i % 2 ? 0.008 : 0.016, 0.1, 0.004, -0.055 + i * 0.022, -0.18, 0.01));
    k.swing(tag, 'z', 0.25, 0.7);
    k.b(IRON, 0.03, 0.76, 0.03, 0.34, 0.38, -0.46);
    k.fx('glint', 4, 0, 0.3, 0, { work: true, c: 0xff6a6a });
  },
  DROP: (k) => {
    // A drop rig: a box is lifted, let go, lands, and is lifted again; the chart on the wall goes down.
    k.b(YEL, 0.04, 1.2, 0.04, -0.3, 0.6, -0.44);
    k.b(YEL, 0.3, 0.04, 0.04, -0.15, 1.18, -0.44);
    const box = k.b(0xb98a4a, 0.16, 0.14, 0.14, -0.05, 0.9, -0.42);
    k.on((t) => {
      // Winched up for the first half of the cycle, then let go.
      const f = (t * 0.6) % 1;
      const fall = f < 0.55 ? 0 : Math.min(1, ((f - 0.55) / 0.2) ** 2);
      box.position.y = f < 0.55 ? 0.1 + 0.9 * (f / 0.55) : 1 - fall * 0.9;
      box.rotation.z = fall * 0.5;
    });
    k.b(STEEL, 0.3, 0.03, 0.16, -0.05, 0.015, -0.42);
    const chart = k.g(0.32, 0.6, -0.44, k.b(WHITE, 0.24, 0.2, 0.01, 0, 0, 0));
    const ln = k.b(RED, 0.22, 0.02, 0.012, 0, 0, 0.006);
    ln.rotation.z = -0.5;
    chart.add(ln, k.k(RED, 0.03, 0.05, 0.09, -0.06, 0.006, '-y'));
    k.b(IRON, 0.03, 0.5, 0.03, 0.32, 0.25, -0.46);
    k.fx('chip', 5, -0.05, 0.06, -0.4, { c: 0xb98a4a, work: true });
  },
  XRAYPK: (k) => {
    // A cabinet X-ray: a green screen with the bones of the box on it, a warning lamp.
    k.b(0x4a5568, 0.5, 0.2, 0.9, 0, 0.9, 0);
    for (let i = 0; i < 5; i++) k.swing(k.g(-0.26, 0.8, -0.3 + i * 0.15, k.b(0x2a2f3a, 0.01, 0.4, 0.13, 0, -0.2, 0)), 'z', 0.15, 0.5, i);
    k.panel(0x0f2a1c, 0.26, 0.2, 0.36, 0.56, -0.44);
    const bones = k.g(0.36, 0.56, -0.425, k.b(GLOW(0x7dffb0, 1.5), 0.16, 0.012, 0.004, 0, 0.05, 0), k.b(GLOW(0x7dffb0, 1.5), 0.16, 0.012, 0.004, 0, -0.05, 0));
    for (let i = 0; i < 3; i++) bones.add(k.c(GLOW(0x7dffb0, 1.5), 0.018, 0.004, -0.05 + i * 0.05, 0, 0, 'z'));
    k.throb(bones, 0.08, 1.2);
    k.b(IRON, 0.03, 0.46, 0.03, 0.36, 0.23, -0.46);
    k.lamp(YEL, 0.04, 0, 1.04, 0, 1.5);
    k.fx('zap', 3, 0, 0.5, 0, { work: true, c: 0x7dffb0 });
  },
};

// The moulding press has three machines of its own (the icon's chimney smokes over each of them).
const mouldBase = BOARD.MOULD;
BOARD.MOULD = (k, x) => {
  const plastic = STOCK.plastic;
  if (x.mk === 1) {
    // Benchtop press: a hand lever, one small platen.
    k.b(0x2f6f9f, 0.3, 0.1, 0.16, 0, 0.05, -0.41);
    for (const px of [-0.1, 0.1]) k.c(MET(STEEL), 0.015, 0.5, px, 0.3, -0.41);
    const plat = k.b(0x2f6f9f, 0.28, 0.06, 0.15, 0, 0.36, -0.41);
    k.strike(plat, 0.2);
    k.b(0x2f6f9f, 0.3, 0.05, 0.16, 0, 0.56, -0.41);
    const lever = k.g(0.1, 0.58, -0.41, k.b(RED, 0.3, 0.03, 0.03, 0.15, 0, 0), k.s(BLACK, 0.035, 0.3, 0, 0));
    k.on((_, w) => (lever.rotation.z = 0.5 - 1.1 * w));
  } else if (x.mk === 2) {
    // 120 t servo press: two platens that clamp, a barrel with heater bands, steam when it opens.
    k.b(0x2f6f9f, 0.9, 0.1, 0.17, 0, 0.05, -0.41);
    k.b(0x2f6f9f, 0.06, 0.36, 0.17, -0.3, 0.28, -0.41);
    const mov = k.b(MET(STEEL), 0.06, 0.34, 0.16, -0.1, 0.28, -0.41);
    k.on((t, w) => (mov.position.x = -0.1 - 0.12 * Math.max(w, 0.5 + 0.5 * Math.sin(t * 1.5))));
    k.c(MET(0xa8b2bc), 0.045, 0.4, 0.2, 0.28, -0.41, 'x');
    for (let i = 0; i < 4; i++) k.t0(GLOW(0xff7a2a, 0.9), 0.05, 0.01, 0.06 + i * 0.09, 0.28, -0.41, 'x');
    for (const y of [0.16, 0.4]) k.c(MET(STEEL), 0.012, 0.5, -0.1, y, -0.36, 'x');
    k.fx('steam', 4, -0.2, 0.46, -0.41);
    k.panel(0x35e0a0, 0.12, 0.08, 0.26, 0.5, -0.4, 2);
  } else {
    // Two-shot hot-runner cell: two barrels in two colours feed a table that turns.
    k.b(0x39424c, 0.9, 0.1, 0.17, 0, 0.05, -0.41);
    const table = k.g(-0.1, 0.14, -0.4, k.c(MET(0xa8b2bc), 0.2, 0.05, 0, 0, 0));
    for (let i = 0; i < 4; i++) table.add(k.b(i % 2 ? 0xe2574a : plastic, 0.1, 0.03, 0.08, Math.cos((i / 4) * TAU) * 0.12, 0.04, Math.sin((i / 4) * TAU) * 0.12));
    k.on((t) => (table.rotation.y = Math.floor(t * 1.2) * (Math.PI / 2) + Math.min(1, ((t * 1.2) % 1) * 3) * (Math.PI / 2)));
    [0xe2574a, 0xf5c542].forEach((c, i) => {
      const bar = k.c(MET(0xa8b2bc), 0.035, 0.34, -0.22 + i * 0.24, 0.5, -0.42);
      k.bob(bar, 'y', 0.04, 1.2, i * Math.PI);
      k.t0(GLOW(0xff7a2a, 1), 0.04, 0.01, -0.22 + i * 0.24, 0.4, -0.42, 'y');
      k.k(c, 0.07, 0.12, -0.22 + i * 0.24, 0.76, -0.42, '-y');
    });
    k.b(IRON, 0.5, 0.04, 0.04, -0.1, 0.68, -0.46);
    k.fx('steam', 3, -0.1, 0.25, -0.38);
    k.fx('glint', 2, -0.1, 0.2, -0.38, { c: [0xe2574a, 0xf5c542] });
    k.leds(5, [GREEN, GREEN, YEL, GREEN, RED], 0.2, 0.36, -0.33, 0.045, 2);
  }
  mouldBase(k, x);
};
