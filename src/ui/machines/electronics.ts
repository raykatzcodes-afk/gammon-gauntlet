// The electronics floor: SMT / PCBA, the smart board and the tracker. One machine for each station; pick and
// place, the reflow oven and the battery line have a machine for each Mk.

import { BLACK, BLUE, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, IRON, lit, MET, ORANGE, PINK, PURPLE, RED, STEEL, TAU, WHITE, YEL, type Build, type Kit } from './rig.ts';

const PCB = 0x1f7a4a;
/** A stand for a screen or a part at the back of the bed. */
const post = (k: Kit, x: number, h: number) => k.b(IRON, 0.03, h, 0.03, x, h / 2, -0.46);
/** A phone, screen to the camera. */
const phone = (k: Kit, c: number, hz = 2) => [k.b(BLACK, 0.12, 0.22, 0.02, 0, 0, 0), k.panel(c, 0.1, 0.18, 0, 0, 0.012, hz)];
/** Bars of a signal meter, lighting up one after another. */
function bars(k: Kit, c: number, x: number, y: number, z: number, n = 4, w = 0.035) {
  for (let i = 0; i < n; i++) {
    const b = k.panel(c, w, 0.05 + i * 0.045, x + i * (w + 0.015), y + (i * 0.045) / 2, z, 0);
    k.on((t) => (b.visible = ((t * 1.6) % (n + 1)) >= i + 0.5));
  }
}

export const ELECTRONICS: Record<string, Build> = {
  // ---- SMT / PCBA ----
  ESD: (k) => {
    // A chequered ESD mat, an ioniser bar that crackles, a wrist strap on its coil, the glove of its icon.
    for (let i = 0; i < 9; i++) k.b(i % 2 ? YEL : BLACK, 0.12, 0.012, 0.12, -0.12 + (i % 3) * 0.12, k.F + 0.006, -0.52 + Math.floor(i / 3) * 0.06);
    k.b(DARK, 0.5, 0.05, 0.05, 0, 0.8, -0.3);
    for (const px of [-0.24, 0.24]) k.b(IRON, 0.02, 0.8 - k.F, 0.02, px, (0.8 + k.F) / 2, -0.3);
    for (let i = 0; i < 5; i++) {
      k.k(MET(STEEL), 0.012, 0.05, -0.2 + i * 0.1, 0.75, -0.3, '-y');
      k.fx('zap', 2.5, -0.2 + i * 0.1, 0.68, -0.3, { c: [0x8fe9ff, 0xffffff] });
    }
    const glove = k.g(0.22, 0.5, -0.32, k.b(0x3b8bea, 0.1, 0.13, 0.04, 0, 0, 0));
    for (let i = 0; i < 4; i++) glove.add(k.b(0x3b8bea, 0.02, 0.07, 0.035, -0.04 + i * 0.027, 0.1, 0));
    glove.add(k.b(0x3b8bea, 0.025, 0.06, 0.035, 0.065, 0.02, 0));
    k.swing(glove, 'z', 0.3, 1.2);
    k.lamp(GREEN, 0.03, -0.22, 0.88, -0.3, 0.6);
  },
  DRYBOX: (k) => {
    // A dry cabinet: drawers that slide out in turn, a humidity readout under 5%.
    k.b(0xd9dee2, 0.46, 0.9, 0.16, 0, 0.45 + k.F, -0.42);
    for (let i = 0; i < 4; i++) {
      const d = k.g(0, 0.14 + k.F + i * 0.19, -0.34, k.b(0xbfc8d0, 0.4, 0.16, 0.03, 0, 0, 0), k.b(DARK, 0.12, 0.02, 0.02, 0, 0, 0.02));
      k.on((t) => (d.position.z = -0.34 + 0.12 * Math.max(0, Math.sin(t * 0.9 + i * 1.6)) ** 4));
    }
    k.panel(0x35e0a0, 0.16, 0.06, 0, 0.84 + k.F, -0.335, 3);
    k.lamp(BLUE, 0.025, 0.17, 0.84 + k.F, -0.33, 0.4);
  },
  KIT: (k) => {
    // A rack of component reels turning, and the receipt of its icon printing out upwards.
    for (let i = 0; i < 5; i++) {
      const reel = k.g(-0.4 + i * 0.13, 0.32 + (i % 2) * 0.2, -0.43, k.c(i % 2 ? 0x2f6f9f : 0xe9e4d8, 0.09, 0.02, 0, 0, 0, 'z'), k.c(DARK, 0.03, 0.03, 0, 0, 0, 'z'), k.b(BLACK, 0.16, 0.012, 0.022, 0, 0, 0));
      k.spin(reel, 'z', 1 + i * 0.5);
    }
    k.b(IRON, 0.66, 0.03, 0.03, -0.14, 0.14, -0.46);
    for (const px of [-0.46, 0.18]) post(k, px, 0.62);
    k.b(DARK, 0.16, 0.14, 0.12, 0.36, 0.07, -0.42);
    const paper = k.b(WHITE, 0.1, 0.4, 0.006, 0.36, 0.3, -0.42);
    k.on((t) => {
      paper.scale.y = 0.1 + ((t * 0.25) % 1) * 0.5;
      paper.position.y = 0.14 + paper.scale.y / 2;
    });
    k.beam(0xff2a2a, 0.3, -0.1, 0.25, -0.3, 'x', 0.005);
    k.fx('bit', 2, 0.36, 0.5, -0.42, { c: 0xffffff });
  },
  STENCILC: (k) => {
    // A roll of wipe that runs under the stencil, a vacuum bar, the paper roll of its icon.
    const roll = k.g(0, 0.7, -0.3, k.c(WHITE, 0.1, 0.4, 0, 0, 0, 'x'), k.c(0xc9a36a, 0.04, 0.42, 0, 0, 0, 'x'), k.b(0xd8d8d8, 0.4, 0.01, 0.03, 0, 0.1, 0));
    k.spin(roll, 'x', 3);
    for (const px of [-0.24, 0.24]) k.b(IRON, 0.02, 0.7 - k.F, 0.02, px, (0.7 + k.F) / 2, -0.3);
    const wipe = k.b(WHITE, 0.4, 0.01, 0.2, 0, 0.5, -0.1);
    k.bob(wipe, 'z', 0.1, 1.2);
    k.fx('mist', 3, 0, 0.5, -0.1, { c: 0xd8f6ff });
    k.fx('steam', 0.6, 0, 0.8, -0.3);
  },
  PASTE: (k) => {
    // A stencil printer: a frame over the panel, a squeegee that pushes a grey roll of paste, a camera that aligns.
    const frame = k.g(0, 0.44, 0, k.b(MET(STEEL), 0.8, 0.02, 0.04, 0, 0, -0.34), k.b(MET(STEEL), 0.8, 0.02, 0.04, 0, 0, 0.34), k.b(GLASS(0xd9dee2, 0.35), 0.76, 0.006, 0.64, 0, 0, 0));
    k.strike(frame, 0.12);
    const br = k.portal(0x39424c, 0, 0.78, 0.07);
    const sq = k.g(0, -0.18, 0, k.b(BLUE, 0.05, 0.14, 0.6, 0, 0.03, 0), k.b(MET(0xd9dee2), 0.012, 0.08, 0.6, 0, -0.07, 0), k.c(0x9a9a9a, 0.022, 0.56, 0.03, -0.11, 0, 'z'));
    br.add(sq);
    k.bob(br, 'x', 0.3, 0.5);
    k.c(0x9a9a9a, 0.045, 0.16, 0.4, 0.08, -0.43);
    k.c(BLUE, 0.047, 0.03, 0.4, 0.17, -0.43);
    k.lamp(RED, 0.02, -0.3, 0.5, -0.34, 2);
    k.fxOn(sq, 'drop', 2, { c: 0x9a9a9a });
  },
  SPI: (k) => {
    // The magnifier of its icon sweeps the panel with a fan of green laser; a height map builds on the screen.
    const lens = k.g(0, 0.62, 0, k.t0(DARK, 0.13, 0.016, 0, 0, 0, 'y'), k.c(GLASS(0x9fd6ff, 0.3), 0.125, 0.01, 0, 0, 0), k.b(DARK, 0.03, 0.03, 0.2, 0, 0, -0.22));
    k.on((t) => {
      lens.position.x = Math.sin(t * 1.2) * 0.26;
      lens.position.z = Math.cos(t * 0.8) * 0.12;
    });
    lens.add(k.b(GLASS(0x4aff8a, 0.45), 0.2, 0.3, 0.004, 0, -0.16, 0));
    k.panel(0x0f2a1c, 0.26, 0.18, 0.33, 0.52, -0.44);
    for (let i = 0; i < 5; i++) {
      const bar = k.b(GLOW(0x4aff8a, 1.4), 0.03, 0.1, 0.01, 0.24 + i * 0.045, 0.5, -0.425);
      k.on((t) => (bar.scale.y = 0.03 + 0.1 * Math.abs(Math.sin(t * 2 + i))));
    }
    post(k, 0.33, 0.44);
    k.fx('glint', 5, 0, 0.3, 0, { work: true, c: 0x4aff8a });
  },
  BAKE: (k) => {
    // The loaf of its icon: a small oven, racks of boards browning, a slow breath of heat.
    k.b(0xd9dee2, 0.5, 0.5, 0.16, 0, 0.25 + k.F, -0.42);
    k.b(GLOW(0xff8a2a, 0.9), 0.36, 0.3, 0.01, 0, 0.26 + k.F, -0.335);
    for (let i = 0; i < 3; i++) k.b(PCB, 0.3, 0.015, 0.02, 0, 0.16 + k.F + i * 0.1, -0.325);
    const loaf = k.g(0, 0.62 + k.F, -0.42, k.b(0xc98a4a, 0.3, 0.1, 0.14, 0, 0, 0), k.c(0xd9a05a, 0.07, 0.3, 0, 0.05, 0, 'x'));
    k.throb(loaf, 0.05, 0.5);
    k.fx('steam', 1.5, 0, 0.75 + k.F, -0.42, { c: 0xfff1d9 });
    k.lamp(ORANGE, 0.025, 0.2, 0.46 + k.F, -0.33, 0.7);
  },
  PNP: (k, x) => {
    // The robot head of its icon watches over every Mk: two eyes that blink, an antenna.
    const head = k.g(0.38, 0.82, -0.43, k.b(0xbfc8d0, 0.18, 0.15, 0.1, 0, 0, 0), k.c(MET(STEEL), 0.01, 0.07, 0, 0.11, 0), k.b(DARK, 0.1, 0.02, 0.01, 0, -0.045, 0.052));
    head.add(k.lamp(CYAN, 0.022, -0.045, 0.02, 0.05, 0.4), k.lamp(CYAN, 0.022, 0.045, 0.02, 0.05, 0.4), k.lamp(RED, 0.018, 0, 0.15, 0, 2));
    k.swing(head, 'y', 0.5, 0.35);
    post(k, 0.38, 0.75);
    // Feeders along the back.
    for (let i = 0; i < 6; i++) k.spin(k.c(i % 2 ? 0xe9e4d8 : 0x2f6f9f, 0.06, 0.02, -0.44 + i * 0.1, 0.1, -0.44, 'z'), 'z', 1.5 + i * 0.3);
    if (x.mk === 1) {
      // Manual placer: one vacuum pen, slow and careful.
      const pen = k.g(0, 0.6, 0, k.c(YEL, 0.025, 0.3, 0, 0, 0), k.c(MET(STEEL), 0.006, 0.12, 0, -0.2, 0));
      k.on((t) => {
        const f = (t * 0.5) % 1;
        pen.position.x = f < 0.5 ? -0.3 + f * 0.8 : 0.1 - (f - 0.5) * 0.8;
        pen.position.z = f < 0.5 ? -0.3 + f * 0.6 : -(f - 0.5) * 0.6;
        pen.position.y = 0.6 - 0.14 * Math.abs(Math.sin(f * TAU));
      });
      k.pipe(BLACK, 0.006, 0, 0.9, -0.45, 0, 0.75, -0.2);
    } else {
      // A gantry head darting between the feeders and the board (two of them at Mk III, on two lanes).
      const heads = x.mk === 3 ? 2 : 1;
      for (let h = 0; h < heads; h++) {
        const br = k.portal(x.mk === 3 ? 0xd9dee2 : BLUE, 0, 0.78 + h * 0.12, 0.06);
        const hd = k.g(0, -0.08, 0, k.b(DARK, 0.14, 0.12, 0.12, 0, 0, 0));
        for (let n = 0; n < 4; n++) {
          const nozzle = k.c(MET(STEEL), 0.008, 0.14, -0.045 + n * 0.03, -0.12, 0);
          hd.add(nozzle);
          k.bob(nozzle, 'y', 0.03, 6, n);
        }
        hd.add(k.lamp(0xffffff, 0.015, 0.08, -0.05, 0, 9));
        br.add(hd);
        k.on((t) => {
          const s = t * (x.mk === 3 ? 5 : 3.2) + h * 1.7;
          br.position.x = Math.sin(s) * 0.3 * (h ? -1 : 1);
          hd.position.z = Math.sin(s * 1.9) * 0.3;
        });
        k.fxOn(hd, 'glint', 2, { c: 0xffffff });
      }
      if (x.mk === 3) k.leds(8, [GREEN, CYAN], -0.42, 0.24, -0.38, 0.045, 4, 0.014);
    }
  },
  N2: (k) => {
    // A nitrogen dewar frosted white, vapour spilling off it, a line to the oven.
    k.tank(MET(0xd9dee2), 0.16, 0.66, 0, -0.42, k.F);
    k.t0(BLUE, 0.165, 0.02, 0, k.F + 0.4, -0.42, 'y');
    k.c(DARK, 0.04, 0.08, 0, k.F + 0.8, -0.42);
    k.gauge(0.1, k.F + 0.84, -0.36, 0.6, 0.05, BLUE);
    k.pipe(MET(STEEL), 0.015, 0, k.F + 0.8, -0.42, 0, 0.8, 0);
    k.fx('steam', 4, 0, k.F + 0.5, -0.28, { c: 0xe8f6ff, d: [0, -0.4, 0.3] });
    k.fx('bubble', 3, 0, 0.75, 0, { c: 0xd8f6ff });
    k.fx('snow', 2, 0, k.F + 0.75, -0.42);
  },
  REFLOW: (k, x) => {
    if (x.mk === 3) {
      // Vapour-phase oven: a tank of boiling fluid, a lid that lifts, a cloud that never gets too hot.
      for (const z of [-0.4, 0.4]) k.b(0xbfc8d0, 0.8, 0.5, 0.04, 0, 0.25, z);
      const lid = k.g(-0.4, 0.82, 0, k.b(0xd9dee2, 0.8, 0.04, 0.84, 0.4, 0, 0), k.b(GLASS(0x9fd6ff, 0.4), 0.4, 0.045, 0.4, 0.4, 0, 0));
      k.on((t, w) => (lid.rotation.z = 0.12 + 0.25 * Math.max(w, 0.5 + 0.5 * Math.sin(t * 0.7))));
      k.b(GLASS(0xbfa8ff, 0.3), 0.76, 0.3, 0.76, 0, 0.55, 0);
      k.fx('steam', 9, 0, 0.5, 0, { c: [0xe6dcff, 0xffffff] });
      k.fx('bubble', 5, 0, 0.3, 0.3, { c: 0xbfa8ff });
      k.gauge(0.3, 0.6, 0.43, 0.3, 0.06);
      return;
    }
    // A tunnel over the lane with heater zones that glow in a wave: five in air, ten under nitrogen.
    const zones = x.mk === 2 ? 10 : 5;
    for (const z of [-0.36, 0.36]) k.b(0xbfc8d0, 0.98, 0.2, 0.04, 0, 0.78, z);
    k.b(0xbfc8d0, 0.98, 0.05, 0.76, 0, 0.9, 0);
    for (const z of [-0.44, 0.44]) for (const px of [-0.44, 0.44]) k.b(IRON, 0.04, 0.9, 0.04, px, 0.45, z);
    for (let i = 0; i < zones; i++) {
      const el = k.b(GLOW(0xff5a1f, 1.5), 0.9 / zones - 0.02, 0.02, 0.66, -0.45 + (i + 0.5) * (0.9 / zones), 0.86, 0);
      k.throb(el, 0.02, 0.8, -i * 0.6);
      k.lamp([0xffd24a, 0xff8a2a, 0xff3a1f][Math.min(2, Math.floor((i / zones) * 3))], 0.018, -0.45 + (i + 0.5) * (0.9 / zones), 0.8, 0.39, 1.2, -i * 0.6);
    }
    k.c(IRON, 0.05, 0.3, 0.3, 1.06, -0.2);
    k.fx('smoke', 1.5, 0.3, 1.2, -0.2);
    k.fx('fire', 2, 0, 0.8, 0);
    if (x.mk === 2) {
      k.pipe(BLUE, 0.015, -0.4, 0.92, -0.3, -0.4, 1.1, -0.3);
      k.fx('steam', 3, -0.46, 0.6, 0, { c: 0xd8f6ff, d: [-0.4, -0.2, 0] });
      k.fx('steam', 3, 0.46, 0.6, 0, { c: 0xd8f6ff, d: [0.4, -0.2, 0] });
    }
  },
  AOI: (k) => {
    // The eye of its icon: an eyeball that looks at every joint, inside a ring of light.
    const eye = k.g(0, 0.8, 0, k.s(WHITE, 0.14, 0, 0, 0), k.s(0x3b8bea, 0.075, 0, -0.085, 0.07), k.s(BLACK, 0.04, 0, -0.115, 0.095));
    k.on((t) => {
      eye.rotation.z = Math.sin(t * 1.9) * 0.5;
      eye.rotation.x = Math.sin(t * 1.3) * 0.3 - 0.2;
    });
    k.t0(GLOW(0xffffff, 1.6), 0.2, 0.014, 0, 0.62, 0, 'y');
    for (let i = 0; i < 3; i++) k.t0(GLOW([RED, GREEN, BLUE][i], 1.2), 0.24 + i * 0.03, 0.008, 0, 0.58 - i * 0.03, 0, 'y');
    k.panel(0x4aa8ff, 0.2, 0.14, -0.33, 0.5, -0.44, 4);
    post(k, -0.33, 0.44);
    k.fx('glint', 4, 0, 0.3, 0, { work: true });
  },
  XRAY: (k) => {
    // A lead cabinet, the trefoil turning on its door, a tube that throws a green cone through the board.
    k.b(0x4a5568, 0.9, 0.16, 0.9, 0, 0.92, 0);
    k.c(DARK, 0.06, 0.16, 0, 0.78, 0);
    k.throb(k.k(GLASS(0x7dffb0, 0.25), 0.26, 0.5, 0, 0.45, 0), 0.05, 2);
    const tre = k.g(0.33, 0.56, -0.43, k.c(YEL, 0.13, 0.015, 0, 0, 0, 'z'), k.c(BLACK, 0.03, 0.02, 0, 0, 0, 'z'));
    for (let i = 0; i < 3; i++) {
      const blade = k.t0(BLACK, 0.075, 0.03, 0, 0, 0.012, 'z', 1.05);
      blade.rotation.z = (i / 3) * TAU;
      tre.add(blade);
    }
    k.spin(tre, 'z', 1.2);
    post(k, 0.33, 0.5);
    k.lamp(RED, 0.04, -0.36, 1.04, 0.36, 1.5);
    k.fx('zap', 4, 0, 0.4, 0, { work: true, c: [0x7dffb0, 0xffffff] });
  },
  THT: (k) => {
    // A solder pot: a standing wave of molten silver, three wisps of steam as on its icon.
    k.b(0x39424c, 0.6, 0.18, 0.16, 0, 0.09, -0.41);
    const wave = k.c(MET(0xe6ebf0), 0.05, 0.5, 0, 0.2, -0.41, 'x');
    k.on((t) => {
      wave.scale.x = 0.05 + 0.012 * Math.sin(t * 6);
      wave.position.y = 0.19 + 0.012 * Math.sin(t * 6);
    });
    for (let i = 0; i < 3; i++) k.fx('steam', 1.6, -0.16 + i * 0.16, 0.26, -0.41);
    const noz = k.col(STEEL, 0.25, 0.8, 0.07);
    const iron = k.g(0, -0.2, 0, k.c(ORANGE, 0.025, 0.2, 0, 0, 0), k.k(GLOW(0xff7a2a, 1.4), 0.014, 0.08, 0, -0.14, 0, '-y'));
    noz.add(iron);
    k.strike(iron, 0.2);
    k.fxOn(iron, 'smoke', 1.5);
    k.fx('spark', 3, 0.25, 0.3, 0, { work: true, c: [0xe6ebf0, 0xffd24a] });
  },
  ROSE: (k) => {
    // A wash tank on the lintel: a board dunked in suds, a conductivity meter, bubbles.
    k.b(GLASS(0x9fe3ff, 0.35), 0.3, 0.3, 0.3, 0, 0.62, 0);
    k.b(GLASS(0x4aa8ff, 0.4), 0.28, 0.16, 0.28, 0, 0.56, 0);
    const board = k.b(PCB, 0.16, 0.2, 0.012, 0, 0.7, 0);
    k.bob(board, 'y', 0.07, 0.6);
    k.fx('bubble', 6, 0, 0.6, 0, { c: [0xffffff, 0xd8f6ff] });
    const soap = k.g(-0.33, 0.5, -0.44, k.b(0xffb8d9, 0.18, 0.08, 0.1, 0, 0, 0));
    k.throb(soap, 0.06, 0.7);
    post(k, -0.33, 0.46);
    k.gauge(0.33, 0.52, -0.42, 0.5, 0.07, BLUE);
    post(k, 0.33, 0.46);
  },
  DEPANEL: (k) => {
    // The scissors of its icon snip over a router bit that frees each board; glass-fibre dust.
    const sc = k.g(0.3, 0.74, -0.42);
    const b1 = k.g(0, 0, 0, k.b(MET(0xd9dee2), 0.035, 0.3, 0.012, 0, 0.12, 0), k.t0(RED, 0.04, 0.012, 0, -0.08, 0, 'z'));
    const b2 = k.g(0, 0, 0.014, k.b(MET(0xd9dee2), 0.035, 0.3, 0.012, 0, 0.12, 0), k.t0(RED, 0.04, 0.012, 0, -0.08, 0, 'z'));
    sc.add(b1, b2);
    k.on((t) => {
      const o = 0.3 * (0.5 + 0.5 * Math.sin(t * 6));
      b1.rotation.z = o;
      b2.rotation.z = -o;
    });
    post(k, 0.3, 0.66);
    const sp = k.col(STEEL, -0.15, 0.82, 0.08);
    const bit = k.c(MET(0xd9dee2), 0.01, 0.34, 0, -0.26, 0);
    sp.add(bit, k.b(DARK, 0.09, 0.14, 0.09, 0, -0.08, 0));
    k.spin(bit, 'y', 60);
    k.on((t) => {
      sp.position.x = -0.15 + Math.sin(t * 1.4) * 0.2;
      bit.position.z = Math.cos(t * 2.2) * 0.15;
    });
    k.fxOn(bit, 'chip', 6, { c: [PCB, 0xd9c9a0] });
    k.pipe(0x8a929c, 0.03, -0.44, 0.1, -0.44, -0.44, 0.7, -0.44);
  },
  ICT: (k) => {
    // A bed of nails: a plate of gold pins that comes down on every net.
    const plate = k.g(0, 0.72, 0, k.b(0x2a3f6a, 0.6, 0.06, 0.5, 0, 0, 0));
    for (let i = 0; i < 24; i++) plate.add(k.c(MET(BRASS), 0.008, 0.12, -0.25 + (i % 6) * 0.1, -0.08, -0.18 + Math.floor(i / 6) * 0.12));
    k.strike(plate, 0.34);
    for (const px of [-0.26, 0.26]) k.c(MET(STEEL), 0.015, 0.3, px, 0.82, 0);
    k.panel(0x35e0a0, 0.2, 0.12, 0.33, 0.5, -0.44, 3);
    post(k, 0.33, 0.44);
    k.fx('spark', 6, 0, 0.32, 0, { work: true, c: [0xffe27a, 0xffffff] });
  },
  FPROBE: (k) => {
    // Four needles on four arms, each darting to a net of its own.
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1, sz = i < 2 ? 1 : -1;
      const arm = k.g(sx * 0.34, 0.8, sz * 0.3, k.b(0xd9dee2, 0.06, 0.06, 0.06, 0, 0, 0), k.c(MET(STEEL), 0.006, 0.44, 0, -0.2, 0));
      arm.rotation.set(sz * -0.5, 0, sx * 0.55);
      k.on((t) => {
        const s = Math.sin(t * 5 + i * 1.9);
        arm.rotation.z = sx * (0.5 + 0.25 * s);
        arm.rotation.x = sz * -(0.5 + 0.2 * Math.cos(t * 3.7 + i));
      });
      k.b(IRON, 0.03, 0.8, 0.03, sx * 0.4, 0.4, sz * 0.4);
    }
    k.fx('glint', 5, 0, 0.3, 0, { c: 0xffe27a });
  },
  BSCAN: (k) => {
    // The chain of its icon: links hanging from the lintel, a pulse of light running down them.
    for (let i = 0; i < 6; i++) {
      const link = k.t0(MET(STEEL), 0.05, 0.014, -0.25 + i * 0.1, 0.72 - Math.sin((i / 5) * Math.PI) * 0.16, 0, i % 2 ? 'z' : 'x');
      void link;
      k.lamp(CYAN, 0.02, -0.25 + i * 0.1, 0.72 - Math.sin((i / 5) * Math.PI) * 0.16, 0.05, 1.4, -i * 0.9);
    }
    k.b(DARK, 0.14, 0.1, 0.08, -0.33, 0.5, -0.44);
    k.leds(4, GREEN, -0.39, 0.5, -0.39, 0.04, 2.8, 0.014);
    post(k, -0.33, 0.46);
    k.fx('bit', 3, 0.25, 0.7, 0, { d: [0, -1, 0] });
  },
  FWSIGN: (k) => {
    // A hardware security module: a locked box with a seal, a pen that signs, bits going in.
    k.b(0x2a2f3a, 0.4, 0.3, 0.16, 0, 0.15 + k.F + 0.3, -0.42);
    k.b(IRON, 0.03, 0.3, 0.03, 0, 0.15 + k.F, -0.42);
    const lock = k.g(0, 0.4 + k.F + 0.3, -0.32, k.b(YEL, 0.1, 0.08, 0.03, 0, 0, 0), k.t0(MET(STEEL), 0.03, 0.01, 0, 0.05, 0, 'z', Math.PI));
    k.throb(lock, 0.08, 1);
    const pen = k.g(0.16, 0.74 + k.F + 0.3, -0.36, k.c(BLUE, 0.015, 0.2, 0, 0, 0));
    pen.rotation.z = 0.5;
    k.on((t) => {
      pen.position.x = 0.1 + Math.sin(t * 5) * 0.06;
      pen.position.y = 0.62 + k.F + 0.3 + Math.cos(t * 9) * 0.015;
    });
    k.leds(5, [GREEN, CYAN], -0.14, 0.22 + k.F + 0.3, -0.335, 0.07, 2.2, 0.016);
    k.fx('bit', 4, -0.2, 0.5 + k.F + 0.3, -0.36, { d: [0.3, -0.6, 0] });
  },
  CONFORM: (k) => {
    // A spray valve that coats the board; the shield of its icon; a blue UV lamp that shows the coat.
    const br = k.portal(0xd9dee2, 0, 0.8, 0.06);
    const valve = k.g(0, -0.1, 0, k.c(MET(STEEL), 0.03, 0.14, 0, 0, 0), k.k(DARK, 0.02, 0.05, 0, -0.09, 0, '-y'));
    br.add(valve);
    k.on((t) => {
      br.position.x = Math.sin(t * 1.5) * 0.28;
      valve.position.z = Math.sin(t * 4) * 0.2;
    });
    k.fxOn(valve, 'mist', 9, { c: [0xbfe9ff, 0x9b6cff] });
    const shield = k.g(0.36, 0.6, -0.44, k.b(0x3b8bea, 0.18, 0.14, 0.02, 0, 0.04, 0), k.k(0x3b8bea, 0.1, 0.12, 0, -0.08, 0, '-y'));
    shield.children[1].scale.z = 0.012;
    k.throb(shield, 0.08, 0.8);
    post(k, 0.36, 0.5);
    k.b(GLOW(0x6a4cff, 1.6), 0.5, 0.02, 0.04, 0, 0.4, -0.44);
  },
  FLASH: (k) => {
    // A programmer: a ZIF socket that clamps the chip, a progress bar that fills, bits streaming down the cable.
    const cable = k.pipe(0x3a3a3a, 0.012, 0, 0.9, -0.44, 0, 0.5, 0);
    void cable;
    k.b(IRON, 0.04, 0.9, 0.04, 0, 0.45, -0.46);
    const pod = k.g(0, 0.5, 0, k.b(0x2a3f6a, 0.2, 0.06, 0.16, 0, 0, 0), k.b(BLACK, 0.1, 0.03, 0.1, 0, -0.04, 0));
    k.strike(pod, 0.16);
    const disk = k.g(0.34, 0.58, -0.44, k.b(0x2a3f6a, 0.2, 0.2, 0.02, 0, 0, 0), k.b(WHITE, 0.14, 0.08, 0.005, 0, -0.05, 0.012), k.b(MET(STEEL), 0.1, 0.06, 0.005, 0, 0.065, 0.012));
    k.swing(disk, 'y', 0.4, 0.5);
    post(k, 0.34, 0.5);
    for (let i = 0; i < 8; i++) {
      const seg = k.panel(0x35e0a0, 0.035, 0.04, -0.44 + i * 0.045, 0.3, -0.44);
      k.on((t) => (seg.visible = ((t * 1.1) % 1.2) * 8 > i));
    }
    k.fx('bit', 6, 0, 0.85, -0.3, { d: [0, -1, 0.4] });
  },
  HIPOT: (k) => {
    // Two high-voltage electrodes and the arc that jumps between them when the insulation is weak.
    for (const sx of [-1, 1]) {
      k.c(0xb85a2a, 0.04, 0.3, sx * 0.24, 0.78, 0);
      for (let i = 0; i < 3; i++) k.c(0xd98a5a, 0.065, 0.02, sx * 0.24, 0.68 + i * 0.08, 0);
      k.s(MET(BRASS), 0.05, sx * 0.24, 0.58, 0);
      k.fx('zap', 5, sx * 0.12, 0.56, 0, { c: [0xffe27a, 0xffffff, 0x8fe9ff] });
    }
    const arc = k.beam(0xfff3b0, 0.4, 0, 0.58, 0, 'x', 0.01);
    k.on((t, w) => (arc.visible = w > 0.2 || Math.sin(t * 9) > 0.8));
    const bolt = k.g(0.34, 0.5, -0.44, k.b(GLOW(YEL, 1.5), 0.05, 0.14, 0.02, 0.02, 0.05, 0), k.b(GLOW(YEL, 1.5), 0.05, 0.14, 0.02, -0.02, -0.05, 0));
    bolt.rotation.z = 0.3;
    k.throb(bolt, 0.15, 2);
    post(k, 0.34, 0.42);
    k.fx('spark', 8, 0, 0.5, 0, { work: true });
  },
  FCT: (k) => {
    // A functional tester: a scope trace, a finger that presses the buttons, the test tube of its icon bubbling.
    k.b(DARK, 0.26, 0.2, 0.06, -0.3, 0.56, -0.44);
    k.panel(0x0f2a1c, 0.22, 0.16, -0.3, 0.56, -0.405);
    for (let i = 0; i < 7; i++) {
      const dot = k.lamp(0x4aff8a, 0.012, -0.39 + i * 0.03, 0.56, -0.39);
      k.on((t) => (dot.position.y = 0.56 + Math.sin(t * 6 + i * 0.9) * 0.055));
    }
    post(k, -0.3, 0.46);
    const finger = k.g(0.15, 0.7, 0.1, k.c(0xd9dee2, 0.025, 0.24, 0, 0, 0), k.s(0xe0ad82, 0.03, 0, -0.13, 0));
    k.bob(finger, 'y', 0.08, 2.4);
    const tube = k.g(0.36, 0.56, -0.44, k.c(GLASS(0x9fe3ff, 0.4), 0.035, 0.22, 0, 0, 0), k.c(GLOW(0x4aff8a, 0.8), 0.03, 0.1, 0, -0.055, 0));
    tube.rotation.z = -0.3;
    post(k, 0.36, 0.46);
    k.fx('bubble', 3, 0.36, 0.56, -0.44, { c: 0x4aff8a });
    k.leds(3, [GREEN, GREEN, YEL], -0.1, 0.9, 0.08, 0.1, 1.5);
  },
  BURNIN: (k) => {
    // A burn-in rack: rows of boards glowing behind glass, the thermometer of its icon rising and falling.
    k.b(0x4a2f2a, 0.5, 0.56, 0.1, -0.2, 0.62, -0.44);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) k.lamp(r % 2 ? 0xff8a2a : 0xff5a1f, 0.022, -0.38 + c * 0.12, 0.44 + r * 0.17, -0.385, 0.5 + ((r + c) % 3) * 0.3, r + c);
    k.b(GLASS(0xffb85a, 0.25), 0.46, 0.5, 0.01, -0.2, 0.62, -0.385);
    post(k, -0.2, 0.36);
    k.b(WHITE, 0.05, 0.4, 0.02, 0.34, 0.66, -0.44);
    k.s(GLOW(0xff3a3a, 1.2), 0.04, 0.34, 0.46, -0.43);
    const merc = k.b(GLOW(0xff3a3a, 1.2), 0.022, 0.3, 0.022, 0.34, 0.6, -0.43);
    k.on((t) => {
      merc.scale.y = 0.18 + 0.12 * (0.5 + 0.5 * Math.sin(t * 0.9));
      merc.position.y = 0.48 + merc.scale.y / 2;
    });
    post(k, 0.34, 0.46);
    k.fx('steam', 1, -0.2, 0.92, -0.44, { c: 0xffd9c0 });
  },
  CURRENT: (k) => {
    // A battery whose bars drain and fill, a picoammeter whose needle barely moves.
    const batt = k.g(-0.3, 0.6, -0.44, k.b(DARK, 0.26, 0.14, 0.03, 0, 0, 0), k.b(DARK, 0.03, 0.06, 0.03, 0.145, 0, 0));
    for (let i = 0; i < 4; i++) {
      const cell = k.panel(i ? 0x4aff8a : 0xff5a3a, 0.045, 0.09, -0.4 + i * 0.058 + 0.3, 0, 0.018);
      cell.position.x = -0.09 + i * 0.058;
      batt.add(cell);
      k.on((t) => (cell.visible = ((t * 0.8) % 5) > i));
    }
    post(k, -0.3, 0.52);
    k.gauge(0.3, 0.6, -0.43, 0.2, 0.1, PURPLE);
    post(k, 0.3, 0.5);
    k.sign('💤', 0.16, 0, 0.95, 0.1);
  },

  // ---- smart board ----
  LEDBAR: (k) => {
    // The bulb of its icon, lit; a ring of 24 LEDs chasing round it in every colour.
    const bulb = k.g(0, 0.8, -0.3, k.s(GLOW(0xffe27a, 2), 0.13, 0, 0.05, 0), k.c(MET(STEEL), 0.06, 0.1, 0, -0.1, 0));
    k.throb(bulb, 0.06, 1.2);
    k.b(IRON, 0.03, 0.7 - 0, 0.03, 0, 0.35, -0.44);
    const ring = k.g(0, 0.8, -0.3);
    for (let i = 0; i < 24; i++) {
      const led = k.lamp([0xff3a3a, 0xffb02e, 0xf5e642, 0x4aff8a, 0x35d6e0, 0x4a7aff, 0xb48cff, 0xff6fb1][i % 8], 0.018, Math.cos((i / 24) * TAU) * 0.26, Math.sin((i / 24) * TAU) * 0.26 + 0.02, 0, 1.5, (-i / 24) * TAU * 2);
      ring.add(led);
    }
    k.spin(ring, 'z', 0.4);
    for (let i = 0; i < 6; i++) k.b(GLASS(0xffffff, 0.5), 0.03, 0.14, 0.03, -0.38 + i * 0.15, 0.07, -0.44);
    k.fx('glint', 3, 0, 0.3, 0, { c: [0xffe27a, 0xff6fb1, 0x35d6e0] });
  },
  LEDCAL: (k) => {
    // A spectrometer head over the points and the rainbow of its icon: seven arcs that pulse in turn.
    [0xff3a3a, 0xff8a2a, 0xf5e642, 0x4aff8a, 0x35d6e0, 0x4a7aff, 0xb48cff].forEach((c, i) => {
      const arc = k.t0(GLOW(c, 1.3), 0.4 - i * 0.035, 0.016, 0, 0.3, -0.45, 'z', Math.PI);
      k.throb(arc, 0.03, 0.9, -i * 0.5);
    });
    const head = k.col(WHITE, 0, 0.9, 0.07);
    const probe = k.g(0, -0.14, 0, k.c(DARK, 0.04, 0.16, 0, 0, 0), k.c(GLASS(0x9fd6ff, 0.5), 0.045, 0.02, 0, -0.09, 0));
    head.add(probe);
    k.on((t) => {
      head.position.x = Math.sin(t * 1.1) * 0.3;
      probe.position.y = -0.14 - 0.06 * Math.abs(Math.sin(t * 4.4));
    });
    k.fxOn(probe, 'glint', 4, { c: [0xff3a3a, 0x4aff8a, 0x4a7aff, 0xffffff] });
  },
  LEDTEST: (k) => {
    // An integrating sphere on the lintel: a white ball with a port, colours washing over its skin.
    const ball = k.lamp(0xffffff, 0.2, 0, 0.72, 0);
    k.on((t) => lit(ball).emissive.setHSL((t * 0.25) % 1, 0.8, 0.5));
    k.c(DARK, 0.06, 0.06, 0, 0.52, 0);
    k.t0(DARK, 0.2, 0.012, 0, 0.72, 0, 'x');
    for (let i = 0; i < 5; i++) k.throb(k.t0(GLOW([0xff3a3a, 0xf5e642, 0x4aff8a, 0x4a7aff, 0xb48cff][i], 1.2), 0.2 - i * 0.03, 0.012, 0.34, 0.4, -0.44, 'z', Math.PI), 0.04, 1, i);
    post(k, 0.34, 0.4);
    k.fx('glint', 3, 0, 0.5, 0, { c: [0xff3a3a, 0x4aff8a, 0x4a7aff] });
  },
  HARNESS: (k) => {
    // Wire reels in three colours, and the plug of its icon that keeps finding its socket with a spark.
    [RED, BLACK, YEL].forEach((c, i) => {
      const reel = k.g(-0.36 + i * 0.16, 0.3, -0.43, k.c(c, 0.07, 0.06, 0, 0, 0, 'z'), k.c(WOOD_C, 0.1, 0.012, 0, 0, 0.035, 'z'), k.c(WOOD_C, 0.1, 0.012, 0, 0, -0.035, 'z'));
      k.spin(reel, 'z', 1 + i * 0.6);
      k.pipe(c, 0.006, -0.36 + i * 0.16, 0.37, -0.43, 0, 0.75, -0.1);
      post(k, -0.36 + i * 0.16, 0.26);
    });
    const plug = k.g(0.16, 0.56, 0, k.b(DARK, 0.1, 0.1, 0.07, 0, 0, 0), k.b(MET(STEEL), 0.012, 0.05, 0.012, -0.025, -0.07, 0), k.b(MET(STEEL), 0.012, 0.05, 0.012, 0.025, -0.07, 0));
    k.strike(plug, 0.16);
    k.bob(plug, 'y', 0.03, 1.5);
    k.b(WHITE, 0.14, 0.05, 0.1, 0.16, 0.33, 0);
    k.fx('zap', 6, 0.16, 0.4, 0, { work: true });
    k.fx('zap', 1, 0.16, 0.4, 0);
  },
  BLE: (k) => {
    // An antenna on a mast, rings of blue going out from it, the four bars of its icon filling.
    k.b(MET(STEEL), 0.025, 0.9, 0.025, -0.3, 0.45, -0.44);
    k.s(GLOW(0x4a7aff, 2), 0.04, -0.3, 0.92, -0.44);
    k.wave(0x4a8aff, -0.3, 0.92, -0.44, 'z', 0.9, 3, 0.36);
    bars(k, 0x4a8aff, 0.2, 0.3, -0.44, 4, 0.05);
    post(k, 0.3, 0.3);
    const can = k.col(0xd9dee2, 0, 0.8, 0.06);
    const pick = k.g(0, -0.2, 0, k.c(DARK, 0.02, 0.2, 0, 0, 0), k.b(MET(STEEL), 0.1, 0.03, 0.08, 0, -0.12, 0));
    can.add(pick);
    k.strike(pick, 0.22);
    k.fx('glint', 4, 0, 0.3, 0, { work: true, c: 0x4a8aff });
  },
  BTTEST: (k) => {
    // A golden phone on the lintel, its screen blinking, waves going down to the set.
    const ph = k.g(0, 0.74, 0, ...phone(k, 0x4a8aff, 2.2));
    ph.rotation.x = -0.4;
    k.swing(ph, 'z', 0.15, 0.6);
    k.t0(MET(BRASS), 0.16, 0.012, 0, 0.74, 0, 'z');
    k.wave(0x4a8aff, 0, 0.56, 0, 'y', 1.1, 3, 0.3);
    k.gauge(0.33, 0.5, -0.43, 0.8, 0.07, BLUE);
    post(k, 0.33, 0.44);
    k.fx('bit', 3, 0, 0.6, 0, { c: 0x4a8aff, d: [0, -1, 0] });
  },
  RFTEST: (k) => {
    // The radio of its icon: a dial, a whip antenna, a spectrum analyser whose bars jump.
    const radio = k.g(-0.3, 0.52, -0.44, k.b(0x8a4a2a, 0.3, 0.2, 0.06, 0, 0, 0), k.c(0xe9dfc8, 0.06, 0.02, -0.07, 0, 0.035, 'z'), k.b(BLACK, 0.1, 0.1, 0.01, 0.08, 0, 0.032));
    const whip = k.g(0.12, 0.1, 0, k.c(MET(STEEL), 0.006, 0.4, 0, 0.2, 0));
    radio.add(whip);
    k.swing(whip, 'z', 0.2, 0.7);
    post(k, -0.3, 0.42);
    k.b(DARK, 0.3, 0.24, 0.05, 0.28, 0.56, -0.44);
    for (let i = 0; i < 8; i++) {
      const bar = k.b(GLOW(i > 5 ? 0xff5a3a : 0x4aff8a, 1.4), 0.022, 0.1, 0.01, 0.17 + i * 0.032, 0.5, -0.41);
      k.on((t) => {
        bar.scale.y = 0.03 + 0.16 * Math.abs(Math.sin(t * (2 + i * 0.7) + i));
        bar.position.y = 0.46 + bar.scale.y / 2;
      });
    }
    post(k, 0.28, 0.44);
    k.wave(0xffb02e, 0, 0.6, 0, 'y', 0.7, 2, 0.26);
  },
  ANECH: (k) => {
    // A small shielded box on the lintel, lined with blue cones, its lid shutting on every set.
    k.b(0x39424c, 0.6, 0.04, 0.6, 0, 0.9, 0);
    for (let i = 0; i < 16; i++) k.k(0x2a5fbf, 0.06, 0.12, -0.21 + (i % 4) * 0.14, 0.82, -0.21 + Math.floor(i / 4) * 0.14, '-y');
    for (const sx of [-1, 1]) {
      const door = k.g(sx * 0.3, 0.88, 0, k.b(0x39424c, 0.03, 0.44, 0.6, 0, -0.22, 0));
      k.on((_, w) => (door.rotation.z = sx * (0.9 - 0.9 * Math.min(1, w * 2))));
    }
    k.lamp(0x4a8aff, 0.03, 0, 0.7, 0, 3);
    k.wave(0x4a8aff, 0, 0.6, 0, 'y', 1.4, 2, 0.2);
  },
  APPQA: (k) => {
    // Three phones in a row and a robot finger that taps through pairing on each.
    for (let i = 0; i < 3; i++) {
      const ph = k.g(-0.24 + i * 0.24, 0.46, -0.42, ...phone(k, [0x4a8aff, 0x4aff8a, 0xff6fb1][i], 1 + i));
      ph.rotation.x = -0.5;
      k.b(IRON, 0.02, 0.4, 0.02, -0.24 + i * 0.24, 0.2, -0.46);
    }
    const A = k.arm(WHITE, 0.4, 0, -0.42, 0.34, 0.3, 0.05);
    A.tip.add(k.s(0xe0ad82, 0.03, 0, 0.08, 0), k.c(0xe0ad82, 0.022, 0.08, 0, 0.04, 0));
    A.root.rotation.y = -1.2;
    k.reach(A, 2.2, 0.5, 0.18);
    k.fx('glint', 3, 0, 0.5, -0.38, { c: [0x4a8aff, 0x4aff8a, 0xff6fb1] });
  },

  // ---- tracker ----
  IONBAR: (k) => {
    // Ionised air bars over the bench: a row of emitter pins, a soft blue wind, little sparks that die.
    k.b(0xd9dee2, 0.58, 0.06, 0.08, 0, 0.9, 0);
    for (const px of [-0.28, 0.28]) k.b(IRON, 0.02, 0.9 - k.F, 0.02, px, (0.9 + k.F) / 2, -0.3);
    k.b(IRON, 0.02, 0.02, 0.3, -0.28, 0.9, -0.15);
    k.b(IRON, 0.02, 0.02, 0.3, 0.28, 0.9, -0.15);
    for (let i = 0; i < 7; i++) {
      k.k(MET(STEEL), 0.01, 0.05, -0.24 + i * 0.08, 0.85, 0, '-y');
      k.lamp(i % 2 ? 0x4a8aff : 0xff6a6a, 0.012, -0.24 + i * 0.08, 0.94, 0.03, 3, i);
    }
    k.fx('snow', 5, 0, 0.8, 0, { c: [0x9fd6ff, 0xffd9d9] });
    k.fx('zap', 2, 0, 0.82, 0);
  },
  BATT: (k, x) => {
    // Cells in a row, waiting; the battery of its icon charging beside them.
    for (let i = 0; i < 5; i++) k.c(i % 2 ? 0x3fae5a : 0x2f8f4a, 0.035, 0.14, -0.44 + i * 0.08, 0.07, -0.43);
    const icon = k.g(0.36, 0.62, -0.44, k.b(DARK, 0.14, 0.24, 0.03, 0, 0, 0), k.b(DARK, 0.06, 0.03, 0.03, 0, 0.135, 0));
    for (let i = 0; i < 3; i++) {
      const cell = k.panel(0x4aff8a, 0.1, 0.055, 0, -0.075 + i * 0.07, 0.018);
      icon.add(cell);
      k.on((t) => (cell.visible = ((t * 0.9) % 4) > i));
    }
    post(k, 0.36, 0.5);
    if (x.mk === 1) {
      // Manual spot welder: two copper electrodes on a lever, one tab at a time.
      const head = k.col(0x2f6f9f, -0.05, 0.8, 0.08);
      const el = k.g(0, -0.2, 0, k.c(MET(0xc98a5a), 0.012, 0.3, -0.03, 0, 0), k.c(MET(0xc98a5a), 0.012, 0.3, 0.03, 0, 0), k.b(DARK, 0.1, 0.06, 0.06, 0, 0.16, 0));
      head.add(el);
      k.strike(el, 0.2);
      k.fx('spark', 10, -0.05, 0.32, 0, { work: true });
    } else if (x.mk === 2) {
      // Laser tab welder: a galvo head, a green beam, spatter.
      const head = k.col(WHITE, -0.05, 0.86, 0.08);
      head.add(k.b(DARK, 0.14, 0.12, 0.14, 0, -0.06, 0));
      const b = k.g(0, -0.12, 0, k.beam(0x4aff8a, 0.42, 0, -0.21, 0, 'y', 0.007));
      head.add(b);
      k.on((t) => {
        b.rotation.z = Math.sin(t * 9) * 0.3;
        b.rotation.x = Math.sin(t * 6.3) * 0.2;
      });
      k.fx('spark', 6, -0.05, 0.3, 0, { c: [0x4aff8a, 0xffffff, 0xffd24a] });
      k.fx('smoke', 1, -0.05, 0.32, 0);
    } else {
      // Automated pack line: a welding head, a tester, a labeller, and an arm that hands the packs along.
      const br = k.portal(0xd9dee2, -0.3, 0.8, 0.06);
      const weld = k.c(MET(0xc98a5a), 0.012, 0.3, 0, -0.2, 0);
      br.add(weld);
      k.bob(weld, 'y', 0.08, 3);
      k.fx('spark', 5, -0.3, 0.32, 0);
      const A = k.arm(YEL, 0.05, 0, -0.42, 0.36, 0.32, 0.055);
      A.tip.add(k.b(0x3fae5a, 0.12, 0.05, 0.08, 0, 0.08, 0));
      k.reach(A, 1, 0.9, 0.2);
      k.leds(6, [GREEN, GREEN, GREEN, YEL, GREEN, RED], -0.44, 0.2, -0.36, 0.05, 3, 0.014);
    }
  },
  GNSSMOD: (k) => {
    // The satellite of its icon in orbit over the station, a beam coming down to the patch antenna.
    const orbit = k.g(0, 1.05, -0.1);
    const sat = k.g(0.32, 0, 0, k.b(0xd9dee2, 0.1, 0.08, 0.08, 0, 0, 0), k.b(0x2a5fbf, 0.16, 0.01, 0.07, -0.14, 0, 0), k.b(0x2a5fbf, 0.16, 0.01, 0.07, 0.14, 0, 0), k.k(MET(STEEL), 0.03, 0.05, 0, -0.06, 0, '-y'));
    orbit.add(sat);
    k.spin(orbit, 'y', 0.9);
    k.spin(sat, 'y', -0.9);
    sat.add(k.lamp(RED, 0.012, 0, 0.05, 0, 2));
    k.wave(0x35e0b0, 0, 0.5, 0, 'y', 0.8, 3, 0.3);
    const pick = k.col(0xd9dee2, 0, 0.78, 0.06);
    const mod = k.g(0, -0.22, 0, k.c(DARK, 0.015, 0.2, 0, 0.1, 0), k.b(0xe9dfc8, 0.12, 0.03, 0.12, 0, -0.02, 0), k.b(MET(STEEL), 0.08, 0.02, 0.08, 0, 0.005, 0));
    pick.add(mod);
    k.strike(mod, 0.2);
    k.fx('bit', 2, 0, 0.9, 0, { c: 0x35e0b0, d: [0, -1, 0] });
  },
  SIM: (k) => {
    // A card index flipping (its icon), a cell tower, a profile coming down over the air.
    const dex = k.g(-0.3, 0.14, -0.42, k.c(DARK, 0.02, 0.3, 0, 0, 0, 'x'));
    for (let i = 0; i < 8; i++) {
      const card = k.g(0, 0, 0, k.b(i % 2 ? 0xf2e6b0 : WHITE, 0.24, 0.12, 0.004, 0, 0.07, 0));
      dex.add(card);
      k.on((t) => (card.rotation.x = ((t * 1.5 + (i / 8) * TAU) % TAU)));
    }
    k.b(DARK, 0.3, 0.04, 0.14, -0.3, 0.02, -0.42);
    for (let i = 0; i < 3; i++) k.b(RED, 0.012, 0.9, 0.012, 0.3 + Math.cos((i / 3) * TAU) * 0.05, 0.45, -0.43 + Math.sin((i / 3) * TAU) * 0.03).rotation.z = Math.cos((i / 3) * TAU) * -0.05;
    for (let i = 0; i < 3; i++) k.b(WHITE, 0.14 - i * 0.03, 0.012, 0.012, 0.3, 0.3 + i * 0.25, -0.43);
    k.lamp(RED, 0.025, 0.3, 0.92, -0.43, 1.2);
    k.wave(0xff8a2a, 0.3, 0.86, -0.43, 'z', 1, 3, 0.3);
    k.b(YEL, 0.08, 0.06, 0.01, 0, 0.5, 0).rotation.x = -0.6;
    k.fx('bit', 4, 0.2, 0.8, -0.3, { c: 0xffb02e, d: [-0.4, -0.8, 0.5] });
  },
  TRKFW: (k) => {
    // The folded map of its icon, a pin that drops onto it, a geofence ring that pulses.
    const map = k.g(-0.28, 0.5, -0.43);
    for (let i = 0; i < 3; i++) {
      const fold = k.b([0xbfe6b0, 0xd9f0c9, 0xbfe6b0][i], 0.11, 0.26, 0.008, -0.11 + i * 0.11, 0, i % 2 ? 0.015 : 0);
      fold.rotation.y = i % 2 ? -0.35 : 0.35;
      map.add(fold);
    }
    map.add(k.b(0x4a8aff, 0.3, 0.02, 0.01, 0, -0.05, 0.02));
    post(k, -0.28, 0.4);
    const pin = k.g(-0.28, 0.6, -0.38, k.s(RED, 0.04, 0, 0.06, 0), k.k(RED, 0.03, 0.08, 0, 0, 0, '-y'));
    k.on((t) => (pin.position.y = 0.56 + Math.abs(Math.sin(t * 2.5)) * 0.14));
    k.wave(0xff5a3a, 0, 0.32, 0, 'y', 0.6, 2, 0.34);
    k.t0(GLOW(0xff5a3a, 1), 0.34, 0.008, 0, 0.3, 0, 'y');
    k.fx('bit', 4, 0.3, 0.8, -0.4, { d: [-0.3, -0.8, 0.4] });
    k.b(IRON, 0.03, 0.8, 0.03, 0.3, 0.4, -0.46);
    k.lamp(CYAN, 0.03, 0.3, 0.82, -0.46, 2);
  },
  CELLGR: (k) => {
    // A grader: cells roll down a chute and a gate sorts them into green, amber and red bins.
    k.b(MET(STEEL), 0.7, 0.012, 0.08, 0, 0.82, 0).rotation.z = -0.25;
    for (let i = 0; i < 3; i++) {
      const cell = k.c([0x3fae5a, 0x3fae5a, 0xf5c542][i], 0.03, 0.08, 0, 0.86, 0, 'z');
      k.on((t) => {
        const f = (t * 0.6 + i / 3) % 1;
        cell.position.set(-0.32 + f * 0.64, 0.92 - f * 0.17, 0);
        cell.rotation.z = -f * 20;
      });
    }
    [GREEN, YEL, RED].forEach((c, i) => {
      k.b(c, 0.12, 0.12, 0.1, 0.2 + i * 0.13, 0.36, -0.44);
      k.lamp(c, 0.018, 0.2 + i * 0.13, 0.46, -0.39, 0.9, i * 2);
    });
    k.b(IRON, 0.4, 0.03, 0.03, 0.33, 0.28, -0.46);
    post(k, 0.33, 0.28);
    k.gauge(-0.33, 0.5, -0.43, 0.9, 0.07, GREEN);
    post(k, -0.33, 0.44);
  },
  FORM: (k) => {
    // A formation rack: packs charging and discharging, the two arrows of its icon chasing round.
    k.b(0x39424c, 0.6, 0.5, 0.12, -0.15, 0.25, -0.43);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      k.b(0x3fae5a, 0.1, 0.1, 0.04, -0.36 + c * 0.14, 0.1 + r * 0.15, -0.37);
      k.lamp((r + c) % 2 ? 0x4aff8a : 0xffb02e, 0.014, -0.36 + c * 0.14, 0.17 + r * 0.15, -0.345, 0.6, r + c * 1.3);
    }
    const arrows = k.g(0.34, 0.66, -0.43);
    for (let i = 0; i < 2; i++) {
      const arc = k.t0(GLOW(0x4a8aff, 1.3), 0.1, 0.016, 0, 0, 0, 'z', 2.4);
      arc.rotation.z = i * Math.PI;
      const tip = k.k(GLOW(0x4a8aff, 1.3), 0.035, 0.07, Math.cos(i * Math.PI) * 0.1, Math.sin(i * Math.PI) * 0.1, 0, i ? 'y' : '-y');
      arrows.add(arc, tip);
    }
    k.spin(arrows, '-z', 2);
    post(k, 0.34, 0.54);
    k.fx('zap', 2, -0.15, 0.55, -0.4, { c: [0x4aff8a, 0xffb02e] });
  },
  BATTEST: (k) => {
    // A battery whose level runs down red and comes back green; a load resistor that glows as it drains.
    const body = k.g(0, 0.76, 0, k.b(GLASS(0xffffff, 0.3), 0.36, 0.2, 0.1, 0, 0, 0), k.b(DARK, 0.04, 0.08, 0.06, 0.2, 0, 0));
    const fill = k.lamp(0x4aff8a, 1, -0.17, 0.76, 0);
    fill.scale.set(0.17, 0.085, 0.04);
    const m = lit(fill);
    k.on((t) => {
      const f = 0.5 + 0.5 * Math.sin(t * 0.9);
      fill.scale.x = 0.02 + 0.15 * f;
      fill.position.x = -0.17 + fill.scale.x;
      m.emissive.setHSL(f * 0.33, 0.9, 0.5);
      m.color.setHSL(f * 0.33, 0.9, 0.5);
    });
    void body;
    const load = k.c(GLOW(0xff5a1f, 1), 0.03, 0.26, -0.32, 0.5, -0.44, 'x');
    k.throb(load, 0.1, 0.9);
    post(k, -0.32, 0.46);
    k.gauge(0.33, 0.5, -0.43, 0.45, 0.07, GREEN);
    post(k, 0.33, 0.44);
    k.fx('steam', 0.8, -0.32, 0.55, -0.44, { c: 0xffd9c0 });
  },
  GNSSTEST: (k) => {
    // The globe of its icon: a wire sphere turning, simulated satellites going round it.
    const globe = k.g(0, 0.72, 0, k.s(GLASS(0x4a8aff, 0.3), 0.16, 0, 0, 0));
    for (let i = 0; i < 3; i++) globe.add(k.t0(GLOW(0x35d6e0, 1), 0.165, 0.006, 0, 0, 0, (['x', 'y', 'z'] as const)[i]));
    for (let i = 0; i < 2; i++) globe.add(k.t0(GLOW(0x35d6e0, 1), 0.14, 0.005, 0, (i ? 1 : -1) * 0.085, 0, 'y'));
    k.spin(globe, 'y', 0.8);
    for (let i = 0; i < 4; i++) {
      const o = k.g(0, 0.72, 0, k.lamp(YEL, 0.02, 0.26, 0, 0, 3, i));
      o.rotation.set(i * 0.8, 0, i * 0.5);
      k.spin(o, 'y', 1.2 + i * 0.3);
    }
    k.panel(0x0f2a3a, 0.2, 0.12, 0.33, 0.5, -0.44);
    k.leds(4, CYAN, 0.27, 0.5, -0.425, 0.04, 1.5, 0.014);
    post(k, 0.33, 0.44);
  },
  SKYSIM: (k) => {
    // A rack on the roof: a mast above the lintel with a real antenna, real satellites crossing overhead.
    k.b(MET(STEEL), 0.03, 0.5, 0.03, 0, 1.3, -0.3);
    k.c(WHITE, 0.08, 0.04, 0, 1.56, -0.3);
    k.s(WHITE, 0.08, 0, 1.58, -0.3, 0.5);
    for (let i = 0; i < 3; i++) {
      const s = k.g(0, 1.5, -0.3, k.b(0xd9dee2, 0.05, 0.04, 0.04, 0, 0.3, 0), k.b(0x2a5fbf, 0.14, 0.006, 0.04, 0, 0.3, 0), k.lamp(RED, 0.01, 0, 0.33, 0, 2, i));
      k.on((t) => (s.rotation.z = ((t * 0.35 + i / 3) % 1) * 2.4 - 1.2));
    }
    k.wave(0x35e0b0, 0, 1.56, -0.3, 'y', 0.6, 2, 0.24);
    k.sign('☁️', 0.2, -0.36, 1.3, -0.3);
    k.gauge(0.33, 0.5, -0.43, 0.4, 0.07, GREEN);
    post(k, 0.33, 0.44);
  },
  LTETEST: (k) => {
    // A shielded box whose lid opens and shuts, a tiny base station inside, signal bars on its wall.
    k.b(0x7a6a50, 0.5, 0.06, 0.5, 0, 0.94, 0);
    const lid = k.g(-0.25, 0.9, 0, k.b(0x7a6a50, 0.5, 0.03, 0.5, 0.25, -0.36, 0), k.b(0x7a6a50, 0.03, 0.36, 0.5, 0, -0.18, 0));
    k.on((_, w) => (lid.rotation.z = 0.5 * (1 - Math.min(1, w * 2))));
    k.b(RED, 0.012, 0.2, 0.012, 0.1, 0.8, 0);
    k.lamp(RED, 0.02, 0.1, 0.7, 0, 3);
    k.wave(0xff8a2a, 0.1, 0.72, 0, 'y', 1.2, 2, 0.16);
    bars(k, 0xff8a2a, 0.24, 0.3, -0.44, 4, 0.04);
    post(k, 0.33, 0.3);
  },
  NETSIM: (k) => {
    // A network emulator: a rack of blinking radios, signal bars that collapse and recover (a tunnel, a ferry).
    k.b(0x2a2f3a, 0.3, 0.6, 0.1, -0.3, 0.5, -0.44);
    for (let i = 0; i < 5; i++) k.leds(5, [GREEN, GREEN, YEL, GREEN, RED], -0.4, 0.28 + i * 0.11, -0.385, 0.05, 2 + i, 0.012);
    post(k, -0.3, 0.2);
    for (let i = 0; i < 5; i++) {
      const b = k.panel(0x4aff8a, 0.04, 0.05 + i * 0.05, 0.2 + i * 0.055, 0.32 + (i * 0.05) / 2, -0.44);
      k.on((t) => (b.visible = (2.5 + 2.5 * Math.sin(t * 0.8) + Math.sin(t * 3.1)) > i));
    }
    post(k, 0.3, 0.3);
    k.sign('🚇', 0.18, 0, 0.9, 0.1);
    k.fx('bit', 3, -0.3, 0.8, -0.4, { d: [0.5, 0.2, 0.3] });
  },
  RANGE: (k) => {
    // A tape that runs out and back (its icon), three relay nodes, a pulse hopping from one to the next.
    const tape = k.b(YEL, 0.5, 0.03, 0.012, 0, 0.9, 0.08);
    k.on((t) => {
      tape.scale.x = 0.15 + 0.7 * (0.5 + 0.5 * Math.sin(t * 0.8));
      tape.position.x = -0.42 + tape.scale.x / 2;
    });
    k.b(DARK, 0.08, 0.08, 0.05, -0.44, 0.9, 0.08);
    const nodes = [-0.34, 0, 0.34];
    nodes.forEach((px, i) => {
      k.b(MET(STEEL), 0.016, 0.6, 0.016, px, 0.3, -0.44);
      k.lamp(CYAN, 0.03, px, 0.62, -0.44, 1.2, -i * 2.1);
    });
    const pulse = k.lamp(0xffffff, 0.025, 0, 0.62, -0.44);
    k.on((t) => {
      const f = (t * 0.8) % 2;
      pulse.position.x = -0.34 + (f > 1 ? 2 - f : f) * 0.68;
      pulse.position.y = 0.62 + Math.abs(Math.sin(f * Math.PI)) * 0.12;
    });
    k.fxOn(pulse, 'glint', 3, { c: CYAN });
  },
  OTA: (k) => {
    // An anechoic chamber: walls of blue pyramids, a positioner that turns the set's twin, a horn antenna.
    k.b(0x1f3a7a, 0.9, 0.5, 0.04, 0, 0.62, -0.46);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) k.k(0x2a5fbf, 0.07, 0.12, -0.375 + c * 0.15, 0.46 + r * 0.16, -0.39, 'z');
    for (const px of [-0.44, 0.44]) post(k, px, 0.4);
    const horn = k.g(0, 0.92, 0, k.k(MET(BRASS), 0.1, 0.14, 0, -0.04, 0), k.b(MET(BRASS), 0.05, 0.08, 0.05, 0, 0.07, 0));
    k.swing(horn, 'z', 0.4, 0.4);
    k.wave(0xb48cff, 0, 0.78, 0, 'y', 0.9, 3, 0.3);
    k.sign('🔇', 0.16, 0.36, 0.98, 0.2);
  },
  TAMPER: (k) => {
    // The beacon of its icon: a red light going round under a dome, a fence ring, an alert that goes out.
    const beacon = k.g(0, 0.76, 0, k.c(DARK, 0.08, 0.05, 0, 0.1, 0), k.s(GLASS(0xff3a3a, 0.5), 0.09, 0, 0, 0), k.b(GLOW(0xff2a2a, 3), 0.16, 0.05, 0.03, 0, 0, 0));
    k.spin(beacon.children[2], 'y', 9);
    const glow = k.lamp(0xff2a2a, 0.05, 0, 0.76, 0, 4.5);
    void glow;
    k.t0(GLOW(0xff5a3a, 1.2), 0.42, 0.008, 0, 0.02, 0, 'y');
    for (let i = 0; i < 8; i++) k.b(YEL, 0.014, 0.12, 0.014, Math.cos((i / 8) * TAU) * 0.42, 0.06, Math.sin((i / 8) * TAU) * 0.42);
    k.wave(0xff5a3a, 0.33, 0.6, -0.44, 'z', 1.5, 3, 0.18);
    post(k, 0.33, 0.6);
    k.fx('bit', 5, 0, 0.7, 0, { work: true, c: 0xff5a3a });
  },
};

const WOOD_C = 0xc9a36a;
void PINK;
