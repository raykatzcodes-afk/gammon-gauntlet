// Whether this browser can draw 3D at all, asked once. The 3D line and the
// rendered set fall back to their flat versions where it cannot.

let known: boolean | null = null;

export function hasWebGL(): boolean {
  if (known !== null) return known;
  try {
    const canvas = document.createElement('canvas');
    known = !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    known = false;
  }
  return known;
}
