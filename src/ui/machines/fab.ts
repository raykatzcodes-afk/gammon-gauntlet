// The wafer fab: sand in, chips out. One machine for each of its steps, in the fab's own look: white tools, yellow
// light in the lithography bay, wafers everywhere.

import { BLACK, BLUE, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, IRON, MET, ORANGE, PURPLE, RED, STEEL, TAU, WHITE, YEL, type Build, type Kit } from './rig.ts';

const SI = 0xb8c4ec;
const TOOL = 0xe6e9ee;
/** A wafer lying flat. */
const wafer = (k: Kit, x: number, y: number, z: number, r = 0.11) => k.c(MET(SI), r, 0.012, x, y, z);
const post = (k: Kit, x: number, h: number) => k.b(IRON, 0.03, h, 0.03, x, h / 2, -0.46);
/** A FOUP of wafers on a load port. */
function foup(k: Kit, x: number) {
  k.b(GLASS(0xffb85a, 0.45), 0.2, 0.2, 0.14, x, 0.12, -0.42);
  for (let i = 0; i < 5; i++) k.b(MET(SI), 0.16, 0.006, 0.12, x, 0.05 + i * 0.03, -0.42);
  k.b(TOOL, 0.22, 0.02, 0.16, x, 0.01, -0.42);
}

export const FAB: Record<string, Build> = {
  POLYSI: (k) => {
    // An arc furnace: three electrodes over a crucible of white-hot silicon, a heap of sand (its icon's beach).
    k.c(0x4a3f3a, 0.2, 0.26, -0.12, 0.13, -0.36, 'y', 0.8);
    k.c(GLOW(0xfff1b0, 2.5), 0.15, 0.02, -0.12, 0.265, -0.36);
    for (let i = 0; i < 3; i++) {
      const el = k.c(BLACK, 0.025, 0.5, -0.12 + Math.cos((i / 3) * TAU) * 0.08, 0.6, -0.36 + Math.sin((i / 3) * TAU) * 0.05);
      k.bob(el, 'y', 0.04, 0.7, i * 2);
      k.fx('zap', 3, -0.12 + Math.cos((i / 3) * TAU) * 0.08, 0.32, -0.36 + Math.sin((i / 3) * TAU) * 0.05, { c: [0xfff1b0, 0xffffff, 0x9fd6ff] });
    }
    k.b(IRON, 0.36, 0.04, 0.04, -0.12, 0.88, -0.36);
    for (const px of [-0.32, 0.08]) post(k, px, 0.88);
    k.k(0xe9d9a0, 0.14, 0.14, 0.32, 0.07, -0.4);
    k.k(0xd9c98a, 0.09, 0.09, 0.2, 0.045, -0.44);
    k.fx('fire', 5, -0.12, 0.3, -0.36);
    k.fx('smoke', 2, -0.12, 0.6, -0.36);
    k.fx('spark', 4, -0.12, 0.3, -0.36, { c: [0xfff1b0, 0xff8a2a] });
  },
  INGOT: (k) => {
    // A Czochralski puller: a seed on a wire turns and rises, a crystal growing under it out of the glowing melt.
    k.c(TOOL, 0.2, 0.3, 0, 0.15, -0.34);
    k.c(GLOW(0xff9a3a, 2), 0.16, 0.02, 0, 0.305, -0.34);
    k.c(GLASS(0xffd9a0, 0.25), 0.18, 0.7, 0, 0.66, -0.34);
    const ingot = k.g(0, 0.32, -0.34, k.c(MET(0x9aa4c8), 0.07, 1, 0, 0.5, 0), k.k(MET(0x9aa4c8), 0.07, 0.1, 0, 1.05, 0), k.c(MET(STEEL), 0.004, 0.5, 0, 1.3, 0));
    k.on((t) => {
      const f = (t * 0.12) % 1;
      ingot.scale.y = 0.08 + f * 0.5;
      ingot.rotation.y = t * 1.5;
    });
    k.c(TOOL, 0.19, 0.06, 0, 1.04, -0.34);
    const ball = k.s(GLASS(0xb48cff, 0.5), 0.09, 0.36, 0.7, -0.44);
    k.throb(ball, 0.1, 0.5);
    k.s(GLOW(0xd9b8ff, 1.5), 0.03, 0.36, 0.7, -0.44);
    post(k, 0.36, 0.6);
    k.fx('glint', 2, 0, 0.4, -0.34, { c: [0xffd9a0, 0xb8c4ec] });
    k.fx('steam', 0.7, 0, 1.1, -0.34);
  },
  WAFER: (k) => {
    // A wire saw slices the ingot into discs; a polishing head turns them into mirrors (the disc of its icon).
    k.c(MET(0x9aa4c8), 0.08, 0.36, -0.22, 0.2, -0.4, 'x');
    for (let i = 0; i < 6; i++) k.b(GLOW(0xd9f6ff, 0.8), 0.004, 0.36, 0.004, -0.36 + i * 0.055, 0.3, -0.4);
    const bow = k.g(-0.22, 0.5, -0.4, k.b(IRON, 0.4, 0.03, 0.03, 0, 0, 0));
    k.bob(bow, 'y', 0.03, 3);
    k.fx('mist', 4, -0.22, 0.3, -0.4, { c: 0xd8f6ff });
    const pad = k.g(0.24, 0.1, -0.38, k.c(0x2a5fbf, 0.15, 0.03, 0, 0, 0), k.b(WHITE, 0.3, 0.008, 0.02, 0, 0.02, 0));
    k.spin(pad, 'y', 3);
    const head = k.g(0.24, 0.3, -0.38, k.c(TOOL, 0.07, 0.1, 0, 0, 0), k.c(MET(SI), 0.065, 0.012, 0, -0.06, 0));
    k.on((t) => {
      head.position.x = 0.24 + Math.cos(t * 2) * 0.05;
      head.rotation.y = -t * 6;
    });
    k.c(MET(STEEL), 0.015, 0.3, 0.24, 0.5, -0.38);
    const disc = k.g(0, 0.86, 0, k.c(MET(SI), 0.14, 0.012, 0, 0, 0, 'z'), k.c(GLOW(0xb48cff, 0.6), 0.03, 0.014, 0, 0, 0, 'z'));
    k.spin(disc, 'y', 1.5);
    k.fx('glint', 5, 0.24, 0.2, -0.38);
  },
  OXIDE: (k) => {
    // A furnace tube glowing orange (its icon's volcano), a boat of wafers that goes in and comes out.
    k.c(TOOL, 0.2, 0.9, 0, 0.6, -0.34, 'x');
    k.c(GLOW(0xff6a1f, 1.6), 0.15, 0.905, 0, 0.6, -0.34, 'x');
    for (let i = 0; i < 6; i++) k.t0(GLOW(0xff3a1f, 1.5), 0.205, 0.012, -0.35 + i * 0.14, 0.6, -0.34, 'x');
    for (const px of [-0.4, 0.4]) post(k, px, 0.5);
    const boat = k.g(0, 0.36, 0, k.b(GLASS(0xffffff, 0.5), 0.4, 0.02, 0.1, 0, 0, 0));
    for (let i = 0; i < 9; i++) boat.add(k.c(MET(SI), 0.06, 0.006, -0.16 + i * 0.04, 0.07, 0, 'x'));
    k.bob(boat, 'x', 0.12, 0.3);
    k.k(0x5a3f3a, 0.1, 0.16, 0.36, 0.08, -0.42);
    k.fx('fire', 4, 0.36, 0.16, -0.42);
    k.fx('steam', 2, -0.46, 0.6, -0.34, { d: [-0.5, 0.3, 0] });
    k.fx('fire', 2, 0.46, 0.6, -0.34, { d: [0.5, 0.3, 0] });
  },
  MASK: (k) => {
    // An e-beam writer: a column that draws the circuit on a glass plate, line by line; a strip of film (its icon).
    const col = k.col(TOOL, 0, 0.95, 0.12);
    col.add(k.c(MET(STEEL), 0.07, 0.3, 0, -0.14, 0), k.k(MET(STEEL), 0.05, 0.1, 0, -0.34, 0, '-y'));
    const beam = k.g(0, -0.38, 0, k.beam(0x7dffb0, 0.3, 0, -0.15, 0, 'y', 0.005));
    col.add(beam);
    k.on((t) => {
      beam.rotation.z = Math.sin(t * 17) * 0.4;
      beam.rotation.x = (((t * 0.4) % 1) - 0.5) * 0.6;
    });
    const plate = k.b(GLASS(0x9fd6ff, 0.5), 0.3, 0.012, 0.3, 0, 0.3, 0);
    k.bob(plate, 'y', 0.01, 0.5);
    const film = k.g(-0.34, 0.5, -0.44, k.b(BLACK, 0.12, 0.5, 0.01, 0, 0, 0));
    for (let i = 0; i < 5; i++) film.add(k.b(GLASS(0xffe27a, 0.7), 0.07, 0.07, 0.012, 0, -0.2 + i * 0.1, 0.004));
    k.bob(film, 'y', 0.05, 0.4);
    k.fx('glint', 5, 0, 0.32, 0, { c: 0x7dffb0 });
    k.leds(4, GREEN, 0.3, 0.3, -0.42, 0.04, 2, 0.014);
  },
  RESIST: (k) => {
    // A spin coater: a wafer on a chuck at 3,000 rpm, an arm that drops resist on it, the swirl of its icon.
    k.c(TOOL, 0.22, 0.16, 0, 0.08, 0);
    k.c(GLASS(0xffd24a, 0.3), 0.21, 0.1, 0, 0.2, 0);
    const chuck = k.g(0, 0.2, 0, k.c(MET(SI), 0.15, 0.012, 0, 0, 0), k.b(GLOW(0xffb02e, 0.8), 0.28, 0.006, 0.015, 0, 0.008, 0), k.b(GLOW(0xff7a2a, 0.8), 0.015, 0.006, 0.28, 0, 0.008, 0));
    k.spin(chuck, 'y', 30);
    const arm = k.g(0.3, 0.5, -0.4, k.b(TOOL, 0.36, 0.04, 0.04, -0.16, 0, 0.14), k.c(MET(STEEL), 0.012, 0.16, -0.32, -0.08, 0.3));
    arm.children[0].rotation.y = 0.75;
    k.swing(arm, 'y', 0.25, 0.4);
    post(k, 0.3, 0.5);
    k.fx('drop', 4, 0, 0.4, 0, { c: 0xffb02e });
    k.fx('mist', 5, 0, 0.24, 0, { c: 0xffd9a0, d: [1, 0.2, 0] });
    const swirl = k.g(-0.34, 0.7, -0.44);
    for (let i = 0; i < 3; i++) swirl.add(k.t0(GLOW(0xffb02e, 1.2), 0.04 + i * 0.03, 0.01, 0, 0, 0, 'z', 4.5));
    k.spin(swirl, 'z', 5);
    post(k, -0.34, 0.6);
  },
  EXPOSE: (k) => {
    // The lithography scanner: a huge lens column, a reticle stage that shuttles, violet light flashing die by die.
    k.b(TOOL, 0.5, 0.2, 0.5, 0, 1.0, 0);
    k.c(MET(0xd9dee2), 0.16, 0.34, 0, 0.74, 0, 'y', 0.6);
    for (let i = 0; i < 3; i++) k.t0(MET(BRASS), 0.13 - i * 0.02, 0.012, 0, 0.82 - i * 0.1, 0, 'y');
    for (const [px, pz] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]] as const) k.b(TOOL, 0.07, 1, 0.07, px, 0.5, pz);
    const ret = k.b(GLASS(0xb48cff, 0.6), 0.2, 0.012, 0.2, 0, 1.12, 0);
    k.bob(ret, 'x', 0.12, 2);
    const flash = k.beam(0x9b4cff, 0.36, 0, 0.4, 0, 'y', 0.05);
    k.on((t) => {
      const step = Math.floor(t * 4);
      flash.position.x = ((step * 3) % 5) * 0.06 - 0.12;
      flash.position.z = ((step * 2) % 3) * 0.08 - 0.08;
      flash.visible = (t * 4) % 1 < 0.6;
    });
    k.b(GLOW(0xffd24a, 0.8), 0.9, 0.02, 0.04, 0, 0.9, 0.46);
    k.fx('glint', 6, 0, 0.3, 0, { c: [0x9b4cff, 0xffffff] });
    k.lamp(PURPLE, 0.035, 0.2, 1.14, 0.2, 4);
  },
  DEVELOP: (k) => {
    // A develop track: a nozzle that puddles developer on the wafer, a hot plate that bakes it, the bottle of its icon.
    const chuck = k.g(-0.18, 0.1, 0, k.c(MET(SI), 0.14, 0.012, 0, 0, 0), k.b(GLOW(0x7ad6ff, 0.6), 0.26, 0.006, 0.015, 0, 0.008, 0));
    k.spin(chuck, 'y', 9);
    k.c(TOOL, 0.18, 0.08, -0.18, 0.04, 0);
    const noz = k.col(TOOL, -0.18, 0.7, 0.06);
    noz.add(k.c(MET(STEEL), 0.012, 0.2, 0, -0.1, 0));
    k.fx('drop', 6, -0.18, 0.48, 0, { c: 0x7ad6ff });
    k.fx('mist', 3, -0.18, 0.14, 0, { c: 0xbfe9ff, d: [0.8, 0.2, 0.4] });
    k.b(GLOW(0xff5a1f, 1.1), 0.26, 0.03, 0.26, 0.26, 0.04, 0);
    wafer(k, 0.26, 0.07, 0);
    k.fx('steam', 2, 0.26, 0.1, 0);
    const bottle = k.g(0.34, 0.3, -0.43, k.c(0x7ad6ff, 0.06, 0.2, 0, 0, 0), k.c(WHITE, 0.025, 0.06, 0, 0.13, 0), k.b(WHITE, 0.08, 0.02, 0.02, 0.03, 0.16, 0));
    k.swing(bottle, 'z', 0.15, 0.6);
    post(k, 0.34, 0.2);
  },
  ADI: (k) => {
    // The monocled inspector of its icon: a microscope with a monocle on a chain, measuring line width.
    k.c(TOOL, 0.05, 0.36, 0, 0.74, 0);
    k.c(DARK, 0.06, 0.08, 0, 0.54, 0);
    const mono = k.g(0.14, 0.86, 0.06, k.t0(MET(BRASS), 0.07, 0.01, 0, 0, 0, 'z'), k.c(GLASS(0x9fd6ff, 0.35), 0.065, 0.006, 0, 0, 0, 'z'), k.pipe(MET(BRASS), 0.003, 0.05, -0.05, 0, 0.12, -0.2, 0));
    k.swing(mono, 'z', 0.25, 0.6);
    k.t0(GLOW(0xffffff, 1.4), 0.09, 0.008, 0, 0.5, 0, 'y');
    k.panel(0x0f2a3a, 0.24, 0.16, -0.33, 0.5, -0.44);
    for (let i = 0; i < 5; i++) k.b(GLOW(0x7ad6ff, 1.3), 0.012, 0.11, 0.008, -0.41 + i * 0.04, 0.5, -0.425);
    post(k, -0.33, 0.42);
    k.fx('glint', 4, 0, 0.3, 0, { work: true, c: 0x7ad6ff });
  },
  ETCH: (k) => {
    // A plasma chamber: a glass dome full of violet glow over the wafer, lightning inside it, an RF coil round it.
    k.c(TOOL, 0.24, 0.12, 0, 0.06, -0.14);
    wafer(k, 0, 0.13, -0.14, 0.14);
    const glow = k.s(GLASS(0xb04cff, 0.4), 0.22, 0, 0.3, -0.14, 0.8);
    k.throb(glow, 0.05, 3);
    k.s(GLOW(0xd98cff, 1.6), 0.08, 0, 0.3, -0.14);
    for (let i = 0; i < 3; i++) k.t0(MET(0xc98a5a), 0.24, 0.012, 0, 0.2 + i * 0.07, -0.14, 'y');
    k.fx('zap', 9, 0, 0.3, -0.14, { c: [0xd98cff, 0xffffff, 0x8f6cff] });
    k.pipe(MET(STEEL), 0.02, 0, 0.5, -0.14, 0, 0.9, -0.44);
    k.b(TOOL, 0.3, 0.2, 0.1, 0.3, 0.6, -0.44);
    k.gauge(0.3, 0.6, -0.385, 1.1, 0.06, PURPLE);
    post(k, 0.3, 0.5);
    const bolt = k.g(-0.34, 0.66, -0.44, k.b(GLOW(YEL, 1.6), 0.05, 0.16, 0.02, 0.02, 0.06, 0), k.b(GLOW(YEL, 1.6), 0.05, 0.16, 0.02, -0.02, -0.06, 0));
    bolt.rotation.z = 0.3;
    k.throb(bolt, 0.15, 2.4);
    post(k, -0.34, 0.56);
  },
  WETETCH: (k) => {
    // A wet bench: three baths in three colours, a cassette of wafers dunked in each in turn, bubbles everywhere.
    [0x7dffb0, 0xffe27a, 0x7ad6ff].forEach((c, i) => {
      k.b(TOOL, 0.26, 0.2, 0.16, -0.3 + i * 0.3, 0.1, -0.41);
      k.b(GLASS(c, 0.6), 0.22, 0.02, 0.12, -0.3 + i * 0.3, 0.2, -0.41);
      k.fx('bubble', 3, -0.3 + i * 0.3, 0.2, -0.41, { c });
    });
    const car = k.g(0, 0.5, -0.41, k.b(MET(STEEL), 0.012, 0.3, 0.012, 0, 0.15, 0), k.b(0xffffff, 0.14, 0.03, 0.1, 0, 0, 0));
    for (let i = 0; i < 5; i++) car.add(k.c(MET(SI), 0.05, 0.005, -0.05 + i * 0.025, -0.05, 0, 'x'));
    k.on((t) => {
      const f = (t * 0.3) % 3;
      car.position.x = -0.3 + Math.floor(f) * 0.3;
      car.position.y = 0.34 + 0.2 * Math.abs(Math.cos((f % 1) * Math.PI));
    });
    k.b(IRON, 0.9, 0.03, 0.03, 0, 0.9, -0.44);
    for (const px of [-0.44, 0.44]) post(k, px, 0.9);
    k.fx('steam', 1.5, 0, 0.3, -0.41, { c: 0xe6fff0 });
  },
  DEPO: (k) => {
    // A CVD reactor: a showerhead raining film onto a turning wafer, gas lines in three colours, its thermometer.
    k.c(TOOL, 0.22, 0.5, 0, 0.6, -0.1);
    k.c(GLASS(0x9fd6ff, 0.3), 0.2, 0.3, 0, 0.36, -0.1);
    k.c(MET(STEEL), 0.16, 0.02, 0, 0.5, -0.1);
    const sus = k.g(0, 0.16, -0.1, k.c(GLOW(0xff6a1f, 1), 0.16, 0.04, 0, 0, 0), k.c(MET(SI), 0.13, 0.012, 0, 0.03, 0), k.b(GLOW(0x7dffb0, 0.6), 0.24, 0.006, 0.015, 0, 0.04, 0));
    k.spin(sus, 'y', 2);
    k.fx('snow', 9, 0, 0.48, -0.1, { c: [0xb8ffd9, 0xd8f6ff, 0xffe9b0] });
    [RED, YEL, CYAN].forEach((c, i) => k.pipe(c, 0.012, -0.08 + i * 0.08, 0.86, -0.1, -0.36 + i * 0.05, 1.1, -0.44));
    k.b(WHITE, 0.05, 0.36, 0.02, 0.36, 0.64, -0.44);
    k.s(GLOW(0xff3a3a, 1.2), 0.04, 0.36, 0.46, -0.43);
    const merc = k.b(GLOW(0xff3a3a, 1.2), 0.022, 0.2, 0.022, 0.36, 0.6, -0.43);
    k.on((t) => {
      merc.scale.y = 0.14 + 0.1 * (0.5 + 0.5 * Math.sin(t * 0.7));
      merc.position.y = 0.48 + merc.scale.y / 2;
    });
    post(k, 0.36, 0.46);
  },
  IMPLANT: (k) => {
    // An ion implanter: a beamline with a bending magnet, a beam that sweeps the wafer, the target of its icon.
    k.b(TOOL, 0.26, 0.26, 0.14, -0.34, 0.5, -0.42);
    k.c(MET(STEEL), 0.04, 0.4, -0.06, 0.5, -0.42, 'x');
    k.t0(RED, 0.09, 0.03, 0.02, 0.5, -0.42, 'x');
    k.t0(BLUE, 0.09, 0.03, 0.08, 0.5, -0.42, 'x');
    for (const px of [-0.34, 0.1]) post(k, px, 0.4);
    const tgt = k.g(0.3, 0.5, -0.3);
    [[0.16, RED], [0.12, WHITE], [0.08, RED], [0.04, WHITE]].forEach(([r, c], i) => tgt.add(k.c(c, r, 0.01 + i * 0.004, 0, 0, 0, 'x')));
    tgt.rotation.y = -0.4;
    k.swing(tgt, 'z', 0.5, 0.5);
    post(k, 0.3, 0.4);
    const beam = k.g(0.12, 0.5, -0.42, k.beam(0x4affff, 0.2, 0.1, 0, 0.05, 'x', 0.008));
    k.swing(beam, 'y', 0.25, 4);
    k.fx('zap', 6, 0.28, 0.5, -0.32, { c: [0x4affff, 0xffffff] });
    k.fx('glint', 3, 0, 0.3, 0, { c: 0x4affff });
    k.leds(5, [CYAN, CYAN, GREEN, YEL, RED], -0.44, 0.68, -0.34, 0.05, 3, 0.014);
  },
  METAL: (k) => {
    // A sputter chamber: glowing targets of three metals over the wafer, and the ball of wire of its icon.
    k.c(TOOL, 0.24, 0.14, 0, 0.8, -0.1);
    [0xd9dee2, 0xb8c0c8, 0xc9a23a].forEach((c, i) => {
      k.c(MET(c), 0.06, 0.03, -0.12 + i * 0.12, 0.71, -0.1);
      k.fx('mist', 3, -0.12 + i * 0.12, 0.68, -0.1, { c, d: [0, -1, 0] });
    });
    k.c(GLASS(0xb8a8ff, 0.3), 0.22, 0.5, 0, 0.44, -0.1);
    const w = k.g(0, 0.18, -0.1, k.c(MET(SI), 0.14, 0.012, 0, 0, 0), k.b(GLOW(0xffd24a, 0.8), 0.24, 0.006, 0.012, 0, 0.008, 0), k.b(GLOW(0xffd24a, 0.8), 0.012, 0.006, 0.24, 0, 0.008, 0));
    k.spin(w, 'y', 1.5);
    const yarn = k.g(0.36, 0.6, -0.44, k.s(0xc9a23a, 0.1, 0, 0, 0));
    for (let i = 0; i < 4; i++) yarn.add(k.t0(MET(0xe8cf7a), 0.1, 0.008, 0, 0, 0, (['x', 'y', 'z', 'x'] as const)[i])).rotation.z = i * 0.7;
    k.spin(yarn, 'y', 1.4);
    post(k, 0.36, 0.5);
    k.fx('glint', 4, 0, 0.2, -0.1, { c: [0xffd24a, 0xd9dee2] });
  },
  EDS: (k) => {
    // A wafer prober: a probe card that steps from die to die, good dice lit green on the map, bad ones red.
    const card = k.g(0, 0.62, 0, k.c(0x2a3f6a, 0.14, 0.03, 0, 0, 0), k.k(MET(BRASS), 0.05, 0.08, 0, -0.05, 0, '-y'));
    k.on((t) => {
      const step = Math.floor(t * 3);
      card.position.x = ((step * 3) % 5) * 0.05 - 0.1;
      card.position.z = ((step * 2) % 3) * 0.06 - 0.06;
      card.position.y = 0.62 - 0.1 * Math.abs(Math.sin(t * 3 * Math.PI));
    });
    k.c(TOOL, 0.05, 0.2, 0, 0.82, 0);
    k.panel(0x0f2a1c, 0.26, 0.26, 0.34, 0.56, -0.44);
    for (let i = 0; i < 16; i++) {
      const bad = i === 5 || i === 11;
      k.lamp(bad ? 0xff3a3a : 0x4aff8a, 0.016, 0.265 + (i % 4) * 0.05, 0.485 + Math.floor(i / 4) * 0.05, -0.425, bad ? 3 : 0.7, i * 0.5);
    }
    post(k, 0.34, 0.42);
    foup(k, -0.36);
    k.fx('spark', 2, 0, 0.4, 0, { c: [0xffe27a, 0xffffff] });
  },
  DIESAW: (k) => {
    // A dicing saw: a thin diamond blade in a spray of water, cutting the wafer into chips; its knife on the wall.
    const sp = k.col(TOOL, 0, 0.7, 0.08);
    const blade = k.g(0, -0.24, 0, k.c(MET(0xd9dee2), 0.12, 0.006, 0, 0, 0, 'z'), k.c(RED, 0.05, 0.03, 0, 0, 0, 'z'), k.b(IRON, 0.24, 0.01, 0.008, 0, 0, 0));
    sp.add(blade, k.b(DARK, 0.1, 0.1, 0.16, 0, -0.1, -0.06));
    k.spin(blade, 'z', 40);
    k.bob(sp, 'x', 0.25, 0.9);
    k.fxOn(blade, 'mist', 8, { c: 0xbfe9ff });
    k.fxOn(blade, 'spark', 3, { c: [0xffffff, 0xb8c4ec] });
    const knife = k.g(0.36, 0.56, -0.44, k.b(MET(0xd9dee2), 0.06, 0.26, 0.01, 0, 0.08, 0), k.b(0x3a2a1a, 0.045, 0.14, 0.03, 0, -0.12, 0));
    knife.rotation.z = -0.5;
    k.swing(knife, 'z', 0.3, 1.2);
    post(k, 0.36, 0.46);
  },
  ATTACH: (k) => {
    // Die attach: a pick-up tool that lifts each chip off the tape and sets it in its dot of epoxy; the pin of its icon.
    const br = k.portal(TOOL, 0, 0.8, 0.06);
    const tool = k.g(0, -0.12, 0, k.c(DARK, 0.02, 0.26, 0, 0, 0), k.b(BLACK, 0.04, 0.012, 0.04, 0, -0.14, 0));
    br.add(tool);
    k.on((t) => {
      const f = (t * 1.2) % 1;
      br.position.x = f < 0.5 ? -0.25 + f * 1.0 : 0.25 - (f - 0.5) * 1.0;
      tool.position.y = -0.12 - 0.1 * Math.abs(Math.sin(f * TAU));
    });
    k.t0(BLUE, 0.13, 0.012, -0.28, 0.04, -0.38, 'y');
    wafer(k, -0.28, 0.04, -0.38, 0.12);
    const syr = k.g(0.3, 0.36, -0.42, k.c(GLASS(0xffffff, 0.5), 0.03, 0.2, 0, 0, 0), k.c(0xff8a2a, 0.025, 0.1, 0, -0.04, 0), k.k(MET(STEEL), 0.01, 0.06, 0, -0.13, 0, '-y'));
    k.bob(syr, 'y', 0.03, 2.4);
    k.fx('drop', 2, 0.3, 0.2, -0.42, { c: 0xff8a2a });
    const pin = k.g(0.4, 0.8, -0.44, k.s(RED, 0.05, 0, 0.07, 0), k.k(RED, 0.035, 0.1, 0, 0, 0, '-y'));
    k.bob(pin, 'y', 0.05, 1.2);
    post(k, 0.4, 0.72);
  },
  BOND: (k) => {
    // A wire bonder: a capillary stitching gold wire a dozen times a second, a spool of gold, the needle of its icon.
    const head = k.col(TOOL, 0, 0.72, 0.08);
    const cap = k.g(0, -0.14, 0, k.c(DARK, 0.03, 0.14, 0, 0, 0), k.k(MET(0xd9dee2), 0.012, 0.14, 0, -0.14, 0, '-y'));
    head.add(cap);
    k.on((t) => {
      cap.position.y = -0.14 - 0.06 * Math.abs(Math.sin(t * 24));
      head.position.x = Math.sin(t * 5) * 0.08;
      cap.position.z = Math.cos(t * 7) * 0.06;
    });
    const spool = k.g(0.3, 0.6, -0.43, k.c(MET(0xe8cf7a), 0.07, 0.06, 0, 0, 0, 'z'), k.c(WHITE, 0.09, 0.01, 0, 0, 0.035, 'z'), k.c(WHITE, 0.09, 0.01, 0, 0, -0.035, 'z'));
    k.spin(spool, 'z', 3);
    k.pipe(GLOW(0xffd24a, 1), 0.003, 0.3, 0.66, -0.43, 0, 0.8, -0.1);
    post(k, 0.3, 0.52);
    k.fxOn(cap, 'spark', 5, { c: [0xffd24a, 0xffffff] });
    k.fxOn(cap, 'glint', 2, { c: 0xffd24a });
    k.b(GLOW(0xffd24a, 1.2), 0.004, 0.3, 0.004, -0.34, 0.5, -0.44).rotation.z = 0.3;
  },
  PACKAGE: (k) => {
    // A mould press that closes black epoxy round the chip, a laser that marks it, the jigsaw piece of its icon.
    const press = k.col(TOOL, -0.15, 0.82, 0.1);
    const plat = k.g(0, -0.2, 0, k.c(MET(STEEL), 0.04, 0.2, 0, 0.06, 0), k.b(DARK, 0.3, 0.06, 0.26, 0, -0.07, 0));
    press.add(plat);
    k.strike(plat, 0.28);
    k.fx('steam', 5, -0.15, 0.3, 0, { work: true });
    const las = k.g(0.3, 0.82, -0.3, k.b(DARK, 0.1, 0.1, 0.1, 0, 0, 0), k.beam(0xff2a2a, 0.5, 0, -0.3, 0.1, 'y', 0.005));
    las.rotation.x = 0.4;
    k.swing(las, 'z', 0.12, 6);
    post(k, 0.3, 0.8);
    k.fx('smoke', 1.2, 0.3, 0.3, 0);
    const piece = k.g(-0.4, 0.7, -0.44, k.b(0x5a3fbf, 0.14, 0.14, 0.03, 0, 0, 0), k.s(0x5a3fbf, 0.035, 0.085, 0, 0), k.s(0x5a3fbf, 0.035, 0, 0.085, 0));
    k.swing(piece, 'z', 0.3, 0.7);
    post(k, -0.4, 0.62);
    for (let i = 0; i < 4; i++) k.b(BLACK, 0.06, 0.02, 0.06, 0.1 + i * 0.08, 0.02, 0.4);
  },
  FT: (k) => {
    // A test handler: a turret that takes each chip hot, then cold, then says yes (the tick of its icon).
    const turret = k.g(0, 0.72, 0, k.c(TOOL, 0.2, 0.04, 0, 0, 0));
    for (let i = 0; i < 6; i++) turret.add(k.b(BLACK, 0.05, 0.03, 0.05, Math.cos((i / 6) * TAU) * 0.15, -0.035, Math.sin((i / 6) * TAU) * 0.15));
    k.on((t) => (turret.rotation.y = Math.floor(t * 2) * (TAU / 6)));
    k.lamp(0xff5a1f, 0.04, -0.2, 0.6, 0, 1);
    k.lamp(0x7ad6ff, 0.04, 0.2, 0.6, 0, 1, Math.PI);
    k.fx('fire', 2, -0.2, 0.6, 0);
    k.fx('snow', 2, 0.2, 0.6, 0);
    const tick = k.g(0.34, 0.56, -0.44);
    const s1 = k.b(GLOW(0x3fd06a, 1.4), 0.04, 0.1, 0.03, -0.05, -0.02, 0);
    s1.rotation.z = 0.8;
    const s2 = k.b(GLOW(0x3fd06a, 1.4), 0.04, 0.2, 0.03, 0.04, 0.03, 0);
    s2.rotation.z = -0.6;
    tick.add(s1, s2);
    k.on((_, w) => tick.scale.setScalar(0.9 + 0.6 * w));
    post(k, 0.34, 0.46);
  },
  FABCLEAN: (k) => {
    // An air shower: a bunny-suited figure in a booth, jets of clean air from every side, a ceiling of filters.
    for (const px of [-0.26, 0.26]) k.b(GLASS(0x9fe3ff, 0.3), 0.02, 0.9 - k.F, 0.3, px, (0.9 + k.F) / 2, -0.4);
    k.b(TOOL, 0.56, 0.06, 0.34, 0, 0.92, -0.4);
    k.fan(0x9fd6ff, 0.12, 0, 0.97, -0.4, 'y', 9);
    const suit = k.g(0, k.F, -0.42, k.c(WHITE, 0.07, 0.34, 0, 0.3, 0), k.s(WHITE, 0.075, 0, 0.55, 0), k.b(0x7ad6ff, 0.09, 0.035, 0.02, 0, 0.56, 0.065), k.c(WHITE, 0.03, 0.2, -0.04, 0.11, 0), k.c(WHITE, 0.03, 0.2, 0.04, 0.11, 0));
    k.swing(suit, 'y', 0.6, 0.4);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) k.fx('mist', 2, sx * 0.24, k.F + 0.25 + i * 0.2, -0.4, { c: 0xd8f6ff, d: [-sx, 0, 0] });
    k.fx('snow', 4, 0, 0.85, -0.4, { c: 0xd8f6ff });
    k.lamp(GREEN, 0.03, 0.22, 0.98, -0.25, 0.7);
  },
};

void ORANGE;
