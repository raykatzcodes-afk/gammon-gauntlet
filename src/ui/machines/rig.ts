// The kit every machine on the 3D line is built from (three.js): boxes, cylinders, lamps, arms, fans and gears,
// the small motions that move them (spin, bob, swing, blink) and the emitters that give off sparks, steam, chips
// and bubbles. A machine is a function that takes a Kit and builds itself (see board.ts, electronics.ts...); the
// stage ticks every kit each frame and draws the particles its emitters ask for.
//
// Where things go on a station, in the kit's own coordinates: the origin is the middle of the machine bed's top,
// x runs along the belt, -z is the back (away from the camera). The set crosses the bed along x, so the lane
// |z| < 0.3, y < 0.75 stays clear; the crew stand behind the bed (z = -0.82), so nothing reaches past z = -0.55
// and tall parts are slim posts, with the mass kept low or overhead.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Axis = 'x' | 'y' | 'z' | '-x' | '-y' | '-z';
export type FxKind = 'spark' | 'chip' | 'smoke' | 'steam' | 'fire' | 'bubble' | 'drop' | 'mist' | 'glint' | 'zap' | 'snow' | 'bit' | 'confetti';

export interface FxOpts {
  /** Colour, or a few to pick from. */
  c?: number | readonly number[];
  /** Which way it leaves, in the machine's own axes (times the kind's speed). */
  d?: readonly [number, number, number];
  /** Given off in a burst when a set lands here, not all the time. */
  work?: boolean;
}

/** What a particle of each kind does: colours, velocity, spread, gravity, life (s), size (world units), opacity, growth over its life. */
export interface FxPreset { c: readonly number[]; v: readonly [number, number, number]; sp: number; g: number; life: number; size: number; a: number; grow: number }

export const FX: Record<FxKind, FxPreset> = {
  spark: { c: [0xffd24a, 0xff8a2a, 0xffffff], v: [0, 2.2, 0], sp: 1.6, g: 9, life: 0.45, size: 0.05, a: 1, grow: -0.5 },
  chip: { c: [0xc9a36a], v: [0, 1.7, 0], sp: 1.1, g: 9, life: 0.6, size: 0.06, a: 1, grow: 0 },
  smoke: { c: [0x8a8f96, 0xa4a9af], v: [0, 0.7, 0], sp: 0.16, g: -0.25, life: 1.7, size: 0.16, a: 0.38, grow: 1.6 },
  steam: { c: [0xffffff, 0xe8f2ff], v: [0, 1, 0], sp: 0.2, g: -0.3, life: 1.1, size: 0.13, a: 0.5, grow: 1.4 },
  fire: { c: [0xffb02e, 0xff5a1f, 0xffe27a], v: [0, 1.3, 0], sp: 0.22, g: -1, life: 0.5, size: 0.13, a: 0.9, grow: -0.7 },
  bubble: { c: [0x9fe3ff, 0xd8f6ff], v: [0, 0.5, 0], sp: 0.14, g: -0.4, life: 1, size: 0.06, a: 0.8, grow: 0.3 },
  drop: { c: [0x5db7ff], v: [0, -0.2, 0], sp: 0.08, g: 7, life: 0.5, size: 0.05, a: 1, grow: 0 },
  mist: { c: [0xffffff], v: [0, -0.9, 0], sp: 0.3, g: 0.6, life: 0.5, size: 0.08, a: 0.5, grow: 1.2 },
  glint: { c: [0xffffff, 0xfff3b0], v: [0, 0.15, 0], sp: 0.25, g: 0, life: 0.35, size: 0.1, a: 1, grow: -1 },
  zap: { c: [0x8fe9ff, 0xffffff, 0xb48cff], v: [0, 0, 0], sp: 2.2, g: 0, life: 0.14, size: 0.06, a: 1, grow: 0 },
  snow: { c: [0xffffff], v: [0, -0.35, 0], sp: 0.22, g: 0.1, life: 1.6, size: 0.05, a: 0.9, grow: 0 },
  bit: { c: [0x4cff9a, 0x35e0b0], v: [0, 0.9, 0], sp: 0.1, g: 0, life: 0.8, size: 0.05, a: 1, grow: -0.4 },
  confetti: { c: [0xf5c542, 0xe2574a, 0x4cb05b, 0x3b8bea, 0xff6fb1], v: [0, 2.4, 0], sp: 1.3, g: 6, life: 0.9, size: 0.06, a: 1, grow: 0 },
};

/** Where the particles go: the stage owns the buffers. `d` is in world axes by the time it gets here. */
export interface FxSink {
  spawn(kind: FxKind, at: THREE.Vector3, o?: FxOpts): void;
}

// ---- colours every machine shares ----
export const STEEL = 0x8d96a0, DARK = 0x2b2f36, IRON = 0x4a5059, WHITE = 0xeceff1, RED = 0xe2574a, GREEN = 0x4cb05b, BLUE = 0x3b8bea;
export const YEL = 0xf5c542, ORANGE = 0xf08a2c, WOOD = 0x9a6a3a, CYAN = 0x35d6e0, PURPLE = 0x9b6cff, PINK = 0xff6fb1, BRASS = 0xc9a23a, BLACK = 0x17191c;

// ---- shapes and paints, made once and shared by every machine ----
const BOX = new THREE.BoxGeometry(1, 1, 1);
const BALL = new THREE.SphereGeometry(1, 14, 10);
const CONE = new THREE.ConeGeometry(1, 1, 14);
/** One lamp of a row of LEDs: few sides, there are a lot of them. */
const LED = new THREE.SphereGeometry(1, 8, 6);
const cyls = new Map<number, THREE.CylinderGeometry>();
const cylGeo = (ratio: number) => {
  const k = Math.round(ratio * 20) / 20;
  let g = cyls.get(k);
  if (!g) cyls.set(k, (g = new THREE.CylinderGeometry(k, 1, 1, 18)));
  return g;
};
const tori = new Map<string, THREE.TorusGeometry>();
const torusGeo = (ratio: number, arc: number) => {
  const key = `${Math.round(ratio * 50)}|${Math.round(arc * 20)}`;
  let g = tori.get(key);
  if (!g) tori.set(key, (g = new THREE.TorusGeometry(1, Math.round(ratio * 50) / 50, 8, 28, arc)));
  return g;
};

export type Paint = number | THREE.Material;
const paints = new Map<string, THREE.MeshStandardMaterial>();
const paint = (key: string, make: () => THREE.MeshStandardMaterial) => {
  let m = paints.get(key);
  if (!m) {
    paints.set(key, (m = make()));
    // A shared paint: parts painted with one can be merged with their neighbours (Kit.bake).
    m.userData.shared = key[0];
  }
  return m;
};
/** What the merged parts of a machine are painted with: their colours are in the shape itself. */
const BAKED = {
  c: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  m: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.7 }),
  g: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
const bakedGlass = new Map<number, THREE.MeshStandardMaterial>();
const glassAt = (o: number) => {
  let m = bakedGlass.get(o);
  if (!m) bakedGlass.set(o, (m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: o, roughness: 0.1, depthWrite: false })));
  return m;
};
/** Plain paint. */
export const C = (c: number) => paint(`c${c}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
/** Bare or polished metal. */
export const MET = (c: number) => paint(`m${c}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.7 }));
/** Something that gives off light. */
export const GLOW = (c: number, k = 1.5) => paint(`g${c}|${k}`, () => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.4 }));
/** Glass, a liquid, a film. */
export const GLASS = (c: number, o = 0.32) =>
  paint(`s${c}|${o}`, () => new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: o, roughness: 0.1, depthWrite: false }));
/** The paint of a lamp or a panel, to change its light by hand. */
export const lit = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;
const mat = (p: Paint) => (typeof p === 'number' ? C(p) : p);

/** An emoji as a small sign that always faces the camera: the icon the shop shows for the thing. */
const signs = new Map<string, THREE.SpriteMaterial>();
export function signPaint(emoji: string): THREE.SpriteMaterial {
  let m = signs.get(emoji);
  if (m) return m;
  m = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    if (g) {
      g.font = '72px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(emoji, 48, 54);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      m.map = t;
    }
  }
  signs.set(emoji, m);
  return m;
}

const DIR: Record<Axis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1),
  '-x': new THREE.Vector3(-1, 0, 0), '-y': new THREE.Vector3(0, -1, 0), '-z': new THREE.Vector3(0, 0, -1),
};
const UP = DIR.y;
const plain = (a: Axis) => a.replace('-', '') as 'x' | 'y' | 'z';
const TAU = Math.PI * 2;

interface Emitter { at: THREE.Object3D; kind: FxKind; rate: number; o: FxOpts; acc: number }
export interface Arm { root: THREE.Group; a: THREE.Group; b: THREE.Group; tip: THREE.Group }

const tmp = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

export class Kit {
  /** Everything the machine is made of. */
  readonly root = new THREE.Group();
  /** The floor, seen from the bed's top (below zero). */
  readonly F: number;
  /** Half the bed's side. */
  readonly S: number;
  /** The machine's own clock (s): it runs slower while the line stands still. */
  t: number;
  /** 1 when a set has just landed here, fading to 0. */
  w = 0;
  private anims: ((t: number, w: number) => void)[] = [];
  private emitters: Emitter[] = [];

  constructor(floor = -0.38, half = 0.51, seed = 0) {
    this.F = floor;
    this.S = half;
    this.t = seed * 7.31;
  }

  private put<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
    o.position.set(x, y, z);
    this.root.add(o);
    return o;
  }
  private mesh(geo: THREE.BufferGeometry, p: Paint, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat(p));
    return this.put(m, x, y, z);
  }
  /** Only the big solid parts throw a shadow: a line of a hundred machines has thousands of small ones. */
  private shade<T extends THREE.Mesh>(m: T, size: number): T {
    m.castShadow = size >= 0.16 && !(m.material as THREE.Material).transparent;
    return m;
  }

  /** A box. */
  b(p: Paint, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
    const m = this.mesh(BOX, p, x, y, z);
    m.scale.set(w, h, d);
    return this.shade(m, Math.max(w, h, d));
  }
  /** A cylinder along `axis` (a cone's frustum when `top` is not 1: the far end's radius as a share of r). */
  c(p: Paint, r: number, h: number, x: number, y: number, z: number, axis: Axis = 'y', top = 1): THREE.Mesh {
    const m = this.mesh(cylGeo(top), p, x, y, z);
    m.scale.set(r, h, r);
    m.quaternion.setFromUnitVectors(UP, DIR[axis]);
    return this.shade(m, Math.max(r * 2, h));
  }
  /** A ball (`sy` flattens or stretches it). */
  s(p: Paint, r: number, x: number, y: number, z: number, sy = 1): THREE.Mesh {
    const m = this.mesh(BALL, p, x, y, z);
    m.scale.set(r, r * sy, r);
    return this.shade(m, r * 2);
  }
  /** A cone pointing along `axis`. */
  k(p: Paint, r: number, h: number, x: number, y: number, z: number, axis: Axis = 'y'): THREE.Mesh {
    const m = this.mesh(CONE, p, x, y, z);
    m.scale.set(r, h, r);
    m.quaternion.setFromUnitVectors(UP, DIR[axis]);
    return this.shade(m, Math.max(r * 2, h));
  }
  /** A ring round `axis` (an arc of one when `arc` is less than a turn). */
  t0(p: Paint, r: number, tube: number, x: number, y: number, z: number, axis: Axis = 'y', arc = TAU): THREE.Mesh {
    const m = this.mesh(torusGeo(tube / r, arc), p, x, y, z);
    m.scale.setScalar(r);
    m.quaternion.setFromUnitVectors(DIR.z, DIR[axis]);
    return this.shade(m, r * 2);
  }
  /** A pivot: what is added to it moves with it (its children's places are from the pivot). */
  g(x: number, y: number, z: number, ...kids: THREE.Object3D[]): THREE.Group {
    const g = this.put(new THREE.Group(), x, y, z);
    if (kids.length) g.add(...kids);
    return g;
  }
  /** A lamp with a light of its own; it blinks `hz` times a second if asked. */
  lamp(c: number, r: number, x: number, y: number, z: number, hz = 0, phase = 0): THREE.Mesh {
    const m = this.mesh(BALL, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.4 }), x, y, z);
    m.scale.setScalar(r);
    m.castShadow = false;
    if (hz) this.blink(m, hz, phase);
    return m;
  }
  /** A lit panel facing the camera (a screen, a sign); it flickers if asked. */
  panel(c: number, w: number, h: number, x: number, y: number, z: number, hz = 0): THREE.Mesh {
    const m = this.mesh(BOX, hz ? new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.2, roughness: 0.4 }) : GLOW(c, 1.2), x, y, z);
    m.scale.set(w, h, 0.02);
    m.castShadow = false;
    if (hz) this.blink(m, hz, 0, 0.6);
    return m;
  }
  /** The shop's icon, floating. */
  sign(emoji: string, size: number, x: number, y: number, z: number): THREE.Sprite {
    const s = this.put(new THREE.Sprite(signPaint(emoji)), x, y, z);
    s.scale.setScalar(size);
    return s;
  }

  // ---- motion ----
  on(fn: (t: number, w: number) => void) {
    this.anims.push(fn);
  }
  spin(o: THREE.Object3D, axis: Axis, speed: number) {
    const a = plain(axis), sign = axis.startsWith('-') ? -1 : 1, from = o.rotation[a];
    this.on((t) => (o.rotation[a] = from + t * speed * sign));
    return o;
  }
  bob(o: THREE.Object3D, axis: Axis, amp: number, hz: number, phase = 0) {
    const a = plain(axis), from = o.position[a];
    this.on((t) => (o.position[a] = from + Math.sin(t * hz * TAU + phase) * amp));
    return o;
  }
  swing(o: THREE.Object3D, axis: Axis, amp: number, hz: number, phase = 0) {
    const a = plain(axis), from = o.rotation[a];
    this.on((t) => (o.rotation[a] = from + Math.sin(t * hz * TAU + phase) * amp));
    return o;
  }
  /** Grows and shrinks about its own size. */
  throb(o: THREE.Object3D, amp: number, hz: number, phase = 0) {
    const from = o.scale.clone();
    this.on((t) => o.scale.copy(from).multiplyScalar(1 + Math.sin(t * hz * TAU + phase) * amp));
    return o;
  }
  /** A light that goes on and off (the mesh needs a paint of its own: lamp() and panel() give one). */
  blink(m: THREE.Mesh, hz: number, phase = 0, lo = 0.1) {
    const material = m.material as THREE.MeshStandardMaterial;
    const full = material.emissiveIntensity;
    this.on((t) => (material.emissiveIntensity = full * (lo + (1 - lo) * (0.5 + 0.5 * Math.sin(t * hz * TAU + phase)))));
    return m;
  }
  /** Comes down when a set lands (a press, a stamp, a probe), by `drop`, and springs back. */
  strike(o: THREE.Object3D, drop: number, axis: Axis = 'y') {
    const a = plain(axis), from = o.position[a], sign = axis.startsWith('-') ? 1 : -1;
    this.on((_, w) => (o.position[a] = from + sign * drop * Math.sin(Math.min(1, w * 1.4) * Math.PI)));
    return o;
  }

  // ---- particles ----
  /** Gives off `rate` particles a second at a place (or `rate` at once when a set lands, with `work`). */
  fx(kind: FxKind, rate: number, x: number, y: number, z: number, o: FxOpts = {}) {
    return this.fxOn(this.put(new THREE.Object3D(), x, y, z), kind, rate, o);
  }
  /** The same from a moving part. */
  fxOn(at: THREE.Object3D, kind: FxKind, rate: number, o: FxOpts = {}) {
    this.emitters.push({ at, kind, rate, o, acc: 0 });
    return at;
  }

  // ---- parts many machines have ----
  /** A slim post from the floor at the bed's back edge, with an arm reaching over the lane: gives the pivot over the lane's middle. */
  col(p: Paint, x: number, h: number, w = 0.1): THREE.Group {
    this.b(p, w, h - this.F, w, x, (h + this.F) / 2, -0.45);
    this.b(p, w * 0.8, w * 0.8, 0.5, x, h, -0.2);
    return this.g(x, h, 0);
  }
  /** A portal over the lane: two slim posts (front and back) and a beam; gives a pivot at the beam's middle. */
  portal(p: Paint, x: number, h: number, w = 0.07): THREE.Group {
    for (const z of [-0.45, 0.45]) this.b(p, w, h, w, x, h / 2, z);
    this.b(p, w * 1.2, w * 1.2, 0.97, x, h, 0);
    return this.g(x, h, 0);
  }
  /** A low cabinet along the bed's back edge. */
  cab(p: Paint, w: number, h: number, x = 0, d = 0.16): THREE.Mesh {
    return this.b(p, w, h, d, x, h / 2, -0.41);
  }
  /** A fan: a hub and blades, turning. */
  fan(p: Paint, r: number, x: number, y: number, z: number, axis: Axis, speed: number, blades = 4): THREE.Group {
    const g = this.g(x, y, z);
    g.add(this.c(DARK, r * 0.22, r * 0.3, 0, 0, 0, 'z'));
    for (let i = 0; i < blades; i++) {
      const b = this.b(p, r * 0.36, r, 0.012, 0, 0, 0);
      const hold = this.g(0, 0, 0, b);
      b.position.set(0, r * 0.52, 0);
      b.rotation.y = 0.35;
      hold.rotation.z = (i / blades) * TAU;
      g.add(hold);
    }
    const turn = this.g(x, y, z, g);
    g.position.set(0, 0, 0);
    turn.quaternion.setFromUnitVectors(DIR.z, DIR[axis]);
    this.spin(g, 'z', speed);
    return turn;
  }
  /** A gear: a disc with teeth, turning. */
  gear(p: Paint, r: number, x: number, y: number, z: number, axis: Axis, speed: number, teeth = 8): THREE.Group {
    const g = this.g(0, 0, 0);
    g.add(this.c(p, r * 0.8, 0.05, 0, 0, 0, 'z'), this.c(DARK, r * 0.25, 0.07, 0, 0, 0, 'z'));
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * TAU;
      const tooth = this.b(p, r * 0.28, r * 0.3, 0.05, Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86, 0);
      tooth.rotation.z = a - Math.PI / 2;
      g.add(tooth);
    }
    const turn = this.g(x, y, z, g);
    turn.quaternion.setFromUnitVectors(DIR.z, DIR[axis]);
    this.spin(g, 'z', speed);
    return turn;
  }
  /** A two-jointed robot arm on a turning base. The tip is where a tool goes; `reach()` makes it work. */
  arm(p: Paint, x: number, y: number, z: number, l1 = 0.42, l2 = 0.36, w = 0.065): Arm {
    const root = this.g(x, y, z);
    root.add(this.c(DARK, w * 1.5, 0.08, 0, 0.04, 0));
    const a = this.g(0, 0.08, 0);
    root.add(a);
    a.add(this.s(DARK, w * 0.95, 0, 0, 0), this.b(p, w, l1, w, 0, l1 / 2, 0));
    const b = this.g(0, l1, 0);
    a.add(b);
    b.add(this.s(DARK, w * 0.85, 0, 0, 0), this.b(p, w * 0.8, l2, w * 0.8, 0, l2 / 2, 0));
    const tip = this.g(0, l2, 0);
    b.add(tip);
    tip.add(this.c(DARK, w * 0.6, 0.06, 0, 0.03, 0));
    a.rotation.x = 0.35;
    b.rotation.x = 1.5;
    return { root, a, b, tip };
  }
  /** Makes an arm work: it leans in and out `hz` times a second and sweeps `yaw` from side to side. */
  reach(arm: Arm, hz: number, yaw = 0.5, lean = 0.3, phase = 0) {
    const a0 = arm.a.rotation.x, b0 = arm.b.rotation.x, y0 = arm.root.rotation.y;
    this.on((t, w) => {
      const s = Math.sin(t * hz * TAU + phase);
      arm.a.rotation.x = a0 + lean * s + 0.12 * w;
      arm.b.rotation.x = b0 + lean * 1.2 * Math.sin(t * hz * TAU + phase + 1.1);
      arm.root.rotation.y = y0 + yaw * Math.sin(t * hz * TAU * 0.5 + phase);
    });
    return arm;
  }
  /**
   * A row of lamps that blink in turn. Drawn as two meshes however many lamps there are (the odd ones and the
   * even ones, each with one light of its own), so a wall of LEDs costs no more than two (F-055).
   */
  leds(n: number, c: number | readonly number[], x: number, y: number, z: number, dx: number, hz = 1.2, r = 0.022, dy = 0): THREE.Mesh[] {
    const tint = new THREE.Color();
    const m4 = new THREE.Matrix4();
    return [0, 1].flatMap((half) => {
      const geos: THREE.BufferGeometry[] = [];
      for (let i = half; i < n; i += 2) {
        const g = LED.clone().applyMatrix4(m4.makeScale(r, r, r).setPosition(x + i * dx, y + i * dy, z));
        tint.setHex(typeof c === 'number' ? c : c[i % c.length]);
        const cols = new Float32Array(g.attributes.position.count * 3);
        for (let v = 0; v < cols.length; v += 3) tint.toArray(cols, v);
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        geos.push(g);
      }
      const geo = geos.length ? mergeGeometries(geos) : null;
      if (!geo) return [];
      const material = new THREE.MeshBasicMaterial({ vertexColors: true });
      const mesh = this.put(new THREE.Mesh(geo, material), 0, 0, 0);
      this.on((t) => material.color.setScalar(0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * hz * TAU + half * Math.PI))));
      return [mesh];
    });
  }
  /** Rings that spread and fade from a point, round `axis`: radio, sound, a pulse. */
  wave(c: number, x: number, y: number, z: number, axis: Axis = 'y', hz = 0.8, n = 3, r = 0.38): THREE.Group {
    const g = this.g(x, y, z);
    const rings = Array.from({ length: n }, () => {
      const m = new THREE.Mesh(torusGeo(0.04, TAU), new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false }));
      m.quaternion.setFromUnitVectors(DIR.z, DIR[axis]);
      g.add(m);
      return m;
    });
    this.on((t) =>
      rings.forEach((m, i) => {
        const f = (t * hz + i / n) % 1;
        m.scale.setScalar(0.04 + f * r);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - f);
      }),
    );
    return g;
  }
  /** A beam of light `len` long along `axis`, flickering. */
  beam(c: number, len: number, x: number, y: number, z: number, axis: Axis = 'y', r = 0.012): THREE.Mesh {
    const m = new THREE.Mesh(cylGeo(1), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, depthWrite: false }));
    m.scale.set(r, len, r);
    m.quaternion.setFromUnitVectors(UP, DIR[axis]);
    this.put(m, x, y, z);
    this.on((t) => ((m.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.sin(t * 31 + x * 9)));
    return m;
  }
  /** A dial facing the camera, its needle swinging. */
  gauge(x: number, y: number, z: number, hz = 0.5, r = 0.07, c = RED): THREE.Group {
    const g = this.g(x, y, z);
    g.add(this.c(IRON, r * 1.15, 0.02, 0, 0, -0.006, 'z'), this.c(WHITE, r, 0.02, 0, 0, 0, 'z'));
    const needle = this.g(0, 0, 0.014, this.b(c, r * 0.14, r * 0.85, 0.008, 0, r * 0.4, 0));
    g.add(needle);
    this.on((t, w) => (needle.rotation.z = Math.sin(t * hz * TAU) * 0.9 - w * 0.6));
    return g;
  }
  /** A tank standing on the bed's back edge, with a domed top. */
  tank(p: Paint, r: number, h: number, x: number, z = -0.38, y = 0): THREE.Mesh {
    this.s(p, r, x, y + h, z, 0.45);
    return this.c(p, r, h, x, y + h / 2, z);
  }
  /** A stack of discs (checkers, wafers, coins). */
  stack(p: Paint | readonly Paint[], n: number, r: number, h: number, x: number, y: number, z: number): THREE.Group {
    const g = this.g(x, y, z);
    for (let i = 0; i < n; i++) g.add(this.c(Array.isArray(p) ? (p as Paint[])[i % (p as Paint[]).length] : (p as Paint), r, h * 0.85, 0, h * (i + 0.5), 0));
    return g;
  }
  /** A pipe from one point to another. */
  pipe(p: Paint, r: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Mesh {
    const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0);
    const m = this.mesh(cylGeo(1), p, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.scale.set(r, d.length(), r);
    this.shade(m, m.scale.y);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    return m;
  }

  /** A set landed here. */
  work() {
    this.w = 1;
    for (const e of this.emitters) if (e.o.work) e.acc += e.rate;
  }

  /** One frame: `speed` is 1 while a week is on the line and less between weeks; no sink = no particles. */
  tick(dt: number, speed: number, sink: FxSink | null) {
    this.t += dt * speed;
    this.w *= Math.exp(-dt * 4);
    for (const fn of this.anims) fn(this.t, this.w);
    if (!sink) return;
    for (const e of this.emitters) {
      if (!e.o.work) e.acc += e.rate * dt * speed;
      if (e.acc < 1) continue;
      e.at.getWorldPosition(tmp);
      let o = e.o;
      if (o.d) {
        // The machine may stand turned on the floor: its own axes to the floor's.
        const d = new THREE.Vector3(...o.d).applyQuaternion(this.root.getWorldQuaternion(tmpQ));
        o = { ...o, d: [d.x, d.y, d.z] };
      }
      for (let n = Math.min(14, Math.floor(e.acc)); n > 0; n--) sink.spawn(e.kind, tmp, o);
      e.acc %= 1;
    }
  }

  /**
   * Merges the parts that never move into a few meshes (one for each kind of paint), so a line of a hundred
   * machines is hundreds of things to draw, not ten thousand (finding F-055). What moves is found by running the
   * machine's motions at a spread of times; the merged parts stay where they were, hidden, so anything that
   * holds on to one still finds it.
   */
  bake(): number {
    if (this.baked) return 0;
    this.baked = true;
    const root = this.root;
    const all: THREE.Object3D[] = [];
    root.traverse((o) => void (o !== root && all.push(o)));
    const pose = (o: THREE.Object3D) => `${o.position.toArray()}|${o.quaternion.toArray()}|${o.scale.toArray()}|${o.visible}`;
    const t0 = this.t, w0 = this.w;
    for (const fn of this.anims) fn(t0, 0);
    const first = all.map(pose);
    const moving = new Set<THREE.Object3D>(this.emitters.map((e) => e.at));
    for (let i = 0; i < 14; i++) {
      for (const fn of this.anims) fn(t0 + 0.37 + i * 1.731 + (i % 3) * 0.119, i % 2);
      all.forEach((o, j) => pose(o) !== first[j] && moving.add(o));
    }
    this.t = t0;
    this.w = w0;
    for (const fn of this.anims) fn(t0, w0);
    const still = (o: THREE.Object3D): boolean => !moving.has(o) && (o.parent === root || !o.parent || still(o.parent));
    const lots = new Map<string, { geos: THREE.BufferGeometry[]; shadow: boolean; material: THREE.Material }>();
    const inv = new THREE.Matrix4();
    root.updateMatrixWorld(true);
    inv.copy(root.matrixWorld).invert();
    const m4 = new THREE.Matrix4();
    let merged = 0;
    for (const o of all) {
      const mesh = o as THREE.Mesh;
      const material = mesh.material as THREE.MeshStandardMaterial | undefined;
      const kind = material?.userData?.shared as 'c' | 'm' | 'g' | 's' | undefined;
      if (!mesh.isMesh || !material || !kind || !mesh.visible || !still(mesh)) continue;
      const geo = mesh.geometry.clone().applyMatrix4(m4.multiplyMatrices(inv, mesh.matrixWorld));
      geo.deleteAttribute('uv');
      const n = geo.attributes.position.count;
      const tint = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) material.color.toArray(tint, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
      const key = kind === 's' ? `s${material.opacity}` : kind;
      let lot = lots.get(key);
      if (!lot) lots.set(key, (lot = { geos: [], shadow: false, material: kind === 's' ? glassAt(material.opacity) : BAKED[kind] }));
      lot.geos.push(geo);
      lot.shadow ||= mesh.castShadow;
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      merged++;
    }
    for (const lot of lots.values()) {
      const geo = mergeGeometries(lot.geos);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, lot.material);
      mesh.castShadow = lot.shadow;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      for (const g of lot.geos) g.dispose();
    }
    return merged;
  }
  private baked = false;

  /** How many emitters and motions it has (for the tests). */
  get counts() {
    return { anims: this.anims.length, emitters: this.emitters.length };
  }
}

/** What a machine is built for: its Mk (1 to 3), the board material and build spec of the week, and its area's colour. */
export interface Ctx {
  mk: number;
  mat: string;
  /** The option picked for each part slot (points, finish, checkers, dice, hardware, lining). */
  spec: Record<string, string>;
  col: number;
}
export type Build = (k: Kit, x: Ctx) => void;
export { TAU };
