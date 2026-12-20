import * as THREE from 'three';

/**
 * Which station's machine is under a point of the 3D line (F-042). `x` and `y` are the point inside the canvas, in
 * pixels, and `groups` holds one group per station in route order. Gives the station's index, or -1 when the point
 * is on the floor, a belt or nothing. The people and robots are not in the groups, so a worker standing in front of
 * a machine does not hide it.
 */
export function stationUnder(
  camera: THREE.Camera,
  groups: readonly THREE.Object3D[],
  x: number,
  y: number,
  width: number,
  height: number,
  ray: THREE.Raycaster = new THREE.Raycaster(),
): number {
  if (width <= 0 || height <= 0) return -1;
  ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
  const hit = ray.intersectObjects(groups as THREE.Object3D[], true)[0];
  for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) {
    const i = groups.indexOf(o);
    if (i >= 0) return i;
  }
  return -1;
}
