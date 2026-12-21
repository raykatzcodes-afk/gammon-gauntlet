// The line in 3D (three.js): stations on a conveyor that snakes across the
// floor, sets hopping from one to the next in time with the sim's clock. The
// sim decides everything (src/factory/sim.ts); this only draws it, with the
// feedback that makes it satisfying to watch: a squash on every landing, test
// gates that flash, scrap flung off the belt, shipped sets dropping into the
// crate with a "+$" pop, a streak counter and a note that climbs with it.
//
// three.js draws the shapes; text (station labels, pops, counters) is DOM on
// top of the canvas, so it stays sharp at any size.

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { stationUnder } from './stagePick.ts';
import { FAB_FEEDS, type Area, type MaterialId, type Station } from '../factory/content.ts';
import type { LotResult, Plant, SetResult } from '../factory/sim.ts';
import { soundOn, useSound } from './sound.ts';
import { hasWebGL } from './webgl.ts';
import { columnStage, phoneCols, SET_STAGES, slotsAlong, stageHeight, stagesAlong, treeLayout } from './stageSize.ts';
import { useColumn, usePhone } from './narrow.ts';
import { dayOf, servicersOn, type Staffing } from './staffPlan.ts';
import {
  crewOnFloor, flyStep, newWalker, orbitAt, ORBITS, railStep, robotsOnFloor, robotSpot, sendTo, standSpot, stepWalker,
  type OnFloor, type RobotOnFloor, type Walker,
} from './crewMotion.ts';
import { animate, makeRobot, ROBOT_SPEED, type RobotModel } from './robots3d.ts';
import { makeFigure, pose, type Figure } from './figures3d.ts';
import { DAY_NAMES, OPTION, SLOTS, STANDARD, type Spec } from '../factory/content.ts';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { bedOf, buildGiga, buildMachine, MACHINE_SCALE, NO_LOOK, OPTION_BURST, OPTION_COLOURS, upgradeHosts, type Kit, type PlantLook } from './machines/index.ts';
import { signPaint } from './machines/rig.ts';
import { Particles } from './machines/particles.ts';
import { Glory, celebration, type GloryView } from './glory3d.ts';
import { glory } from '../factory/glory.ts';
import { lookOf } from './plantLook.ts';
import { loadDetail, otherDetail, storeDetail, type Detail } from './detail.ts';

export type { PlantLook } from './machines/index.ts';

/** The band a phone's stage gets above the line for the servicers' day (styles.css: .stage3d.narrow.crew). */
const PHONE_CREW_PX = 46;

export interface StageState {
  /** The line as drawn. */
  route: readonly Station[];
  /** The stations the week on the line goes through, when the drawn line has more (put on mid-week); else the same. */
  built?: readonly Station[];
  /** The week being built, or null between weeks. */
  lot: LotResult | null;
  /** The sim clock: set j is at station (beat - j). */
  beat: number;
  /** How long the sim waits between clock updates, so motion can be drawn smoothly between them. */
  tickMs: number;
  /** The machine gallery: every machine runs at full speed and works every second or so, with no week on the line. */
  showcase?: boolean;
}

const DX = 1.7;
const DZ = 3.1;
const BOARD: Record<MaterialId, number> = {
  wood: 0x8a5a2b, bamboo: 0xd8c27a, mahogany: 0x6b2e1e, plastic: 0xe9e4d8, metal: 0xb9c2cc, carbon: 0x2a2d33, gemstone: 0x1f8f6a,
};
const GOLD = 0xf5c542;
const RED = 0xe2574a;
const GREEN = 0x4cb05b;
const AMBER = 0xe0a531;
/** A pentatonic scale: every streak note sounds good after the last. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
const STREAK_SHOWN = 3;
const STREAK_PARTY = 10;

/** Where the camera looks from: a three-quarter view, so every block shows its top, front and side. */
const VIEW = new THREE.Vector3(0.16, 0.82, 1).normalize();

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** One set on the line: a form for each stage it goes through, and a ring that shows a defect. */
interface SetView {
  group: THREE.Group;
  forms: THREE.Group[];
  /** What the set is while it is still a wafer in the fab (the board starts after it). */
  wafer: THREE.Mesh;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  stage: number;
  punch: number;
}

/** A silicon wafer: a mirror-polished disc with a blue-violet sheen. */
const WAFER_MAT = new THREE.MeshStandardMaterial({ color: 0xb8c4ec, emissive: 0x2a3466, metalness: 0.35, roughness: 0.25 });
/** The set's form while it is a wafer (SetView.stage). */
const WAFER_STAGE = -5;

/** Shapes shared by every set (built once). */
const GEO = {
  wafer: new THREE.CylinderGeometry(0.34, 0.34, 0.035, 32),
  slab: new THREE.BoxGeometry(0.72, 0.12, 0.5),
  inset: new THREE.BoxGeometry(0.62, 0.02, 0.4),
  top: new THREE.PlaneGeometry(0.64, 0.42),
  log: new THREE.CylinderGeometry(0.11, 0.12, 0.62, 10),
  pole: new THREE.CylinderGeometry(0.045, 0.045, 0.66, 8),
  pellet: new THREE.SphereGeometry(0.075, 8, 6),
  billet: new THREE.CylinderGeometry(0.17, 0.17, 0.56, 20),
  roll: new THREE.CylinderGeometry(0.15, 0.15, 0.58, 18),
  rock: new THREE.IcosahedronGeometry(0.27, 0),
  checker: new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14),
  hinge: new THREE.CylinderGeometry(0.022, 0.022, 0.1, 8),
  latch: new THREE.BoxGeometry(0.03, 0.06, 0.1),
  die: new THREE.BoxGeometry(0.05, 0.05, 0.05),
  closed: new THREE.BoxGeometry(0.38, 0.24, 0.5),
  seam: new THREE.BoxGeometry(0.385, 0.012, 0.505),
  handle: new THREE.BoxGeometry(0.03, 0.03, 0.16),
  carton: new THREE.BoxGeometry(0.56, 0.32, 0.56),
  tape: new THREE.BoxGeometry(0.565, 0.325, 0.09),
  label: new THREE.PlaneGeometry(0.2, 0.13),
  halo: new THREE.RingGeometry(0.36, 0.5, 28),
};

/** The playing field as a picture: the 24 points, carved only, then painted, then with the lining in. */
function fieldTexture(material: MaterialId, mode: 'carved' | 'painted' | 'lined', points: readonly [number, number] = [0xa8241c, 0xf0e6d2], lining = 0x2a6a3c): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 168;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(BOARD[material]);
  const hex = (col: THREE.Color) => `#${col.getHexString()}`;
  const field = mode === 'lined' ? hex(new THREE.Color(lining)) : hex(base.clone().multiplyScalar(0.72));
  g.fillStyle = field;
  g.fillRect(0, 0, 256, 168);
  const pw = (256 - 20) / 12;
  for (let i = 0; i < 12; i++) {
    const x = i * pw + (i >= 6 ? 20 : 0);
    for (const topRow of [true, false]) {
      g.beginPath();
      g.moveTo(x + 1, topRow ? 0 : 168);
      g.lineTo(x + pw / 2, topRow ? 70 : 98);
      g.lineTo(x + pw - 1, topRow ? 0 : 168);
      g.closePath();
      if (mode === 'carved') {
        // Cut but bare: a lighter groove in the board's own colour.
        g.fillStyle = hex(base.clone().lerp(new THREE.Color(0xffffff), (i + (topRow ? 0 : 1)) % 2 ? 0.28 : 0.1));
      } else {
        g.fillStyle = hex(new THREE.Color(points[(i + (topRow ? 0 : 1)) % 2 ? 0 : 1]));
      }
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 1;
      g.stroke();
    }
  }
  // The bar.
  g.fillStyle = hex(base);
  g.fillRect(6 * pw, 0, 20, 168);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Materials and pictures for a board material, made once and shared by all its sets. */
const KITS = new Map<string, ReturnType<typeof makeKit>>();
/** The option picked for a slot, or the standard one. */
const pick = (spec: Spec, slot: keyof typeof STANDARD) => spec[slot] ?? STANDARD[slot];
const two = (id: string, fallback: string) => OPTION_COLOURS[id] ?? OPTION_COLOURS[fallback];
/** How shiny each finish leaves the board (roughness). */
const FINISH_ROUGH: Record<string, number> = { fin_lacquer: 0.22, fin_oil: 0.6, fin_poly: 0.15, fin_cerakote: 0.75, fin_piano: 0.03 };
function makeKit(material: MaterialId, spec: Spec) {
  const points = two(pick(spec, 'points'), 'pt_spray');
  const lining = two(pick(spec, 'lining'), 'ln_felt')[0];
  const checkers = two(pick(spec, 'checkers'), 'ch_acrylic');
  const dice = two(pick(spec, 'dice'), 'di_acrylic');
  const hardware = two(pick(spec, 'hardware'), 'hw_brass')[0];
  const shine = FINISH_ROUGH[pick(spec, 'finish')] ?? 0.22;
  const metalChecker = pick(spec, 'checkers') === 'ch_alu' ? 0.8 : 0;
  const colour = new THREE.Color(BOARD[material]).lerp(new THREE.Color(0xffffff), 0.12);
  const metal = material === 'metal' ? 0.85 : 0;
  const std = (opts: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(opts);
  return {
    raw: std({ color: material === 'plastic' || material === 'metal' ? colour : colour.clone().multiplyScalar(0.62), roughness: 0.9, metalness: metal }),
    rawEnd: std({ color: colour.clone().lerp(new THREE.Color(0xffffff), 0.35), roughness: 0.8 }),
    body: std({ color: colour, roughness: 0.75, metalness: metal }),
    pocket: std({ color: colour.clone().multiplyScalar(0.62), roughness: 0.9, metalness: metal }),
    gloss: std({ color: colour, roughness: shine, metalness: metal }),
    carved: std({ map: fieldTexture(material, 'carved'), roughness: 0.85 }),
    painted: std({ map: fieldTexture(material, 'painted', points), roughness: 0.7 }),
    lacquered: std({ map: fieldTexture(material, 'painted', points), roughness: Math.min(0.6, shine) }),
    lined: std({ map: fieldTexture(material, 'lined', points, lining), roughness: 0.95 }),
    light: std({ color: checkers[0], roughness: 0.3, metalness: metalChecker }),
    dark: std({ color: checkers[1], roughness: 0.3, metalness: metalChecker }),
    dieA: std({ color: dice[0], roughness: 0.2, metalness: pick(spec, 'dice') === 'di_brass' ? 0.9 : 0 }),
    brass: std({ color: hardware, roughness: 0.3, metalness: 0.9 }),
    carton: std({ color: 0xb98a4a, roughness: 0.9 }),
    tape: std({ color: 0xe9dfc8, roughness: 0.6 }),
    label: std({ color: 0xffffff, roughness: 0.8 }),
    seam: std({ color: 0x1c1a17, roughness: 0.8 }),
  };
}

/** Builds one set: its eleven forms (see SET_STAGES), all hidden, and its ring. */
function setView(material: MaterialId, spec: Spec = {}): SetView {
  const key = `${material}|${JSON.stringify(spec)}`;
  let kit = KITS.get(key);
  if (!kit) KITS.set(key, (kit = makeKit(material, spec)));
  const magnetic = pick(spec, 'hardware') === 'hw_magnetic';
  const K = kit;
  const add = (g: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    g.add(m);
    return m;
  };
  const form = (build: (g: THREE.Group) => void) => {
    const g = new THREE.Group();
    build(g);
    g.visible = false;
    return g;
  };
  const top = (g: THREE.Group, mat: THREE.Material) => {
    add(g, GEO.top, mat, 0, 0.062, 0, false).rotation.x = -Math.PI / 2;
  };
  const pieces = (g: THREE.Group) => {
    // A few checkers of each colour on the field.
    [[-0.24, -0.13, 0], [-0.24, -0.04, 0], [-0.24, 0.05, 0], [0.24, 0.13, 1], [0.24, 0.04, 1], [0.24, -0.05, 1], [-0.05, 0.14, 1], [0.08, -0.14, 0]].forEach(([x, z, dark]) =>
      add(g, GEO.checker, dark ? K.dark : K.light, x, 0.08, z, false),
    );
    // And the dice, in the option picked for them.
    for (const [x, z, turn] of [[0.12, 0.05, 0.4], [0.17, -0.06, 1.1]]) add(g, GEO.die, K.dieA, x, 0.092, z, false).rotation.y = turn;
  };
  const hardware = (g: THREE.Group) => {
    for (const z of [-0.14, 0.14]) add(g, GEO.hinge, K.brass, 0, 0.075, z, false).rotation.x = Math.PI / 2;
    // A hidden magnetic latch shows nothing.
    if (!magnetic) add(g, GEO.latch, K.brass, 0.37, 0.01, 0, false);
  };

  const forms = [
    // 0 Raw stock: what the material arrives as.
    form((g) => {
      if (material === 'plastic') {
        [[0, 0, 0], [0.13, 0, 0.06], [-0.13, 0, 0.04], [0.05, 0, -0.12], [-0.08, 0, -0.1], [0.02, 0.1, 0], [-0.07, 0.1, 0.03], [0.09, 0.1, -0.03], [0, 0.19, 0]].forEach(([x, y, z]) =>
          add(g, GEO.pellet, K.raw, x, y - 0.02, z),
        );
      } else if (material === 'metal') add(g, GEO.billet, K.raw, 0, 0.1, 0).rotation.z = Math.PI / 2;
      else if (material === 'carbon') {
        add(g, GEO.roll, K.raw, 0, 0.1, 0).rotation.z = Math.PI / 2;
        add(g, GEO.hinge, K.rawEnd, 0, 0.1, 0, false).scale.set(2.2, 6.2, 2.2);
        g.children[1].rotation.z = Math.PI / 2;
      } else if (material === 'gemstone') add(g, GEO.rock, K.raw, 0, 0.12, 0).scale.set(1.15, 0.75, 0.95);
      else if (material === 'bamboo') {
        [[0, -0.14], [0, -0.05], [0, 0.05], [0, 0.14], [0.085, -0.09], [0.085, 0], [0.085, 0.09]].forEach(([y, z]) => (add(g, GEO.pole, K.rawEnd, 0, y, z).rotation.z = Math.PI / 2));
      } else {
        // Walnut and mahogany: three logs.
        [[0, -0.12], [0, 0.12], [0.19, 0]].forEach(([y, z]) => (add(g, GEO.log, K.raw, 0, y + 0.04, z).rotation.z = Math.PI / 2));
      }
    }),
    // 1 Blank: a plain slab.
    form((g) => add(g, GEO.slab, K.body)),
    // 2 Routed: the playing field is milled out.
    form((g) => {
      add(g, GEO.slab, K.body);
      add(g, GEO.inset, K.pocket, 0, 0.052, 0, false);
    }),
    // 3 Carved: the 24 points are cut.
    form((g) => {
      add(g, GEO.slab, K.body);
      top(g, K.carved);
    }),
    // 4 Points painted.
    form((g) => {
      add(g, GEO.slab, K.body);
      top(g, K.painted);
    }),
    // 5 Lacquered: the same board, glossy.
    form((g) => {
      add(g, GEO.slab, K.gloss);
      top(g, K.lacquered);
    }),
    // 6 Pieces added.
    form((g) => {
      add(g, GEO.slab, K.gloss);
      top(g, K.lacquered);
      pieces(g);
    }),
    // 7 Hardware fitted: hinges and a latch.
    form((g) => {
      add(g, GEO.slab, K.gloss);
      top(g, K.lacquered);
      pieces(g);
      hardware(g);
    }),
    // 8 Lined: the felt is in.
    form((g) => {
      add(g, GEO.slab, K.gloss);
      top(g, K.lined);
      pieces(g);
      hardware(g);
    }),
    // 9 Closed case: folded shut, latched, with a handle.
    form((g) => {
      add(g, GEO.closed, K.gloss, 0, 0.06, 0);
      add(g, GEO.seam, K.seam, 0, 0.06, 0, false);
      add(g, GEO.latch, K.brass, 0.195, 0.06, 0, false);
      add(g, GEO.handle, K.brass, 0, 0.195, 0, false);
    }),
    // 10 Boxed: in its carton, taped and labelled.
    form((g) => {
      add(g, GEO.carton, K.carton, 0, 0.1, 0);
      add(g, GEO.tape, K.tape, 0, 0.1, 0, false);
      const label = add(g, GEO.label, K.label, 0.1, 0.262, 0.12, false);
      label.rotation.x = -Math.PI / 2;
    }),
  ];
  if (forms.length !== SET_STAGES.length) throw new Error('a form for every stage');
  const group = new THREE.Group();
  group.add(...forms);
  const haloMat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(GEO.halo, haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.085;
  halo.visible = false;
  group.add(halo);
  const wafer = new THREE.Mesh(GEO.wafer, WAFER_MAT);
  wafer.position.y = -0.04;
  wafer.castShadow = true;
  wafer.visible = false;
  group.add(wafer);
  group.visible = false;
  return { group, forms, wafer, halo, haloMat, stage: -1, punch: 0 };
}

class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private last = 0;

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0) {
    if (this.muted) return;
    try {
      this.ctx ??= new AudioContext();
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      // No audio device, or the browser has not allowed sound yet.
    }
  }
  /** At 8x many things happen in one frame: one sound per 40 ms is plenty. */
  private ready(now: number) {
    if (now - this.last < 40) return false;
    this.last = now;
    return true;
  }
  ship(streak: number, now: number) {
    if (!this.ready(now)) return;
    const step = SCALE[Math.min(streak, SCALE.length - 1)];
    this.tone(392 * 2 ** (step / 12), 0.12, 'triangle', 0.09);
  }
  party() {
    [0, 4, 7, 12].forEach((s, i) => this.tone(523 * 2 ** (s / 12), 0.25, 'triangle', 0.08, i * 0.06));
  }
  fail(now: number) {
    if (this.ready(now)) this.tone(196, 0.1, 'square', 0.04);
  }
  scrap(now: number) {
    if (this.ready(now)) this.tone(98, 0.22, 'sawtooth', 0.07);
  }
  /** Something was installed: a rising run of notes, longer for a dearer thing, on a thud when it cost a fortune. */
  install(power: number) {
    const c = celebration(power);
    if (c.thud) this.tone(70, 0.35, 'sine', 0.16);
    [0, 4, 7, 12, 16, 19, 24].slice(0, c.notes).forEach((s, i) => this.tone(440 * 2 ** (s / 12), 0.22 + power * 0.2, 'triangle', 0.05 + power * 0.04, i * 0.07));
  }
  weekDone(good: boolean) {
    (good ? [0, 7, 12] : [0, -3]).forEach((s, i) => this.tone(330 * 2 ** (s / 12), 0.3, 'sine', 0.09, i * 0.09));
  }
}

export type Issues = Record<string, 'warn' | 'bad'>;

/** The part slot each station makes (the build spec's points, finish, checkers, dice, hardware, lining). */
const SLOT_BY_STATION: Partial<Record<string, keyof typeof STANDARD>> = Object.fromEntries(SLOTS.map((sl) => [sl.station, sl.id]));

interface StationView {
  group: THREE.Group;
  base: THREE.MeshStandardMaterial;
  gate: THREE.MeshStandardMaterial | null;
  /** The machine on the bed (machines/): its moving parts and what it gives off. None in low detail. */
  kit: Kit | null;
  pulse: number;
  flash: number;
  flashColour: number;
  /** The gold it wears for what has been spent on it (glory3d.ts), if anything has. */
  glory: GloryView | null;
}

class LineScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private centre = new THREE.Vector3();
  private stationsGroup = new THREE.Group();
  private stations: StationView[] = [];
  private path: THREE.Vector3[] = [];
  private sets: SetView[] = [];
  /** The material the sets' forms were built for, and the stage each station of the route leaves a set in. */
  private formsFor: string | null = null;
  private stageAt: number[] = [];
  private crate = new THREE.Group();
  private cratePulse = 0;
  private points: THREE.Points;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pVel: Float32Array;
  private pLife: Float32Array;
  private pNext = 0;
  /** What the machines give off (machines/particles.ts). */
  private fx = new Particles();
  /** What the plant looks like: the machines are dressed from it (machines/index.ts). */
  private look: PlantLook = NO_LOOK;
  private lookKey = '';
  /** The gold on the stations, and the celebrations when something is installed. */
  private gloryFx = new Glory();
  /** Stations with something newly installed, and its price's glory: celebrated once they stand on the line. */
  private installed = new Map<string, number>();
  /** The landmarks of the giga projects, behind the line, and how far back they reach. */
  private gigas: Kit[] = [];
  /** The machines standing on the line, by what they were built for: kept when the line is laid out again. */
  private kitCache = new Map<string, Kit>();
  private gigaDepth = 0;
  /** The rings on the floor round the stations an aid helps. */
  private auras: { mat: THREE.MeshBasicMaterial; phase: number }[] = [];
  /** The upgrade cards picked this run, going round the shipping crate. */
  private cards = new THREE.Group();
  private routeKey = '';
  /** Wafer-fab steps at the head of the route (drawn as a branch), and where its wafers cross to the board's line. */
  private fab = 0;
  private trunkDoor: THREE.Vector3 | null = null;
  /** The overhead rail that carries the fab's chips to pick and place, and the carrier riding it. */
  private rail: { pts: THREE.Vector3[]; len: number; carrier: THREE.Group } | null = null;
  private route: readonly Station[] = [];
  /** The week's own route, and where each of its stations stands on the drawn one (F-027). */
  private built: readonly Station[] = [];
  private slot: number[] = [];
  private builtKey = '';
  private lot: LotResult | null = null;
  private exits: number[] = [];
  private lastIdx: number[] = [];
  private beat = -1;
  private fromBeat = -1;
  private beatAt = 0;
  private shown = -1;
  private shake = 0;
  private streak = 0;
  private bestStreak = 0;
  private lastFrame = 0;
  private pops = 0;
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly sfx = new Sfx();

  private canvas: HTMLCanvasElement;
  private overlay: HTMLElement;
  private labels: HTMLElement;
  private streakEl: HTMLElement;
  private colours: Record<Area, string>;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLElement, labels: HTMLElement, streakEl: HTMLElement, colours: Record<Area, string>) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.labels = labels;
    this.streakEl = streakEl;
    this.colours = colours;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // A room to reflect, so the machines' steel and brass read as metal.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.3;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6f6a61, 0.75));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    sun.position.set(-6, 14, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -40;
    sun.shadow.camera.right = 40;
    sun.shadow.camera.top = 30;
    sun.shadow.camera.bottom = -30;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    // The floor shows only the shadows, so the stage sits on the page in light or dark.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor, this.stationsGroup, this.crate, this.crewGroup);

    // The sets are built when a week starts: they take their forms from that week's material (see setForms).

    const crateMat = new THREE.MeshStandardMaterial({ color: 0xb98a4a, roughness: 0.8 });
    const wall = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), crateMat);
      m.position.set(x, 0.3, z);
      m.castShadow = true;
      this.crate.add(m);
    };
    wall(1.1, 0.08, 0, 0.5);
    wall(1.1, 0.08, 0, -0.5);
    wall(0.08, 1.0, 0.55, 0);
    wall(0.08, 1.0, -0.55, 0);

    const N = 360;
    this.pPos = new Float32Array(N * 3).fill(-999);
    this.pCol = new Float32Array(N * 3);
    this.pVel = new Float32Array(N * 3);
    this.pLife = new Float32Array(N);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3.2 * this.renderer.getPixelRatio(), vertexColors: true, sizeAttenuation: false }));
    this.points.frustumCulled = false;
    this.scene.add(this.points, this.fx.points, this.cards, this.gloryFx.group);
  }

  /** How much is drawn (detail.ts): low detail leaves the machines, the landmarks and what they give off out. */
  private detail: Detail = 'high';
  setDetail(detail: Detail) {
    if (detail === this.detail) return;
    this.detail = detail;
    this.kitCache = new Map();
    const route = this.route;
    this.routeKey = '';
    if (route.length) this.setRoute(route);
  }

  /** Dresses the machines for the plant as it stands: built again only when something that shows has changed. */
  setLook(look: PlantLook) {
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    // What has had money spent on it since the last look: those stations celebrate. Not on the first look (the plant
    // as it was found), and not when half the line changes at once (another product, a loaded save).
    const was = this.look.worth ?? {};
    const gains = Object.entries(look.worth ?? {}).filter(([id, now]) => (now ?? 0) > (was[id] ?? 0) + 0.5);
    if (this.lookKey && gains.length <= 6) for (const [id, now] of gains) this.installed.set(id, glory((now ?? 0) - (was[id] ?? 0)));
    const sets = JSON.stringify(look.spec) !== JSON.stringify(this.look.spec);
    this.lookKey = key;
    this.look = look;
    // The sets on the belt take their colours from the build spec: made again for the next week.
    if (sets) this.formsFor = null;
    const route = this.route;
    this.routeKey = '';
    if (route.length) this.setRoute(route);
  }

  private sun: THREE.DirectionalLight;

  /** Builds the stations, the belt and the crate for a route. */
  /** Stations in a row at most: short rows on a phone, or in the column beside the workbench on a wide window. */
  private maxCols = Infinity;
  /** Folded rows with room for the stations' names (the wide window's column; a phone's rows show icons). */
  private roomy = false;
  setCols(cols: number, roomy = false) {
    if (cols === this.maxCols && roomy === this.roomy) return;
    this.maxCols = cols;
    this.roomy = roomy;
    // Lay the line out again in the new rows.
    const route = this.route;
    this.routeKey = '';
    if (route.length) this.setRoute(route);
  }

  /** An overhead hoist rail from the fab's last step to the station its chips feed, with a wafer carrier riding it. */
  private buildRail(from: THREE.Vector3, to: THREE.Vector3) {
    const H = 1.75;
    const a = from.clone().setY(H);
    const b = to.clone().setY(H).add(new THREE.Vector3(0, 0, -0.62));
    const corner = new THREE.Vector3(b.x, H, a.z);
    const pts = corner.distanceTo(a) < 0.01 ? [a, b] : [a, corner, b];
    const railMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.6, roughness: 0.35 });
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1];
      const d = p.distanceTo(q);
      len += d;
      const m = new THREE.Mesh(new THREE.BoxGeometry(d + 0.1, 0.07, 0.12), railMat);
      m.position.copy(p).lerp(q, 0.5);
      m.rotation.y = -Math.atan2(q.z - p.z, q.x - p.x);
      m.castShadow = true;
      this.stationsGroup.add(m);
    }
    // Posts at both ends, and a drop where the chips come down to the station.
    for (const p of [a, b]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, H, 0.08), railMat);
      post.position.set(p.x, H / 2, p.z + (p === a ? -0.6 : 0));
      post.castShadow = true;
      this.stationsGroup.add(post);
    }
    const carrier = new THREE.Group();
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), new THREE.MeshStandardMaterial({ color: 0xe6e9ee, roughness: 0.4 }));
    pod.position.y = -0.2;
    pod.castShadow = true;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.16), new THREE.MeshStandardMaterial({ color: 0xf08a24, roughness: 0.5 }));
    grip.position.y = -0.05;
    carrier.add(pod, grip);
    this.stationsGroup.add(carrier);
    this.rail = { pts, len, carrier };
  }

  /** Moves the wafer carrier along the rail: out loaded, back empty, a pause at each end. */
  private moveRail(now: number) {
    const r = this.rail;
    if (!r) return;
    const cycle = 7000;
    const u = (now % cycle) / cycle;
    // 0-0.1 load, 0.1-0.5 out, 0.5-0.6 drop, 0.6-1 back.
    const s = u < 0.1 ? 0 : u < 0.5 ? smooth((u - 0.1) / 0.4) : u < 0.6 ? 1 : 1 - smooth((u - 0.6) / 0.4);
    let d = s * r.len;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const seg = r.pts[i].distanceTo(r.pts[i + 1]);
      if (d <= seg || i === r.pts.length - 2) {
        r.carrier.position.copy(r.pts[i]).lerp(r.pts[i + 1], seg ? Math.min(1, d / seg) : 0);
        break;
      }
      d -= seg;
    }
    // The pod lowers to the station at the far end, and to the fab at the near end.
    const dip = u < 0.1 ? Math.sin((u / 0.1) * Math.PI) : u >= 0.5 && u < 0.6 ? Math.sin(((u - 0.5) / 0.1) * Math.PI) : 0;
    r.carrier.children[0].position.y = -0.2 - dip * 0.7;
  }

  setRoute(route: readonly Station[]) {
    const key = `${route.map((s) => s.id).join()}|${this.maxCols}`;
    if (key === this.routeKey) return;
    this.routeKey = key;
    this.route = route;
    this.crewPlaced = false;
    this.stationsGroup.clear();
    this.stations = [];
    this.auras = [];
    this.gigas = [];
    const hosts = upgradeHosts(route);
    const kits = new Map<string, Kit>();
    const n = route.length;
    // The wafer fab (at the head of the route) is a branch behind the line, feeding pick and place: a tree, not a line.
    let fab = 0;
    while (fab < n - 1 && route[fab].area === 'FAB') fab++;
    const feed = route.findIndex((s) => s.id === FAB_FEEDS);
    if (feed < 0) fab = 0;
    this.fab = fab;
    const tree = treeLayout(n, fab, feed, this.maxCols);
    const pos = tree.at.map((a) => new THREE.Vector3(a.col * DX, 0, a.row * DZ));
    const lastRowReversed = (tree.rows - 1) % 2 === 1;
    // The door before the first station, on the side its row comes from.
    const doorOf = (i: number) => pos[i].clone().add(new THREE.Vector3(pos[i + 1] && pos[i + 1].z === pos[i].z && pos[i + 1].x < pos[i].x ? DX : -DX, 0, 0));
    const entrance = doorOf(0);
    const exit = pos[n - 1].clone().add(new THREE.Vector3(lastRowReversed ? -DX : DX, 0, 0));
    this.path = [entrance, ...pos, exit];
    this.crate.position.copy(exit);
    this.trunkDoor = fab > 0 ? doorOf(fab) : null;

    const beltMat = new THREE.MeshStandardMaterial({ color: 0x33363d, roughness: 0.85 });
    const belt = (a: THREE.Vector3, b: THREE.Vector3) => {
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.5), beltMat);
      m.position.copy(a).lerp(b, 0.5).setY(0.03);
      m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      m.receiveShadow = true;
      this.stationsGroup.add(m);
    };
    for (let i = 0; i < this.path.length - 1; i++) {
      // No belt from the fab's last step to the board line's first: the wafers leave by the overhead rail.
      if (fab > 0 && i === fab) continue;
      belt(this.path[i], this.path[i + 1]);
    }
    this.rail = null;
    if (fab > 0 && this.trunkDoor) {
      belt(this.trunkDoor, pos[fab]);
      this.buildRail(pos[fab - 1], pos[feed]);
    }

    route.forEach((st, i) => {
      const group = new THREE.Group();
      group.position.copy(pos[i]);
      // Process stations wear their area's colour; test stations are dark with a bright gate; aids are small and grey.
      const area = new THREE.Color(this.colours[st.area]);
      const colour = st.kind === 'test' ? new THREE.Color(0x2f3640) : st.kind === 'aid' ? area.clone().lerp(new THREE.Color(0x9a9a9a), 0.6) : area;
      const low = this.detail === 'low';
      // Low detail: the plain beds as they were before the machines, a size smaller.
      const { size, height } = low ? { size: st.kind === 'aid' ? 0.62 : 1.02, height: st.kind === 'aid' ? 0.22 : 0.34 } : bedOf(st);
      const baseMat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(size, height, size), baseMat);
      base.position.y = height / 2;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);
      // A paler top plate, so the block reads as a machine bed.
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(size * 0.86, 0.04, size * 0.86),
        new THREE.MeshStandardMaterial({ color: (st.kind === 'test' ? area : colour).clone().lerp(new THREE.Color(0xffffff), st.kind === 'test' ? 0.15 : 0.45), roughness: 0.4 }),
      );
      top.position.y = height + 0.02;
      top.receiveShadow = true;
      group.add(top);
      // What stands on the bed: the machine, and a test station's gate. Drawn a size up, so it reads at a glance.
      const upper = new THREE.Group();
      upper.position.y = height + 0.04;
      upper.scale.setScalar(low ? 1.05 : MACHINE_SCALE);
      group.add(upper);
      let gate: THREE.MeshStandardMaterial | null = null;
      if (st.kind === 'test') {
        // A test station is a gate the set passes under; it lights up with the verdict.
        gate = new THREE.MeshStandardMaterial({ color: 0xe8eef5, emissive: 0x000000, roughness: 0.3 });
        const post = new THREE.BoxGeometry(0.045, 0.96, 0.045);
        for (const z of [-0.4, 0.4]) {
          const p = new THREE.Mesh(post, gate);
          p.position.set(0, 0.48, z);
          p.castShadow = true;
          upper.add(p);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.86), gate);
        lintel.position.set(0, 1.0, 0);
        lintel.castShadow = true;
        upper.add(lintel);
      }
      // The machine itself, on the bed. Where the belt turns a corner here, it is turned so its back is to a free side.
      const from = fab > 0 && i === fab ? this.trunkDoor : this.path[i];
      const to = fab > 0 && i === fab - 1 ? null : this.path[i + 2];
      const blocked = [from, to].filter((q): q is THREE.Vector3 => !!q).map((q) => q.clone().sub(pos[i]).setY(0).normalize());
      const free = (x: number, z: number) => blocked.every((b) => b.x * x + b.z * z < 0.7);
      // A machine is built once for the way the plant looks at it, and kept while that does not change (F-055).
      const hosted = hosts[st.id] ?? [];
      const L = this.look;
      const kitKey = JSON.stringify([st.id, L.mk[st.id], L.material, L.spec, L.levels, L.tune[st.id], L.rival[st.id], L.parts[st.id], hosted]);
      let kit: Kit | null = low ? null : (this.kitCache.get(kitKey) ?? null);
      if (!kit && !low) {
        kit = buildMachine(st, L, area.getHex(), i, hosted);
        kit.bake();
      }
      if (kit) {
        kits.set(kitKey, kit);
        kit.root.rotation.y = free(0, -1) ? 0 : free(1, 0) ? -Math.PI / 2 : free(-1, 0) ? Math.PI / 2 : 0;
        kit.root.updateMatrixWorld(true);
        upper.add(kit.root);
      }
      this.stationsGroup.add(group);
      const worn = this.gloryFx.dress(group, size, height, glory(this.look.worth?.[st.id] ?? 0), i);
      this.stations.push({ group, base: baseMat, gate, kit, pulse: 0, flash: 0, flashColour: GREEN, glory: worn });
    });
    // Whatever was just installed celebrates where it stands (a part in the plant row: at the shipping crate).
    for (const [id, power] of this.installed) {
      const at = route.findIndex((st) => st.id === id);
      if (at < 0 && id !== 'PLANT') continue;
      this.installed.delete(id);
      const view = at < 0 ? null : this.stations[at];
      if (view) view.pulse = Math.min(1.6, 0.6 + power);
      else this.cratePulse = 1;
      this.gloryFx.celebrate(view?.glory ?? null, at < 0 ? this.crate.position : view!.group.position, power, this.calm, this.fx);
      this.sfx.install(power);
    }

    this.kitCache = kits;

    // An aid's reach: a ring in its colour on the floor round every station it helps.
    const at = new Map(route.map((st, i) => [st.id, i]));
    const rings = new Map<number, number>();
    const full = this.detail === 'high';
    route.forEach((st, i) => {
      for (const id of full ? (st.aids?.stations ?? []) : []) {
        const j = at.get(id);
        if (j === undefined) continue;
        const n = rings.get(j) ?? 0;
        rings.set(j, n + 1);
        const mat = new THREE.MeshBasicMaterial({ color: this.colours[st.area], transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.76 + n * 0.07, 0.8 + n * 0.07, 40), mat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(pos[j]).setY(0.012 + n * 0.002);
        this.stationsGroup.add(ring);
        this.auras.push({ mat, phase: i * 0.9 });
      }
    });

    const min = new THREE.Vector3(Infinity, 0, Infinity);
    const max = new THREE.Vector3(-Infinity, 0, -Infinity);
    for (const p of this.path) {
      min.min(p);
      max.max(p);
    }
    // The giga projects: landmarks in a row behind the line (past the lane the robots drive in).
    const giga = full ? this.look.giga : [];
    this.gigaDepth = giga.length ? 3.4 : 0;
    giga.forEach((id, i) => {
      const g = buildGiga(id, i + 50);
      g.bake();
      // Spread over the line's width while there is room; past that the row runs on to the right.
      const gap = Math.max(1.5, Math.min(2.1, (max.x - min.x) / Math.max(1, giga.length - 1)));
      g.root.position.set(min.x + i * gap, 0, min.z - 2.7);
      max.x = Math.max(max.x, g.root.position.x);
      this.stationsGroup.add(g.root);
      this.gigas.push(g);
    });
    // The upgrade cards picked this run: their icons going round the shipping crate.
    this.cards.clear();
    this.cards.position.copy(exit).setY(1.25);
    (full ? this.look.cards.slice(-16) : []).forEach((icon) => {
      const s = new THREE.Sprite(signPaint(icon));
      s.scale.setScalar(0.3);
      this.cards.add(s);
    });
    this.bounds = { min, max };
    this.centre.set((min.x + max.x) / 2, 0, (min.z + max.z) / 2);
    this.sun.target.position.copy(this.centre);
    this.sun.position.copy(this.centre).add(new THREE.Vector3(-6, 14, 8));
    this.resize();
  }

  private bounds = { min: new THREE.Vector3(), max: new THREE.Vector3(1, 0, 1) };

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.position.copy(this.centre).addScaledVector(VIEW, 60);
    this.camera.lookAt(this.centre);
    this.camera.updateMatrixWorld();
    // Fit the frustum to the line as the camera sees it: the corners of its box, gates and hops included.
    const inv = this.camera.matrixWorld.clone().invert();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const { min, max } = this.bounds;
    for (const x of [min.x - 1, max.x + 1]) {
      for (const z of [min.z - 1 - this.gigaDepth, max.z + 2.4]) {
        for (const y of [0, this.gigaDepth ? 2.4 : 2.2]) {
          const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
          x0 = Math.min(x0, v.x);
          x1 = Math.max(x1, v.x);
          y0 = Math.min(y0, v.y);
          y1 = Math.max(y1, v.y);
        }
      }
    }
    let halfW = (x1 - x0) / 2;
    let halfH = (y1 - y0) / 2;
    if (halfW / halfH < aspect) halfW = halfH * aspect;
    else halfH = halfW / aspect;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.camera.left = cx - halfW;
    this.camera.right = cx + halfW;
    this.camera.top = cy + halfH;
    this.camera.bottom = cy - halfH;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.fx.setScale((h * this.renderer.getPixelRatio()) / (halfH * 2));
    this.layoutLabels();
  }

  // ---- the staff on the line: figures that walk to their stations and work them (staffPlan.ts, crewMotion.ts) ----
  private staffLayer: HTMLElement | null = null;
  private staffing: Staffing | null = null;
  private staffShown = true;
  /** The day panel last drawn, so the page is only touched when it changes. */
  private panelKey = '';
  /** The week's jobs, kept after the week ends so the servicers stay where they finished. */
  private lastJobs: LotResult['maintenance'] = [];
  private crewGroup = new THREE.Group();
  /** Everyone on the floor, by their key: the figure, where it is walking, what they do, the hover tag over them. */
  private people = new Map<string, { fig: Figure; walker: Walker; info: OnFloor; tag: HTMLElement; seed: number; tx: number; ty: number }>();
  /** The line was laid out again: everyone is put straight at their place, not walked across the new floor. */
  private crewPlaced = false;
  /** Every robot on the floor, by its key: its model, how it is getting about, what it does, its hover tag. */
  private bots = new Map<
    string,
    { model: RobotModel; walker: Walker; rail: number; blend: number; info: RobotOnFloor; tag: HTMLElement; seed: number; tx: number; ty: number }
  >();

  /** Where the people's hover tags and the servicers' day panel go (a layer over the line, like the labels). */
  setStaffLayer(el: HTMLElement | null) {
    this.staffLayer = el;
    this.layoutStaff();
  }
  setStaffing(s: Staffing | null, shown: boolean) {
    const key = JSON.stringify(s) + shown;
    if (key === JSON.stringify(this.staffing) + this.staffShown) return;
    this.staffing = s;
    this.staffShown = shown;
    this.layoutStaff();
  }

  private clearPeople() {
    for (const p of this.people.values()) {
      this.crewGroup.remove(p.fig.root);
      p.tag.remove();
    }
    this.people.clear();
    for (const b of this.bots.values()) {
      this.crewGroup.remove(b.model.root);
      b.tag.remove();
    }
    this.bots.clear();
  }

  /** A place along the drawn line: `s` = 0 at the first station, n - 1 at the last. */
  private pathAt(s: number): { x: number; z: number; heading: number } {
    const n = this.path.length - 2;
    const c = Math.max(0, Math.min(n - 1, s));
    const i = Math.min(n - 2, Math.floor(c));
    const a = this.path[i + 1], b = this.path[Math.max(i + 2, 1)] ?? a;
    const f = n < 2 ? 0 : c - i;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, heading: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  /** The robots: each gets about its own way (crewMotion.ts robotsOnFloor) and works its station (robots3d.ts). */
  private drawRobots(now: number, dt: number, layer: HTMLElement, busy: Set<number>, floor: { minX: number; maxX: number }, place: boolean) {
    const fleet = this.staffing?.robots ?? {};
    const t = now / 1000;
    const list = robotsOnFloor(this.route, fleet, busy, this.calm ? 0 : now);
    const nth = new Map<string, number>();
    const seen = new Set<string>();
    for (const info of list) {
      seen.add(info.key);
      const group = `${info.mode}|${info.at}`;
      const k = nth.get(group) ?? 0;
      nth.set(group, k + 1);
      const m = this.path[info.at + 1];
      const machine = { x: m.x, z: m.z };
      const spot = robotSpot(machine, info.mode, k);
      let b = this.bots.get(info.key);
      if (!b) {
        const model = makeRobot(info.kind);
        this.crewGroup.add(model.root);
        const tag = document.createElement('span');
        layer.append(tag);
        b = { model, walker: newWalker(spot), rail: info.at, blend: 0, info, tag, seed: this.bots.size + 0.37 * info.n, tx: NaN, ty: NaN };
        this.bots.set(info.key, b);
      }
      b.info = info;
      const pace = ROBOT_SPEED[info.kind];
      let x = spot.x, z = spot.z, heading = 0, moving = false;
      if (info.mode === 'ground') {
        b.walker = place ? newWalker(spot) : stepWalker(sendTo(b.walker, spot, floor), dt, pace, pace * 2.5);
        moving = b.walker.moving;
        ({ x, z, heading } = b.walker);
        if (ORBITS.has(info.kind)) {
          // At its machine it goes round it (cleaning, sniffing, inspecting), easing in and out of the circle.
          const want = !moving && info.busy ? 1 : 0;
          b.blend += Math.sign(want - b.blend) * Math.min(Math.abs(want - b.blend), dt * 1.5);
          if (this.calm) b.blend = want;
          const o = orbitAt(machine, this.calm ? 0 : t, b.seed);
          x += (o.x - x) * b.blend;
          z += (o.z - z) * b.blend;
          if (b.blend > 0.5) {
            const a = t * 0.9 + b.seed * 2.1;
            heading = Math.atan2(-Math.sin(a), Math.cos(a));
          }
          if (b.blend > 0.05 && !this.calm) {
            moving = true;
            b.walker.gait += dt * 0.9 * 0.9 * 7.5;
          }
        }
      } else if (info.mode === 'fly') {
        b.walker = place ? newWalker(spot) : flyStep(b.walker, spot, dt, pace);
        moving = b.walker.moving;
        ({ x, z, heading } = b.walker);
      } else if (info.mode === 'rail') {
        const r = place ? { s: info.at, moving: false } : railStep(b.rail, info.at, dt, pace);
        b.rail = r.s;
        moving = r.moving;
        const at = this.pathAt(r.s);
        ({ x, z } = at);
        // Square to the belt: the crane's beam goes across it.
        heading = at.heading;
        b.walker = { ...b.walker, x, z, gait: b.walker.gait + (moving ? dt * pace * 7.5 : 0) };
      } else {
        heading = Math.atan2(machine.x - spot.x, machine.z - spot.z);
      }
      const root = b.model.root;
      root.position.set(x, 0, z);
      root.rotation.y = heading;
      animate(b.model, { t, seed: b.seed, moving, busy: info.busy, gait: b.walker.gait, calm: this.calm });
      if (b.model.spark) {
        const colour = info.kind === 'agv' || info.kind === 'oht' ? GOLD : info.kind === 'snake' ? GREEN : AMBER;
        this.burst(new THREE.Vector3(m.x, 0.5, m.z), colour, 4, 0.45);
      }
      const high = info.mode === 'fly' ? (info.kind === 'blimp' ? 2.9 : 1.9) : info.mode === 'rail' ? 2.2 : info.kind === 'android' ? 1.0 : 0.55;
      const at = this.toScreen(new THREE.Vector3(x, high, z));
      if (!(Math.abs(at.x - b.tx) <= 0.5 && Math.abs(at.y - b.ty) <= 0.5)) {
        b.tx = at.x;
        b.ty = at.y;
        b.tag.style.left = `${at.x}px`;
        b.tag.style.top = `${at.y}px`;
      }
      if (b.tag.title !== info.label) {
        b.tag.className = `s3-person robot ${info.kind}`;
        b.tag.title = info.label;
        b.tag.setAttribute('aria-label', info.label);
      }
    }
    for (const [key, b] of this.bots) {
      if (seen.has(key)) continue;
      this.crewGroup.remove(b.model.root);
      b.tag.remove();
      this.bots.delete(key);
    }
  }

  /** The layer's parts: the tags over the figures, then the servicers' day. The figures themselves are in the scene. */
  private layoutStaff() {
    const layer = this.staffLayer;
    if (!layer) return;
    this.clearPeople();
    layer.replaceChildren();
    this.panelKey = '';
    if (!this.staffShown || !this.staffing || !this.route.length || this.path.length < 2) return;
    const tags = document.createElement('div');
    tags.className = 's3-staff-moving';
    const panel = document.createElement('div');
    panel.className = 's3-crew-day';
    if (!(this.staffing.crew.servicer ?? 0)) panel.hidden = true;
    layer.append(tags, panel);
  }

  /** The stations (route indexes) with a set on them right now. */
  private busyStations(): Set<number> {
    const busy = new Set<number>();
    const lot = this.lot;
    if (!lot) return busy;
    const n = this.built.length;
    for (let j = 0; j < lot.sets.length; j++) {
      const p = this.shown - j;
      if (p < 0 || p >= Math.min(n, this.exits[j] + 1)) continue;
      busy.add(this.slot[Math.floor(p)] ?? Math.floor(p));
    }
    return busy;
  }

  /**
   * Everyone on the floor this frame: each walks (by the aisles) to the station the plan gives them, faces it and
   * works it, the operators going from set to set on their stretch, the servicers to the day's machine, the managers
   * round the line.
   */
  private drawCrew(now: number, dt: number) {
    const s = this.staffing;
    const layer = this.staffLayer?.querySelector<HTMLElement>('.s3-staff-moving');
    this.crewGroup.visible = !!s && this.staffShown;
    if (!layer || !s || !this.staffShown || this.path.length < 2) return;
    const lot = this.lot;
    if (lot) this.lastJobs = lot.maintenance;
    const total = lot ? lot.sets.length + this.built.length : 1;
    // A week on the line runs Monday to Friday; between weeks the servicers stand where Friday left them.
    const day = lot ? dayOf(Math.max(0, this.shown) / total) : 4;
    const clock = this.calm ? 0 : now;
    const busy = lot ? this.busyStations() : new Set<number>();
    const crew = crewOnFloor({ route: this.route, staffing: s, busy, jobs: this.lastJobs, day, now: clock, weekOn: !!lot });
    this.drawDayPanel(servicersOn(this.route, s.crew.servicer ?? 0, this.lastJobs, day), day, !!lot);

    const xs = this.path.map((p) => p.x);
    const floor = { minX: Math.min(...xs), maxX: Math.max(...xs) };
    const place = !this.crewPlaced || this.calm;
    this.crewPlaced = true;
    this.drawRobots(now, dt, layer, busy, floor, place);
    // People at one station stand side by side, in a fixed order (by job, then number), so nobody swaps places.
    const nth = new Map<number, number>();
    const seen = new Set<string>();
    for (const info of crew) {
      seen.add(info.key);
      const k = nth.get(info.at) ?? 0;
      nth.set(info.at, k + 1);
      const m = this.path[info.at + 1];
      const spot = standSpot({ x: m.x, z: m.z }, k);
      let p = this.people.get(info.key);
      if (!p) {
        const fig = makeFigure(info.role);
        this.crewGroup.add(fig.root);
        const tag = document.createElement('span');
        layer.append(tag);
        p = { fig, walker: newWalker(spot), info, tag, seed: this.people.size, tx: NaN, ty: NaN };
        this.people.set(info.key, p);
      }
      p.info = info;
      p.walker = place ? newWalker(spot) : stepWalker(sendTo(p.walker, spot, floor), dt);
      const w = p.walker;
      p.fig.root.position.set(w.x, 0, w.z);
      p.fig.root.rotation.y = w.heading;
      // Still walking, or turning to the machine: they work once they face it.
      const facing = Math.abs(w.heading) < 0.35;
      pose(p.fig, info.task, info.busy && !w.moving && facing, w.moving, w.gait, now / 1000, p.seed, this.calm);
      if (p.fig.struck) this.burst(new THREE.Vector3(m.x, 0.45, m.z - 0.4), AMBER, 5, 0.5);
      // The tag at the top of their head: the hover area hangs down over them, a servicer's number sits on top.
      const at = this.toScreen(new THREE.Vector3(w.x, 1.0, w.z));
      // Written as "not near", so the first frame (no place yet: NaN) moves the tag too.
      if (!(Math.abs(at.x - p.tx) <= 0.5 && Math.abs(at.y - p.ty) <= 0.5)) {
        p.tx = at.x;
        p.ty = at.y;
        p.tag.style.left = `${at.x}px`;
        p.tag.style.top = `${at.y}px`;
      }
      const cls = `s3-person ${info.role}${info.role === 'servicer' ? ` ${info.task}${lot ? '' : ' resting'}` : ''}${w.moving ? ' moving' : ''}`;
      if (p.tag.className !== cls) p.tag.className = cls;
      if (p.tag.title !== info.label) {
        p.tag.title = info.label;
        p.tag.setAttribute('aria-label', info.label);
        p.tag.textContent = info.badge ? String(info.badge) : '';
      }
    }
    for (const [key, p] of this.people) {
      if (seen.has(key)) continue;
      this.crewGroup.remove(p.fig.root);
      p.tag.remove();
      this.people.delete(key);
    }
  }

  /** The panel at the top of the stage: Mon to Fri with today lit, then each servicer's job today. */
  private drawDayPanel(servicers: ReturnType<typeof servicersOn>, day: number, weekOn: boolean) {
    const panel = this.staffLayer?.querySelector<HTMLElement>('.s3-crew-day');
    if (!panel) return;
    const key = JSON.stringify([servicers.map((v) => v.tag), day, weekOn]);
    if (key === this.panelKey) return;
    this.panelKey = key;
    panel.hidden = servicers.length === 0;
    panel.replaceChildren();
    const days = document.createElement('div');
    days.className = 's3-days';
    DAY_NAMES.forEach((d, i) => {
      const el = document.createElement('span');
      el.textContent = d;
      el.className = weekOn ? (i < day ? 'done' : i === day ? 'today' : '') : 'done';
      days.append(el);
    });
    panel.append(days);
    for (const v of servicers) {
      const row = document.createElement('div');
      row.className = `s3-job ${v.kind}`;
      const what = v.tag.slice(v.tag.indexOf('·') + 2);
      // The reason in brackets is dropped on a phone, where the panel is small (styles.css).
      const cut = what.indexOf(' (');
      row.textContent = `🧰${v.servicer + 1} ${weekOn ? (cut < 0 ? what : what.slice(0, cut)) : 'between weeks'}`;
      if (weekOn && cut >= 0) {
        const why = document.createElement('span');
        why.className = 'why';
        why.textContent = what.slice(cut);
        row.append(why);
      }
      panel.append(row);
    }
  }

  private toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight };
  }

  private layoutLabels() {
    this.labels.replaceChildren();
    // Names while they fit under their stations; icons only past that (a long line, or short rows on a phone).
    const names = this.route.length <= 30 && (this.maxCols === Infinity || this.roomy);
    this.route.forEach((st, i) => {
      const at = this.toScreen(this.path[i + 1].clone().add(new THREE.Vector3(0.1, 0, 0.95)));
      const el = document.createElement('span');
      el.className = `s3-label ${st.kind}`;
      el.style.left = `${at.x}px`;
      el.style.top = `${at.y}px`;
      el.dataset.id = st.id;
      el.tabIndex = 0;
      el.textContent = names ? `${st.icon} ${st.name}` : st.icon;
      const open = () => this.onHover?.(st.id, at.x, at.y);
      el.addEventListener('mouseenter', open);
      el.addEventListener('focus', open);
      // A tap: a finger has no hover.
      el.addEventListener('click', open);
      el.addEventListener('mouseleave', () => this.onHover?.(null, 0, 0));
      el.addEventListener('blur', () => this.onHover?.(null, 0, 0));
      this.labels.append(el);
    });
    this.paintIssues();
    // The people's layer is made once the line exists; after that the tags follow the figures every frame.
    if (!this.staffLayer?.firstChild) this.layoutStaff();
    const crate = this.toScreen(this.path[this.path.length - 1].clone().add(new THREE.Vector3(0, 0, 0.9)));
    const el = document.createElement('span');
    el.className = 's3-label crate';
    el.style.left = `${crate.x}px`;
    el.style.top = `${crate.y}px`;
    el.textContent = '📦 Shipping';
    this.labels.append(el);
    if (this.fab > 0) {
      const door = this.toScreen(this.path[0].clone().add(new THREE.Vector3(0, 0, -0.9)));
      const fab = document.createElement('span');
      fab.className = 's3-label crate fab';
      fab.style.left = `${door.x}px`;
      fab.style.top = `${door.y}px`;
      fab.textContent = '💿 Wafer fab';
      fab.title = 'Sand in, chips out: the overhead rail carries them to pick and place';
      this.labels.append(fab);
    }
  }

  /** Called when the pointer or the keyboard lands on a station's label or its machine, or leaves it. */
  onHover: ((id: string | null, x: number, y: number) => void) | null = null;
  private ray = new THREE.Raycaster();

  /**
   * The station whose machine is under a point of the page (the pointer, or a tap), with where its card hangs:
   * the same place as its label's, so the card opens the same from the machine as from the name (F-042).
   */
  stationAt(clientX: number, clientY: number): { id: string; x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const groups = this.stations.map((s) => s.group);
    const i = stationUnder(this.camera, groups, clientX - r.left, clientY - r.top, r.width, r.height, this.ray);
    const st = this.route[i];
    if (!st) return null;
    const at = this.toScreen(this.path[i + 1].clone().add(new THREE.Vector3(0.1, 0, 0.95)));
    return { id: st.id, x: at.x, y: at.y };
  }
  private issues: Issues = {};

  /** Marks the stations in trouble: on their labels, and with a glow on their blocks. */
  setIssues(issues: Issues) {
    this.issues = issues;
    this.paintIssues();
  }
  private paintIssues() {
    for (const el of this.labels.querySelectorAll<HTMLElement>('[data-id]')) {
      const level = this.issues[el.dataset.id!];
      el.classList.toggle('warn', level === 'warn');
      el.classList.toggle('bad', level === 'bad');
    }
  }

  private pop(at: THREE.Vector3, text: string, cls: string) {
    if (this.pops > 28) return;
    const p = this.toScreen(at);
    const el = document.createElement('span');
    el.className = `s3-pop ${cls}`;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.textContent = text;
    this.pops++;
    el.addEventListener('animationend', () => {
      el.remove();
      this.pops--;
    });
    this.overlay.append(el);
  }

  private burst(at: THREE.Vector3, colour: number, count: number, power = 1) {
    if (this.calm) return;
    const c = new THREE.Color(colour);
    for (let k = 0; k < count; k++) {
      const i = this.pNext;
      this.pNext = (this.pNext + 1) % this.pLife.length;
      const a = Math.random() * Math.PI * 2;
      const r = (0.6 + Math.random()) * power;
      this.pPos.set([at.x, at.y + 0.3, at.z], i * 3);
      this.pVel.set([Math.cos(a) * r, 2.4 + Math.random() * 2 * power, Math.sin(a) * r], i * 3);
      // Confetti: every few sparks take another colour.
      const tint = colour === GOLD && k % 4 === 0 ? new THREE.Color().setHSL(Math.random(), 0.8, 0.6) : c;
      this.pCol.set([tint.r, tint.g, tint.b], i * 3);
      this.pLife[i] = 0.7 + Math.random() * 0.4;
    }
  }

  private setStreak(n: number) {
    this.streak = n;
    this.bestStreak = Math.max(this.bestStreak, n);
    if (n < STREAK_SHOWN) {
      this.streakEl.classList.remove('on');
      return;
    }
    this.streakEl.textContent = `×${n} streak`;
    this.streakEl.classList.add('on');
    // Restart the punch animation.
    this.streakEl.classList.remove('punch');
    void this.streakEl.offsetWidth;
    this.streakEl.classList.add('punch');
  }

  /** The point of the path for a place on the week's route: the door before it, the crate after it. */
  private at(i: number): number {
    if (i < 0) return 0;
    if (i >= this.built.length) return this.path.length - 1;
    return (this.slot[i] ?? i) + 1;
  }

  /** A set reached a station: the station answers. */
  private land(set: SetResult, k: number, now: number) {
    const st = this.built[k];
    const view = this.stations[this.slot[k]];
    if (!st || !view) return;
    view.pulse = 1;
    view.kit?.work();
    const here = this.path[this.at(k)];
    // The station that makes a part gives the set the week's option: a burst in that option's colours.
    const slot = SLOT_BY_STATION[st.id];
    if (slot && !this.calm && this.detail === 'high') {
      const id = this.look.spec[slot] ?? STANDARD[slot];
      const at = here.clone().setY(0.6);
      for (let n = 0; n < 12; n++) this.fx.spawn(OPTION_BURST[id] ?? 'glint', at, { c: OPTION_COLOURS[id] });
      if (OPTION[id] && id !== STANDARD[slot]) this.pop(here.clone().setY(1.1), OPTION[id].icon, 'part');
    }
    if (st.kind === 'test') {
      const caught = set.caughtAt === st.id;
      view.flash = 1;
      view.flashColour = caught ? RED : GREEN;
      if (caught) {
        this.sfx.fail(now);
        if (set.outcome === 'REWORKED') {
          this.pop(here, set.defectAt === st.id ? 'retest ✓' : 'reworked', 'amber');
          this.burst(here, AMBER, 8, 0.6);
        }
      }
    } else if (set.defectAt === st.id) {
      this.burst(here, RED, 5, 0.5);
    }
  }

  private leave(set: SetResult, lot: LotResult, at: THREE.Vector3, now: number) {
    if (set.outcome === 'SCRAPPED') {
      this.pop(at, `SCRAP −$${lot.unitCost.toFixed(0)}`, 'red');
      this.burst(at, RED, 16);
      this.sfx.scrap(now);
      this.shake = this.calm ? 0 : 0.22;
      this.setStreak(0);
      return;
    }
    const crate = this.path[this.path.length - 1];
    this.cratePulse = 1;
    this.setStreak(this.streak + 1);
    this.pop(crate, `+$${lot.price}`, 'gold');
    this.burst(crate, GOLD, 10 + Math.min(14, this.streak));
    this.sfx.ship(this.streak, now);
    if (this.streak > 0 && this.streak % STREAK_PARTY === 0) {
      this.pop(crate.clone().add(new THREE.Vector3(0, 1.2, 0)), `${this.streak} IN A ROW!`, 'party');
      this.burst(crate, GOLD, 60, 1.6);
      this.sfx.party();
    }
  }

  private startLot(lot: LotResult) {
    this.lot = lot;
    const index = new Map(this.built.map((s, i) => [s.id, i]));
    const n = this.built.length;
    // Where each set leaves the belt: the end, or the test that scrapped it.
    this.exits = lot.sets.map((s) => (s.outcome === 'SCRAPPED' && s.caughtAt ? (index.get(s.caughtAt) ?? n - 1) : n - 1));
    this.stageAt = stagesAlong(this.built.map((st) => st.id));
    // One view per set, with a form for each stage of this week's material.
    const forms = `${lot.material}|${JSON.stringify(this.look.spec)}`;
    if (this.formsFor !== forms) {
      for (const v of this.sets) this.scene.remove(v.group);
      this.sets = [];
      this.formsFor = forms;
    }
    while (this.sets.length < lot.sets.length) {
      const view = setView(lot.material, this.look.spec);
      this.sets.push(view);
      this.scene.add(view.group);
    }
    for (const v of this.sets) {
      v.group.visible = false;
      v.stage = -1;
      v.punch = 0;
    }
    this.lastIdx = lot.sets.map(() => -2);
    this.beat = -1;
    this.fromBeat = -1;
    this.shown = -1;
  }

  private endLot(lot: LotResult) {
    this.lot = null;
    for (const v of this.sets) v.group.visible = false;
    const mid = this.centre.clone().setY(1.5);
    this.pop(mid, `Week ${lot.lotNo}: ${lot.capital < 0 ? '−' : '+'}$${Math.abs(lot.capital).toLocaleString()}`, lot.capital < 0 ? 'week bad' : 'week');
    if (lot.escaped > 0) this.pop(this.path[this.path.length - 1], `↩ ${lot.escaped} returned −$${(lot.escaped * lot.returnCost).toLocaleString()}`, 'red');
    this.sfx.weekDone(lot.capital >= 0);
    if (lot.capital >= 0) this.burst(mid, GOLD, 40, 1.8);
  }

  frame(now: number, state: StageState) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000 || 0.016);
    this.lastFrame = now;
    this.setRoute(state.route);
    const built = state.built ?? state.route;
    const builtKey = `${this.routeKey}|${built.map((s) => s.id).join()}`;
    if (builtKey !== this.builtKey) {
      this.builtKey = builtKey;
      this.built = built;
      this.slot = slotsAlong(built, this.route);
    }

    if (state.lot !== this.lot) {
      if (this.lot) this.endLot(this.lot);
      if (state.lot) this.startLot(state.lot);
    }
    this.moveRail(now);
    const lot = this.lot;
    if (lot) {
      // Glide from the last clock value to the new one over one sim tick.
      if (state.beat !== this.beat) {
        this.fromBeat = this.shown;
        this.beat = state.beat;
        this.beatAt = now;
      }
      this.shown = this.fromBeat + (this.beat - this.fromBeat) * clamp01((now - this.beatAt) / Math.max(16, state.tickMs));
      const n = this.built.length;
      const chips = new THREE.Color(BOARD[lot.material]).lerp(new THREE.Color(0xffffff), 0.3).getHex();
      lot.sets.forEach((set, j) => {
        const view = this.sets[j];
        if (!view) return;
        const mesh = view.group;
        const p = this.shown - j;
        const last = this.exits[j];
        const scrapped = set.outcome === 'SCRAPPED';
        const end = scrapped ? last + 1.1 : n;
        // What the set passed since the last frame.
        const idx = Math.min(Math.floor(p), last);
        if (idx > this.lastIdx[j]) {
          for (let k = Math.max(this.lastIdx[j] + 1, idx - 2, 0); k <= idx; k++) this.land(set, k, now);
          this.lastIdx[j] = idx;
        }
        if (p >= end && this.lastIdx[j] < 9999) {
          this.lastIdx[j] = 9999;
          this.leave(set, lot, this.path[this.at(last)], now);
        }
        if (p <= -1 || p >= end) {
          mesh.visible = false;
          return;
        }
        mesh.visible = true;
        // In the fab it is a wafer; it crosses to the board line's door halfway through its hop off the fab's last step.
        const ii = Math.floor(p);
        const fr = p - ii;
        const crossing = this.fab > 0 && this.at(ii) <= this.fab && this.at(ii + 1) > this.fab;
        const onFab = this.fab > 0 && this.at(ii) <= this.fab && !(crossing && fr >= 0.5);
        if (onFab) {
          if (view.stage !== WAFER_STAGE) {
            view.forms.forEach((f) => (f.visible = false));
            view.wafer.visible = true;
            view.stage = WAFER_STAGE;
          }
        } else if (view.wafer.visible) view.wafer.visible = false;
        // The form it has taken: raw stock at the door, then whatever the last shaping station left it as.
        const stage = onFab ? WAFER_STAGE : (this.stageAt[Math.max(0, Math.min(Math.floor(p), last, n - 1))] ?? 0);
        if (stage !== view.stage) {
          view.forms.forEach((f, i) => (f.visible = i === stage));
          // A change of shape gets a punch, a spin and a puff of chips (not the first form, which is just arriving).
          if (view.stage >= 0) {
            view.punch = 1;
            this.burst(mesh.position, chips, 4, 0.4);
          }
          view.stage = stage;
        }
        if (view.punch > 0.001) view.punch *= Math.exp(-dt * 7);
        const punch = this.calm ? 0 : view.punch;
        const hop = this.calm ? 0 : 1;
        if (scrapped && p > last) {
          // Flung off the belt, tumbling.
          const q = p - last;
          const from = this.path[this.at(last)];
          mesh.position.set(from.x + q * 0.6, 0.45 + Math.sin(Math.min(1, q) * Math.PI) * 1.4 * hop - q * q * 0.5, from.z - q * 2.4);
          mesh.rotation.set(q * 7, q * 4, q * 5);
          mesh.scale.setScalar(Math.max(0.2, 1 - q * 0.6));
        } else {
          const i = Math.floor(p);
          let f = p - i;
          let a = this.path[this.at(i)];
          let b = this.path[this.at(i + 1)];
          // From the fab's last step to the board line: shrink away there, grow at the line's door.
          let fade = 1;
          if (crossing && this.trunkDoor) {
            if (f < 0.5) {
              b = a;
              fade = 1 - f * 2;
            } else {
              a = this.trunkDoor;
              f = (f - 0.5) * 2;
              fade = f;
            }
          }
          const shipping = i >= n - 1;
          const t = smooth(f);
          const arc = Math.sin(f * Math.PI) * (shipping ? 1.1 : 0.42) * hop;
          mesh.position.set(a.x + (b.x - a.x) * t, 0.5 + arc - (shipping ? t * 0.25 : 0), a.z + (b.z - a.z) * t);
          // Squash on landing, stretch at the top of the hop.
          const squash = hop * (f < 0.18 ? 0.3 * (1 - f / 0.18) : 0);
          const stretch = hop * Math.sin(f * Math.PI) * 0.12;
          mesh.scale.set(1 + squash * 0.5 - stretch * 0.3, 1 - squash + stretch, 1 + squash * 0.5 - stretch * 0.3);
          mesh.scale.multiplyScalar(1 + 0.4 * punch);
          if (shipping) mesh.scale.multiplyScalar(1 - Math.max(0, f - 0.6) * 1.6);
          if (fade < 1) mesh.scale.multiplyScalar(Math.max(0.02, fade));
          mesh.rotation.set(0, (shipping ? f * 3 : 0) + punch * Math.PI * 2, Math.sin(f * Math.PI * 2) * 0.08 * hop);
        }
        // A set carrying a defect has a red ring under it; a reworked one an amber ring.
        const defectAt = set.defectAt ? this.built.findIndex((st) => st.id === set.defectAt) : -1;
        const caughtAt = set.caughtAt ? this.built.findIndex((st) => st.id === set.caughtAt) : -1;
        const reworked = caughtAt >= 0 && p >= caughtAt && set.outcome === 'REWORKED';
        const faulty = defectAt >= 0 && p >= defectAt;
        view.halo.visible = reworked || faulty;
        if (view.halo.visible) view.haloMat.color.setHex(reworked ? AMBER : RED);
      });
    }

    // The machines: at full speed while a week is on the line, ticking over between weeks; still for reduced motion.
    if (!this.calm) {
      const speed = lot || state.showcase ? 1 : 0.35;
      if (state.showcase) {
        this.stations.forEach((s, i) => {
          if (Math.floor((now + i * 230) / 1500) !== Math.floor((now - dt * 1000 + i * 230) / 1500)) s.kit?.work();
        });
      }
      for (const s of this.stations) s.kit?.tick(dt, speed, this.fx);
      for (const g of this.gigas) g.tick(dt, 1, this.fx);
      this.fx.step(dt);
      const t = now / 1000;
      for (const a of this.auras) a.mat.opacity = 0.3 + 0.25 * Math.sin(t * 2 + a.phase);
      const n = this.cards.children.length;
      this.cards.children.forEach((c, i) => {
        const ang = t * 0.7 + (i / Math.max(1, n)) * Math.PI * 2;
        c.position.set(Math.cos(ang) * (0.9 + 0.12 * (i % 3)), Math.sin(t * 1.3 + i) * 0.12 + (i % 3) * 0.22, Math.sin(ang) * (0.9 + 0.12 * (i % 3)));
      });
    }
    // The gold on what has been paid for, and any celebration under way.
    for (const s of this.stations) if (s.glory) this.gloryFx.shine(s.glory, dt, now / 1000, this.calm, this.fx);
    this.gloryFx.step(dt);
    // A station in trouble glows: red and pulsing when it is failing, a steady amber when it is worn.
    this.stations.forEach((s, i) => {
      const level = this.issues[this.route[i]?.id];
      if (level === 'bad') s.base.emissive.setHex(RED).multiplyScalar(this.calm ? 0.45 : 0.3 + 0.3 * Math.sin(now / 160));
      else if (level === 'warn') s.base.emissive.setHex(AMBER).multiplyScalar(0.28);
      else s.base.emissive.setHex(0x000000);
    });
    // Everything springs back to rest.
    for (const s of this.stations) {
      if (s.pulse > 0.001) {
        s.pulse *= Math.exp(-dt * 12);
        const k = this.calm ? 0 : s.pulse;
        s.group.scale.set(1 + k * 0.1, 1 - k * 0.22, 1 + k * 0.1);
      }
      if (s.gate && s.flash > 0.001) {
        s.flash *= Math.exp(-dt * 6);
        s.gate.emissive.setHex(s.flashColour).multiplyScalar(s.flash * 1.6);
      }
    }
    if (this.cratePulse > 0.001) {
      this.cratePulse *= Math.exp(-dt * 10);
      const k = this.calm ? 0 : this.cratePulse;
      this.crate.scale.set(1 + k * 0.18, 1 - k * 0.2, 1 + k * 0.18);
    }
    let alive = false;
    for (let i = 0; i < this.pLife.length; i++) {
      if (this.pLife[i] <= 0) continue;
      alive = true;
      this.pLife[i] -= dt;
      this.pVel[i * 3 + 1] -= 9 * dt;
      for (let a = 0; a < 3; a++) this.pPos[i * 3 + a] += this.pVel[i * 3 + a] * dt;
      if (this.pLife[i] <= 0 || this.pPos[i * 3 + 1] < 0) {
        this.pLife[i] = 0;
        this.pPos[i * 3 + 1] = -999;
      }
    }
    if (alive || this.pDirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
      this.pDirty = alive;
    }
    // A short, small shake when a set is scrapped.
    this.camera.position.copy(this.centre).addScaledVector(VIEW, 60);
    if (this.shake > 0.002) {
      this.shake *= Math.exp(-dt * 14);
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    this.drawCrew(now, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private pDirty = false;

  /** Longest run of shipped sets with nothing scrapped, this run. */
  get best() {
    return this.bestStreak;
  }

  dispose() {
    // The figures share their shapes and paints across scenes (figures3d.ts): not disposed with this one.
    this.clearPeople();
    this.scene.remove(this.crewGroup);
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
  }
}

const STAFF_KEY = 'gammon-gauntlet-staff-markers';
/** Whether the people on the line are shown (on unless switched off). */
function loadStaffShown(): boolean {
  try {
    return localStorage.getItem(STAFF_KEY) !== 'off';
  } catch {
    return true;
  }
}
function storeStaffShown(on: boolean): boolean {
  try {
    localStorage.setItem(STAFF_KEY, on ? 'on' : 'off');
  } catch {
    // No storage: the choice lasts until the tab is closed.
  }
  return on;
}

/** The 3D line. `state` is read every frame; the counters and buttons are ordinary DOM on top. */
export function Stage3D(p: {
  state: StageState;
  colours: Record<Area, string>;
  shipped: number;
  scrapped: number;
  returns: number;
  /** Shown at the top left, beside the streak: the one thing to press next (Start week N). */
  action?: React.ReactNode;
  /** Shown in the bottom-left corner: the set being built. */
  preview?: React.ReactNode;
  /** Shown at the top, in the middle: the weeks the factory has survived. */
  weeks?: React.ReactNode;
  /** Stations in trouble, by id. */
  issues?: Issues;
  /** What to show in the card that opens when a station is pointed at. */
  station?: (id: string) => React.ReactNode;
  /** Who is on the line this week: operators on site, what the line needs, the crew. */
  staffing?: Staffing | null;
  /** What the plant looks like this week: the machines' Mk, the build spec, the improvements, the giga projects... */
  /** With `plant`: only what the plant cannot say (build spec, material, cards). Without: the whole look (the gallery). */
  look?: Partial<PlantLook>;
  /** The plant the machines are dressed from (plantLook.ts). */
  plant?: Plant;
  /** Fixes the detail and hides its switch (the machine gallery is always in high detail). */
  detail?: Detail;
  children?: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const overlay = useRef<HTMLDivElement | null>(null);
  const labels = useRef<HTMLDivElement | null>(null);
  const streak = useRef<HTMLDivElement | null>(null);
  const staffLayer = useRef<HTMLDivElement | null>(null);
  const [staffShown, setStaffShown] = useState(loadStaffShown);
  const [chosen, setChosen] = useState(loadDetail);
  const detail = p.detail ?? chosen;
  const scene = useRef<LineScene | null>(null);
  const state = useRef(p.state);
  state.current = p.state;
  const [sound, toggle] = useSound();
  const [failed] = useState(() => !hasWebGL());
  // The station card: opens when a label or a machine is pointed at, and stays until another station is pointed at,
  // the pointer leaves the stage, or Escape is pressed. (Nothing closes it under the pointer after a repair.)
  const [card, setCard] = useState<{ id: string; x: number; y: number } | null>(null);
  const phone = usePhone();
  const phoneWidth = phone?.width;
  const narrow = phone !== undefined;
  // On a wide window the stage is a column beside the workbench: the line folds into rows that fill it.
  const column = useColumn();
  const fabSteps = p.state.route.filter((s) => s.area === 'FAB').length;
  const colStage = !narrow && column ? columnStage(p.state.route.length, fabSteps, column) : undefined;
  const cols = phoneWidth !== undefined ? phoneCols(phoneWidth) : (colStage?.cols ?? Infinity);
  const roomy = colStage !== undefined;
  const crewPanel = staffShown && (p.staffing?.crew.servicer ?? 0) > 0;
  const lookKey = JSON.stringify(p.plant ? lookOf(p.plant, p.look) : { ...NO_LOOK, ...p.look });
  useEffect(() => {
    scene.current?.setLook(JSON.parse(lookKey) as PlantLook);
  }, [lookKey]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCard(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!canvas.current || !overlay.current || !labels.current || !streak.current) return;
    let s: LineScene;
    try {
      s = new LineScene(canvas.current, overlay.current, labels.current, streak.current, p.colours);
    } catch {
      // The scene could not start (no WebGL is reported up front): the station grid below still shows the line.
      return;
    }
    scene.current = s;
    s.setStaffLayer(staffLayer.current);
    s.setDetail(detail);
    s.setLook(JSON.parse(lookKey) as PlantLook);
    s.setCols(cols, roomy);
    s.sfx.muted = !soundOn();
    s.onHover = (id, x, y) => {
      // Label positions are inside the labels' box, which on a phone starts below the stage's top bar.
      const box = labels.current;
      // The same station again keeps the card as it is (no re-render on every move over its machine).
      if (id !== null) setCard((c) => (c?.id === id ? c : { id, x: x + (box?.offsetLeft ?? 0), y: y + (box?.offsetTop ?? 0) }));
    };
    // The machines answer the pointer like their labels: pointing at a fixture opens its card, which then stays
    // put while the pointer crosses to it, so its Repair and Service buttons can be clicked (F-042).
    const el = canvas.current;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const hit = s.stationAt(e.clientX, e.clientY);
      el.style.cursor = hit ? 'pointer' : '';
      if (hit) s.onHover?.(hit.id, hit.x, hit.y);
    };
    el.addEventListener('pointermove', onMove);
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      // Not drawn while the tab or the factory view is hidden.
      if (canvas.current?.offsetParent) s.frame(now, state.current);
    };
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => s.resize());
    ro.observe(canvas.current);
    return () => {
      el.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
      ro.disconnect();
      s.dispose();
      scene.current = null;
    };
    // The scene is built once; it reads everything else from `state` each frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (scene.current) scene.current.sfx.muted = !sound;
  }, [sound]);
  useEffect(() => {
    scene.current?.setDetail(detail);
  }, [detail]);

  // Who is on the line: laid out again when the staffing changes or the markers are switched on or off.
  const staffingKey = JSON.stringify(p.staffing ?? null);
  useEffect(() => {
    scene.current?.setStaffLayer(staffLayer.current);
    scene.current?.setStaffing(JSON.parse(staffingKey) as Staffing | null, staffShown);
  }, [staffingKey, staffShown]);
  useEffect(() => {
    scene.current?.setCols(cols, roomy);
  }, [cols, roomy]);

  const issueKey = JSON.stringify(p.issues ?? {});
  useEffect(() => {
    scene.current?.setIssues(JSON.parse(issueKey) as Issues);
  }, [issueKey]);

  return (
    // The card hangs off this outer box, not the stage, so the stage's rounded frame never clips it.
    <div
      className="stage-wrap"
      onMouseLeave={() => setCard(null)}
      // A finger has no hover to leave: a tap anywhere but on a station or its card closes the card.
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.s3-label, .s3-card')) return;
        // A tap on a machine opens its card (a finger has no hover); anywhere else closes it.
        const hit = e.target === canvas.current ? scene.current?.stationAt(e.clientX, e.clientY) : null;
        if (hit) scene.current?.onHover?.(hit.id, hit.x, hit.y);
        else setCard(null);
      }}
    >
      {card && p.station && (
        <div
          className={`s3-card ${card.y > 200 ? 'card-over' : 'card-under'}`}
          style={{ left: `clamp(160px, ${card.x}px, calc(100% - 160px))`, top: card.y }}
          role="dialog"
          aria-label="Station status"
        >
          {p.station(card.id)}
        </div>
      )}
    <div
      className={`stage3d ${narrow ? 'narrow' : ''} ${crewPanel ? 'crew' : ''}`}
      // On a phone the servicers' day gets a band of its own above the line (PHONE_CREW_PX), not a panel over it.
      style={{ height: (colStage?.height ?? stageHeight(p.state.route.length, phone, fabSteps)) + (narrow && crewPanel ? PHONE_CREW_PX : 0) }}
    >
      <canvas ref={canvas} aria-label="The production line, in 3D" />
      <div className="s3-labels" ref={labels} />
      <div className="s3-staff" ref={staffLayer} />
      <div className="s3-overlay" ref={overlay} aria-hidden />
      <div className="s3-top">
        {p.action}
        <div className="s3-streak" ref={streak} aria-hidden />
      </div>
      {p.weeks && <div className="s3-weeks">{p.weeks}</div>}
      <div className="s3-counts">
        <span className="good">
          <b>{p.shipped}</b> shipped
        </span>
        <span className="scrap">
          <b>{p.scrapped}</b> scrapped
        </span>
        <span className="bad">
          <b>{p.returns}</b> returned
        </span>
      </div>
      {p.preview && <div className="s3-preview">{p.preview}</div>}
      <div className="s3-tools">
        <button
          onClick={() => setStaffShown((v) => storeStaffShown(!v))}
          aria-pressed={staffShown}
          title="Show or hide the people on the line: operators, crew, and the servicers going from machine to machine"
        >
          {staffShown ? '👷 Hide staff' : '👷 Show staff'}
        </button>
        {!p.detail && (
          <button
            className="s3-detail"
            onClick={() => setChosen((d) => storeDetail(otherDetail(d)))}
            aria-pressed={detail === 'high'}
            title={
              detail === 'high'
                ? 'High detail: a working machine on every station, sparks and steam, giga projects behind the line. Click for low detail (plain stations, easier on a slow computer).'
                : 'Low detail: plain stations, no machines or particles. Click for high detail (a working machine on every station).'
            }
          >
            {detail === 'high' ? '✨ Detail: high' : '▫️ Detail: low'}
          </button>
        )}
        <button onClick={toggle} aria-pressed={!sound} title="Mute or unmute the game's sound (M)">
          {sound ? '🔊 Mute' : '🔇 Unmute'}
        </button>
        {p.children}
      </div>
      {failed && <p className="s3-failed">3D is not available in this browser: use Live stations & tester under the line.</p>}
    </div>
    </div>
  );
}
