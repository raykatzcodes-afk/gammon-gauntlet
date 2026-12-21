// What the 3D line dresses its machines from (machines/index.ts PlantLook), read off the plant: each machine's Mk,
// the improvements, giga projects, upgrade paths, the rivals standing in, the parts fitted and what has been spent
// on each station. Kept out of FactoryView so it loads with the 3D stage, not on the first load.

import { MODULE } from '../factory/modules.ts';
import { RIVAL, type RivalId } from '../factory/rivals.ts';
import { stationWorth } from '../factory/glory.ts';
import type { Plant } from '../factory/sim.ts';
import { NO_LOOK, type PartLook, type PlantLook } from './machines/index.ts';

/** The plant's look; `over` gives what is not the plant's to say (the week's build spec and material, the run's cards). */
export function lookOf(plant: Plant, over: Partial<PlantLook> = {}): PlantLook {
  const parts: Record<string, PartLook[]> = {};
  for (const part of plant.parts ?? []) {
    const x = MODULE[part.id];
    if (part.at && x) (parts[part.at] ??= []).push({ icon: x.icon, cat: x.cat, id: x.id });
  }
  return {
    ...NO_LOOK,
    mk: plant.mk ?? {},
    levels: plant.levels,
    giga: plant.giga ?? [],
    tune: plant.tune ?? {},
    rival: Object.fromEntries(Object.entries(plant.chosen ?? {}).map(([st, id]) => [st, RIVAL[id as RivalId]?.icon])),
    parts,
    worth: stationWorth(plant),
    ...over,
  };
}
