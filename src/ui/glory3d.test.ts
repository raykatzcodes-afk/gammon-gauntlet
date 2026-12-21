import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATEGORIES, MODULES } from '../factory/modules.ts';
import { glory } from '../factory/glory.ts';
import { Glory, GLINTS_FROM, HALO_FROM, PILLAR_FROM, celebration } from './glory3d.ts';
import { CHARMS, MAX_CHARMS, charmStyle, fitCharms } from './machines/charms.ts';
import { Kit } from './machines/rig.ts';
import type { Particles } from './machines/particles.ts';

const sink = () => {
  const spawned: string[] = [];
  return { spawned, fx: { spawn: (kind: string) => void spawned.push(kind) } as unknown as Particles };
};

describe('glory on the 3D line: gold for what is installed', () => {
  it('a station nothing was spent on wears nothing', () => {
    const group = new THREE.Group();
    expect(new Glory().dress(group, 1.26, 0.34, 0, 0)).toBeNull();
    expect(group.children).toHaveLength(0);
  });

  it('the dearer the station, the more it wears: trim, then a halo, then a pillar of light', () => {
    const wears = (g: number) => {
      const group = new THREE.Group();
      const v = new Glory().dress(group, 1.26, 0.34, g, 0)!;
      return { n: group.children.length, halo: !!v.halo, pillar: !!v.pillar };
    };
    expect(wears(0.1)).toEqual({ n: 1, halo: false, pillar: false });
    expect(wears(HALO_FROM)).toEqual({ n: 2, halo: true, pillar: false });
    expect(wears(PILLAR_FROM)).toEqual({ n: 3, halo: true, pillar: true });
  });

  it('the trim is brighter for more glory, flares when something is installed and settles back', () => {
    const g = new Glory();
    const { fx } = sink();
    const cheap = g.dress(new THREE.Group(), 1.26, 0.34, 0.1, 0)!;
    const dear = g.dress(new THREE.Group(), 1.26, 0.34, 0.9, 0)!;
    g.shine(cheap, 0.016, 0, true, fx);
    g.shine(dear, 0.016, 0, true, fx);
    expect(dear.trim.emissiveIntensity).toBeGreaterThan(cheap.trim.emissiveIntensity * 2);
    const rest = cheap.trim.emissiveIntensity;
    g.celebrate(cheap, new THREE.Vector3(), 0.5, true, fx);
    g.shine(cheap, 0.016, 0, true, fx);
    expect(cheap.trim.emissiveIntensity).toBeGreaterThan(rest + 1.5);
    for (let i = 0; i < 600; i++) g.shine(cheap, 0.016, 0, true, fx);
    expect(cheap.trim.emissiveIntensity).toBeCloseTo(rest, 2);
  });

  it('only a station past the glints mark gives off glints, and none with reduced motion', () => {
    const g = new Glory();
    const count = (glow: number, calm: boolean) => {
      const s = sink();
      const v = g.dress(new THREE.Group(), 1.26, 0.34, glow, 0)!;
      for (let i = 0; i < 2000; i++) g.shine(v, 0.016, i * 0.016, calm, s.fx);
      return s.spawned.length;
    };
    expect(count(GLINTS_FROM - 0.05, false)).toBe(0);
    expect(count(0.9, false)).toBeGreaterThan(10);
    expect(count(0.9, true)).toBe(0);
  });

  it('a celebration scales with the price: more rings, confetti and notes, a beam and a thud for a fortune', () => {
    const small = celebration(glory(300)), mid = celebration(glory(20_000)), huge = celebration(glory(900_000));
    for (const key of ['rings', 'reach', 'confetti', 'glints', 'notes'] as const) {
      expect(mid[key]).toBeGreaterThan(small[key]);
      expect(huge[key]).toBeGreaterThan(mid[key]);
    }
    expect([small.beam, mid.beam, huge.beam]).toEqual([false, true, true]);
    expect([small.thud, mid.thud, huge.thud]).toEqual([false, false, true]);
    expect([small.fountain, huge.fountain > 0]).toEqual([0, true]);
  });

  it('a celebration throws its confetti, spreads its rings and ends; with reduced motion only the trim flares', () => {
    const g = new Glory();
    const s = sink();
    g.celebrate(null, new THREE.Vector3(1, 0, 2), 1, false, s.fx);
    expect(s.spawned.filter((k) => k === 'confetti').length).toBe(celebration(1).confetti);
    expect(g.busy).toBeGreaterThan(0);
    for (let i = 0; i < 400; i++) g.step(0.016);
    expect(g.busy).toBe(0);
    expect(s.spawned).toContain('spark');
    const calm = sink();
    const v = g.dress(new THREE.Group(), 1.26, 0.34, 0.5, 0)!;
    g.celebrate(v, new THREE.Vector3(), 1, true, calm.fx);
    expect(calm.spawned).toHaveLength(0);
    expect(v.install).toBe(1);
  });
});

describe('part charms: a gadget of its own for every fitted part', () => {
  it('every category of part that goes on a station has a gadget', () => {
    const onStations = new Set(MODULES.filter((x) => x.scope === 'station').map((x) => x.cat));
    expect([...onStations].filter((c) => !CHARMS[c])).toEqual([]);
    expect(CATEGORIES.map((c) => c.id).filter((c) => !CHARMS[c])).toEqual([]);
  });

  it('a part always looks the same, and parts of one category differ from each other', () => {
    const styles = MODULES.map((x) => charmStyle({ icon: x.icon, cat: x.cat, id: x.id }));
    expect(charmStyle({ icon: '🔧', cat: 'tool', id: MODULES[0].id })).toEqual(charmStyle({ icon: '🔧', cat: 'tool', id: MODULES[0].id }));
    for (const c of CATEGORIES) {
      const mine = styles.filter((s) => s.cat === c.id);
      const looks = new Set(mine.map((s) => `${s.colour}|${s.speed}|${s.variant}`));
      // With 12 colours, 11 speeds and 3 variants nearly every part of a category gets a look of its own.
      expect(looks.size).toBeGreaterThanOrEqual(Math.ceil(mine.length * 0.8));
    }
  });

  it('every gadget builds, moves, and a fitted part adds to the machine', () => {
    for (const cat of Object.keys(CHARMS)) {
      for (let v = 0; v < 3; v++) {
        const k = new Kit();
        const before = k.counts.anims;
        const kids = CHARMS[cat](k, 0xffffff, 1, v);
        expect(kids.length).toBeGreaterThan(0);
        expect(k.counts.anims + k.counts.emitters).toBeGreaterThan(before);
        k.tick(0.016, 1, { spawn: () => {} });
        k.root.updateMatrixWorld(true);
        k.root.traverse((o) => expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true));
      }
    }
    const count = (parts: Parameters<typeof fitCharms>[1]) => {
      const k = new Kit();
      fitCharms(k, parts);
      let sprites = 0;
      k.root.traverse((o) => void ((o as THREE.Sprite).isSprite && sprites++));
      return sprites;
    };
    expect(count([])).toBe(0);
    expect(count(['🔧', { icon: '🧪', cat: 'test', id: 'x' }])).toBe(2);
    expect(count(Array.from({ length: 20 }, () => '🔧'))).toBe(MAX_CHARMS);
  });
});
