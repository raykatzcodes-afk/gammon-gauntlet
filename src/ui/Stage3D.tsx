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
import type { Area, MaterialId, Station } from '../factory/content.ts';
import type { LotResult, SetResult } from '../factory/sim.ts';
import { soundOn, useSound } from './sound.ts';
import { hasWebGL } from './webgl.ts';
import { gridFor, phoneCols, SET_STAGES, slotsAlong, stageHeight, stagesAlong } from './stageSize.ts';
import { usePhone } from './narrow.ts';
import { dayOf, managersAt, operatorsAt, servicersOn, STAFF_ICON, staffPlan, type StaffMarker, type Staffing } from './staffPlan.ts';
import { DAY_NAMES } from '../factory/content.ts';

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
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  stage: number;
  punch: number;
}

/** Shapes shared by every set (built once). */
const GEO = {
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
  closed: new THREE.BoxGeometry(0.38, 0.24, 0.5),
  seam: new THREE.BoxGeometry(0.385, 0.012, 0.505),
  handle: new THREE.BoxGeometry(0.03, 0.03, 0.16),
  carton: new THREE.BoxGeometry(0.56, 0.32, 0.56),
  tape: new THREE.BoxGeometry(0.565, 0.325, 0.09),
  label: new THREE.PlaneGeometry(0.2, 0.13),
  halo: new THREE.RingGeometry(0.36, 0.5, 28),
};

/** The playing field as a picture: the 24 points, carved only, then painted, then with the lining in. */
function fieldTexture(material: MaterialId, mode: 'carved' | 'painted' | 'lined'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 168;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(BOARD[material]);
  const hex = (col: THREE.Color) => `#${col.getHexString()}`;
  const field = mode === 'lined' ? '#2a6a3c' : hex(base.clone().multiplyScalar(0.72));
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
        g.fillStyle = (i + (topRow ? 0 : 1)) % 2 ? '#a8241c' : '#f0e6d2';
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
const KITS = new Map<MaterialId, ReturnType<typeof makeKit>>();
function makeKit(material: MaterialId) {
  const colour = new THREE.Color(BOARD[material]).lerp(new THREE.Color(0xffffff), 0.12);
  const metal = material === 'metal' ? 0.85 : 0;
  const std = (opts: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(opts);
  return {
    raw: std({ color: material === 'plastic' || material === 'metal' ? colour : colour.clone().multiplyScalar(0.62), roughness: 0.9, metalness: metal }),
    rawEnd: std({ color: colour.clone().lerp(new THREE.Color(0xffffff), 0.35), roughness: 0.8 }),
    body: std({ color: colour, roughness: 0.75, metalness: metal }),
    pocket: std({ color: colour.clone().multiplyScalar(0.62), roughness: 0.9, metalness: metal }),
    gloss: std({ color: colour, roughness: 0.22, metalness: metal }),
    carved: std({ map: fieldTexture(material, 'carved'), roughness: 0.85 }),
    painted: std({ map: fieldTexture(material, 'painted'), roughness: 0.7 }),
    lacquered: std({ map: fieldTexture(material, 'painted'), roughness: 0.15 }),
    lined: std({ map: fieldTexture(material, 'lined'), roughness: 0.95 }),
    light: std({ color: 0xf4f0e6, roughness: 0.3 }),
    dark: std({ color: 0x1f1d1a, roughness: 0.3 }),
    brass: std({ color: 0xc9a23a, roughness: 0.3, metalness: 1 }),
    carton: std({ color: 0xb98a4a, roughness: 0.9 }),
    tape: std({ color: 0xe9dfc8, roughness: 0.6 }),
    label: std({ color: 0xffffff, roughness: 0.8 }),
    seam: std({ color: 0x1c1a17, roughness: 0.8 }),
  };
}

/** Builds one set: its eleven forms (see SET_STAGES), all hidden, and its ring. */
function setView(material: MaterialId): SetView {
  let kit = KITS.get(material);
  if (!kit) KITS.set(material, (kit = makeKit(material)));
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
  };
  const hardware = (g: THREE.Group) => {
    for (const z of [-0.14, 0.14]) add(g, GEO.hinge, K.brass, 0, 0.075, z, false).rotation.x = Math.PI / 2;
    add(g, GEO.latch, K.brass, 0.37, 0.01, 0, false);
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
  group.visible = false;
  return { group, forms, halo, haloMat, stage: -1, punch: 0 };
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
  weekDone(good: boolean) {
    (good ? [0, 7, 12] : [0, -3]).forEach((s, i) => this.tone(330 * 2 ** (s / 12), 0.3, 'sine', 0.09, i * 0.09));
  }
}

export type Issues = Record<string, 'warn' | 'bad'>;

interface StationView {
  group: THREE.Group;
  base: THREE.MeshStandardMaterial;
  gate: THREE.MeshStandardMaterial | null;
  pulse: number;
  flash: number;
  flashColour: number;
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
  private formsFor: MaterialId | null = null;
  private stageAt: number[] = [];
  private crate = new THREE.Group();
  private cratePulse = 0;
  private points: THREE.Points;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pVel: Float32Array;
  private pLife: Float32Array;
  private pNext = 0;
  private routeKey = '';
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
    this.scene.add(floor, this.stationsGroup, this.crate);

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
    this.scene.add(this.points);
  }

  private sun: THREE.DirectionalLight;

  private stationPos(i: number, cols: number): THREE.Vector3 {
    const row = Math.floor(i / cols);
    const c = i % cols;
    return new THREE.Vector3((row % 2 === 0 ? c : cols - 1 - c) * DX, 0, row * DZ);
  }

  /** Builds the stations, the belt and the crate for a route. */
  /** Stations in a row at most: short rows on a phone (setPhoneWidth). */
  private maxCols = Infinity;
  setPhoneWidth(width: number | undefined) {
    const cols = width === undefined ? Infinity : phoneCols(width);
    if (cols === this.maxCols) return;
    this.maxCols = cols;
    // Lay the line out again in the new rows.
    const route = this.route;
    this.routeKey = '';
    if (route.length) this.setRoute(route);
  }

  setRoute(route: readonly Station[]) {
    const key = `${route.map((s) => s.id).join()}|${this.maxCols}`;
    if (key === this.routeKey) return;
    this.routeKey = key;
    this.route = route;
    this.stationsGroup.clear();
    this.stations = [];
    const n = route.length;
    const { cols, rows } = gridFor(n, this.maxCols);
    const pos = route.map((_, i) => this.stationPos(i, cols));
    const lastRowReversed = (rows - 1) % 2 === 1;
    const entrance = pos[0].clone().add(new THREE.Vector3(-DX, 0, 0));
    const exit = pos[n - 1].clone().add(new THREE.Vector3(lastRowReversed ? -DX : DX, 0, 0));
    this.path = [entrance, ...pos, exit];
    this.crate.position.copy(exit);

    const beltMat = new THREE.MeshStandardMaterial({ color: 0x33363d, roughness: 0.85 });
    for (let i = 0; i < this.path.length - 1; i++) {
      const a = this.path[i];
      const b = this.path[i + 1];
      const len = a.distanceTo(b);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.5), beltMat);
      belt.position.copy(a).lerp(b, 0.5).setY(0.03);
      belt.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      belt.receiveShadow = true;
      this.stationsGroup.add(belt);
    }

    route.forEach((st, i) => {
      const group = new THREE.Group();
      group.position.copy(pos[i]);
      // Process stations wear their area's colour; test stations are dark with a bright gate; aids are small and grey.
      const area = new THREE.Color(this.colours[st.area]);
      const colour = st.kind === 'test' ? new THREE.Color(0x2f3640) : st.kind === 'aid' ? area.clone().lerp(new THREE.Color(0x9a9a9a), 0.6) : area;
      const size = st.kind === 'aid' ? 0.62 : 1.02;
      const height = st.kind === 'aid' ? 0.22 : 0.34;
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
      let gate: THREE.MeshStandardMaterial | null = null;
      if (st.kind === 'test') {
        // A test station is a gate the set passes under; it lights up with the verdict.
        gate = new THREE.MeshStandardMaterial({ color: 0xe8eef5, emissive: 0x000000, roughness: 0.3 });
        const post = new THREE.BoxGeometry(0.1, 1.0, 0.1);
        for (const z of [-0.46, 0.46]) {
          const p = new THREE.Mesh(post, gate);
          p.position.set(0, 0.84, z);
          p.castShadow = true;
          group.add(p);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 1.02), gate);
        lintel.position.set(0, 1.38, 0);
        lintel.castShadow = true;
        group.add(lintel);
      }
      this.stationsGroup.add(group);
      this.stations.push({ group, base: baseMat, gate, pulse: 0, flash: 0, flashColour: GREEN });
    });

    const min = new THREE.Vector3(Infinity, 0, Infinity);
    const max = new THREE.Vector3(-Infinity, 0, -Infinity);
    for (const p of this.path) {
      min.min(p);
      max.max(p);
    }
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
      for (const z of [min.z - 1, max.z + 2.4]) {
        for (const y of [0, 1.9]) {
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
    this.layoutLabels();
  }

  // ---- the staff on the line (staffPlan.ts) ----
  private staffLayer: HTMLElement | null = null;
  private staffing: Staffing | null = null;
  private staffShown = true;
  /** The servicers' and managers' places last drawn, so the page is only touched when someone moves. */
  private movingKey = '';
  /** The week's jobs and its last day, kept after the week ends so the servicers stay where they finished. */
  private lastJobs: LotResult['maintenance'] = [];

  /** Where the staff markers go (a layer over the line, like the labels). */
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

  /** The screen point beside a station of the drawn line (its back corner), where the people at it stand. */
  private staffPoint(i: number) {
    return this.toScreen(this.path[i + 1].clone().add(new THREE.Vector3(-0.2, 0.55, -0.45)));
  }

  /** A marker: the role's icon, the line about them as its tooltip. `n` of `of` at one station are set side by side. */
  private staffEl(m: StaffMarker, n: number, of: number, extra = ''): HTMLElement {
    const p = this.staffPoint(m.at);
    const el = document.createElement('span');
    el.className = `s3-person ${m.role} ${extra}`.trim();
    el.style.left = `${p.x + (n - (of - 1) / 2) * 15}px`;
    el.style.top = `${p.y}px`;
    el.title = m.label;
    el.setAttribute('aria-label', m.label);
    el.textContent = STAFF_ICON[m.role];
    return el;
  }

  /** The people who stay put all week; the moving ones are drawn each frame (drawMoving). */
  private layoutStaff() {
    const layer = this.staffLayer;
    if (!layer) return;
    layer.replaceChildren();
    this.movingKey = '';
    if (!this.staffShown || !this.staffing || !this.route.length || this.path.length < 2) return;
    const fixed = document.createElement('div');
    fixed.className = 's3-staff-fixed';
    // Operators go with the sets (drawMoving); the others stay at their stations all week.
    const plan = staffPlan(this.route, this.staffing).filter((m) => m.role !== 'operator');
    const at = new Map<number, StaffMarker[]>();
    for (const m of plan) at.set(m.at, [...(at.get(m.at) ?? []), m]);
    for (const list of at.values()) list.forEach((m, i) => fixed.append(this.staffEl(m, i, list.length)));
    const moving = document.createElement('div');
    moving.className = 's3-staff-moving';
    // The servicers' week in words: the days, today lit, and each one's job today.
    const panel = document.createElement('div');
    panel.className = 's3-crew-day';
    if (!(this.staffing.crew.servicer ?? 0)) panel.hidden = true;
    layer.append(fixed, moving, panel);
    this.drawMoving(performance.now());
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

  /** Operators (with the sets on their stretch), servicers (one machine a day) and managers (walking the line). */
  private drawMoving(now: number) {
    const layer = this.staffLayer?.querySelector<HTMLElement>('.s3-staff-moving');
    const s = this.staffing;
    if (!layer || !s || !this.staffShown) return;
    const lot = this.lot;
    if (lot) this.lastJobs = lot.maintenance;
    const total = lot ? lot.sets.length + this.built.length : 1;
    // A week on the line runs Monday to Friday; between weeks the servicers stand where Friday left them.
    const day = lot ? dayOf(Math.max(0, this.shown) / total) : 4;
    const servicers = servicersOn(this.route, s.crew.servicer ?? 0, this.lastJobs, day);
    const managers = managersAt(this.route, s.crew.manager ?? 0, this.calm ? 0 : now);
    const operators = operatorsAt(
      staffPlan(this.route, s).filter((m) => m.role === 'operator'),
      lot ? this.busyStations() : new Set(),
      this.calm ? 0 : now,
    );
    const key = JSON.stringify([servicers.map((v) => [v.at, v.tag]), managers.map((m) => m.at), operators.map((o) => [o.at, o.working]), !!lot]);
    if (key === this.movingKey) return;
    this.movingKey = key;
    this.drawDayPanel(servicers, day, !!lot);
    // Each person keeps their element, so moving is a jump across the line, not a new marker.
    const els = [...layer.children] as HTMLElement[];
    const want = servicers.length + managers.length + operators.length;
    while (els.length < want) {
      const el = document.createElement('span');
      layer.append(el);
      els.push(el);
    }
    while (els.length > want) els.pop()!.remove();
    servicers.forEach((v, i) => {
      const el = els[i];
      const p = this.staffPoint(v.at);
      const moved = el.dataset.at !== String(v.at);
      el.className = `s3-person servicer ${v.kind}${lot ? '' : ' resting'}`;
      el.style.left = `${p.x + 9}px`;
      el.style.top = `${p.y - 16}px`;
      el.title = v.label;
      el.setAttribute('aria-label', v.label);
      el.dataset.at = String(v.at);
      el.innerHTML = '';
      el.append(STAFF_ICON.servicer);
      // Numbered, so each can be followed from machine to machine and found in the panel.
      const badge = document.createElement('span');
      badge.className = 's3-badge';
      badge.textContent = String(v.servicer + 1);
      el.append(badge);
      // A hop each time they go to the next machine.
      if (moved && !this.calm) {
        el.classList.remove('hop');
        void el.offsetWidth;
        el.classList.add('hop');
      }
    });
    managers.forEach((m, j) => {
      const el = els[servicers.length + j];
      const p = this.staffPoint(m.at);
      el.className = 's3-person manager walking';
      el.style.left = `${p.x - 12}px`;
      el.style.top = `${p.y - 14}px`;
      el.title = m.label;
      el.setAttribute('aria-label', m.label);
      el.textContent = STAFF_ICON.manager;
    });
    // Operators side by side where two share a station.
    const sharing = new Map<number, number>();
    operators.forEach((o, j) => {
      const el = els[servicers.length + managers.length + j];
      const p = this.staffPoint(o.at);
      const nth = sharing.get(o.at) ?? 0;
      sharing.set(o.at, nth + 1);
      const moved = el.dataset.at !== String(o.at);
      el.className = `s3-person operator walking${o.working ? ' working' : ' waiting'}`;
      el.style.left = `${p.x - 4 + nth * 16}px`;
      el.style.top = `${p.y + 2}px`;
      el.title = o.working ? `${o.label} (working at ${this.route[o.at].name})` : `${o.label} (waiting for sets)`;
      el.setAttribute('aria-label', el.title);
      el.dataset.at = String(o.at);
      el.textContent = STAFF_ICON.operator;
      if (moved && !this.calm && o.working) {
        el.classList.remove('hop');
        void el.offsetWidth;
        el.classList.add('hop');
      }
    });
  }

  /** The panel at the top of the stage: Mon to Fri with today lit, then each servicer's job today. */
  private drawDayPanel(servicers: ReturnType<typeof servicersOn>, day: number, weekOn: boolean) {
    const panel = this.staffLayer?.querySelector<HTMLElement>('.s3-crew-day');
    if (!panel) return;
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
    const names = this.route.length <= 30 && this.maxCols === Infinity;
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
    this.layoutStaff();
    const crate = this.toScreen(this.path[this.path.length - 1].clone().add(new THREE.Vector3(0, 0, 0.9)));
    const el = document.createElement('span');
    el.className = 's3-label crate';
    el.style.left = `${crate.x}px`;
    el.style.top = `${crate.y}px`;
    el.textContent = '📦 Shipping';
    this.labels.append(el);
  }

  /** Called when the pointer or the keyboard lands on a station's label, or leaves it. */
  onHover: ((id: string | null, x: number, y: number) => void) | null = null;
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
    const here = this.path[this.at(k)];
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
    if (this.formsFor !== lot.material) {
      for (const v of this.sets) this.scene.remove(v.group);
      this.sets = [];
      this.formsFor = lot.material;
    }
    while (this.sets.length < lot.sets.length) {
      const view = setView(lot.material);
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
        // The form it has taken: raw stock at the door, then whatever the last shaping station left it as.
        const stage = this.stageAt[Math.max(0, Math.min(Math.floor(p), last, n - 1))] ?? 0;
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
          const f = p - i;
          const a = this.path[this.at(i)];
          const b = this.path[this.at(i + 1)];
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
    this.renderer.render(this.scene, this.camera);
    this.drawMoving(now);
  }

  private pDirty = false;

  /** Longest run of shipped sets with nothing scrapped, this run. */
  get best() {
    return this.bestStreak;
  }

  dispose() {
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
  /** Stations in trouble, by id. */
  issues?: Issues;
  /** What to show in the card that opens when a station is pointed at. */
  station?: (id: string) => React.ReactNode;
  /** Who is on the line this week: operators on site, what the line needs, the crew. */
  staffing?: Staffing | null;
  children?: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const overlay = useRef<HTMLDivElement | null>(null);
  const labels = useRef<HTMLDivElement | null>(null);
  const streak = useRef<HTMLDivElement | null>(null);
  const staffLayer = useRef<HTMLDivElement | null>(null);
  const [staffShown, setStaffShown] = useState(loadStaffShown);
  const scene = useRef<LineScene | null>(null);
  const state = useRef(p.state);
  state.current = p.state;
  const [sound, toggle] = useSound();
  const [failed] = useState(() => !hasWebGL());
  // The station card: opens when a label is pointed at, and stays until another station is pointed at,
  // the pointer leaves the stage, or Escape is pressed. (Nothing closes it under the pointer after a repair.)
  const [card, setCard] = useState<{ id: string; x: number; y: number } | null>(null);
  const phone = usePhone();
  const phoneWidth = phone?.width;
  const narrow = phone !== undefined;
  const crewPanel = staffShown && (p.staffing?.crew.servicer ?? 0) > 0;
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
    s.setPhoneWidth(phoneWidth);
    s.sfx.muted = !soundOn();
    s.onHover = (id, x, y) => {
      // Label positions are inside the labels' box, which on a phone starts below the stage's top bar.
      const box = labels.current;
      if (id !== null) setCard({ id, x: x + (box?.offsetLeft ?? 0), y: y + (box?.offsetTop ?? 0) });
    };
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

  // Who is on the line: laid out again when the staffing changes or the markers are switched on or off.
  const staffingKey = JSON.stringify(p.staffing ?? null);
  useEffect(() => {
    scene.current?.setStaffLayer(staffLayer.current);
    scene.current?.setStaffing(JSON.parse(staffingKey) as Staffing | null, staffShown);
  }, [staffingKey, staffShown]);
  useEffect(() => {
    scene.current?.setPhoneWidth(phoneWidth);
  }, [phoneWidth]);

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
        if (!(e.target as HTMLElement).closest('.s3-label, .s3-card')) setCard(null);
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
      style={{ height: stageHeight(p.state.route.length, phone) + (narrow && crewPanel ? PHONE_CREW_PX : 0) }}
    >
      <canvas ref={canvas} aria-label="The production line, in 3D" />
      <div className="s3-labels" ref={labels} />
      <div className="s3-staff" ref={staffLayer} />
      <div className="s3-overlay" ref={overlay} aria-hidden />
      <div className="s3-top">
        {p.action}
        <div className="s3-streak" ref={streak} aria-hidden />
      </div>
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
        <button onClick={toggle} aria-pressed={!sound} title="Mute or unmute the game's sound (M)">
          {sound ? '🔊 Mute' : '🔇 Unmute'}
        </button>
        {p.children}
      </div>
      {failed && <p className="s3-failed">3D is not available in this browser: use Stations live under the line.</p>}
    </div>
    </div>
  );
}
