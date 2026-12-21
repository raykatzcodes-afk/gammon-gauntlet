// The robots on the 3D line (three.js): one model for each of the 14 kinds, and
// `animate`, which moves their parts. The style follows the people (figures3d.ts):
// a body that bobs as it goes, limbs that swing in a gait (legs in pairs or in a
// tripod), and a working motion once it is at its machine; Astra's trial added the
// round capsule limbs and robots that circle the machine they work at (crewMotion.ts
// orbitAt). Where each one goes is crewMotion.ts; Stage3D.tsx puts them on the line.

import * as THREE from 'three';
import type { RobotKind } from './crewMotion.ts';

const std = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...extra });
const MAT = {
  white: std(0xeef0f2, { roughness: 0.35 }),
  grey: std(0x8a929c, { metalness: 0.4 }),
  dark: std(0x2b2f36),
  steel: std(0xb8c0c8, { metalness: 0.7, roughness: 0.3 }),
  yellow: std(0xf2b630),
  orange: std(0xe8742c),
  blue: std(0x2f6fd0),
  teal: std(0x1fa39a),
  red: std(0xd64236),
  green: std(0x3fae5a),
  glass: std(0x9fd6ff, { emissive: 0x2a6aa0, emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }),
  lamp: std(0xffc24a, { emissive: 0xff9a1a, emissiveIntensity: 1 }),
  eye: std(0x6ff3ff, { emissive: 0x24d4ff, emissiveIntensity: 1.2 }),
  envelope: std(0xf1ede4, { roughness: 0.7 }),
  rubber: std(0x1b1b1d, { roughness: 0.9 }),
  cable: std(0x3a3a3a),
};

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r: number, h: number, seg = 16) => new THREE.CylinderGeometry(r, r, h, seg);
const caps = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);
const ball = (r: number) => new THREE.SphereGeometry(r, 14, 10);

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
function joint(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export interface RobotModel {
  kind: RobotKind;
  root: THREE.Group;
  /** The part that bobs, sways or tilts as a whole. */
  body: THREE.Group;
  /** Named moving parts (wheels, legs, rotors, links...). */
  p: Record<string, THREE.Object3D>;
  /** Set for one frame when it does something worth a puff of particles (a weld, a drop). */
  spark: boolean;
  lastBeat: number;
}

/** A robot of a kind, facing +z, standing on the floor at the origin (flying ones carry their own height). */
export function makeRobot(kind: RobotKind): RobotModel {
  const root = new THREE.Group();
  const body = joint(root);
  const p: Record<string, THREE.Object3D> = {};
  switch (kind) {
    case 'roomba': {
      mesh(cyl(0.2, 0.07, 24), MAT.dark, body, 0, 0.05, 0);
      mesh(cyl(0.17, 0.02, 24), MAT.grey, body, 0, 0.095, 0);
      mesh(box(0.22, 0.03, 0.04), MAT.dark, body, 0, 0.06, 0.18);
      p.led = mesh(ball(0.025), MAT.eye, body, 0, 0.11, 0.08);
      p.brushL = mesh(box(0.14, 0.01, 0.02), MAT.grey, joint(body, -0.12, 0.015, 0.12));
      p.brushR = mesh(box(0.14, 0.01, 0.02), MAT.grey, joint(body, 0.12, 0.015, 0.12));
      break;
    }
    case 'beerbot': {
      // A floor robot with a keg strapped on, a tap, and a mug that sloshes as it goes.
      mesh(cyl(0.2, 0.07, 24), MAT.dark, body, 0, 0.05, 0);
      mesh(cyl(0.17, 0.02, 24), std(0xb5651d), body, 0, 0.095, 0);
      const keg = joint(body, 0, 0.1, -0.03);
      p.keg = keg;
      mesh(cyl(0.1, 0.2, 18), std(0xc9ccd2, { metalness: 0.7, roughness: 0.3 }), keg, 0, 0.1, 0);
      for (const y of [0.03, 0.17]) mesh(cyl(0.106, 0.018, 18), MAT.grey, keg, 0, y, 0);
      mesh(box(0.025, 0.07, 0.025), MAT.dark, keg, 0, 0.24, 0.05);
      mesh(box(0.025, 0.025, 0.07), MAT.dark, keg, 0, 0.2, 0.09);
      const mug = joint(body, 0.12, 0.1, 0.1);
      p.mug = mug;
      mesh(cyl(0.04, 0.08, 14), std(0xf0b429, { transparent: true, opacity: 0.85 }), mug, 0, 0.04, 0);
      mesh(cyl(0.042, 0.025, 14), MAT.white, mug, 0, 0.09, 0);
      p.led = mesh(ball(0.025), MAT.lamp, body, -0.1, 0.11, 0.12);
      break;
    }
    case 'mule': {
      mesh(box(0.32, 0.12, 0.42), MAT.white, body, 0, 0.13, 0);
      mesh(box(0.28, 0.12, 0.2), MAT.blue, body, 0, 0.25, -0.08);
      mesh(box(0.12, 0.1, 0.1), MAT.yellow, body, -0.06, 0.24, 0.12);
      mesh(box(0.1, 0.08, 0.1), MAT.red, body, 0.08, 0.23, 0.12);
      p.wheels = joint(body);
      for (const [x, z] of [[-0.17, 0.14], [0.17, 0.14], [-0.17, -0.14], [0.17, -0.14]]) mesh(cyl(0.06, 0.04).rotateZ(Math.PI / 2), MAT.rubber, joint(p.wheels, x, 0.06, z));
      p.lamp = mesh(ball(0.03), MAT.lamp, body, 0, 0.33, -0.15);
      break;
    }
    case 'agv': {
      mesh(box(0.34, 0.16, 0.36), MAT.orange, body, 0, 0.13, 0.2);
      mesh(box(0.3, 0.12, 0.14), MAT.dark, body, 0, 0.27, 0.12);
      p.beacon = mesh(cyl(0.04, 0.06), MAT.lamp, body, 0, 0.36, 0.12);
      const trailer = joint(body, 0, 0, -0.22);
      p.trailer = trailer;
      mesh(box(0.36, 0.06, 0.4), MAT.grey, trailer, 0, 0.1, -0.12);
      mesh(box(0.26, 0.16, 0.26), std(0xb98a4a), trailer, 0, 0.22, -0.12);
      mesh(box(0.04, 0.03, 0.14), MAT.dark, body, 0, 0.1, 0.0);
      break;
    }
    case 'segway': {
      p.wheel = joint(body, 0, 0.14, 0);
      mesh(cyl(0.14, 0.08, 20).rotateZ(Math.PI / 2), MAT.rubber, p.wheel);
      mesh(cyl(0.06, 0.09, 12).rotateZ(Math.PI / 2), MAT.steel, p.wheel);
      p.stem = joint(body, 0, 0.14, 0);
      mesh(cyl(0.025, 0.5), MAT.steel, p.stem, 0, 0.25, 0);
      mesh(box(0.26, 0.18, 0.18), MAT.teal, p.stem, 0, 0.56, 0);
      mesh(box(0.2, 0.02, 0.12), MAT.yellow, p.stem, 0, 0.66, 0);
      p.eye = mesh(ball(0.03), MAT.eye, p.stem, 0, 0.58, 0.09);
      break;
    }
    case 'blimp': {
      const env = mesh(ball(0.3), MAT.envelope, body, 0, 2.55, 0);
      env.scale.set(0.8, 0.75, 1.8);
      mesh(box(0.14, 0.08, 0.22), MAT.dark, body, 0, 2.27, 0.02);
      p.cam = mesh(ball(0.035), MAT.eye, body, 0, 2.21, 0.1);
      for (const [x, y, r] of [[0, 0.22, 0], [0.22, 0, Math.PI / 2], [-0.22, 0, Math.PI / 2]]) {
        const fin = mesh(box(0.02, 0.18, 0.18), MAT.red, body, x, 2.55 + y, -0.5);
        fin.rotation.z = r;
      }
      p.prop = joint(body, 0, 2.27, -0.12);
      mesh(box(0.2, 0.025, 0.01), MAT.dark, p.prop);
      break;
    }
    case 'drone': {
      mesh(box(0.16, 0.06, 0.16), MAT.dark, body, 0, 1.7, 0);
      p.cam = mesh(ball(0.035), MAT.eye, body, 0, 1.65, 0.07);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const arm = mesh(box(0.025, 0.02, 0.2), MAT.grey, body, Math.sin(a) * 0.1, 1.71, Math.cos(a) * 0.1);
        arm.rotation.y = a;
        const rotor = joint(body, Math.sin(a) * 0.19, 1.74, Math.cos(a) * 0.19);
        mesh(box(0.16, 0.006, 0.025), MAT.white, rotor);
        p[`rotor${i}`] = rotor;
      }
      break;
    }
    case 'hexapod': {
      const shell = mesh(ball(0.15), MAT.grey, body, 0, 0.24, 0);
      shell.scale.set(1.2, 0.5, 1.4);
      p.head = joint(body, 0, 0.27, 0.18);
      mesh(box(0.1, 0.06, 0.08), MAT.dark, p.head);
      mesh(ball(0.025), MAT.eye, p.head, -0.025, 0, 0.04);
      mesh(ball(0.025), MAT.eye, p.head, 0.025, 0, 0.04);
      for (let i = 0; i < 6; i++) {
        const side = i < 3 ? -1 : 1;
        const z = ((i % 3) - 1) * 0.13;
        const hip = joint(body, side * 0.13, 0.24, z);
        hip.rotation.z = side * 0.9;
        const upper = mesh(caps(0.022, 0.13), MAT.dark, hip, 0, -0.08, 0);
        upper.rotation.z = 0;
        const knee = joint(hip, 0, -0.16, 0);
        knee.rotation.z = -side * 1.5;
        mesh(caps(0.018, 0.16), MAT.steel, knee, 0, -0.09, 0);
        p[`leg${i}`] = hip;
      }
      break;
    }
    case 'dog': {
      p.torso = joint(body, 0, 0.36, 0);
      mesh(box(0.2, 0.14, 0.46), MAT.yellow, p.torso);
      mesh(box(0.18, 0.03, 0.3), MAT.dark, p.torso, 0, 0.085, -0.02);
      p.head = joint(p.torso, 0, 0.06, 0.25);
      mesh(box(0.13, 0.1, 0.14), MAT.dark, p.head, 0, 0, 0.05);
      mesh(ball(0.02), MAT.eye, p.head, -0.035, 0.01, 0.12);
      mesh(ball(0.02), MAT.eye, p.head, 0.035, 0.01, 0.12);
      p.tail = joint(p.torso, 0, 0.05, -0.23);
      mesh(caps(0.015, 0.1), MAT.dark, p.tail, 0, 0.06, -0.02).rotation.x = -0.6;
      let i = 0;
      for (const z of [0.17, -0.17]) {
        for (const x of [-0.11, 0.11]) {
          const hip = joint(p.torso, x, -0.05, z);
          mesh(caps(0.03, 0.13), MAT.dark, hip, 0, -0.08, 0);
          const knee = joint(hip, 0, -0.17, 0);
          mesh(caps(0.025, 0.12), MAT.steel, knee, 0, -0.07, 0);
          p[`leg${i++}`] = hip;
          p[`knee${i - 1}`] = knee;
        }
      }
      break;
    }
    case 'android': {
      // A biped like the people, all white shell and a glowing visor.
      p.hips = joint(body, 0, 0.42, 0);
      for (const [i, x] of [[0, -0.065], [1, 0.065]] as const) {
        const leg = joint(p.hips, x, 0, 0);
        mesh(caps(0.045, 0.28), MAT.white, leg, 0, -0.18, 0);
        mesh(box(0.09, 0.04, 0.14), MAT.dark, leg, 0, -0.39, 0.02);
        p[`leg${i}`] = leg;
      }
      mesh(caps(0.12, 0.18), MAT.white, p.hips, 0, 0.2, 0);
      mesh(box(0.2, 0.05, 0.16), MAT.dark, p.hips, 0, 0.12, 0);
      for (const [i, x] of [[0, -0.16], [1, 0.16]] as const) {
        const arm = joint(p.hips, x, 0.32, 0);
        mesh(caps(0.035, 0.2), MAT.white, arm, 0, -0.13, 0);
        mesh(ball(0.04), MAT.dark, arm, 0, -0.28, 0);
        p[`arm${i}`] = arm;
      }
      p.head = joint(p.hips, 0, 0.47, 0);
      mesh(ball(0.1), MAT.white, p.head);
      mesh(box(0.15, 0.04, 0.05), MAT.eye, p.head, 0, 0.01, 0.07);
      break;
    }
    case 'oht': {
      // A pod on a rail over the line, and the hoist it lowers.
      mesh(box(0.5, 0.04, 0.08), MAT.dark, body, 0, 2.15, 0);
      p.pod = joint(body, 0, 1.95, 0);
      mesh(box(0.3, 0.2, 0.26), MAT.white, p.pod);
      mesh(box(0.31, 0.04, 0.27), MAT.blue, p.pod, 0, -0.06, 0);
      p.lamp = mesh(ball(0.025), MAT.lamp, p.pod, 0.12, 0.08, 0.12);
      p.cable = mesh(cyl(0.008, 1, 6), MAT.cable, p.pod, 0, -0.6, 0);
      p.grip = joint(p.pod, 0, -1.1, 0);
      mesh(box(0.22, 0.05, 0.22), MAT.grey, p.grip);
      mesh(box(0.2, 0.14, 0.2), std(0x3c4a5c, { transparent: true, opacity: 0.85 }), p.grip, 0, -0.08, 0);
      break;
    }
    case 'crane': {
      // A gantry straddling the belt: two legs on wheels, a beam across, a trolley and hook.
      for (const x of [-0.75, 0.75]) {
        mesh(box(0.06, 1.75, 0.06), MAT.yellow, body, x, 0.9, -0.22);
        mesh(box(0.06, 1.75, 0.06), MAT.yellow, body, x, 0.9, 0.22);
        mesh(box(0.1, 0.06, 0.6), MAT.dark, body, x, 0.06, 0);
      }
      mesh(box(1.6, 0.1, 0.12), MAT.yellow, body, 0, 1.8, 0);
      p.trolley = joint(body, 0, 1.72, 0);
      mesh(box(0.18, 0.1, 0.18), MAT.dark, p.trolley);
      p.cable = mesh(cyl(0.008, 1, 6), MAT.cable, p.trolley, 0, -0.5, 0);
      p.hook = joint(p.trolley, 0, -0.9, 0);
      mesh(box(0.12, 0.06, 0.06), MAT.red, p.hook);
      mesh(cyl(0.02, 0.08), MAT.steel, p.hook, 0, -0.06, 0);
      break;
    }
    case 'cobot':
    case 'tender':
    case 'snake': {
      // A base, then a chain of links that ends in a gripper: two for the cobot, a column and boom for the
      // tender, and ten small ones for the snake.
      mesh(cyl(0.12, 0.08), MAT.dark, body, 0, 0.04, 0);
      const colour = kind === 'cobot' ? MAT.white : kind === 'tender' ? MAT.orange : MAT.green;
      let at: THREE.Object3D = joint(body, 0, 0.08, 0);
      p.turret = at;
      const links = kind === 'snake' ? 10 : kind === 'tender' ? 2 : 3;
      const len = kind === 'snake' ? 0.08 : kind === 'tender' ? 0.42 : 0.24;
      for (let i = 0; i < links; i++) {
        const j = joint(at, 0, i === 0 ? 0.02 : len, 0);
        mesh(kind === 'snake' ? caps(0.035 - i * 0.002, len * 0.6) : caps(0.045, len * 0.75), i % 2 ? MAT.dark : colour, j, 0, len / 2, 0);
        p[`link${i}`] = j;
        at = j;
      }
      p.grip = joint(at, 0, len, 0);
      mesh(box(0.1, 0.03, 0.05), MAT.dark, p.grip);
      mesh(box(0.02, 0.07, 0.04), MAT.steel, p.grip, -0.04, 0.04, 0);
      mesh(box(0.02, 0.07, 0.04), MAT.steel, p.grip, 0.04, 0.04, 0);
      p.lamp = mesh(ball(0.025), MAT.lamp, body, 0.08, 0.1, 0.08);
      break;
    }
  }
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });
  return { kind, root, body, p, spark: false, lastBeat: -1 };
}

export interface RobotPose {
  /** Seconds, and a per-robot seed so two robots of a kind are not in step. */
  t: number;
  seed: number;
  moving: boolean;
  /** At its station with work to do. */
  busy: boolean;
  /** How far it has travelled (wheels and legs turn with it). */
  gait: number;
  /** No motion (prefers-reduced-motion). */
  calm: boolean;
}

/** Moves a robot's parts for this moment. */
export function animate(r: RobotModel, s: RobotPose) {
  const { p } = r;
  const t = s.calm ? 0 : s.t + s.seed * 1.7;
  const g = s.calm ? 0 : s.gait;
  r.spark = false;
  const beat = (rate: number) => {
    // True once each cycle: for a spark or a puff.
    const b = Math.floor(t * rate);
    if (s.calm || b === r.lastBeat) return false;
    r.lastBeat = b;
    return true;
  };
  r.body.position.y = 0;
  r.body.rotation.set(0, 0, 0);
  switch (r.kind) {
    case 'roomba': {
      p.brushL.rotation.y = t * 14;
      p.brushR.rotation.y = -t * 14;
      (p.led as THREE.Mesh).visible = Math.sin(t * 6) > 0;
      break;
    }
    case 'beerbot': {
      // A happy wobble, and the mug sloshing.
      r.body.rotation.z = Math.sin(t * 3.1) * 0.06;
      r.body.rotation.x = Math.sin(t * 2.3) * 0.04;
      p.mug.rotation.z = Math.sin(t * 5) * 0.25;
      p.keg.rotation.y = Math.sin(t * 1.7) * 0.15;
      (p.led as THREE.Mesh).visible = Math.sin(t * 4) > 0;
      break;
    }
    case 'mule':
    case 'agv': {
      if (p.wheels) p.wheels.children.forEach((w) => (w.rotation.x = g * 2.2));
      // A little bob over the floor seams while it drives (Astra's bounce).
      r.body.position.y = s.moving ? Math.abs(Math.sin(g * 1.6)) * 0.012 : 0;
      if (p.beacon) p.beacon.rotation.y = t * 8;
      if (p.trailer) p.trailer.rotation.y = s.moving ? Math.sin(g * 0.7) * 0.12 : 0;
      if (p.lamp) (p.lamp as THREE.Mesh).visible = !s.moving || Math.sin(t * 9) > 0;
      if (!s.moving && s.busy && beat(0.6)) r.spark = true;
      break;
    }
    case 'segway': {
      p.wheel.rotation.x = g * 2.5;
      // Balancing: leans into the way it goes, and wobbles to stay up when it stops.
      p.stem.rotation.x = s.moving ? 0.22 : Math.sin(t * 3.1) * 0.08;
      (p.eye as THREE.Mesh).visible = Math.sin(t * 4) > -0.6;
      break;
    }
    case 'blimp': {
      r.body.position.y = Math.sin(t * 0.8) * 0.08;
      r.body.rotation.z = Math.sin(t * 0.6) * 0.05;
      p.prop.rotation.z = t * 20;
      p.cam.position.x = Math.sin(t * 0.9) * 0.04;
      break;
    }
    case 'drone': {
      for (let i = 0; i < 4; i++) p[`rotor${i}`].rotation.y = t * 45 * (i % 2 ? 1 : -1);
      r.body.position.y = Math.sin(t * 2.4) * 0.06;
      // Tilted forward when flying, level when it hovers to film.
      r.body.rotation.x = s.moving ? 0.25 : Math.sin(t * 1.7) * 0.04;
      break;
    }
    case 'hexapod': {
      // Tripod gait: legs 0, 2, 4 swing while 1, 3, 5 push, then the other way.
      const walk = s.moving || s.busy;
      for (let i = 0; i < 6; i++) {
        const side = i < 3 ? -1 : 1;
        const phase = (i % 2 === 0 ? 0 : Math.PI) + (s.moving ? g * 1.6 : t * 5);
        p[`leg${i}`].rotation.y = walk ? Math.sin(phase) * 0.35 : 0;
        p[`leg${i}`].rotation.z = side * (0.9 + (walk ? Math.max(0, Math.cos(phase)) * 0.25 : 0));
      }
      r.body.position.y = walk ? Math.abs(Math.sin(t * 10)) * 0.012 : 0;
      p.head.rotation.y = Math.sin(t * 1.4) * 0.6;
      break;
    }
    case 'dog': {
      // Trot: diagonal pairs (front-left with back-right) step together.
      const speed = s.moving ? g * 1.4 : s.busy ? t * 6 : 0;
      for (let i = 0; i < 4; i++) {
        const diag = i === 0 || i === 3 ? 0 : Math.PI;
        const sw = Math.sin(speed + diag);
        p[`leg${i}`].rotation.x = sw * 0.5;
        p[`knee${i}`].rotation.x = Math.max(0, -sw) * 0.7;
      }
      r.body.position.y = s.moving || s.busy ? Math.abs(Math.sin(speed)) * 0.02 : 0;
      p.tail.rotation.y = Math.sin(t * 12) * 0.6;
      // Sniffing: the head goes down to the machine and up again.
      p.head.rotation.x = s.busy && !s.moving ? 0.35 + Math.sin(t * 4) * 0.2 : 0;
      break;
    }
    case 'android': {
      if (s.moving) {
        const w = Math.sin(g);
        p.leg0.rotation.x = w * 0.6;
        p.leg1.rotation.x = -w * 0.6;
        p.arm0.rotation.x = -w * 0.5;
        p.arm1.rotation.x = w * 0.5;
        r.body.position.y = Math.abs(Math.cos(g)) * 0.02;
      } else {
        p.leg0.rotation.x = 0;
        p.leg1.rotation.x = 0;
        // At a machine: both hands working, quicker and more even than a person's.
        const k = s.busy ? 1 : 0;
        p.arm0.rotation.x = k * (-1.2 + Math.sin(t * 11) * 0.22);
        p.arm1.rotation.x = k * (-1.2 + Math.sin(t * 11 + Math.PI) * 0.22);
      }
      p.head.rotation.y = s.moving ? 0 : Math.sin(t * 0.8) * 0.4;
      break;
    }
    case 'oht': {
      // Lowers the hoist into the tool when it is there, raises it to travel.
      const down = s.busy && !s.moving ? 0.5 - 0.5 * Math.cos(Math.min(1, ((t % 3) / 3) * 2) * Math.PI) : 0;
      const drop = 0.25 + down * 0.85;
      p.grip.position.y = -drop - 0.1;
      p.cable.scale.y = drop + 0.05;
      p.cable.position.y = -(drop + 0.05) / 2;
      (p.lamp as THREE.Mesh).visible = !s.moving || Math.sin(t * 10) > 0;
      if (down > 0.98 && beat(0.34)) r.spark = true;
      break;
    }
    case 'crane': {
      // The trolley shuttles across the beam, the hook goes down and comes up with the case.
      const k = s.busy && !s.moving ? 1 : 0;
      p.trolley.position.x = k * Math.sin(t * 0.9) * 0.45;
      const drop = 0.35 + k * (0.45 + Math.sin(t * 1.8) * 0.35);
      p.hook.position.y = -drop;
      p.cable.scale.y = drop;
      p.cable.position.y = -drop / 2;
      break;
    }
    case 'cobot':
    case 'tender':
    case 'snake': {
      const k = s.busy ? 1 : 0.25;
      if (r.kind === 'cobot') {
        // Pick and place: swing to the machine, reach down, swing back.
        p.turret.rotation.y = Math.PI + Math.sin(t * 1.6) * 0.9 * k;
        p.link0.rotation.x = 0.35 + Math.sin(t * 1.6 + 0.6) * 0.3 * k;
        p.link1.rotation.x = 0.8 + Math.sin(t * 3.2) * 0.35 * k;
        p.link2.rotation.x = 0.4;
        p.grip.rotation.y = t * 2 * k;
      } else if (r.kind === 'tender') {
        // A column and boom: the boom swings out over the machine, loads, swings back.
        p.turret.rotation.y = Math.PI + Math.sin(t * 0.8) * 0.5 * k;
        p.link0.rotation.x = 0;
        p.link1.rotation.x = 1.4 + Math.sin(t * 1.6) * 0.15 * k;
        p.grip.rotation.x = -1.2;
      } else {
        // The snake curls round, a wave running down its links into the case.
        p.turret.rotation.y = Math.PI + Math.sin(t * 0.5) * 0.4;
        for (let i = 0; i < 10; i++) {
          p[`link${i}`].rotation.x = 0.16 + Math.sin(t * 2.2 - i * 0.6) * 0.18 * k;
          p[`link${i}`].rotation.z = Math.cos(t * 1.4 - i * 0.5) * 0.12 * k;
        }
      }
      (p.lamp as THREE.Mesh).visible = s.busy && Math.sin(t * 7) > 0;
      if (s.busy && beat(r.kind === 'snake' ? 0.5 : 0.8)) r.spark = true;
      break;
    }
  }
}

/** How fast each kind goes (units a second, when not running to catch up), and how high it flies. */
export const ROBOT_SPEED: Record<RobotKind, number> = {
  roomba: 0.9, mule: 2.2, agv: 1.8, segway: 3.2, dog: 2.6, hexapod: 1.4, android: 2.4, drone: 4.5, blimp: 0.7,
  oht: 3, crane: 1.2, cobot: 0, tender: 0, snake: 0, beerbot: 0.8,
};
