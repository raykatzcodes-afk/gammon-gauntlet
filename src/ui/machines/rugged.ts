// The rugged case, mechatronics, sealing and the environmental lab. One machine for each station; case machining,
// the gasket dispenser, the gantry line and the magnet press have a machine for each Mk.

import { BLACK, BLUE, BRASS, CYAN, DARK, GLASS, GLOW, GREEN, IRON, lit, MET, ORANGE, PINK, PURPLE, RED, STEEL, TAU, WHITE, YEL, type Build, type Kit } from './rig.ts';

const ALU = 0xb9c2cc;
const post = (k: Kit, x: number, h: number) => k.b(IRON, 0.03, h, 0.03, x, h / 2, -0.46);
/** A small aluminium case on the bench. */
const caseBox = (k: Kit, x: number, y: number, z: number) => [k.b(MET(0x5a626c), 0.2, 0.1, 0.14, x, y, z), k.b(BLACK, 0.205, 0.01, 0.145, x, y, z)];

export const RUGGED: Record<string, Build> = {
  // ---- rugged case ----
  MACH: (k, x) => {
    // The factory of its icon: a saw-tooth roof and a chimney at the back of every Mk.
    for (let i = 0; i < 3; i++) k.b(0x6a737d, 0.12, 0.1, 0.1, 0.24 + i * 0.1, 0.05 + i * 0.0, -0.44).rotation.z = 0.3;
    k.c(0x8a4a3a, 0.035, 0.4, 0.44, 0.2, -0.46);
    k.fx('smoke', 1, 0.44, 0.42, -0.46);
    const chips = { c: [ALU, 0xffffff] as const };
    if (x.mk === 1) {
      // 3-axis machining centre: a column, a spindle, a vice, coolant.
      const col = k.col(0xd9dee2, -0.1, 0.9, 0.14);
      const sp = k.g(0, -0.14, 0, k.b(BLUE, 0.14, 0.24, 0.14, 0, 0, 0), k.c(MET(STEEL), 0.03, 0.2, 0, -0.2, 0));
      col.add(sp);
      k.spin(sp.children[1], 'y', 40);
      k.on((t, w) => {
        col.position.x = -0.1 + Math.sin(t * 1.6) * 0.2;
        sp.position.y = -0.14 - 0.1 * w - 0.03 * Math.sin(t * 5);
      });
      k.fxOn(sp, 'mist', 6, { c: 0xbff3ff });
      k.fxOn(sp, 'chip', 6, chips);
    } else if (x.mk === 2) {
      // 5-axis machining centre: a trunnion table that rocks the case under the spindle.
      const col = k.col(0xd9dee2, 0, 0.92, 0.14);
      const sp = k.g(0, -0.14, 0, k.b(ORANGE, 0.14, 0.24, 0.14, 0, 0, 0), k.c(MET(STEEL), 0.03, 0.22, 0, -0.2, 0));
      col.add(sp);
      k.spin(sp.children[1], 'y', 50);
      const trun = k.g(0, 0.2, 0.36, k.c(MET(STEEL), 0.1, 0.04, 0, 0, 0, 'z'), ...caseBox(k, 0, 0.04, -0.08));
      k.on((t) => {
        trun.rotation.z = Math.sin(t * 1.3) * 0.5;
        sp.position.y = -0.14 - 0.04 * Math.sin(t * 4);
      });
      k.fxOn(sp, 'mist', 8, { c: 0xbff3ff });
      k.fxOn(sp, 'chip', 8, chips);
      k.b(GLASS(0x9fd6ff, 0.16), 1, 0.5, 0.01, 0, 0.3, 0.49);
    } else {
      // Pallet-pool cell: a carousel of pallets feeds the machine by itself, all night.
      const pool = k.g(-0.24, 0.06, -0.36, k.c(DARK, 0.2, 0.05, 0, 0, 0));
      for (let i = 0; i < 6; i++) pool.add(k.b(i % 2 ? MET(ALU) : MET(0x5a626c), 0.09, 0.07, 0.07, Math.cos((i / 6) * TAU) * 0.14, 0.06, Math.sin((i / 6) * TAU) * 0.14));
      k.on((t) => (pool.rotation.y = Math.floor(t * 0.8) * (TAU / 6) + Math.min(1, ((t * 0.8) % 1) * 2.5) * (TAU / 6)));
      const col = k.col(0xd9dee2, 0.16, 0.92, 0.14);
      const sp = k.g(0, -0.14, 0, k.b(CYAN, 0.14, 0.24, 0.14, 0, 0, 0), k.c(MET(STEEL), 0.03, 0.22, 0, -0.2, 0));
      col.add(sp);
      k.spin(sp.children[1], 'y', 60);
      k.on((t) => (sp.position.y = -0.14 - 0.06 * Math.abs(Math.sin(t * 3))));
      k.fxOn(sp, 'mist', 8, { c: 0xbff3ff });
      k.fxOn(sp, 'chip', 8, chips);
      k.lamp(GREEN, 0.035, -0.24, 0.3, -0.36, 0.5);
      k.sign('🌙', 0.16, -0.24, 0.5, -0.36);
    }
  },
  DEBURR: (k) => {
    // A robot with a spinning brush that goes round every edge; a head with two eyes (its icon) on the arm's base.
    const A = k.arm(ORANGE, -0.2, 0, -0.42, 0.42, 0.38);
    const brush = k.g(0, 0.1, 0, k.c(0xc9a36a, 0.06, 0.05, 0, 0, 0));
    for (let i = 0; i < 10; i++) brush.add(k.b(BRASS, 0.008, 0.05, 0.008, Math.cos((i / 10) * TAU) * 0.06, 0.03, Math.sin((i / 10) * TAU) * 0.06));
    A.tip.add(brush);
    k.spin(brush, 'y', 30);
    k.reach(A, 1, 0.8, 0.22);
    k.fxOn(A.tip, 'spark', 5, { c: [ALU, 0xffe27a] });
    const head = k.g(0.3, 0.5, -0.43, k.b(0xbfc8d0, 0.16, 0.13, 0.08, 0, 0, 0), k.lamp(CYAN, 0.02, -0.04, 0.015, 0.045, 0.5), k.lamp(CYAN, 0.02, 0.04, 0.015, 0.045, 0.5));
    k.swing(head, 'y', 0.5, 0.4);
    post(k, 0.3, 0.44);
  },
  ANOD: (k) => {
    // An anodising line: acid, dye and seal baths, a hoist that dips a rack of cases in each, fizzing.
    [0x9fe3ff, 0x2a2f3a, 0xb8ffd9].forEach((c, i) => {
      k.b(0x39424c, 0.28, 0.18, 0.16, -0.3 + i * 0.3, 0.09, -0.41);
      k.b(GLASS(c, 0.65), 0.24, 0.02, 0.12, -0.3 + i * 0.3, 0.18, -0.41);
      k.fx('bubble', 3, -0.3 + i * 0.3, 0.18, -0.41, { c: i === 1 ? 0x6a737d : c });
    });
    k.b(YEL, 0.94, 0.05, 0.05, 0, 0.95, -0.41);
    for (const px of [-0.46, 0.46]) k.b(YEL, 0.04, 0.95, 0.04, px, 0.475, -0.46);
    const rack = k.g(0, 0.9, -0.41, k.b(DARK, 0.1, 0.06, 0.08, 0, 0, 0), k.b(MET(STEEL), 0.008, 0.5, 0.008, 0, -0.25, 0), k.b(MET(0x5a626c), 0.16, 0.12, 0.03, 0, -0.5, 0));
    k.on((t) => {
      const f = (t * 0.25) % 3;
      rack.position.x = -0.3 + Math.floor(f) * 0.3 + Math.max(0, (f % 1) - 0.8) * 1.5;
      (rack.children[1] as { scale: { y: number } }).scale.y = 0.3 + 0.25 * Math.sin((f % 1) * Math.PI);
      rack.children[2].position.y = -0.3 - 0.25 * Math.sin(Math.min(1, (f % 1) / 0.8) * Math.PI);
      rack.children[1].position.y = rack.children[2].position.y / 2;
    });
    k.fx('zap', 2, -0.3, 0.2, -0.41, { c: 0x9fe3ff });
    k.fx('steam', 1.2, 0.3, 0.2, -0.41);
  },
  SALT: (k) => {
    // A fog chamber on the lintel: white fog rolling behind glass, a salt shaker shaking over it.
    k.b(GLASS(0xd8f6ff, 0.3), 0.6, 0.34, 0.5, 0, 0.68, 0);
    for (let i = 0; i < 3; i++) k.b(MET(0x5a626c), 0.1, 0.14, 0.01, -0.18 + i * 0.18, 0.64, 0).rotation.x = 0.3;
    k.fx('steam', 7, 0, 0.56, 0, { c: [0xffffff, 0xe8f6ff], d: [0.3, 0.2, 0] });
    const shaker = k.g(0.2, 1.12, 0, k.c(WHITE, 0.05, 0.14, 0, 0, 0), k.s(MET(STEEL), 0.05, 0, 0.07, 0, 0.6));
    shaker.rotation.z = 2.6;
    k.bob(shaker, 'y', 0.03, 3.5);
    k.fxOn(shaker, 'snow', 5);
    k.gauge(0.33, 0.44, -0.43, 0.3, 0.06, BLUE);
    post(k, 0.33, 0.38);
  },
  PLASMA: (k) => {
    // A plasma jet: a nozzle with a purple flame, lightning round it (the bolt of its icon).
    k.b(0x5a3fbf, 0.3, 0.3, 0.14, 0, k.F + 0.45, -0.42);
    k.b(IRON, 0.03, 0.3, 0.03, 0, k.F + 0.15, -0.42);
    k.pipe(DARK, 0.02, 0, 0.5, -0.42, 0, 0.8, -0.1);
    const noz = k.g(0, 0.8, -0.1, k.c(MET(STEEL), 0.03, 0.16, 0, -0.06, 0), k.k(GLOW(0xb04cff, 2.5), 0.03, 0.2, 0, -0.24, 0, '-y'));
    k.throb(noz.children[1], 0.2, 5);
    k.swing(noz, 'z', 0.3, 0.6);
    k.fx('zap', 8, 0, 0.5, -0.1, { c: [0xd98cff, 0xffffff, 0x8f6cff] });
    const bolt = k.g(0.1, k.F + 0.48, -0.34, k.b(GLOW(YEL, 1.6), 0.04, 0.12, 0.02, 0.015, 0.045, 0), k.b(GLOW(YEL, 1.6), 0.04, 0.12, 0.02, -0.015, -0.045, 0));
    bolt.rotation.z = 0.3;
    k.throb(bolt, 0.15, 2.5);
  },
  CONF: (k) => {
    // A coating cell: a brush (its icon) and a spray valve on one head, a UV lamp that makes the coat glow blue.
    const br = k.portal(0xd9dee2, 0, 0.82, 0.06);
    const head = k.g(0, -0.1, 0, k.c(MET(STEEL), 0.03, 0.16, 0, 0, 0), k.b(0xc9a36a, 0.03, 0.16, 0.03, 0.08, 0, 0), k.b(BLACK, 0.05, 0.06, 0.03, 0.08, -0.1, 0));
    br.add(head);
    k.on((t) => {
      br.position.x = Math.sin(t * 1.3) * 0.26;
      head.position.z = Math.sin(t * 3.4) * 0.2;
    });
    k.fxOn(head, 'mist', 8, { c: [0x9b8cff, 0xbfe9ff] });
    for (const px of [-0.3, 0.3]) k.b(GLOW(0x6a4cff, 1.8), 0.2, 0.03, 0.05, px, 0.44, -0.44);
    k.fx('glint', 3, 0, 0.3, 0, { c: 0x9b8cff });
  },
  DRYN2: (k) => {
    // A nitrogen purge wand over the open case: a manifold, dry gas hissing down, a dew-point gauge.
    k.tank(MET(0xd9dee2), 0.1, 0.6, -0.14, -0.44, k.F);
    k.tank(MET(0xd9dee2), 0.1, 0.6, 0.14, -0.44, k.F);
    k.b(IRON, 0.36, 0.03, 0.03, 0, k.F + 0.5, -0.36);
    k.pipe(BLUE, 0.015, 0, k.F + 0.7, -0.44, 0, 0.8, -0.05);
    k.c(MET(STEEL), 0.02, 0.12, 0, 0.74, -0.05);
    k.fx('steam', 5, 0, 0.66, -0.05, { c: 0xd8f6ff, d: [0, -1, 0] });
    k.fx('bubble', 2, 0, 0.5, -0.05, { c: 0xffffff });
    k.gauge(0, k.F + 0.86, -0.4, 0.3, 0.05, BLUE);
  },
  POT: (k) => {
    // A two-part meter-mix: two jars feed a spiral mixer that pours a slow rope of epoxy over the electronics.
    [0xf2c94c, 0x7a5a3a].forEach((c, i) => {
      k.c(GLASS(0xffffff, 0.35), 0.08, 0.26, -0.36 + i * 0.2, 0.5, -0.43);
      k.c(c, 0.07, 0.16, -0.36 + i * 0.2, 0.45, -0.43);
      k.c(MET(STEEL), 0.085, 0.03, -0.36 + i * 0.2, 0.645, -0.43);
      post(k, -0.36 + i * 0.2, 0.36);
      k.pipe(c, 0.012, -0.36 + i * 0.2, 0.37, -0.43, 0, 0.8, 0);
    });
    const mixer = k.g(0, 0.7, 0, k.c(WHITE, 0.025, 0.24, 0, 0, 0));
    for (let i = 0; i < 5; i++) mixer.add(k.b(0xf2a04c, 0.06, 0.012, 0.012, 0, -0.1 + i * 0.045, 0)).rotation.y = i * 0.8;
    k.spin(mixer, 'y', 6);
    const rope = k.c(GLOW(0xd98a2a, 0.4), 0.012, 0.3, 0, 0.44, 0);
    k.on((t) => (rope.position.x = Math.sin(t * 9) * 0.01));
    k.fx('drop', 5, 0, 0.56, 0, { c: 0xd98a2a });
    k.fx('bubble', 1.5, 0, 0.3, 0, { c: 0xf2c94c });
  },
  SECURE: (k) => {
    // A vault: a round door with a wheel that turns, a padlock that snaps shut on every key (its icon).
    k.b(0x39424c, 0.5, 0.56, 0.12, -0.18, 0.28, -0.43);
    const door = k.g(-0.18, 0.3, -0.36, k.c(MET(0x8d96a0), 0.2, 0.04, 0, 0, 0, 'z'));
    const wheel = k.g(0, 0, 0.03, k.t0(MET(BRASS), 0.1, 0.012, 0, 0, 0, 'z'));
    for (let i = 0; i < 3; i++) wheel.add(k.b(MET(BRASS), 0.2, 0.014, 0.014, 0, 0, 0)).rotation.z = (i / 3) * Math.PI;
    door.add(wheel);
    k.on((t, w) => (wheel.rotation.z = t * 0.6 + w * 4));
    const lock = k.g(0.3, 0.6, -0.43, k.b(YEL, 0.16, 0.13, 0.05, 0, 0, 0), k.c(BLACK, 0.018, 0.06, 0, 0, 0.01, 'z'));
    const shackle = k.t0(MET(STEEL), 0.05, 0.014, 0, 0.09, 0, 'z', Math.PI);
    lock.add(shackle);
    k.on((_, w) => (shackle.position.y = 0.065 + 0.05 * (1 - Math.min(1, w * 2))));
    post(k, 0.3, 0.54);
    k.fx('bit', 5, 0.3, 0.9, -0.3, { c: [0xffe27a, 0x4aff8a], d: [-0.3, -1, 0.3] });
    k.leds(4, GREEN, -0.3, 0.6, -0.36, 0.08, 1.4, 0.014);
  },
  CRYPTEST: (k) => {
    // The key of its icon turns in a lock on the lintel; a challenge goes down as bits, an answer comes back.
    const key = k.g(0, 0.76, 0.08, k.t0(MET(BRASS), 0.07, 0.02, 0, 0.14, 0, 'z'), k.b(MET(BRASS), 0.03, 0.26, 0.02, 0, -0.03, 0), k.b(MET(BRASS), 0.07, 0.03, 0.02, 0.04, -0.12, 0), k.b(MET(BRASS), 0.05, 0.03, 0.02, 0.03, -0.06, 0));
    k.on((t, w) => (key.rotation.y = Math.sin(t * 1.2) * 0.5 + w * 3));
    k.fx('bit', 5, -0.2, 0.86, 0, { c: 0x4aff8a, d: [0, -1, 0] });
    k.fx('bit', 5, 0.2, 0.34, 0, { c: 0xffe27a, d: [0, 1, 0] });
    k.panel(0x0f2a1c, 0.22, 0.12, 0.33, 0.5, -0.44);
    k.leds(5, [GREEN, GREEN, GREEN, GREEN, YEL], 0.25, 0.5, -0.425, 0.04, 3, 0.012);
    post(k, 0.33, 0.44);
  },
  TEMPEST: (k) => {
    // The detective of its icon: a hat, dark glasses, and a loop antenna that turns, listening for what leaks out.
    const loop = k.g(0, 0.72, 0, k.t0(MET(STEEL), 0.16, 0.014, 0, 0, 0, 'z'), k.b(DARK, 0.04, 0.12, 0.04, 0, -0.2, 0));
    k.spin(loop, 'y', 1.6);
    k.wave(0xb48cff, 0, 0.4, 0, 'y', 0.5, 3, 0.36);
    const spy = k.g(-0.34, 0.5, -0.43, k.s(0xe0ad82, 0.08, 0, 0, 0), k.c(0x2a2a30, 0.14, 0.015, 0, 0.06, 0), k.c(0x2a2a30, 0.08, 0.1, 0, 0.11, 0), k.b(BLACK, 0.14, 0.03, 0.02, 0, 0.01, 0.07), k.b(0x3a3a44, 0.2, 0.26, 0.1, 0, -0.2, 0));
    k.swing(spy, 'y', 0.6, 0.25);
    post(k, -0.34, 0.2);
    k.b(DARK, 0.24, 0.16, 0.05, 0.33, 0.52, -0.44);
    for (let i = 0; i < 6; i++) {
      const bar = k.b(GLOW(0xb48cff, 1.3), 0.022, 0.08, 0.01, 0.245 + i * 0.034, 0.5, -0.41);
      k.on((t) => (bar.scale.y = 0.02 + 0.1 * Math.abs(Math.sin(t * (1.5 + i * 0.6) + i))));
    }
    post(k, 0.33, 0.44);
  },

  // ---- mechatronics ----
  MAGNET: (k, x) => {
    // The horseshoe magnet of its icon over every Mk, filings jumping to it.
    const mag = k.g(0.34, 0.7, -0.43, k.t0(RED, 0.09, 0.03, 0, 0, 0, 'z', Math.PI), k.b(RED, 0.06, 0.1, 0.06, -0.09, -0.05, 0), k.b(RED, 0.06, 0.1, 0.06, 0.09, -0.05, 0), k.b(MET(0xd9dee2), 0.06, 0.05, 0.06, -0.09, -0.125, 0), k.b(MET(0xd9dee2), 0.06, 0.05, 0.06, 0.09, -0.125, 0));
    k.swing(mag, 'z', 0.2, 1.1);
    post(k, 0.34, 0.56);
    k.fx('chip', 4, 0.34, 0.3, -0.43, { c: 0x6a737d, d: [0, 1.2, 0] });
    if (x.mk === 1) {
      // Arbor press: a lever, a rack, one magnet at a time.
      const fr = k.col(0x2f6f4f, -0.1, 0.8, 0.12);
      const ram = k.c(MET(STEEL), 0.03, 0.4, 0, -0.2, 0);
      fr.add(ram);
      k.strike(ram, 0.18);
      const lever = k.g(-0.1, 0.8, 0.05, k.b(BLACK, 0.03, 0.03, 0.4, 0, 0, 0.2), k.s(RED, 0.04, 0, 0, 0.4));
      k.on((_, w) => (lever.rotation.x = -0.5 + 1 * w));
    } else if (x.mk === 2) {
      // Servo press: a ram that knows how hard it pushed, a force curve on its screen.
      const fr = k.portal(0xd9dee2, -0.1, 0.86, 0.09);
      const ram = k.g(0, -0.14, 0, k.b(BLUE, 0.14, 0.2, 0.14, 0, 0.04, 0), k.c(MET(STEEL), 0.035, 0.24, 0, -0.16, 0));
      fr.add(ram);
      k.strike(ram, 0.2);
      k.panel(0x0f2a3a, 0.2, 0.14, -0.36, 0.56, -0.44);
      for (let i = 0; i < 6; i++) k.lamp(0x4affd9, 0.012, -0.43 + i * 0.028, 0.51 + Math.sin(i * 0.5) * 0.05, -0.425, 1.5, -i * 0.7);
      post(k, -0.36, 0.48);
      k.fx('glint', 5, -0.1, 0.3, 0, { work: true });
    } else {
      // Auto magnet feeder: a vibrating bowl that walks magnets up a spiral, a camera that checks every pole.
      const bowl = k.g(-0.24, 0.2, -0.38, k.c(MET(0xa8b2bc), 0.18, 0.14, 0, 0, 0, 'y', 0.75), k.t0(MET(STEEL), 0.15, 0.01, 0, 0.05, 0, 'y'), k.t0(MET(STEEL), 0.12, 0.01, 0, 0.0, 0, 'y'));
      for (let i = 0; i < 8; i++) bowl.add(k.c(i % 2 ? RED : 0xd9dee2, 0.022, 0.015, Math.cos((i / 8) * TAU) * 0.15, 0.07, Math.sin((i / 8) * TAU) * 0.15));
      k.on((t) => {
        bowl.rotation.y = t * 1.2;
        bowl.position.y = 0.2 + Math.sin(t * 40) * 0.004;
      });
      const fr = k.portal(0xd9dee2, 0.05, 0.84, 0.07);
      const ram = k.c(MET(STEEL), 0.03, 0.3, 0, -0.2, 0);
      fr.add(ram);
      k.bob(ram, 'y', 0.1, 2.4);
      k.lamp(0xffffff, 0.03, 0.05, 0.6, 0.2, 5);
      k.leds(4, [RED, BLUE], -0.4, 0.44, -0.36, 0.06, 4, 0.014);
    }
  },
  MAGTEST: (k) => {
    // A pull gauge: a spring scale lifts a checker off a steel plate until it lets go (the safety pin of its icon).
    const scale = k.g(0, 0.82, 0, k.b(0xd9dee2, 0.1, 0.24, 0.05, 0, 0, 0), k.panel(0x35e0a0, 0.07, 0.05, 0, 0.05, 0.03, 2));
    const hook = k.g(0, -0.14, 0, k.c(MET(STEEL), 0.006, 0.2, 0, -0.1, 0), k.c(WHITE, 0.05, 0.03, 0, -0.22, 0));
    scale.add(hook);
    k.on((t) => {
      const f = (t * 0.8) % 1;
      hook.position.y = -0.14 - 0.16 * (1 - Math.min(1, f * 1.6)) + (f > 0.62 ? 0.06 * Math.sin((f - 0.62) * 30) * (1 - f) : 0);
    });
    k.b(MET(STEEL), 0.2, 0.02, 0.2, 0, 0.36, 0);
    const pin = k.g(0.34, 0.56, -0.44, k.t0(MET(BRASS), 0.035, 0.008, 0, -0.1, 0, 'z'), k.b(MET(BRASS), 0.008, 0.22, 0.008, -0.03, 0.01, 0), k.b(MET(BRASS), 0.008, 0.2, 0.008, 0.03, 0, 0), k.b(MET(BRASS), 0.06, 0.04, 0.02, 0, 0.12, 0));
    k.swing(pin, 'z', 0.3, 0.8);
    post(k, 0.34, 0.44);
  },
  TWIN: (k) => {
    // The mirror of its icon: a little gantry and, beside it, the same gantry in blue light, moving with it.
    const make = (px: number, ghost: boolean) => {
      const c = ghost ? GLASS(0x4affff, 0.5) : MET(STEEL);
      k.b(c, 0.2, 0.02, 0.02, px, k.F + 0.6, -0.4);
      const car = k.b(ghost ? GLOW(0x4affff, 1.2) : RED, 0.05, 0.05, 0.05, px, k.F + 0.6, -0.4);
      k.on((t) => (car.position.x = px + Math.sin(t * 2) * 0.08 * (ghost ? -1 : 1)));
      for (const sx of [-1, 1]) k.b(c, 0.02, 0.6, 0.02, px + sx * 0.1, k.F + 0.3, -0.4);
    };
    make(-0.14, false);
    make(0.14, true);
    k.b(MET(0xd9dee2), 0.012, 0.76, 0.14, 0, k.F + 0.4, -0.4);
    k.fx('bit', 4, 0.14, k.F + 0.7, -0.4, { c: 0x4affff });
    k.lamp(CYAN, 0.025, 0, k.F + 0.84, -0.4, 1);
  },
  GANTRY: (k, x) => {
    // The crane of its icon behind every Mk: a tower, a jib that slews, a hook going up and down.
    k.b(YEL, 0.04, 1.1, 0.04, 0.4, 0.55, -0.45);
    const jib = k.g(0.4, 1.1, -0.45, k.b(YEL, 0.56, 0.03, 0.03, -0.18, 0, 0), k.b(DARK, 0.08, 0.06, 0.06, 0.08, 0, 0));
    const hook = k.g(-0.36, 0, 0, k.b(BLACK, 0.006, 0.3, 0.006, 0, -0.15, 0), k.t0(MET(STEEL), 0.025, 0.008, 0, -0.32, 0, 'z', 4));
    jib.add(hook);
    k.swing(jib, 'y', 0.5, 0.2);
    k.on((t) => (hook.scale.y = 0.6 + 0.4 * Math.sin(t * 0.9)));
    k.lamp(RED, 0.02, 0.4, 1.14, -0.45, 1.2);
    // The gantry being built: two rails, a bridge, a carriage that runs.
    for (const z of [-0.2, 0.2]) k.b(MET(STEEL), 0.7, 0.02, 0.02, -0.08, 0.72, z);
    const bridge = k.g(-0.08, 0.72, 0, k.b(MET(0xd9dee2), 0.03, 0.03, 0.44, 0, 0, 0));
    const car = k.b(RED, 0.06, 0.06, 0.06, 0, -0.01, 0);
    bridge.add(car);
    k.on((t) => {
      bridge.position.x = -0.08 + Math.sin(t * 1.4) * 0.3;
      car.position.z = Math.sin(t * 2.6) * 0.18;
    });
    for (const [px, pz] of [[-0.44, -0.22], [0.28, -0.22], [-0.44, 0.22], [0.28, 0.22]] as const) k.b(IRON, 0.025, 0.72, 0.025, px, 0.36, pz);
    if (x.mk === 1) {
      // Bench build: a square and a mallet.
      const sq = k.g(-0.34, 0.1, -0.42, k.b(MET(STEEL), 0.02, 0.2, 0.02, 0, 0.1, 0), k.b(MET(STEEL), 0.14, 0.02, 0.02, 0.06, 0.01, 0));
      k.swing(sq, 'y', 0.3, 0.5);
    } else if (x.mk === 2) {
      // Jig-built: green laser lines along both rails.
      for (const z of [-0.2, 0.2]) k.beam(0x4aff8a, 0.72, -0.08, 0.75, z, 'x', 0.004);
      k.b(DARK, 0.06, 0.06, 0.5, -0.46, 0.75, 0);
      k.fx('glint', 3, 0.28, 0.75, 0, { c: 0x4aff8a });
    } else {
      // Robot cell: two arms that build and test it.
      const A = k.arm(0xd9dee2, -0.36, 0, -0.42, 0.36, 0.32, 0.05);
      const B = k.arm(0xd9dee2, 0.12, 0, -0.42, 0.36, 0.32, 0.05);
      k.reach(A, 1, 0.5, 0.2);
      k.reach(B, 1, 0.5, 0.2, 2);
      k.fxOn(B.tip, 'glint', 3, { c: CYAN });
    }
  },
  STEPPER: (k) => {
    // Two stepper motors with flags on their shafts, turning in steps; the two arrows of its icon going round.
    for (let i = 0; i < 2; i++) {
      const px = -0.3 + i * 0.3;
      k.b(BLACK, 0.16, 0.16, 0.14, px, 0.1, -0.42);
      k.b(MET(STEEL), 0.17, 0.02, 0.15, px, 0.1, -0.42);
      const shaft = k.g(px, 0.1, -0.33, k.c(MET(STEEL), 0.015, 0.08, 0, 0, 0.02, 'z'), k.b(i ? CYAN : ORANGE, 0.02, 0.1, 0.01, 0, 0.05, 0.05));
      k.on((t) => (shaft.rotation.z = Math.floor(t * (6 + i * 3)) * (TAU / 16) * (i ? -1 : 1)));
    }
    const arrows = k.g(0, 0.8, 0);
    for (let i = 0; i < 2; i++) {
      const arc = k.t0(GLOW(0x4a8aff, 1.3), 0.16, 0.02, 0, 0, 0, 'y', 2.4);
      arc.rotation.z = i * Math.PI;
      arrows.add(arc, k.k(GLOW(0x4a8aff, 1.3), 0.045, 0.09, Math.cos(i * Math.PI) * 0.16, 0, 0, i ? 'z' : '-z'));
    }
    k.spin(arrows, 'y', 2.5);
    k.pipe(DARK, 0.01, 0, 0.9, -0.45, 0, 0.84, 0);
    k.b(IRON, 0.03, 0.9, 0.03, 0, 0.45, -0.46);
    k.b(0x1f7a4a, 0.2, 0.14, 0.02, 0.34, 0.3, -0.44);
    k.leds(3, [GREEN, GREEN, ORANGE], 0.28, 0.33, -0.425, 0.05, 6, 0.012);
    post(k, 0.34, 0.24);
  },
  HALL: (k) => {
    // The compass of its icon, its needle swinging to a magnet that passes; a strip of sensors that light as it goes.
    const comp = k.g(0.34, 0.6, -0.43, k.c(MET(BRASS), 0.12, 0.03, 0, 0, 0, 'z'), k.c(WHITE, 0.1, 0.035, 0, 0, 0, 'z'));
    const needle = k.g(0, 0, 0.022, k.k(RED, 0.02, 0.09, 0, 0.045, 0), k.k(WHITE, 0.02, 0.09, 0, -0.045, 0, '-y'));
    comp.add(needle);
    k.on((t) => (needle.rotation.z = Math.sin(t * 1.4) * 1.2 + Math.sin(t * 9) * 0.05));
    post(k, 0.34, 0.5);
    const mag = k.b(RED, 0.08, 0.04, 0.06, 0, 0.6, 0);
    k.bob(mag, 'x', 0.3, 0.5);
    for (let i = 0; i < 8; i++) {
      const s = k.lamp(0x4aff8a, 0.018, -0.3 + i * 0.086, 0.44, 0.3);
      k.on((t) => (lit(s).emissiveIntensity = Math.max(0.1, 2 - Math.abs(Math.sin(t * 0.5 * TAU) * 0.3 - (-0.3 + i * 0.086)) * 14)));
    }
    k.b(0x1f7a4a, 0.7, 0.012, 0.04, 0, 0.43, 0.3);
    const pick = k.col(0xd9dee2, -0.3, 0.8, 0.06);
    pick.add(k.c(DARK, 0.015, 0.3, 0, -0.15, 0));
    k.strike(pick, 0.12);
  },
  HALLTEST: (k) => {
    // The map of its icon as a heat map: a grid of cells that light where the magnet is sweeping.
    k.panel(0x0f1f2a, 0.5, 0.3, 0, 0.72, 0.06);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) {
      const cell = k.lamp(0x4aff8a, 1, -0.2 + c * 0.057, 0.63 + r * 0.06, 0.075);
      cell.scale.set(0.022, 0.022, 0.006);
      const m = lit(cell);
      k.on((t) => {
        const d = Math.hypot(c - (3.5 + 3.5 * Math.sin(t * 1.2)), r - (1.5 + 1.5 * Math.cos(t * 2.1)));
        m.emissive.setHSL(Math.min(0.66, d * 0.16), 0.9, d < 4 ? 0.5 : 0.15);
      });
    }
    const mag = k.b(RED, 0.08, 0.04, 0.06, 0, 0.44, 0);
    k.on((t) => {
      mag.position.x = Math.sin(t * 1.2) * 0.26;
      mag.position.z = Math.cos(t * 2.1) * 0.16;
    });
    k.fxOn(mag, 'glint', 2, { c: 0x4aff8a });
  },
  CAM: (k) => {
    // The film camera of its icon: two reels that turn, a lens that hunts for focus, a lamp that lights the dice.
    const cam = k.g(0, 0.8, -0.1, k.b(DARK, 0.26, 0.18, 0.14, 0, 0, 0), k.c(BLACK, 0.06, 0.12, 0, 0, 0.12, 'z'));
    const lens = k.c(GLASS(0x9fd6ff, 0.6), 0.05, 0.02, 0, 0, 0.19, 'z');
    cam.add(lens);
    k.bob(lens, 'z', 0.02, 0.8);
    for (const px of [-0.08, 0.08]) {
      const reel = k.g(px, 0.15, 0, k.c(DARK, 0.08, 0.04, 0, 0, 0, 'z'), k.b(MET(STEEL), 0.14, 0.014, 0.045, 0, 0, 0), k.b(MET(STEEL), 0.014, 0.14, 0.045, 0, 0, 0));
      cam.add(reel);
      k.spin(reel, 'z', 3);
    }
    cam.rotation.x = 0.9;
    k.b(IRON, 0.04, 0.9, 0.04, 0, 0.45, -0.46);
    k.lamp(0xffffff, 0.04, 0.2, 0.7, 0, 0.5);
    for (let i = 0; i < 2; i++) {
      const d = k.b(WHITE, 0.07, 0.07, 0.07, -0.25 + i * 0.12, 0.05, 0.38);
      k.on((t) => d.rotation.set(0, Math.floor(t * 0.8 + i) * 1.57, 0));
    }
    k.lamp(RED, 0.018, 0.12, 0.92, -0.14, 1.5);
  },
  NPU: (k) => {
    // The brain of its icon: pink, pulsing, sparks running over it; under it a chip under a heat sink.
    const brain = k.g(0, 0.8, -0.1, k.s(0xff9ac4, 0.13, -0.06, 0, 0, 0.9), k.s(0xff9ac4, 0.13, 0.06, 0, 0, 0.9), k.s(0xff7ab0, 0.07, 0, -0.08, -0.05), k.c(0xff7ab0, 0.03, 0.1, 0, -0.14, -0.04));
    for (let i = 0; i < 4; i++) brain.add(k.t0(0xff7ab0, 0.07, 0.012, (i % 2 ? 1 : -1) * 0.07, 0.03, 0, 'y', 3)).rotation.z = i;
    k.throb(brain, 0.08, 1.4);
    k.fx('zap', 7, 0, 0.82, -0.1, { c: [0xffe27a, 0xffffff, 0xff9ac4] });
    k.b(IRON, 0.04, 0.6, 0.04, 0, 0.3, -0.46);
    k.b(0x1f7a4a, 0.3, 0.02, 0.14, -0.3, 0.01, -0.42);
    k.b(BLACK, 0.12, 0.03, 0.1, -0.3, 0.035, -0.42);
    for (let i = 0; i < 5; i++) k.b(MET(0xd9dee2), 0.012, 0.1, 0.1, -0.35 + i * 0.025, 0.1, -0.42);
    k.fan(DARK, 0.06, -0.3, 0.17, -0.42, 'y', 20);
    k.fx('bit', 5, -0.3, 0.2, -0.42, { c: [0xff9ac4, 0x4affd9], d: [0.6, 1, 0.5] });
    k.leds(6, [PINK, CYAN], 0.2, 0.06, -0.38, 0.045, 5, 0.014);
  },
  CALIB: (k) => {
    // The target of its icon on the wall; a laser dot that circles in on the bullseye; a crosshair over the bed.
    const tgt = k.g(-0.33, 0.6, -0.44);
    [[0.15, RED], [0.11, WHITE], [0.07, RED], [0.03, WHITE]].forEach(([r, c], i) => tgt.add(k.c(c, r, 0.012 + i * 0.004, 0, 0, 0, 'z')));
    const dot = k.lamp(0x4aff8a, 0.018, 0, 0, 0.03);
    tgt.add(dot);
    k.on((t) => {
      const f = 1 - ((t * 0.3) % 1);
      dot.position.x = Math.cos(t * 6) * 0.13 * f;
      dot.position.y = Math.sin(t * 6) * 0.13 * f;
    });
    post(k, -0.33, 0.46);
    const cross = k.g(0, 0.4, 0, k.b(GLOW(0x4aff8a, 1.5), 0.5, 0.006, 0.006, 0, 0, 0), k.b(GLOW(0x4aff8a, 1.5), 0.006, 0.006, 0.5, 0, 0, 0), k.t0(GLOW(0x4aff8a, 1.5), 0.08, 0.005, 0, 0, 0, 'y'));
    k.on((t) => {
      const f = Math.max(0, 1 - ((t * 0.3) % 1) * 1.3);
      cross.position.x = Math.sin(t * 5) * 0.15 * f;
      cross.position.z = Math.cos(t * 4) * 0.1 * f;
    });
    k.b(DARK, 0.1, 0.08, 0.1, 0.3, 0.84, -0.3);
    k.beam(0x4aff8a, 0.5, 0.3, 0.58, -0.3, 'y', 0.004);
    post(k, 0.3, 0.84);
  },
  HAPTIC: (k) => {
    // The hand of its icon, palm down, dragging a checker back and forth; a force trace that follows.
    const hand = k.g(0, 0.5, 0, k.b(0xe0ad82, 0.16, 0.04, 0.14, 0, 0, 0), k.c(WHITE, 0.03, 0.3, 0, 0.17, -0.02));
    for (let i = 0; i < 4; i++) hand.add(k.b(0xe0ad82, 0.03, 0.03, 0.09, -0.06 + i * 0.04, -0.02, 0.1));
    hand.add(k.c(0x1f1d1a, 0.05, 0.03, 0, -0.04, 0.02));
    k.bob(hand, 'x', 0.22, 0.6);
    k.panel(0x0f2a3a, 0.24, 0.14, 0.33, 0.5, -0.44);
    for (let i = 0; i < 7; i++) {
      const p = k.lamp(0xffb02e, 0.012, 0.24 + i * 0.03, 0.5, -0.425);
      k.on((t) => (p.position.y = 0.5 + Math.sin(t * 0.6 * TAU + i * 0.6) * 0.04));
    }
    post(k, 0.33, 0.42);
  },
  GANTRYT: (k) => {
    // The map pin of its icon dropping onto point after point of a grid, a thousand times.
    for (let i = 0; i < 12; i++) k.c(DARK, 0.012, 0.004, -0.24 + (i % 4) * 0.16, 0.36, -0.12 + Math.floor(i / 4) * 0.12);
    k.b(GLASS(0xffffff, 0.2), 0.7, 0.01, 0.44, 0, 0.355, 0);
    const pin = k.g(0, 0.6, 0, k.s(GLOW(0xff3a3a, 1), 0.06, 0, 0.1, 0), k.k(RED, 0.045, 0.14, 0, 0, 0, '-y'));
    k.on((t) => {
      const step = Math.floor(t * 2.5), f = (t * 2.5) % 1;
      pin.position.x = -0.24 + ((step * 5) % 4) * 0.16;
      pin.position.z = -0.12 + ((step * 2) % 3) * 0.12;
      pin.position.y = 0.44 + 0.2 * Math.abs(Math.cos(f * Math.PI));
    });
    k.fxOn(pin, 'glint', 2, { c: 0xff6a6a });
    k.panel(0x35e0a0, 0.18, 0.08, 0.33, 0.5, -0.44, 5);
    post(k, 0.33, 0.44);
  },
  ACOUST: (k) => {
    // The loudspeaker of its icon: a cone that pumps, rings of sound, foam wedges, a microphone listening.
    const cone = k.g(-0.3, 0.6, -0.42, k.b(DARK, 0.1, 0.12, 0.08, -0.04, 0, 0), k.k(0x3a3a44, 0.12, 0.14, 0.06, 0, 0, '-x'));
    k.throb(cone, 0.08, 6);
    k.wave(0x7ad6ff, -0.2, 0.6, -0.42, 'x', 1.4, 3, 0.26);
    post(k, -0.3, 0.52);
    for (let i = 0; i < 6; i++) k.k(0x4a4f6a, 0.06, 0.12, -0.3 + i * 0.12, 0.84, -0.3, '-y');
    k.b(0x39424c, 0.76, 0.03, 0.3, 0, 0.92, -0.3);
    const mic = k.g(0.3, 0.6, -0.42, k.s(MET(STEEL), 0.04, 0, 0, 0), k.c(DARK, 0.015, 0.14, 0, -0.08, 0));
    k.bob(mic, 'y', 0.01, 6);
    post(k, 0.3, 0.5);
    k.sign('🤫', 0.16, 0.3, 0.84, 0.1);
  },
  DICEVIS: (k) => {
    // A dice tower: two dice tumble down it again and again under a camera that reads every roll.
    k.b(GLASS(0xffffff, 0.25), 0.24, 0.5, 0.2, 0, 0.66, 0);
    for (let i = 0; i < 3; i++) k.b(MET(STEEL), 0.2, 0.012, 0.18, i % 2 ? 0.02 : -0.02, 0.5 + i * 0.13, 0).rotation.z = i % 2 ? 0.5 : -0.5;
    for (let i = 0; i < 2; i++) {
      const d = k.b(i ? 0xd22a3a : WHITE, 0.06, 0.06, 0.06, 0, 0.8, 0);
      k.on((t) => {
        const f = (t * 0.9 + i * 0.5) % 1;
        d.position.set(Math.sin(f * 9.4) * 0.07, 0.88 - f * 0.46, (i - 0.5) * 0.08);
        d.rotation.set(f * 14, f * 9, i);
      });
    }
    const flash = k.lamp(0xffffff, 0.035, 0.2, 0.9, 0.1);
    k.on((t) => (lit(flash).emissiveIntensity = (t * 0.9) % 1 > 0.9 ? 5 : 0.2));
    k.panel(0x35e0a0, 0.16, 0.1, 0.33, 0.5, -0.44, 4);
    post(k, 0.33, 0.44);
  },
  AITRAIN: (k) => {
    // A training rig: a rack of GPUs with fans screaming, a loss curve that falls, a small brain getting brighter.
    k.b(0x23262b, 0.5, 0.6, 0.14, -0.2, 0.3, -0.42);
    for (let i = 0; i < 4; i++) {
      k.b(0x1f7a4a, 0.44, 0.02, 0.1, -0.2, 0.1 + i * 0.14, -0.38);
      k.fan(STEEL, 0.045, -0.34, 0.16 + i * 0.14, -0.34, 'z', 25 + i * 3);
      k.fan(STEEL, 0.045, -0.2, 0.16 + i * 0.14, -0.34, 'z', 28 + i * 3);
      k.lamp(0x7dff6a, 0.012, -0.04, 0.16 + i * 0.14, -0.34, 4 + i, i);
    }
    k.fx('steam', 2, -0.2, 0.62, -0.42, { c: 0xffd9c0 });
    const brain = k.g(0.34, 0.74, -0.42, k.s(GLOW(0xff9ac4, 0.8), 0.08, -0.035, 0, 0, 0.9), k.s(GLOW(0xff9ac4, 0.8), 0.08, 0.035, 0, 0, 0.9));
    k.throb(brain, 0.12, 0.8);
    post(k, 0.34, 0.66);
    k.panel(0x0f1f2a, 0.2, 0.14, 0.34, 0.4, -0.44);
    for (let i = 0; i < 7; i++) {
      const p = k.lamp(0xff9ac4, 0.012, 0.26 + i * 0.027, 0.4, -0.425);
      k.on((t) => (p.position.y = 0.36 + 0.08 * Math.exp(-i * 0.5) + 0.006 * Math.sin(t * 5 + i)));
    }
    k.fx('bit', 6, -0.2, 0.6, -0.36, { c: [0xff9ac4, 0x4affd9], d: [0.9, 0.3, 0] });
  },
  AITEST: (k) => {
    // The pawn of its icon and a little board: pieces that move by themselves in a hologram of blue.
    k.b(GLASS(0x4a8aff, 0.35), 0.44, 0.01, 0.32, 0, 0.6, 0);
    for (let i = 0; i < 6; i++) k.b(GLOW(i % 2 ? 0x4a8aff : 0x9fd6ff, 0.8), 0.06, 0.004, 0.14, -0.175 + i * 0.07, 0.608, i % 2 ? 0.08 : -0.08);
    for (let i = 0; i < 4; i++) {
      const ch = k.c(GLOW(i % 2 ? 0xffffff : 0xffb02e, 1), 0.025, 0.02, 0, 0.625, 0);
      k.on((t) => {
        const s = Math.floor(t * 1.2 + i * 0.7);
        ch.position.x = -0.175 + ((s * (i + 2)) % 6) * 0.07;
        ch.position.z = (i % 2 ? 0.1 : -0.1) + 0.02 * Math.sin(t * 6);
        ch.position.y = 0.625 + 0.05 * Math.abs(Math.sin((t * 1.2 + i * 0.7) * Math.PI));
      });
    }
    const pawn = k.g(-0.34, 0.44, -0.43, k.c(BLACK, 0.07, 0.03, 0, 0, 0), k.c(BLACK, 0.03, 0.14, 0, 0.08, 0, 'y', 0.6), k.s(BLACK, 0.045, 0, 0.19, 0));
    k.bob(pawn, 'y', 0.03, 0.7);
    post(k, -0.34, 0.42);
    k.fx('bit', 4, 0, 0.9, 0, { c: 0x9fd6ff, d: [0, -1, 0] });
  },
  ENDURE: (k) => {
    // A rack of sets playing each other: rows of little boards with lights that move, a counter that climbs.
    for (let r = 0; r < 3; r++) {
      k.b(IRON, 0.8, 0.02, 0.14, 0, 0.44 + r * 0.17, -0.3);
      for (let c = 0; c < 4; c++) {
        k.b(0x8a5a2b, 0.16, 0.03, 0.1, -0.3 + c * 0.2, 0.47 + r * 0.17, -0.3);
        k.lamp((r + c) % 2 ? 0xffffff : 0xffb02e, 0.012, -0.34 + c * 0.2, 0.5 + r * 0.17, -0.27, 1 + ((r * 3 + c) % 5) * 0.4, r + c);
        k.lamp(0x4aff8a, 0.01, -0.26 + c * 0.2, 0.5 + r * 0.17, -0.3, 2, c - r);
      }
    }
    for (const px of [-0.42, 0.42]) k.b(IRON, 0.03, 0.94, 0.03, px, 0.47, -0.36);
    k.panel(0x35e0a0, 0.3, 0.08, 0, 0.98, -0.3, 6);
    k.sign('♾️', 0.2, 0, 1.16, -0.3);
  },
  SELFPLAY: (k) => {
    // The infinity of its icon as a track: a light that runs round the figure of eight for ever.
    const loop = k.g(0, 0.76, 0.06);
    for (const sx of [-1, 1]) loop.add(k.t0(MET(STEEL), 0.13, 0.012, sx * 0.13, 0, 0, 'z'));
    for (let i = 0; i < 3; i++) {
      const dot = k.lamp([0x4affff, 0xffb02e, 0xff6fb1][i], 0.03, 0, 0, 0);
      loop.add(dot);
      k.on((t) => {
        const a = t * 2.2 + (i / 3) * TAU;
        dot.position.set(Math.sin(a) * 0.26 / (1 + Math.cos(a) ** 2) * 1.4, Math.sin(a) * Math.cos(a) * 0.26 / (1 + Math.cos(a) ** 2) * 1.4, 0.02);
      });
      k.fxOn(dot, 'glint', 1.5, { c: [0x4affff, 0xffb02e, 0xff6fb1][i] });
    }
    k.sign('🌙', 0.16, 0.36, 0.98, -0.3);
    k.panel(0x35e0a0, 0.18, 0.08, -0.33, 0.5, -0.44, 2);
    post(k, -0.33, 0.44);
  },

  // ---- sealing ----
  ROBOGLUE: (k) => {
    // A six-axis arm tracing the gasket's loop in the air, a bead following its nozzle.
    const A = k.arm(0xe8742c, 0, k.F, -0.42, 0.5, 0.44, 0.06);
    A.tip.add(k.c(WHITE, 0.025, 0.14, 0, 0.09, 0), k.k(MET(STEEL), 0.012, 0.05, 0, 0.18, 0));
    k.on((t) => {
      A.root.rotation.y = Math.cos(t * 1.6) * 0.5;
      A.a.rotation.x = 0.5 + Math.sin(t * 1.6) * 0.2;
      A.b.rotation.x = 1.4 + Math.sin(t * 3.2) * 0.15;
    });
    k.fxOn(A.tip, 'drop', 5, { c: 0xe8e8e8 });
    k.lamp(ORANGE, 0.03, 0.2, k.F + 0.06, -0.42, 1.5);
  },
  GASKET: (k, x) => {
    // The loop of its icon: a white bead on the sealing face, drawn again and again.
    const bead = k.t0(0xf0f0f0, 0.2, 0.012, 0, 0.3, 0, 'y');
    bead.scale.set(0.26, 0.2, 0.18);
    const trace = (o: { position: { x: number; z: number } }, t: number, sp: number) => {
      o.position.x = Math.cos(t * sp) * 0.26;
      o.position.z = Math.sin(t * sp) * 0.18;
    };
    if (x.mk === 1) {
      // Hand dispensing gun: a cartridge, a trigger, a wobble.
      const gun = k.g(0, 0.5, 0, k.c(WHITE, 0.035, 0.26, 0, 0.1, 0), k.k(0xd9dee2, 0.02, 0.1, 0, -0.08, 0, '-y'), k.b(RED, 0.04, 0.1, 0.03, 0.05, 0.14, 0));
      gun.rotation.z = 0.25;
      k.on((t) => {
        trace(gun, t, 0.9);
        gun.position.y = 0.5 + Math.sin(t * 7) * 0.012;
      });
      k.fxOn(gun, 'drop', 3, { c: 0xf0f0f0 });
    } else {
      // XYZ dispenser: a bridge that follows the programmed path (with a camera ring that checks it at Mk III).
      const br = k.portal(x.mk === 3 ? 0xe8742c : 0xd9dee2, 0, 0.84, 0.06);
      const valve = k.g(0, -0.14, 0, k.c(WHITE, 0.03, 0.24, 0, 0, 0), k.k(MET(STEEL), 0.014, 0.08, 0, -0.16, 0, '-y'));
      br.add(valve);
      k.on((t) => {
        br.position.x = Math.cos(t * (x.mk === 3 ? 2.4 : 1.5)) * 0.26;
        valve.position.z = Math.sin(t * (x.mk === 3 ? 2.4 : 1.5)) * 0.18;
      });
      k.fxOn(valve, 'drop', 4, { c: 0xf0f0f0 });
      if (x.mk === 3) {
        valve.add(k.t0(GLOW(0x4affff, 1.6), 0.05, 0.008, 0, -0.14, 0, 'y'));
        k.fxOn(valve, 'glint', 3, { c: 0x4affff });
        k.panel(0x35e0a0, 0.14, 0.09, 0.36, 0.5, -0.44, 3);
        post(k, 0.36, 0.44);
      }
    }
    k.c(WHITE, 0.05, 0.2, -0.38, 0.1, -0.43);
    k.c(RED, 0.052, 0.04, -0.38, 0.2, -0.43);
  },
  GASKTEST: (k) => {
    // The clamp of its icon: a vice that squeezes a length of bead and reads how far it gives.
    k.b(0x2f6f9f, 0.3, 0.06, 0.2, 0, 0.42, 0);
    const jaw = k.g(0, 0.7, 0, k.b(0x2f6f9f, 0.3, 0.06, 0.2, 0, 0, 0), k.c(MET(STEEL), 0.02, 0.3, 0, 0.15, 0), k.b(MET(STEEL), 0.2, 0.02, 0.02, 0, 0.3, 0));
    k.on((t, w) => {
      jaw.position.y = 0.6 - 0.1 * Math.max(w, 0.5 + 0.5 * Math.sin(t * 1.5));
      jaw.children[2].rotation.y = t * 3;
    });
    const bead = k.c(0xf0f0f0, 0.03, 0.24, 0, 0.47, 0, 'x');
    k.on((t, w) => (bead.scale.x = 0.03 * (1 - 0.4 * Math.max(w, 0.5 + 0.5 * Math.sin(t * 1.5)))));
    k.gauge(0.33, 0.5, -0.43, 0.75, 0.07, BLUE);
    post(k, 0.33, 0.44);
  },
  VENT: (k) => {
    // The lungs of its icon: two bellows breathing in turn, and the little membrane they prove.
    for (const sx of [-1, 1]) {
      const lung = k.s(0xff9ab0, 0.12, sx * 0.12, 0.74, -0.2, 1.3);
      k.on((t) => {
        const f = 1 + 0.18 * Math.sin(t * 1.6 + (sx > 0 ? 0.5 : 0));
        lung.scale.set(0.12 * f, 0.156 * f, 0.1 * f);
      });
    }
    k.c(0xffc0cc, 0.025, 0.16, 0, 0.92, -0.2);
    k.b(IRON, 0.04, 1, 0.04, 0, 0.5, -0.46);
    k.b(IRON, 0.03, 0.03, 0.26, 0, 1, -0.33);
    const pick = k.col(0xd9dee2, 0.3, 0.74, 0.06);
    const mem = k.g(0, -0.2, 0, k.c(DARK, 0.012, 0.2, 0, 0.1, 0), k.c(WHITE, 0.05, 0.01, 0, 0, 0));
    pick.add(mem);
    k.strike(mem, 0.18);
    k.fx('steam', 2, 0, 0.6, -0.2, { c: 0xffe9ee });
  },
  SMARTDRV: (k) => {
    // Smart drivers on a rail: each spins down its screw and lights green; a bad one flashes red and is refused.
    k.b(0x2f6f9f, 0.56, 0.05, 0.05, 0, 0.92, 0);
    for (const px of [-0.27, 0.27]) k.b(IRON, 0.02, 0.92 - k.F, 0.02, px, (0.92 + k.F) / 2, -0.3);
    k.b(IRON, 0.02, 0.02, 0.3, -0.27, 0.92, -0.15);
    k.b(IRON, 0.02, 0.02, 0.3, 0.27, 0.92, -0.15);
    for (let i = 0; i < 3; i++) {
      const d = k.g(-0.16 + i * 0.16, 0.78, 0, k.c(YEL, 0.03, 0.14, 0, 0, 0), k.c(MET(STEEL), 0.007, 0.16, 0, -0.14, 0));
      k.on((t) => {
        d.position.y = 0.78 - 0.1 * Math.max(0, Math.sin(t * 2.2 + i * 2.1));
        d.rotation.y = t * 18;
      });
      k.lamp(i === 2 ? RED : GREEN, 0.02, -0.16 + i * 0.16, 0.97, 0.03, i === 2 ? 3 : 1.1, i * 2.1);
    }
  },
  TORQUE: (k) => {
    // A multi-spindle head: twelve drivers in a ring that come down together and turn; a drop of blue threadlocker.
    const head = k.col(0x2f6f4f, 0, 0.9, 0.12);
    const ring = k.g(0, -0.16, 0, k.c(DARK, 0.22, 0.05, 0, 0, 0));
    for (let i = 0; i < 12; i++) {
      const sp = k.c(MET(STEEL), 0.01, 0.2, Math.cos((i / 12) * TAU) * 0.19, -0.1, Math.sin((i / 12) * TAU) * 0.14);
      ring.add(sp);
      k.spin(sp, 'y', 20);
    }
    head.add(ring);
    k.strike(ring, 0.22);
    k.fx('drop', 2, 0.3, 0.6, 0, { c: 0x3b8bea });
    k.c(0x3b8bea, 0.03, 0.12, 0.34, 0.7, -0.3);
    post(k, 0.34, 0.66);
    const wrench = k.g(-0.34, 0.5, -0.43, k.b(MET(STEEL), 0.04, 0.3, 0.02, 0, 0.1, 0), k.t0(MET(STEEL), 0.045, 0.014, 0, -0.07, 0, 'z', 4.6));
    k.swing(wrench, 'z', 0.5, 0.9);
    post(k, -0.34, 0.44);
    k.fx('glint', 6, 0, 0.3, 0, { work: true });
  },
  LASWELD: (k) => {
    // A laser that runs the lid's seam in a blaze of white, argon blowing over it (the bright sun of its icon).
    const br = k.portal(0x39424c, 0, 0.86, 0.07);
    const head = k.g(0, -0.1, 0, k.b(DARK, 0.1, 0.14, 0.1, 0, 0, 0), k.k(MET(BRASS), 0.03, 0.08, 0, -0.11, 0, '-y'));
    head.add(k.beam(0xffffff, 0.3, 0, -0.3, 0, 'y', 0.008));
    const spot = k.lamp(0xffffff, 0.05, 0, -0.44, 0, 12);
    head.add(spot);
    br.add(head);
    k.on((t) => {
      br.position.x = Math.cos(t * 1.2) * 0.26;
      head.position.z = Math.sin(t * 1.2) * 0.18;
    });
    k.fxOn(spot, 'spark', 12, { c: [0xffffff, 0xfff1b0, 0x9fd6ff] });
    k.fxOn(spot, 'smoke', 1.5);
    const sun = k.g(0.36, 0.64, -0.44, k.s(GLOW(0xfff1b0, 2.5), 0.07, 0, 0, 0));
    for (let i = 0; i < 8; i++) sun.add(k.b(GLOW(0xffd24a, 2), 0.016, 0.06, 0.016, Math.cos((i / 8) * TAU) * 0.12, Math.sin((i / 8) * TAU) * 0.12, 0)).rotation.z = (i / 8) * TAU - Math.PI / 2;
    k.spin(sun, 'z', 1.5);
    post(k, 0.36, 0.56);
  },
  LATCH: (k) => {
    // The padlock of its icon, its shackle snapping shut; a latch that flips over and bites.
    const lock = k.g(0.33, 0.56, -0.43, k.b(YEL, 0.18, 0.15, 0.06, 0, 0, 0), k.c(BLACK, 0.02, 0.07, 0, 0, 0.01, 'z'));
    const sh = k.t0(MET(STEEL), 0.055, 0.016, 0, 0.1, 0, 'z', Math.PI);
    lock.add(sh);
    k.on((t, w) => (sh.position.y = 0.075 + 0.05 * Math.max(0, Math.sin(t * 1.5)) * (1 - w)));
    post(k, 0.33, 0.48);
    const latch = k.g(-0.1, 0.4, 0.3, k.b(MET(0x5a626c), 0.14, 0.03, 0.2, 0, 0, -0.1), k.c(MET(STEEL), 0.012, 0.16, 0, 0, 0, 'x'));
    k.on((t, w) => (latch.rotation.x = -1.2 * Math.max(0, Math.sin(t * 1.5)) * (1 - w)));
    const drv = k.col(0xd9dee2, -0.3, 0.8, 0.06);
    const bit = k.c(MET(STEEL), 0.008, 0.36, 0, -0.18, 0);
    drv.add(bit, k.c(ORANGE, 0.03, 0.12, 0, -0.04, 0));
    k.spin(bit, 'y', 20);
    k.strike(drv, 0.1);
  },
  FOAM: (k) => {
    // A hot-wire cutter in a block of grey foam: cubes plucked out and floating off (the sponge of its icon).
    const block = k.g(-0.2, 0.2, -0.4, k.b(0x5a626c, 0.4, 0.3, 0.14, 0, 0, 0));
    for (let i = 0; i < 6; i++) block.add(k.b(0x3a3f46, 0.08, 0.08, 0.02, -0.12 + (i % 3) * 0.12, -0.06 + Math.floor(i / 3) * 0.12, 0.065));
    const wire = k.g(-0.2, 0.5, -0.3, k.b(MET(STEEL), 0.5, 0.02, 0.02, 0, 0.2, 0), k.b(GLOW(0xff5a1f, 2), 0.004, 0.4, 0.004, 0, 0, 0), k.b(MET(STEEL), 0.02, 0.4, 0.02, -0.24, 0, 0), k.b(MET(STEEL), 0.02, 0.4, 0.02, 0.24, 0, 0));
    k.on((t) => ((wire.children[1] as { position: { x: number } }).position.x = Math.sin(t * 1.2) * 0.2));
    k.fx('chip', 3, -0.2, 0.4, -0.3, { c: [0x5a626c, 0x7a828c], d: [0.2, 0.6, 0.4] });
    k.fx('smoke', 0.8, -0.2, 0.4, -0.3);
    const sponge = k.g(0.34, 0.5, -0.43, k.b(0xf5d24a, 0.18, 0.1, 0.1, 0, 0, 0), k.b(0x3fae5a, 0.18, 0.025, 0.1, 0, 0.06, 0));
    k.throb(sponge, 0.1, 1.2);
    post(k, 0.34, 0.44);
  },

  // ---- environmental lab ----
  CTSCAN: (k) => {
    // A CT ring that turns round the set; a skeleton of the case in green on its screen.
    const ring = k.g(0, 0.5, 0, k.t0(0xe6e9ee, 0.42, 0.05, 0, 0, 0, 'x'), k.b(DARK, 0.1, 0.12, 0.12, 0, 0.42, 0), k.b(GLOW(0x7dffb0, 1.5), 0.1, 0.04, 0.2, 0, -0.42, 0));
    k.spin(ring, 'x', 2.5);
    k.throb(k.b(GLASS(0x7dffb0, 0.2), 0.01, 0.7, 0.7, 0, 0.5, 0), 0.03, 2);
    k.panel(0x0f2a1c, 0.24, 0.18, 0.36, 1.06, -0.3);
    const bones = k.g(0.36, 1.06, -0.285, k.b(GLOW(0x7dffb0, 1.5), 0.16, 0.1, 0.004, 0, 0, 0), k.b(0x0f2a1c, 0.13, 0.07, 0.006, 0, 0, 0.001));
    k.throb(bones, 0.06, 1);
    k.fx('zap', 3, 0, 0.5, 0, { work: true, c: 0x7dffb0 });
  },
  PRESS: (k) => {
    // The balloon of its icon, blown up and let down; a pressure vessel with a gauge that follows it.
    const bal = k.s(0xe2574a, 0.14, -0.3, 0.86, -0.3, 1.2);
    k.on((t) => {
      const f = 0.7 + 0.3 * Math.sin(t * 0.9);
      bal.scale.set(0.14 * f, 0.17 * f, 0.14 * f);
    });
    k.b(WHITE, 0.004, 0.36, 0.004, -0.3, 0.52, -0.3);
    post(k, -0.3, 0.36);
    k.c(MET(0x8d96a0), 0.18, 0.2, 0, 0.82, 0.05);
    k.s(MET(0x8d96a0), 0.18, 0, 0.92, 0.05, 0.5);
    k.gauge(0, 0.82, 0.24, 0.9, 0.07);
    k.pipe(BLUE, 0.012, 0.18, 0.82, 0.05, 0.36, 0.5, -0.44);
    post(k, 0.36, 0.5);
    k.fx('steam', 3, 0, 0.7, 0.05, { work: true });
  },
  HELIUM: (k) => {
    // A sniffer probe that goes round the case, helium balloons tugging at their strings, a mass spec that ticks.
    for (let i = 0; i < 3; i++) {
      const b = k.g(-0.4 + i * 0.1, 0.9 + (i % 2) * 0.12, -0.4, k.s([0x4a8aff, 0xff6fb1, 0xf5c542][i], 0.07, 0, 0, 0, 1.2), k.b(WHITE, 0.003, 0.5, 0.003, 0, -0.33, 0));
      k.bob(b, 'y', 0.03, 0.5, i);
      k.swing(b, 'z', 0.08, 0.4, i);
    }
    const probe = k.g(0, 0.5, 0, k.c(MET(STEEL), 0.012, 0.3, 0, 0.1, 0), k.s(GLOW(0x4affff, 1.5), 0.025, 0, -0.06, 0));
    probe.rotation.z = 0.4;
    k.on((t) => {
      probe.position.x = Math.cos(t * 1.4) * 0.26;
      probe.position.z = Math.sin(t * 1.4) * 0.18;
    });
    k.fxOn(probe, 'bubble', 2, { c: 0xd8f6ff });
    k.b(0xe6e9ee, 0.24, 0.2, 0.08, 0.3, 0.52, -0.44);
    k.panel(0x35e0a0, 0.14, 0.06, 0.3, 0.56, -0.395, 9);
    post(k, 0.3, 0.42);
  },
  IPTEST: (k) => {
    // A tank of water over the lane (the wave of its icon): its surface rolling, bubbles rising, talc drifting.
    k.b(GLASS(0x9fe3ff, 0.25), 0.7, 0.4, 0.5, 0, 0.66, 0);
    for (let i = 0; i < 5; i++) {
      const w = k.b(GLASS(0x3b8bea, 0.5), 0.14, 0.26, 0.48, -0.28 + i * 0.14, 0.6, 0);
      k.on((t) => {
        w.scale.y = 0.24 + 0.04 * Math.sin(t * 2.4 + i * 1.1);
        w.position.y = 0.47 + w.scale.y / 2;
      });
    }
    k.fx('bubble', 6, 0, 0.5, 0);
    k.fx('snow', 3, 0, 1, 0, { c: 0xf0e6d2 });
    k.fx('drop', 2, 0.36, 0.5, 0);
  },
  ALT: (k) => {
    // The mountain of its icon: two peaks with snow, a cloud going past, an altimeter winding up.
    k.k(0x6a737d, 0.2, 0.36, -0.14, 0.64, -0.3);
    k.k(WHITE, 0.08, 0.14, -0.14, 0.75, -0.3);
    k.k(0x7a838d, 0.16, 0.26, 0.1, 0.59, -0.32);
    k.k(WHITE, 0.06, 0.1, 0.1, 0.67, -0.32);
    k.b(0x39424c, 0.6, 0.03, 0.2, 0, 0.45, -0.3);
    for (const px of [-0.28, 0.28]) post(k, px, 0.45);
    const cloud = k.g(0, 0.9, -0.2, k.s(WHITE, 0.07, 0, 0, 0), k.s(WHITE, 0.055, 0.08, -0.01, 0), k.s(WHITE, 0.05, -0.08, -0.01, 0));
    k.bob(cloud, 'x', 0.3, 0.2);
    k.gauge(0.36, 0.84, -0.3, 0.3, 0.07, BLUE);
    k.fx('snow', 3, -0.1, 0.95, -0.3);
  },
  THERM: (k) => {
    // A chamber that goes from red heat to blue cold and back: snow in one half of the cycle, shimmer in the other.
    const box = k.lamp(0xff5a1f, 1, 0, 0.7, 0);
    box.scale.set(0.3, 0.2, 0.26);
    const m = lit(box);
    m.transparent = true;
    m.opacity = 0.45;
    k.b(0x39424c, 0.64, 0.05, 0.56, 0, 0.93, 0);
    for (const sx of [-1, 1]) k.b(GLASS(0x9fd6ff, 0.3), 0.02, 0.44, 0.54, sx * 0.31, 0.7, 0);
    for (let i = 0; i < 4; i++) k.t0(MET(0xc98a5a), 0.05, 0.008, -0.2 + i * 0.13, 0.88, 0.2, 'x');
    k.on((t) => {
      const f = 0.5 + 0.5 * Math.sin(t * 0.7);
      m.emissive.setHSL(0.6 * f + 0.02 * (1 - f), 0.9, 0.5);
      m.color.setHSL(0.6 * f + 0.02 * (1 - f), 0.9, 0.5);
    });
    k.fx('snow', 3, -0.2, 0.9, 0);
    k.fx('fire', 2, 0.2, 0.5, 0);
    const flake = k.g(0.36, 0.5, -0.44);
    for (let i = 0; i < 3; i++) flake.add(k.b(GLOW(0x9fe3ff, 1.4), 0.2, 0.016, 0.016, 0, 0, 0)).rotation.z = (i / 3) * Math.PI;
    k.spin(flake, 'z', 0.8);
    post(k, 0.36, 0.4);
  },
  VIBE: (k) => {
    // A shaker table shaking a case so fast it blurs, wavy lines of buzz beside it (its icon).
    k.c(0x2f6f4f, 0.2, 0.24, 0, 0.9, 0.0);
    const table = k.g(0, 0.72, 0, k.b(MET(STEEL), 0.4, 0.03, 0.3, 0, 0, 0), k.b(MET(0x5a626c), 0.18, 0.08, 0.12, 0, -0.06, 0));
    k.on((t) => {
      table.position.x = Math.sin(t * 61) * 0.012;
      table.position.y = 0.72 + Math.sin(t * 47) * 0.01;
    });
    for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) {
      const arc = k.t0(GLOW(0xffb02e, 1.3), 0.1 + i * 0.05, 0.008, sx * 0.24, 0.68, 0, 'z', 1.2);
      arc.rotation.z = sx > 0 ? -0.6 : Math.PI - 0.6;
      k.throb(arc, 0.1, 5, i);
    }
    k.gauge(0.36, 0.5, -0.43, 4, 0.06, ORANGE);
    post(k, 0.36, 0.44);
  },
  SHOCKT: (k) => {
    // A drop tower: a steel weight winched up the lintel and let go onto the anvil, with a burst (its icon).
    const weight = k.b(MET(0x5a626c), 0.3, 0.14, 0.24, 0, 0.8, 0);
    k.on((t, w) => {
      const f = (t * 0.7) % 1;
      weight.position.y = w > 0.5 ? 0.46 : 0.46 + 0.4 * Math.min(1, f * 1.4);
    });
    for (const z of [-0.2, 0.2]) k.c(MET(STEEL), 0.012, 0.6, 0, 0.7, z);
    k.fx('spark', 14, 0, 0.4, 0, { work: true, c: [0xffd24a, 0xff5a1f, 0xffffff] });
    k.fx('smoke', 3, 0, 0.4, 0, { work: true });
    const star = k.g(0.36, 0.6, -0.44);
    for (let i = 0; i < 6; i++) star.add(k.k(GLOW(i % 2 ? 0xffd24a : 0xff5a1f, 1.5), 0.03, 0.12, Math.cos((i / 6) * TAU) * 0.06, Math.sin((i / 6) * TAU) * 0.06, 0)).rotation.z = (i / 6) * TAU - Math.PI / 2;
    k.on((_, w) => star.scale.setScalar(0.7 + w));
    post(k, 0.36, 0.5);
  },
  EMC: (k) => {
    // The dish of its icon listening to the set, a rod antenna zapping it back.
    const dish = k.g(-0.3, 0.7, -0.4, k.c(WHITE, 0.14, 0.03, 0, 0, 0, 'z', 0.4), k.c(MET(STEEL), 0.006, 0.14, 0, 0, 0.07, 'z'), k.s(RED, 0.02, 0, 0, 0.14));
    dish.rotation.set(0.5, 0.6, 0);
    k.swing(dish, 'y', 0.3, 0.3);
    post(k, -0.3, 0.62);
    k.wave(0x4a8aff, 0, 0.4, 0, 'y', 0.7, 3, 0.3);
    k.b(MET(STEEL), 0.012, 0.5, 0.012, 0.34, 0.7, -0.4);
    post(k, 0.34, 0.5);
    k.fx('zap', 4, 0.2, 0.6, -0.2, { c: [0xffe27a, 0xffffff], d: [-1, -0.6, 0.5] });
    k.panel(0x0f1f2a, 0.2, 0.1, 0, 1.04, 0.08);
    for (let i = 0; i < 6; i++) {
      const bar = k.b(GLOW(0x4a8aff, 1.3), 0.02, 0.06, 0.006, -0.08 + i * 0.03, 1.04, 0.095);
      k.on((t) => (bar.scale.y = 0.015 + 0.06 * Math.abs(Math.sin(t * (2 + i * 0.6) + i))));
    }
  },
  HALT: (k) => {
    // Everything at once: fire on one side, frost on the other, six hammers beating the table from below.
    const table = k.g(0, 0.7, 0, k.b(MET(STEEL), 0.44, 0.03, 0.34, 0, 0, 0), k.b(MET(0x5a626c), 0.2, 0.08, 0.14, 0, -0.06, 0));
    k.on((t) => {
      table.rotation.z = Math.sin(t * 43) * 0.03;
      table.rotation.x = Math.sin(t * 37) * 0.03;
      table.position.y = 0.7 + Math.sin(t * 53) * 0.008;
    });
    for (let i = 0; i < 6; i++) {
      const h = k.c(DARK, 0.03, 0.1, -0.16 + (i % 3) * 0.16, 0.84, -0.1 + Math.floor(i / 3) * 0.2);
      k.bob(h, 'y', 0.03, 8 + i, i);
    }
    k.fx('fire', 7, -0.26, 0.5, 0);
    k.fx('snow', 6, 0.26, 0.95, 0);
    k.fx('steam', 2, 0.26, 0.5, 0, { c: 0xd8f6ff });
    k.lamp(0xff5a1f, 0.04, -0.36, 0.5, 0.3, 3);
    k.lamp(0x7ad6ff, 0.04, 0.36, 0.5, 0.3, 3, Math.PI);
    k.fx('spark', 6, 0, 0.6, 0, { work: true });
  },
};

void PURPLE;
void ALU;
