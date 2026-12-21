// The particles the machines give off (sparks, steam, chips, bubbles...): one cloud of round dots, each with its
// own colour, size and life. A machine's emitters ask for them through `spawn` (rig.ts FxSink); the stage steps
// and draws them.

import * as THREE from 'three';
import { FX, type FxKind, type FxOpts, type FxSink } from './rig.ts';

const colour = new THREE.Color();

export class Particles implements FxSink {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  /** For each particle: life left, whole life, size at birth, growth, opacity at birth, gravity. */
  private state: Float32Array;
  private next = 0;
  private alive = 0;
  private uniforms = { scale: { value: 100 } };
  readonly max: number;

  constructor(max = 3500) {
    this.max = max;
    this.pos = new Float32Array(max * 3).fill(-999);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.state = new Float32Array(max * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 tint;
        attribute float size;
        uniform float scale;
        varying vec4 vTint;
        void main() {
          vTint = tint;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.5, size * scale);
        }`,
      fragmentShader: `
        varying vec4 vTint;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(vTint.rgb, vTint.a * smoothstep(0.5, 0.3, d));
        }`,
    });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
  }

  /** Pixels to a world unit, so a particle keeps its size on the line however the stage is zoomed. */
  setScale(pixelsPerUnit: number) {
    this.uniforms.scale.value = pixelsPerUnit;
  }

  /** How many are in the air. */
  get count() {
    return this.alive;
  }

  spawn(kind: FxKind, at: THREE.Vector3, o: FxOpts = {}) {
    const p = FX[kind];
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const cs = o.c === undefined ? p.c : typeof o.c === 'number' ? [o.c] : o.c;
    colour.setHex(cs[Math.floor(Math.random() * cs.length)]);
    const speed = Math.hypot(p.v[0], p.v[1], p.v[2]) || 1;
    const v = o.d ? [o.d[0] * speed, o.d[1] * speed, o.d[2] * speed] : p.v;
    const r = () => (Math.random() - 0.5) * 2 * p.sp;
    this.pos.set([at.x, at.y, at.z], i * 3);
    this.vel.set([v[0] + r(), v[1] + r() * 0.6, v[2] + r()], i * 3);
    this.col.set([colour.r, colour.g, colour.b, p.a], i * 4);
    const life = p.life * (0.7 + Math.random() * 0.6);
    const size = p.size * (0.7 + Math.random() * 0.6);
    this.size[i] = size;
    this.state.set([life, life, size, p.grow, p.a, p.g], i * 6);
  }

  /** Steps every particle by dt seconds. */
  step(dt: number) {
    let alive = 0;
    const { pos, vel, state, col, size } = this;
    for (let i = 0; i < this.max; i++) {
      const s = i * 6;
      if (state[s] <= 0) continue;
      state[s] -= dt;
      const left = state[s] / state[s + 1];
      if (left <= 0 || pos[i * 3 + 1] < 0) {
        state[s] = 0;
        pos[i * 3 + 1] = -999;
        continue;
      }
      alive++;
      vel[i * 3 + 1] -= state[s + 5] * dt;
      for (let a = 0; a < 3; a++) pos[i * 3 + a] += vel[i * 3 + a] * dt;
      // Fades over the last half of its life; grows (smoke) or shrinks (a spark) over all of it.
      col[i * 4 + 3] = state[s + 4] * Math.min(1, left * 2);
      size[i] = state[s + 2] * Math.max(0.1, 1 + state[s + 3] * (1 - left));
    }
    if (alive || this.alive) {
      const a = this.points.geometry.attributes;
      a.position.needsUpdate = true;
      a.tint.needsUpdate = true;
      a.size.needsUpdate = true;
    }
    this.alive = alive;
  }
}
