// Glory on the 3D line (three.js): a station that has had money spent on it (src/factory/glory.ts) wears a gold
// trim round its bed, brighter the more it is worth; past a third of the scale it stands in a turning gold halo,
// past half it gives off glints, and near the top a pillar of light stands over it. When something new is
// installed the station celebrates, scaled by what the thing cost: rings spread over the floor, confetti flies,
// a beam goes up, and the trim flares and settles back over a few seconds.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Particles } from './machines/particles.ts';

const GOLD = 0xf5c542;
const PALE = 0xfff3b0;
const GOLDS = [GOLD, PALE, 0xffd24a] as const;

/** Where each sign of glory starts, on the 0..1 scale. */
export const HALO_FROM = 0.3;
export const GLINTS_FROM = 0.45;
export const PILLAR_FROM = 0.75;

/** A station's glory, as drawn. */
export interface GloryView {
  g: number;
  at: THREE.Vector3;
  half: number;
  top: number;
  trim: THREE.MeshStandardMaterial;
  halo: THREE.Mesh | null;
  pillar: THREE.MeshBasicMaterial | null;
  /** 1 when something was just installed here, fading to 0. */
  install: number;
  phase: number;
}

/** What a celebration is made of, for a price's glory (0..1): more of everything as the price climbs. */
export function celebration(power: number): { rings: number; reach: number; confetti: number; glints: number; beam: boolean; encore: boolean; fountain: number; notes: number; thud: boolean } {
  const p = Math.max(0, Math.min(1, power));
  return {
    rings: 1 + Math.round(p * 4),
    reach: 1.3 + p * 3.2,
    confetti: Math.round(6 + p * 70),
    glints: Math.round(8 + p * 40),
    beam: p >= 0.4,
    encore: p >= 0.6,
    fountain: p >= 0.8 ? Math.round(20 + (p - 0.8) * 200) : 0,
    notes: 2 + Math.round(p * 5),
    thud: p >= 0.6,
  };
}

const frames = new Map<number, THREE.BufferGeometry>();
/** A flat band round a bed of this size. */
function frameGeo(size: number): THREE.BufferGeometry {
  let geo = frames.get(size);
  if (geo) return geo;
  const o = size / 2 + 0.035, i = size / 2 - 0.02;
  const shape = new THREE.Shape([new THREE.Vector2(-o, -o), new THREE.Vector2(o, -o), new THREE.Vector2(o, o), new THREE.Vector2(-o, o)]);
  shape.holes.push(new THREE.Path([new THREE.Vector2(-i, -i), new THREE.Vector2(-i, i), new THREE.Vector2(i, i), new THREE.Vector2(i, -i)]));
  geo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  frames.set(size, geo);
  return geo;
}

/** A broken ring lying on the floor (radius 1): the gaps show it turning. */
const HALO = (() => {
  const arcs = Array.from({ length: 8 }, (_, k) => new THREE.RingGeometry(0.93, 1, 10, 1, (k / 8) * Math.PI * 2, (Math.PI * 2) / 8 - 0.16));
  const inner = new THREE.RingGeometry(0.86, 0.875, 48);
  const geo = mergeGeometries([...arcs, inner])!;
  geo.rotateX(-Math.PI / 2);
  return geo;
})();
const WAVE = new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
const COLUMN = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0);
const glowPaint = (opacity: number) => new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

interface Wave { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; age: number; life: number; reach: number; beam: boolean }

export class Glory {
  /** The rings and beams of the celebrations, in the scene's own space. */
  readonly group = new THREE.Group();
  private waves: Wave[] = [];
  private later: { at: number; fn: () => void }[] = [];
  private clock = 0;

  /** Dresses a station's bed for its glory (nothing at 0). */
  dress(group: THREE.Group, size: number, height: number, g: number, seed: number): GloryView | null {
    if (!(g > 0)) return null;
    const trim = new THREE.MeshStandardMaterial({ color: 0xd9a92e, emissive: GOLD, emissiveIntensity: 0.2, metalness: 0.85, roughness: 0.25 });
    const band = new THREE.Mesh(frameGeo(size), trim);
    band.position.y = height - 0.03;
    group.add(band);
    let halo: THREE.Mesh | null = null;
    if (g >= HALO_FROM) {
      halo = new THREE.Mesh(HALO, glowPaint(0.3));
      halo.scale.setScalar(size * (0.74 + g * 0.2));
      halo.position.y = 0.016;
      group.add(halo);
    }
    let pillar: THREE.MeshBasicMaterial | null = null;
    if (g >= PILLAR_FROM) {
      pillar = glowPaint(0.06);
      const column = new THREE.Mesh(COLUMN, pillar);
      column.scale.set(size * 0.34, 3 + g * 2.5, size * 0.34);
      column.position.y = height;
      group.add(column);
    }
    return { g, at: group.position, half: size / 2, top: height, trim, halo, pillar, install: 0, phase: seed * 1.37 };
  }

  /** One frame of a station's glory: the trim shimmers, the halo turns, glints rise. Still when `calm`. */
  shine(v: GloryView, dt: number, t: number, calm: boolean, fx: Particles) {
    const shimmer = calm ? 1 : 0.8 + 0.2 * Math.sin(t * 1.6 + v.phase);
    v.trim.emissiveIntensity = (0.14 + 0.8 * v.g) * shimmer + v.install * 2.4;
    if (v.halo) {
      if (!calm) v.halo.rotation.y += dt * (0.2 + v.g * 0.5);
      (v.halo.material as THREE.MeshBasicMaterial).opacity = (0.12 + 0.3 * v.g) * shimmer + v.install * 0.5;
    }
    if (v.pillar) v.pillar.opacity = (0.04 + 0.08 * ((v.g - PILLAR_FROM) / (1 - PILLAR_FROM))) * shimmer + v.install * 0.2;
    if (!calm && v.g >= GLINTS_FROM && Math.random() < dt * v.g * 2.4) {
      const a = Math.random() * Math.PI * 2;
      tmp.set(v.at.x + Math.cos(a) * v.half * 1.1, v.top + Math.random() * 0.9, v.at.z + Math.sin(a) * v.half * 1.1);
      fx.spawn('glint', tmp, { c: GOLDS });
    }
    if (v.install > 0.001) v.install *= Math.exp(-dt * 0.9);
    else v.install = 0;
  }

  /** Something was installed at `at` (a station's place on the floor): celebrate, scaled by `power` (0..1). */
  celebrate(v: GloryView | null, at: THREE.Vector3, power: number, calm: boolean, fx: Particles) {
    if (v) v.install = 1;
    if (calm) return;
    const c = celebration(power);
    const here = at.clone();
    for (let i = 0; i < c.rings; i++) this.after(i * 0.17, () => this.wave(here, 0.7 + power * 0.5, c.reach * (1 - i * 0.1), false));
    if (c.beam) this.wave(here, 0.9 + power * 0.8, 2.5 + power * 5, true);
    const pop = (n: number, kind: 'confetti' | 'glint' | 'spark', y: number) => {
      for (let i = 0; i < n; i++) fx.spawn(kind, tmp.set(here.x + (Math.random() - 0.5) * 0.7, y + Math.random() * 0.5, here.z + (Math.random() - 0.5) * 0.7), kind === 'confetti' ? {} : { c: GOLDS });
    };
    pop(c.confetti, 'confetti', 0.9);
    pop(c.glints, 'glint', 0.6);
    if (c.encore) this.after(0.3, () => pop(Math.round(c.confetti * 0.7), 'confetti', 1.5));
    for (let i = 0; i < c.fountain; i += 5) this.after(0.1 + i * 0.012, () => pop(5, 'spark', 1.1));
  }

  private after(delay: number, fn: () => void) {
    this.later.push({ at: this.clock + delay, fn });
  }

  private wave(at: THREE.Vector3, life: number, reach: number, beam: boolean) {
    // The rings and beams of old celebrations are used again.
    let w = this.waves.find((x) => x.age >= x.life && x.beam === beam);
    if (!w) {
      const mat = glowPaint(0);
      w = { mesh: new THREE.Mesh(beam ? COLUMN : WAVE, mat), mat, age: 0, life, reach, beam };
      this.waves.push(w);
      this.group.add(w.mesh);
    }
    Object.assign(w, { age: 0, life, reach });
    w.mesh.position.set(at.x, beam ? 0.3 : 0.02, at.z);
    w.mesh.visible = true;
  }

  /** One frame of the celebrations under way. */
  step(dt: number) {
    this.clock += dt;
    if (this.later.length) {
      const due = this.later.filter((x) => x.at <= this.clock);
      if (due.length) {
        this.later = this.later.filter((x) => x.at > this.clock);
        for (const x of due) x.fn();
      }
    }
    for (const w of this.waves) {
      if (w.age >= w.life) continue;
      w.age += dt;
      const f = Math.min(1, w.age / w.life);
      const out = 1 - (1 - f) ** 3;
      if (w.beam) {
        w.mesh.scale.set(0.5 * (1 - f * 0.6), w.reach * out, 0.5 * (1 - f * 0.6));
        w.mat.opacity = 0.45 * (1 - f);
      } else {
        w.mesh.scale.setScalar(0.3 + w.reach * out);
        w.mat.opacity = 0.85 * (1 - f) ** 1.5;
      }
      if (f >= 1) w.mesh.visible = false;
    }
  }

  /** Rings and beams in the air (for the tests). */
  get busy() {
    return this.waves.filter((w) => w.age < w.life).length + this.later.length;
  }
}

const tmp = new THREE.Vector3();
