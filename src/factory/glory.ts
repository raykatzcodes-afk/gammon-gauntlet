// What has been spent on each station of the line, and how much "glory" that earns it on the 3D line and in the
// builder: a faint gold trim for a cheap part, a halo, glints and a pillar of light for a fortune. The celebration
// when something new is installed is scaled the same way, by what it cost.

import { STATION, WORKSHOP, type StationId, type WorkshopId } from './content.ts';
import { MODULE, copyPrice } from './modules.ts';
import { RIVAL, treeFor } from './rivals.ts';
import type { Plant } from './sim.ts';

/** Dollars spent on each station: the station itself, its machine's Mk, the rival standing in, its upgrade paths and the parts fitted. */
export function stationWorth(plant: Plant): Record<StationId, number> {
  const worth: Record<StationId, number> = {};
  const add = (id: StationId, n: number) => {
    if (n > 0) worth[id] = (worth[id] ?? 0) + n;
  };
  for (const id of plant.installed) add(id, STATION[id]?.price ?? 0);
  for (const [id, level] of Object.entries(plant.mk ?? {})) {
    const w = WORKSHOP[id as WorkshopId];
    for (let mk = 1; w && mk < (level ?? 1) && mk < w.tiers.length; mk++) add(id, w.tiers[mk].cost);
  }
  for (const [id, rival] of Object.entries(plant.chosen ?? {})) add(id, (rival && RIVAL[rival]?.price) || 0);
  for (const [id, path] of Object.entries(plant.tune ?? {})) {
    const st = STATION[id];
    if (!st || !path) continue;
    const tree = treeFor(st);
    for (let i = 0; i < path.length; i++) add(id, tree[i]?.price ?? 0);
  }
  for (const part of plant.parts ?? []) {
    const x = MODULE[part.id];
    if (part.at && x) add(part.at, copyPrice(x, part.trait));
  }
  return worth;
}

/** Glory starts at this many dollars and is full at GLORY_FULL. */
export const GLORY_FROM = 200;
export const GLORY_FULL = 1_000_000;

/** 0..1 for a sum of money, on a log scale: each ten times the money is the same step up. Anything spent at all shows a little. */
export function glory(dollars: number): number {
  if (!(dollars > 0)) return 0;
  const g = Math.log(dollars / GLORY_FROM) / Math.log(GLORY_FULL / GLORY_FROM);
  return Math.max(0.06, Math.min(1, g));
}

/** Glory in five steps (0 = nothing spent), for the builder's tiles. */
export const gloryTier = (dollars: number) => (dollars > 0 ? Math.max(1, Math.ceil(glory(dollars) * 5)) : 0);
