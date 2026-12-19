// The set the line is building, rendered in three.js: an open backgammon case
// on a turntable, lit by a studio environment so wood, metal, carbon and stone
// each look like what they are. Everything follows the build spec: the board
// material, the lining, the points, the finish, the checkers, the dice and the
// hardware, plus the product's extras (LEDs, tracker, rugged corners, magnets).

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MATERIAL, OPTION, PRODUCT, STANDARD, type MaterialId, type ProductId, type SlotId, type Spec } from '../factory/content.ts';
import { SetPreview } from './SetPreview.tsx';
import { setCanvasSize } from './stageSize.ts';
import { hasWebGL } from './webgl.ts';

interface Look {
  colour: number;
  grain: 'wood' | 'weave' | 'stone' | 'none';
  roughness: number;
  metalness: number;
}

const BOARD: Record<MaterialId, Look> = {
  wood: { colour: 0x7a4a22, grain: 'wood', roughness: 0.6, metalness: 0 },
  bamboo: { colour: 0xd2b86a, grain: 'wood', roughness: 0.55, metalness: 0 },
  mahogany: { colour: 0x5e2415, grain: 'wood', roughness: 0.5, metalness: 0 },
  plastic: { colour: 0xe6e0d2, grain: 'none', roughness: 0.42, metalness: 0 },
  metal: { colour: 0xb4bec8, grain: 'none', roughness: 0.3, metalness: 0.95 },
  carbon: { colour: 0x1c1e22, grain: 'weave', roughness: 0.35, metalness: 0.2 },
  gemstone: { colour: 0x148a62, grain: 'stone', roughness: 0.12, metalness: 0.05 },
};
const FIELD: Record<string, [colour: number, roughness: number]> = {
  ln_felt: [0x2a6a3c, 1], ln_cork: [0xb08a5a, 0.95], ln_suede: [0x54447f, 0.9], ln_leather: [0x5f321c, 0.6],
};
const POINTS: Record<string, [number, number]> = {
  pt_spray: [0xa8241c, 0xf0e6d2], pt_screen: [0x1c4a74, 0xf0e6d2], pt_veneer: [0x35200f, 0xe2c294], pt_uv: [0xd44a86, 0x2fb0aa], pt_stone: [0x1c4a9c, 0xe6e6e6],
};
const CHECKERS: Record<string, { colours: [number, number]; roughness: number; metalness: number; sheen?: boolean }> = {
  ch_acrylic: { colours: [0xf4f0e6, 0x1f1d1a], roughness: 0.2, metalness: 0 },
  ch_wood: { colours: [0xc79a5b, 0x452a15], roughness: 0.6, metalness: 0 },
  ch_urea: { colours: [0xfbfbf3, 0x851c1c], roughness: 0.3, metalness: 0 },
  ch_alu: { colours: [0xc6d0d8, 0x27468a], roughness: 0.28, metalness: 0.9 },
  ch_pearl: { colours: [0xf3ede2, 0x1a1a28], roughness: 0.12, metalness: 0.1, sheen: true },
};
const DICE: Record<string, { colour: number; pips: number; roughness: number; metalness: number; clear?: boolean }> = {
  di_acrylic: { colour: 0xfbfbf5, pips: 0x1f1d1a, roughness: 0.25, metalness: 0 },
  di_precision: { colour: 0xd22a3a, pips: 0xffffff, roughness: 0.05, metalness: 0, clear: true },
  di_brass: { colour: 0xc9a23a, pips: 0x2a2010, roughness: 0.3, metalness: 1 },
  di_gem: { colour: 0x26b077, pips: 0xffffff, roughness: 0.05, metalness: 0, clear: true },
};
const HARDWARE: Record<string, [colour: number, roughness: number] | null> = {
  hw_brass: [0xc9a23a, 0.3], hw_steel: [0x8f989f, 0.5], hw_stainless: [0xd9dee2, 0.2], hw_magnetic: null, hw_titanium: [0x77818e, 0.35],
};
/** The finish: how much clear coat lies over the board, and how rough the surface under it reads. */
const FINISH: Record<string, [clearcoat: number, roughScale: number]> = {
  fin_lacquer: [0.45, 1], fin_oil: [0, 1.3], fin_poly: [0.75, 0.9], fin_cerakote: [0, 1.6], fin_piano: [1, 0.35],
};

/** The starting position: point number to [checkers, colour]. Points 1-12 run right to left along the near side, 13-24 left to right along the far side. */
const START: Record<number, [number, 0 | 1]> = { 24: [2, 0], 13: [5, 0], 8: [3, 0], 6: [5, 0], 1: [2, 1], 12: [5, 1], 17: [3, 1], 19: [5, 1] };

/** A small seeded generator, so a material's grain is the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296);
}

/** Paints a material's grain onto a canvas: wood rings, carbon weave or veined stone. */
function grainTexture(look: Look): THREE.CanvasTexture | null {
  if (look.grain === 'none') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(look.colour);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, 512, 512);
  const r = rng(look.colour);
  const shade = (k: number, a: number) => `rgba(${k > 0 ? '255,240,210' : '20,8,0'},${a})`;
  if (look.grain === 'wood') {
    for (let i = 0; i < 150; i++) {
      const y = r() * 512;
      const wob = 4 + r() * 14;
      g.strokeStyle = shade(r() - 0.6, 0.05 + r() * 0.16);
      g.lineWidth = 0.6 + r() * 2.4;
      g.beginPath();
      for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / (40 + wob * 6) + i) * wob);
      g.stroke();
    }
  } else if (look.grain === 'weave') {
    const n = 16;
    for (let y = 0; y < 512; y += n) {
      for (let x = 0; x < 512; x += n) {
        const over = ((x / n) + (y / n)) % 2 === 0;
        const grad = over ? g.createLinearGradient(x, y, x + n, y) : g.createLinearGradient(x, y, x, y + n);
        grad.addColorStop(0, '#15171a');
        grad.addColorStop(0.5, '#4a4f58');
        grad.addColorStop(1, '#15171a');
        g.fillStyle = grad;
        g.fillRect(x, y, n, n);
      }
    }
  } else {
    for (let i = 0; i < 70; i++) {
      const x = r() * 512, y = r() * 512, rad = 20 + r() * 90;
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      const dark = r() < 0.5;
      grad.addColorStop(0, dark ? 'rgba(0,30,20,0.5)' : 'rgba(170,255,210,0.35)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(0,25,15,${0.2 + r() * 0.35})`;
      g.lineWidth = 0.8 + r() * 2;
      g.beginPath();
      let x = r() * 512, y = r() * 512;
      g.moveTo(x, y);
      for (let k = 0; k < 9; k++) g.lineTo((x += (r() - 0.5) * 120), (y += (r() - 0.5) * 120));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

class SetScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1.5, 0.1, 50);
  private turntable = new THREE.Group();
  private key = '';
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // A studio to reflect: what makes lacquer, metal and stone read as themselves.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.55;

    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    sun.position.set(-2.5, 5, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -3;
    sun.shadow.camera.right = 3;
    sun.shadow.camera.top = 3;
    sun.shadow.camera.bottom = -3;
    sun.shadow.bias = -0.0008;
    sun.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0xbfd8ff, 0.9);
    rim.position.set(3, 2, -4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.28 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    this.scene.add(sun, rim, floor, this.turntable);
    this.camera.position.set(0, 3.0, 4.15);
    this.camera.lookAt(0, 0, 0.05);
  }

  private clear() {
    this.turntable.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as (THREE.MeshPhysicalMaterial & { map?: THREE.Texture | null }) | undefined;
      mat?.map?.dispose?.();
      mat?.dispose?.();
    });
    this.turntable.clear();
  }

  /** Builds the set for a product, a board material and a spec. */
  build(product: ProductId, material: MaterialId, spec: Spec) {
    const key = `${product}|${material}|${JSON.stringify(spec)}`;
    if (key === this.key) return;
    this.key = key;
    this.clear();
    const pick = (slot: SlotId) => spec[slot] ?? STANDARD[slot];
    const tier = PRODUCT[product].tier;
    const look = BOARD[material];
    const [clearcoat, roughScale] = FINISH[pick('finish')] ?? FINISH.fin_lacquer;
    const add = (mesh: THREE.Mesh, shadow = true) => {
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.turntable.add(mesh);
      return mesh;
    };

    const map = grainTexture(look);
    map?.repeat.set(2, 1.3);
    const frame = new THREE.MeshPhysicalMaterial({
      color: map ? 0xffffff : look.colour, map, metalness: look.metalness,
      roughness: Math.min(1, look.roughness * roughScale), clearcoat, clearcoatRoughness: 0.08,
    });

    // The open case: a base slab, a rim, and a bar down the middle. W x D is the playing field.
    const W = 3, D = 2, RIM = 0.11, BAR = 0.16, FLOOR = 0.07, WALL = 0.2;
    add(new THREE.Mesh(new THREE.BoxGeometry(W + 2 * RIM, FLOOR, D + 2 * RIM), frame)).position.y = FLOOR / 2;
    const wall = (w: number, d: number, x: number, z: number) => add(new THREE.Mesh(new THREE.BoxGeometry(w, WALL, d), frame)).position.set(x, WALL / 2, z);
    wall(W + 2 * RIM, RIM, 0, D / 2 + RIM / 2);
    wall(W + 2 * RIM, RIM, 0, -D / 2 - RIM / 2);
    wall(RIM, D, W / 2 + RIM / 2, 0);
    wall(RIM, D, -W / 2 - RIM / 2, 0);
    wall(BAR, D, 0, 0);

    // The lining.
    const [fieldColour, fieldRough] = FIELD[pick('lining')] ?? FIELD.ln_felt;
    const fieldMat = new THREE.MeshPhysicalMaterial({ color: fieldColour, roughness: fieldRough, sheen: 0.6, sheenRoughness: 0.9, sheenColor: new THREE.Color(fieldColour).lerp(new THREE.Color(0xffffff), 0.3) });
    const halfW = (W - BAR) / 2;
    for (const side of [-1, 1]) {
      const f = add(new THREE.Mesh(new THREE.BoxGeometry(halfW, 0.012, D), fieldMat), false);
      f.position.set(side * (BAR / 2 + halfW / 2), FLOOR + 0.006, 0);
    }

    // The 24 points: long triangles laid on the lining.
    const pw = halfW / 6;
    const len = D * 0.4;
    const xOf = (n: number) => {
      const col = n <= 12 ? 12 - n : n - 13;
      return -W / 2 + col * pw + pw / 2 + (col >= 6 ? BAR : 0);
    };
    const far = (n: number) => n >= 13;
    const tri = new THREE.Shape();
    tri.moveTo(-pw / 2 + 0.01, 0);
    tri.lineTo(pw / 2 - 0.01, 0);
    tri.lineTo(0, len);
    tri.closePath();
    const triGeo = new THREE.ShapeGeometry(tri);
    const pointColours = POINTS[pick('points')] ?? POINTS.pt_spray;
    const inlay = pick('points') === 'pt_veneer' || pick('points') === 'pt_stone';
    const pointMats = pointColours.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: inlay ? 0.25 : 0.55, clearcoat: inlay ? 0.6 : 0.1 }));
    for (let n = 1; n <= 24; n++) {
      const p = add(new THREE.Mesh(triGeo, pointMats[n % 2]), false);
      // Laid flat, face up, with the tip towards the middle of the board.
      p.rotation.set(-Math.PI / 2, 0, far(n) ? Math.PI : 0);
      p.position.set(xOf(n), FLOOR + 0.0135, far(n) ? -D / 2 : D / 2);
      // Smart boards: an LED at the tip of every point.
      if (tier >= 1) {
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: tier >= 4 ? 0x5fd8ff : 0xffcf4a, emissiveIntensity: 2.2 }));
        led.position.set(xOf(n), FLOOR + 0.02, (far(n) ? -1 : 1) * (D / 2 - len - 0.035));
        this.turntable.add(led);
      }
    }

    // The checkers, in the starting position.
    const ch = CHECKERS[pick('checkers')] ?? CHECKERS.ch_acrylic;
    const r = pw / 2 - 0.012;
    const h = 0.045;
    const checkerGeo = new THREE.CylinderGeometry(r, r, h, 40);
    const ringGeo = new THREE.TorusGeometry(r * 0.62, 0.006, 8, 40);
    const checkerMats = ch.colours.map(
      (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: ch.roughness, metalness: ch.metalness, clearcoat: ch.metalness ? 0 : 0.6, iridescence: ch.sheen ? 1 : 0, iridescenceIOR: 1.6 }),
    );
    for (const [p, [count, colour]] of Object.entries(START)) {
      const n = Number(p);
      for (let k = 0; k < count; k++) {
        const z = (far(n) ? -1 : 1) * (D / 2 - r - 0.01 - k * (r * 2 + 0.004));
        const c = add(new THREE.Mesh(checkerGeo, checkerMats[colour]));
        c.position.set(xOf(n), FLOOR + 0.012 + h / 2, z);
        const ring = new THREE.Mesh(ringGeo, checkerMats[colour]);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(xOf(n), FLOOR + 0.012 + h, z);
        this.turntable.add(ring);
        // Autonomous sets: the magnet shows as a glow under each checker.
        if (tier >= 4) {
          const glow = new THREE.Mesh(new THREE.CircleGeometry(r * 1.15, 24), new THREE.MeshBasicMaterial({ color: 0x5fd8ff, transparent: true, opacity: 0.35 }));
          glow.rotation.x = -Math.PI / 2;
          glow.position.set(xOf(n), FLOOR + 0.0145, z);
          this.turntable.add(glow);
        }
      }
    }

    // Two dice on the right-hand field.
    const di = DICE[pick('dice')] ?? DICE.di_acrylic;
    const dieMat = new THREE.MeshPhysicalMaterial({
      color: di.colour, roughness: di.roughness, metalness: di.metalness, clearcoat: 1, clearcoatRoughness: 0.05,
      transmission: di.clear ? 0.55 : 0, thickness: di.clear ? 0.12 : 0, ior: 1.5,
    });
    const pipMat = new THREE.MeshStandardMaterial({ color: di.pips, roughness: 0.4 });
    const S = 0.13;
    const pips: Record<number, [number, number][]> = { 3: [[-1, -1], [0, 0], [1, 1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]] };
    [[0.66, 0.1, 0.5, 5], [0.9, -0.12, -0.35, 3]].forEach(([x, z, turn, face]) => {
      const die = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(S, S, S), dieMat);
      body.castShadow = true;
      die.add(body);
      for (const [px, pz] of pips[face]) {
        const pip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 12), pipMat);
        pip.position.set(px * S * 0.27, S / 2 + 0.001, pz * S * 0.27);
        die.add(pip);
      }
      die.position.set(x, FLOOR + 0.012 + S / 2, z);
      die.rotation.y = turn;
      this.turntable.add(die);
    });

    // Hinges on the bar and a latch on the side (a hidden magnetic latch shows nothing).
    const hw = HARDWARE[pick('hardware')];
    if (hw) {
      const metal = new THREE.MeshPhysicalMaterial({ color: hw[0], roughness: hw[1], metalness: 1 });
      for (const z of [-D * 0.3, D * 0.3]) {
        const hinge = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 20), metal));
        hinge.rotation.x = Math.PI / 2;
        hinge.position.set(0, WALL + 0.012, z);
      }
      for (const side of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.22), metal)).position.set(side * (W / 2 + RIM + 0.014), WALL * 0.55, 0);
    }

    // Tracker: the module, visible through a window in the left field.
    if (tier >= 2) {
      const puck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 32), new THREE.MeshPhysicalMaterial({ color: 0x1d2b33, roughness: 0.35, clearcoat: 0.8 })));
      puck.position.set(-0.78, FLOOR + 0.03, 0);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x35e0b0, emissiveIntensity: 3 }));
      light.position.set(-0.78, FLOOR + 0.05, 0);
      this.turntable.add(light);
    }
    // Mil-spec: rubber bumpers on the corners.
    if (tier >= 3) {
      const rubber = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.95 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.26, WALL + 0.03, 0.26), rubber)).position.set(sx * (W / 2 + RIM - 0.09), (WALL + 0.03) / 2, sz * (D / 2 + RIM - 0.09));
    }
  }

  /** Sizes the picture. The size is given, never measured: the canvas may be in a tab that is not showing (F-025). */
  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  frame(now: number) {
    // A slow sway on the turntable, so the light moves across the finish.
    this.turntable.rotation.y = this.calm ? -0.35 : -0.35 + Math.sin(now / 2600) * 0.42;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.clear();
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}

/** The rendered set. Falls back to the flat drawing where WebGL is not available. */
export function Set3D({ product, material, spec, width = 260 }: { product: ProductId; material: MaterialId; spec: Spec; width?: number }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const scene = useRef<SetScene | null>(null);
  const [failed] = useState(() => !hasWebGL());
  const specKey = JSON.stringify(spec);
  const { w, h } = setCanvasSize(width);

  useEffect(() => {
    if (!canvas.current) return;
    let s: SetScene;
    try {
      s = new SetScene(canvas.current);
    } catch {
      // WebGL was there but the scene could not start: the canvas stays empty this once.
      return;
    }
    scene.current = s;
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (canvas.current?.offsetParent) s.frame(now);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      s.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.resize(w, h);
  }, [w, h]);

  useEffect(() => {
    scene.current?.build(product, material, JSON.parse(specKey) as Spec);
  }, [product, material, specKey, failed]);

  const pick = (slot: SlotId) => spec[slot] ?? STANDARD[slot];
  const label =
    `${PRODUCT[product].name} in ${MATERIAL[material].name}: ` +
    (['points', 'finish', 'checkers', 'dice', 'hardware', 'lining'] as const).map((sl) => OPTION[pick(sl)]?.name).join(', ');
  if (failed) return <SetPreview product={product} material={material} spec={spec} width={width} />;
  return <canvas ref={canvas} className="set3d" style={{ width: w, height: h }} role="img" aria-label={label} title={label} />;
}
