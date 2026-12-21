// The machine gallery (open the game with #machines): every station's machine on a line of its own, at the Mk,
// material, part options and improvement level picked here. For looking at the machines (machines/) without
// playing a run up to them; the game itself never shows this page.

import { useState } from 'react';
import {
  AREA_LABEL, GIGAS, KAIZENS, MATERIALS, OPTIONS, SLOTS, STATIONS, UPGRADES, type Area, type MaterialId, type Spec,
} from '../factory/content.ts';
import { Stage3D, type PlantLook } from './Stage3D.tsx';
import { AREA_COLOR } from './theme.ts';

const AREAS = Object.keys(AREA_LABEL) as Area[];

const CHARM_CATS = ['tool', 'litho', 'etch', 'metro', 'test', 'amhs', 'quality', 'scifi', 'tool', 'litho', 'etch'];
const CHARM_ICONS: Record<string, string> = { tool: '🔧', litho: '🔆', etch: '⚗️', metro: '📏', test: '🧪', amhs: '🚚', quality: '🛡️', scifi: '🛸' };

export function MachineGallery() {
  const [area, setArea] = useState<Area | 'ALL'>('WOOD');
  const [mk, setMk] = useState(1);
  const [level, setLevel] = useState(0);
  const [material, setMaterial] = useState<MaterialId>('wood');
  const [option, setOption] = useState(0);
  const [extras, setExtras] = useState(false);
  const route = STATIONS.filter((s) => area === 'ALL' || s.area === area);
  // The n-th option of every slot (the first is the standard one).
  const spec: Spec = Object.fromEntries(SLOTS.map((sl) => {
    const all = OPTIONS.filter((o) => o.slot === sl.id);
    return [sl.id, all[Math.min(option, all.length - 1)].id];
  }));
  const look: PlantLook = {
    mk: Object.fromEntries(route.map((s) => [s.id, mk])),
    levels: Object.fromEntries(UPGRADES.map((u) => [u.id, level])),
    spec, material,
    giga: extras ? GIGAS.map((g) => g.id) : [],
    tune: extras ? Object.fromEntries(route.map((s, i) => [s.id, ['a', 'ab', 'bba', 'b'][i % 4]])) : {},
    rival: extras ? Object.fromEntries(route.filter((_, i) => i % 3 === 0).map((s) => [s.id, '💦'])) : {},
    // A few parts of every category round every other machine, and glory climbing along the line from $200 to $1,000,000.
    parts: extras
      ? Object.fromEntries(route.filter((_, i) => i % 2 === 0).map((s, i) => [s.id, CHARM_CATS.slice(i % 5, (i % 5) + 4).map((cat, j) => ({ icon: CHARM_ICONS[cat], cat, id: `${cat}${i}${j}` }))]))
      : {},
    worth: extras ? Object.fromEntries(route.map((s, i) => [s.id, 200 * 5000 ** (i / Math.max(1, route.length - 1))])) : {},
    cards: extras ? KAIZENS.map((k) => k.icon) : [],
  };
  return (
    <main className="app" style={{ padding: 12 }}>
      <h1 style={{ fontSize: 18, margin: '0 0 8px' }}>🏭 Machine gallery</h1>
      <p className="row" style={{ gap: 8, flexWrap: 'wrap', display: 'flex', alignItems: 'center', margin: '0 0 8px' }}>
        <select value={area} onChange={(e) => setArea(e.target.value as Area | 'ALL')} aria-label="Area">
          {AREAS.map((a) => (
            <option key={a} value={a}>{AREA_LABEL[a]}</option>
          ))}
          <option value="ALL">Every station</option>
        </select>
        {[1, 2, 3].map((n) => (
          <button key={n} className={mk === n ? 'on' : ''} aria-pressed={mk === n} onClick={() => setMk(n)}>Mk {'I'.repeat(n)}</button>
        ))}
        <select value={material} onChange={(e) => setMaterial(e.target.value as MaterialId)} aria-label="Board material">
          {MATERIALS.map((m) => (
            <option key={m.id} value={m.id}>{m.icon} {m.name}</option>
          ))}
        </select>
        <label>Part options <input type="range" min={0} max={4} value={option} onChange={(e) => setOption(Number(e.target.value))} /></label>
        <label>Improvements <input type="range" min={0} max={5} value={level} onChange={(e) => setLevel(Number(e.target.value))} /> {level}</label>
        <label><input type="checkbox" checked={extras} onChange={(e) => setExtras(e.target.checked)} /> Paths, rivals, parts, cards, giga projects</label>
      </p>
      <Stage3D state={{ route, lot: null, beat: -1, tickMs: 100, showcase: true }} colours={AREA_COLOR} shipped={0} scrapped={0} returns={0} look={look} detail="high" />
    </main>
  );
}
