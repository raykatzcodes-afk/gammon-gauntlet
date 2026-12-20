import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stationUnder } from './stagePick.ts';

// Two machines on a line seen from above at an angle, as on the stage: one at x = -2, one at x = +2.
function line() {
  const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 100);
  camera.position.set(0, 8, 8);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const groups = [-2, 2].map((x) => {
    const g = new THREE.Group();
    g.position.set(x, 0, 0);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1, 0.34, 1));
    bed.position.y = 0.17;
    g.add(bed);
    // A part of the fixture nested deeper, like a test station's gate.
    const gate = new THREE.Group();
    gate.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1)));
    gate.position.y = 0.8;
    g.add(gate);
    g.updateMatrixWorld(true);
    return g;
  });
  return { camera, groups };
}

/** Where a point of the scene lands in a 400 x 200 canvas. */
function px(camera: THREE.Camera, x: number, y: number, z: number) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * 400, y: (-v.y * 0.5 + 0.5) * 200 };
}

describe('pointing at the machines on the 3D line', () => {
  it('F-042: the pointer on a machine finds that station, so its card (and Repair) opens from the fixture', () => {
    const { camera, groups } = line();
    const a = px(camera, -2, 0.3, 0);
    const b = px(camera, 2, 0.3, 0);
    expect(stationUnder(camera, groups, a.x, a.y, 400, 200)).toBe(0);
    expect(stationUnder(camera, groups, b.x, b.y, 400, 200)).toBe(1);
  });

  it('F-042: a nested part of the fixture counts as its station; the empty floor is no station', () => {
    const { camera, groups } = line();
    const gate = px(camera, 2, 1.2, 0);
    expect(stationUnder(camera, groups, gate.x, gate.y, 400, 200)).toBe(1);
    const floor = px(camera, 0, 0, 0);
    expect(stationUnder(camera, groups, floor.x, floor.y, 400, 200)).toBe(-1);
    expect(stationUnder(camera, groups, 10, 10, 0, 0)).toBe(-1);
  });
});
