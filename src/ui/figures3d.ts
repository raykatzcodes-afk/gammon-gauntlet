// The people on the 3D line as little figures (three.js): legs, body, arms, a head in a
// hard hat, a shirt and hat in the colours of their job, and a tool for some. `pose`
// moves the limbs: walking, working a machine with both hands, hammering at a repair,
// turning a wrench at a service, checking a machine, writing on a clipboard, waiting.
// Where they go is crewMotion.ts; Stage3D.tsx puts them on the line.

import * as THREE from 'three';
import type { StaffRole } from './staffPlan.ts';
import type { Task } from './crewMotion.ts';

/** Shirt, hard hat: each job is told apart at a glance. */
const LOOK: Record<StaffRole, { shirt: number; hat: number; tool: 'none' | 'wrench' | 'clipboard' | 'tablet' | 'iron' }> = {
  operator: { shirt: 0x3d6fb6, hat: 0xf2c230, tool: 'none' },
  engineer: { shirt: 0xf4f4f0, hat: 0x2f7fd8, tool: 'clipboard' },
  inspector: { shirt: 0x5a8f4e, hat: 0x2fa36b, tool: 'tablet' },
  technician: { shirt: 0x6b4fa0, hat: 0xe46a2e, tool: 'iron' },
  servicer: { shirt: 0xe0862c, hat: 0xf7f7f2, tool: 'wrench' },
  manager: { shirt: 0x2c3442, hat: 0xffffff, tool: 'clipboard' },
  hr: { shirt: 0x999999, hat: 0xffffff, tool: 'none' },
  shareholder: { shirt: 0x222222, hat: 0xffffff, tool: 'none' },
};

const GEO = {
  leg: new THREE.BoxGeometry(0.085, 0.36, 0.1).translate(0, -0.18, 0),
  shoe: new THREE.BoxGeometry(0.09, 0.05, 0.15).translate(0, -0.36, 0.025),
  body: new THREE.BoxGeometry(0.25, 0.32, 0.15),
  vest: new THREE.BoxGeometry(0.255, 0.05, 0.155),
  arm: new THREE.BoxGeometry(0.065, 0.28, 0.075).translate(0, -0.14, 0),
  hand: new THREE.SphereGeometry(0.04, 8, 6).translate(0, -0.3, 0),
  head: new THREE.SphereGeometry(0.1, 14, 10),
  hat: new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  brim: new THREE.CylinderGeometry(0.135, 0.135, 0.018, 16),
  wrench: new THREE.BoxGeometry(0.035, 0.035, 0.2).translate(0, -0.3, 0.09),
  board: new THREE.BoxGeometry(0.15, 0.2, 0.02),
  iron: new THREE.CylinderGeometry(0.012, 0.02, 0.18, 6).rotateX(Math.PI / 2).translate(0, -0.3, 0.09),
};
const SKIN = new THREE.MeshStandardMaterial({ color: 0xe2b48c, roughness: 0.7 });
const TROUSERS = new THREE.MeshStandardMaterial({ color: 0x2e3540, roughness: 0.8 });
const SHOES = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 });
const STEEL = new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 0.6, roughness: 0.35 });
const PAPER = new THREE.MeshStandardMaterial({ color: 0xf3efe3, roughness: 0.8 });
const SCREEN = new THREE.MeshStandardMaterial({ color: 0x1d2633, emissive: 0x3a8fd8, emissiveIntensity: 0.6 });
const HIVIS = new THREE.MeshStandardMaterial({ color: 0xd8f03a, emissive: 0x4a5a00, roughness: 0.5 });
const mats = new Map<number, THREE.MeshStandardMaterial>();
const mat = (c: number) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })));
  return m;
};

export interface Figure {
  root: THREE.Group;
  hips: THREE.Group;
  legs: [THREE.Group, THREE.Group];
  arms: [THREE.Group, THREE.Group];
  head: THREE.Group;
  /** Repairs strike the machine: true once per blow, for sparks. */
  struck: boolean;
  lastBlow: number;
}

const part = (geo: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.y = y;
  mesh.castShadow = true;
  return mesh;
};

/** A figure for a job, standing at the origin and facing +z (out of the screen). About 0.95 tall. */
export function makeFigure(role: StaffRole): Figure {
  const look = LOOK[role];
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.41;
  root.add(hips);
  const legs = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.x = s * 0.062;
    g.add(part(GEO.leg, TROUSERS), part(GEO.shoe, SHOES));
    hips.add(g);
    return g;
  }) as [THREE.Group, THREE.Group];
  const body = part(GEO.body, mat(look.shirt), 0.17);
  hips.add(body);
  // Operators, servicers and technicians wear a hi-vis band.
  if (role === 'operator' || role === 'servicer' || role === 'technician') hips.add(part(GEO.vest, HIVIS, 0.2));
  const arms = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * 0.162, 0.31, 0);
    g.add(part(GEO.arm, mat(look.shirt)), part(GEO.hand, SKIN));
    hips.add(g);
    return g;
  }) as [THREE.Group, THREE.Group];
  // The tool: in the right hand, or a board held in the left.
  if (look.tool === 'wrench') arms[1].add(part(GEO.wrench, STEEL));
  if (look.tool === 'iron') arms[1].add(part(GEO.iron, STEEL));
  if (look.tool === 'clipboard' || look.tool === 'tablet') {
    const board = part(GEO.board, look.tool === 'tablet' ? SCREEN : PAPER);
    board.position.set(0, -0.28, 0.07);
    board.rotation.x = -0.9;
    arms[0].add(board);
  }
  const head = new THREE.Group();
  head.position.y = 0.44;
  head.add(part(GEO.head, SKIN));
  const hat = part(GEO.hat, mat(look.hat), 0.03);
  const brim = part(GEO.brim, mat(look.hat), 0.035);
  head.add(hat, brim);
  hips.add(head);
  return { root, hips, legs, arms, head, struck: false, lastBlow: 0 };
}

/**
 * Poses a figure for this moment. `gait` is how far the legs have swung (from the walk), `moving` whether they are
 * walking now, `t` the time in seconds and `seed` keeps two people from moving in step. `calm`: no motion at all.
 */
export function pose(f: Figure, task: Task, busy: boolean, moving: boolean, gait: number, t: number, seed: number, calm: boolean) {
  const [lLeg, rLeg] = f.legs;
  const [lArm, rArm] = f.arms;
  f.struck = false;
  const reset = () => {
    for (const g of [lLeg, rLeg, lArm, rArm, f.head]) g.rotation.set(0, 0, 0);
    f.hips.position.y = 0.41;
    f.hips.rotation.set(0, 0, 0);
  };
  reset();
  if (moving) {
    const s = calm ? 0 : Math.sin(gait);
    lLeg.rotation.x = s * 0.6;
    rLeg.rotation.x = -s * 0.6;
    lArm.rotation.x = -s * 0.5;
    rArm.rotation.x = s * 0.5;
    f.hips.position.y = 0.41 + (calm ? 0 : Math.abs(Math.cos(gait)) * 0.025);
    // A manager walks with the clipboard up, reading it.
    if (task === 'walk' || task === 'engineer') lArm.rotation.x = -0.9;
    return;
  }
  const w = calm ? 0 : t + seed * 1.37;
  if (!busy) {
    // Waiting: arms at the sides, a slow sway, a look down the line now and then.
    f.hips.rotation.z = Math.sin(w * 1.3) * 0.03;
    f.head.rotation.y = Math.sin(w * 0.45) * 0.6;
    lArm.rotation.z = -0.08;
    rArm.rotation.z = 0.08;
    if (task === 'walk') {
      // A manager stopped: hands behind the back.
      lArm.rotation.x = 0.5;
      rArm.rotation.x = 0.5;
    }
    return;
  }
  switch (task) {
    case 'run': {
      // Both hands on the machine, working it: feeding, pressing, turning, in turns.
      lArm.rotation.x = -1.15 + Math.sin(w * 8) * 0.28;
      rArm.rotation.x = -1.15 + Math.sin(w * 8 + Math.PI) * 0.28;
      lArm.rotation.z = 0.12;
      rArm.rotation.z = -0.12;
      f.hips.rotation.x = 0.12 + Math.sin(w * 8) * 0.025;
      f.head.rotation.x = 0.35;
      break;
    }
    case 'rework': {
      // At the bench with the iron: small careful strokes.
      lArm.rotation.x = -1.0;
      rArm.rotation.x = -1.1 + Math.sin(w * 5) * 0.12;
      rArm.rotation.y = Math.sin(w * 2.5) * 0.25;
      f.hips.rotation.x = 0.18;
      f.head.rotation.x = 0.45;
      break;
    }
    case 'repair': {
      // Hammering at a broken machine: up slowly, down hard, a spark each blow.
      const c = (w * 1.6) % 1;
      const up = c < 0.7 ? c / 0.7 : 1 - (c - 0.7) / 0.3;
      rArm.rotation.x = -0.9 - up * 1.8;
      lArm.rotation.x = -1.0;
      lArm.rotation.z = 0.2;
      f.hips.rotation.x = 0.18 + (1 - up) * 0.06;
      f.head.rotation.x = 0.4;
      const blow = Math.floor(w * 1.6);
      if (!calm && c > 0.9 && blow !== f.lastBlow) {
        f.lastBlow = blow;
        f.struck = true;
      }
      break;
    }
    case 'service': {
      // Turning a wrench on the machine, back and forth.
      rArm.rotation.x = -1.25;
      rArm.rotation.z = Math.sin(w * 4) * 0.45;
      lArm.rotation.x = -1.1;
      lArm.rotation.z = 0.15;
      f.hips.rotation.x = 0.15;
      f.head.rotation.x = 0.4;
      break;
    }
    case 'check': {
      // Checking a machine that is fine: a hand on it, a look over it.
      rArm.rotation.x = -1.2;
      lArm.rotation.x = -0.2;
      f.head.rotation.y = Math.sin(w * 1.2) * 0.7;
      f.head.rotation.x = 0.25;
      break;
    }
    case 'inspect': {
      // Tablet up, reading the test, then a look at the set under the gate.
      lArm.rotation.x = -1.0;
      rArm.rotation.x = -0.7 + Math.sin(w * 3) * 0.15;
      f.head.rotation.x = 0.3 + Math.sin(w * 0.9) * 0.15;
      f.head.rotation.y = Math.sin(w * 0.9) * 0.4;
      break;
    }
    case 'engineer':
    default: {
      // Clipboard up, writing.
      lArm.rotation.x = -1.0;
      rArm.rotation.x = -0.95 + Math.sin(w * 6) * 0.08;
      rArm.rotation.z = -0.25 + Math.sin(w * 3) * 0.1;
      f.head.rotation.x = 0.35;
      f.head.rotation.y = Math.sin(w * 0.3) * 0.5;
    }
  }
}
