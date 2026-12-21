import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GIGAS, MATERIAL_IDS, OPTIONS, STATIONS, UPGRADES, WORKSHOPS, type Station, type UpgradeId } from '../../factory/content.ts';
import {
  bedOf, buildGiga, MACHINE_SCALE, buildMachine, GIGA_PROPS, MACHINES, NO_LOOK, OPTION_BURST, OPTION_COLOURS, OPTION_PROPS, UPGRADE_HOSTS, UPGRADE_PROPS, upgradeHosts,
  type FxSink, type Kit, type PlantLook,
} from './index.ts';

const meshes = (k: Kit) => {
  let n = 0;
  k.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) n++;
  });
  return n;
};
/** Runs a machine for two seconds with sets landing on it, and gives the particles it asked for. */
function run(k: Kit): number {
  let spawned = 0;
  const sink: FxSink = {
    spawn(_kind, at, o) {
      spawned++;
      if (![at.x, at.y, at.z, ...(o?.d ?? [])].every(Number.isFinite)) throw new Error('a particle from nowhere');
    },
  };
  for (let i = 0; i < 120; i++) {
    if (i % 30 === 0) k.work();
    k.tick(1 / 60, 1, sink);
  }
  k.root.updateMatrixWorld(true);
  k.root.traverse((o) => {
    const e = o.matrixWorld.elements;
    if (!e.every(Number.isFinite)) throw new Error(`a part of the machine is nowhere: ${o.type}`);
  });
  return spawned;
}
const look = (over: Partial<PlantLook> = {}): PlantLook => ({ ...NO_LOOK, ...over });
const fingerprint = (k: Kit) => {
  const parts: string[] = [];
  k.root.updateMatrixWorld(true);
  k.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) parts.push(o.matrixWorld.elements.map((v) => v.toFixed(2)).join());
  });
  return parts.sort().join('|');
};

describe('the machines on the 3D line', () => {
  it('every station has a machine of its own', () => {
    expect(STATIONS.filter((s) => !MACHINES[s.id]).map((s) => s.id)).toEqual([]);
    // Unique: no two stations build the same shapes in the same places.
    const seen = new Map<string, string>();
    const same: string[] = [];
    for (const st of STATIONS) {
      const f = fingerprint(buildMachine(st, look(), 0x888888, 0));
      if (seen.has(f)) same.push(`${st.id} = ${seen.get(f)}`);
      seen.set(f, st.id);
    }
    expect(same).toEqual([]);
  });

  it('every machine builds, moves and gives off its particles without a part going missing', () => {
    for (const st of STATIONS) {
      for (const material of st.id === 'SOURCE' || st.materials ? MATERIAL_IDS : (['wood'] as const)) {
        const k = buildMachine(st, look({ material }), 0x888888, 3);
        // Its own parts, on top of what every bed has (rollers, stripes, bolts, a stack light).
        expect(meshes(k) - meshes(buildMachine({ ...st, id: 'NOBODY' }, look({ material }), 0x888888, 3)) + 2, st.id).toBeGreaterThanOrEqual(6);
        expect(k.counts.anims, `${st.id} moves`).toBeGreaterThan(0);
        run(k);
      }
    }
  });

  it('a workshop has a different machine at each Mk', () => {
    for (const w of WORKSHOPS) {
      const st = STATIONS.find((s) => s.id === w.id) as Station;
      const prints = [1, 2, 3].map((mk) => {
        const k = buildMachine(st, look({ mk: { [w.id]: mk } }), 0x888888, 0);
        run(k);
        return fingerprint(k);
      });
      expect(new Set(prints).size, w.id).toBe(3);
    }
  });

  it('nothing reaches back to where the crew stand, or far past the bed', () => {
    const out: string[] = [];
    for (const st of STATIONS) {
      for (const mk of WORKSHOPS.some((w) => w.id === st.id) ? [1, 2, 3] : [1]) {
        const k = buildMachine(st, look({ mk: { [st.id]: mk } }), 0x888888, 0);
        const box = new THREE.Box3();
        k.root.updateMatrixWorld(true);
        // Signs and rings of light have no size worth measuring; the solid parts are what get in the way.
        k.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && !(m.material as THREE.Material).transparent) box.expandByObject(m);
        });
        const bed = bedOf(st);
        if (box.min.z < -0.62 || box.max.z > 0.62 || box.min.x < -0.66 || box.max.x > 0.66 || box.max.y > 1.85 || box.min.y < -(bed.height + 0.05) / MACHINE_SCALE) {
          out.push(`${st.id} Mk ${mk}: x ${box.min.x.toFixed(2)}..${box.max.x.toFixed(2)} y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)} z ${box.min.z.toFixed(2)}..${box.max.z.toFixed(2)}`);
        }
      }
    }
    expect(out).toEqual([]);
  });

  it('every part option has its own prop, colours and burst, and changes its station', () => {
    for (const o of OPTIONS) {
      expect(OPTION_PROPS[o.id], o.id).toBeTypeOf('function');
      expect(OPTION_COLOURS[o.id], o.id).toBeDefined();
      expect(OPTION_BURST[o.id], o.id).toBeDefined();
    }
    const paint = STATIONS.find((s) => s.id === 'PAINT') as Station;
    const a = buildMachine(paint, look({ spec: { points: 'pt_spray' } }), 0, 0);
    const b = buildMachine(paint, look({ spec: { points: 'pt_stone' } }), 0, 0);
    expect(fingerprint(a)).not.toBe(fingerprint(b));
    run(b);
  });

  it('every plant improvement has a prop that stands on the line and runs at every level', () => {
    for (const u of UPGRADES) {
      expect(UPGRADE_PROPS[u.id], u.id).toBeTypeOf('function');
      const hostId = UPGRADE_HOSTS[u.id]?.[0];
      const host = STATIONS.find((s) => s.id === hostId);
      expect(host, `${u.id} has a station to stand on`).toBeDefined();
      const bare = meshes(buildMachine(host as Station, look(), 0, 0));
      for (let level = 1; level <= 5; level++) {
        const k = buildMachine(host as Station, look({ levels: { [u.id]: level } }), 0, 0, [u.id]);
        expect(meshes(k), `${u.id} level ${level}`).toBeGreaterThan(bare);
        run(k);
      }
    }
    const hosts = upgradeHosts(STATIONS);
    expect(Object.values(hosts).flat().sort()).toEqual(UPGRADES.map((u) => u.id as UpgradeId).sort());
  });

  it('every giga project has a landmark', () => {
    for (const g of GIGAS) {
      expect(GIGA_PROPS[g.id], g.id).toBeTypeOf('function');
      const k = buildGiga(g.id, 1);
      expect(meshes(k)).toBeGreaterThanOrEqual(8);
      run(k);
    }
  });

  it('upgrade paths, a rival and fitted parts all show on the machine', () => {
    const cnc = STATIONS.find((s) => s.id === 'CNC') as Station;
    const bare = meshes(buildMachine(cnc, look(), 0, 0));
    const k = buildMachine(cnc, look({ tune: { CNC: 'ab' }, rival: { CNC: '💦' }, parts: { CNC: ['🔧', '📡', '🧪'] } }), 0, 0);
    // Two path lamps, the rival's ring and icon, and each part's icon over a gadget of its own (charms.ts).
    expect(meshes(k)).toBeGreaterThanOrEqual(bare + 2 + 2 + 3 * 2);
    run(k);
  });

  it('F-055: the parts of a machine that never move are merged, so a long line is not ten thousand things to draw', () => {
    const drawn = (k: Kit) => {
      let n = 0, tris = 0;
      k.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!o.visible) return;
        if ((o as THREE.Sprite).isSprite) n++;
        if (!m.isMesh) return;
        n++;
        tris += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
      });
      return { n, tris };
    };
    let before = 0, after = 0, worst = 0;
    for (const st of STATIONS) {
      const k = buildMachine(st, look({ mk: { [st.id]: 3 }, levels: Object.fromEntries(UPGRADES.map((u) => [u.id, 5])) }), 0x888888, 1, upgradeHosts(STATIONS)[st.id] ?? []);
      const a = drawn(k);
      const merged = k.bake();
      const b = drawn(k);
      expect(merged, st.id).toBeGreaterThan(3);
      // Nothing is lost: the same triangles, in fewer meshes.
      expect(b.tris, st.id).toBe(a.tris);
      // And it still runs: what moves was left alone.
      run(k);
      before += a.n;
      after += b.n;
      worst = Math.max(worst, b.n);
    }
    // Seen 2026-12-20: 9,000 meshes for the whole catalogue before (25 frames a second on an RTX 5080).
    expect(before / STATIONS.length).toBeGreaterThan(40);
    expect(after / STATIONS.length).toBeLessThan(18);
    expect(worst).toBeLessThan(70);
  });
});
