/**
 * Shortcuts: a button that cannot be pressed says why, and when the reason is something the plant can get (a station,
 * a machine's next Mk, a product's tooling, a robot), a click on it goes to where that is bought. Every greyed-out
 * buy button in the game asks here.
 */
import {
  BOSS_LEVELS, BREWS, GIGA, MAX_LEVEL, MAX_MK, PRODUCT, PRODUCTS, ROBOT, ROLE, RUN_OPEN, SHOP_STATIONS, STATION, UPGRADE, USE_TIER, WORKSHOP, WORKSHOP_OF,
  improvementCap, routeFor, type GigaId, type ProductId, type RobotId, type RoleId, type StationId, type UpgradeId, type WorkshopId,
} from './content.ts';
import { fitsStation, MODULE, type ModuleId } from './modules.ts';
import { beerCap, bossOpen, listPrice, stepBefore, unlocked, type Owned, type Purchase } from './progress.ts';
import { RIVAL, parseTune } from './rivals.ts';
import { mkOf } from './sim.ts';

/** Where a shortcut goes. */
export type Go =
  /** The line builder, at a station (to buy it, or put it on the line). */
  | { to: 'station'; id: StationId }
  /** The line builder, at a station's machine (its next Mk). */
  | { to: 'machine'; id: StationId }
  /** The Products tab, at a product to tool up for. */
  | { to: 'product'; id: ProductId }
  /** The shop's robots, at one. */
  | { to: 'robot'; id: RobotId };

export interface Locked {
  /** Why it cannot be bought, in a sentence. */
  why: string;
  /** What the button says. */
  label: string;
  /** Where a click goes; null when there is nowhere (more runs to finish, a cap reached). */
  go: Go | null;
}

const topTier = (o: Owned) => Math.max(...o.products.map((p) => PRODUCT[p].tier));
const productAt = (tier: number) => PRODUCTS.find((p) => p.tier === tier)!;
/** Tool up for the product of a tier: the shortcut every tier lock shares. */
const toolUp = (tier: number, what: string): Locked => {
  const p = productAt(tier);
  return { why: `${what} comes with the ${p.name}: tool up for it in Products.`, label: `Tool up for ${p.name}`, go: { to: 'product', id: p.id } };
};
const machine = (ws: WorkshopId, mk: number, what: string): Locked => ({
  why: `${what} needs the ${STATION[ws].name} machine at Mk ${mk}.`,
  label: `Needs ${STATION[ws].name} Mk ${mk}`,
  go: { to: 'machine', id: ws },
});

/** Why an item cannot be bought now and where to go for it; null when it can be bought, or nothing stands in the way but money. */
export function whyLocked(o: Owned, kind: Purchase['kind'], id: string): Locked | null {
  if (listPrice(o, kind, id) !== null) return null;
  const { plant } = o;
  const top = topTier(o);
  switch (kind) {
    case 'station': {
      const s = STATION[id];
      if (!s || plant.installed.includes(id)) return null;
      if (s.after && !stepBefore(o, s)) {
        return { why: `${s.name} opens once the ${STATION[s.after].name} is bought.`, label: `Opens after ${STATION[s.after].name}`, go: { to: 'station', id: s.after } };
      }
      if (s.tier > top) {
        const lock = toolUp(s.tier, s.name);
        // A station a lower product can use also opens after enough runs.
        return USE_TIER[s.id] <= top ? { ...lock, why: `${lock.why} Or finish ${RUN_OPEN[s.tier]} runs.` } : lock;
      }
      return null;
    }
    case 'mk': {
      const w = WORKSHOP[id as WorkshopId];
      if (!w || mkOf(plant, w.id) >= MAX_MK) return null;
      return w.tier > top ? toolUp(w.tier, `${STATION[w.id].name}'s machine`) : null;
    }
    case 'level': {
      const u = UPGRADE[id as UpgradeId];
      if (!u) return null;
      if (u.tier > top) return toolUp(u.tier, u.name);
      const ws = WORKSHOP_OF[u.id];
      const level = plant.levels[u.id] ?? 0;
      if (ws && level < MAX_LEVEL && level >= improvementCap(mkOf(plant, ws)) && mkOf(plant, ws) < MAX_MK) {
        return machine(ws, mkOf(plant, ws) + 1, `${u.name} level ${level + 1}`);
      }
      return null;
    }
    case 'giga': {
      const g = GIGA[id as GigaId];
      return g && g.tier > top && !(plant.giga ?? []).includes(g.id) ? toolUp(g.tier, g.name) : null;
    }
    case 'crew': {
      const r = ROLE[id as RoleId];
      return r?.tier !== undefined && r.tier > top ? toolUp(r.tier, r.name) : null;
    }
    case 'robot': {
      const r = ROBOT[id as RobotId];
      if (!r) return null;
      if (r.tier > top) return toolUp(r.tier, r.name);
      if (r.id === 'beerbot' && (plant.robots?.beerbot ?? 0) >= beerCap(plant, 'beerbot') && beerCap(plant, 'beerbot') === 1) {
        return { why: 'Your HR manager allows one beerbot on the line.', label: 'HR allows one', go: null };
      }
      return null;
    }
    case 'module': {
      const x = MODULE[id];
      if (!x || unlocked(o, x)) return null;
      if (x.unlock.tier > top) return toolUp(x.unlock.tier, x.name);
      return { why: `${x.name} unlocks after ${x.unlock.runs} finished runs (${o.runs ?? 0} so far).`, label: `After ${x.unlock.runs} runs`, go: null };
    }
    case 'rival': {
      const x = RIVAL[id];
      if (!x || (plant.rivals ?? []).includes(id)) return null;
      if (STATION[x.of].tier > top) return toolUp(STATION[x.of].tier, x.name);
      return { why: `${x.name} is for sale after ${x.runs} finished runs (${o.runs ?? 0} so far).`, label: `After ${x.runs} runs`, go: null };
    }
    case 'tune': {
      const t = parseTune(id);
      if (!t) return null;
      const st = STATION[t.station];
      if (st.price !== undefined && !plant.installed.includes(st.id)) {
        return { why: `An upgrade path for the ${st.name}: buy the station first.`, label: `Get ${st.name} first`, go: { to: 'station', id: st.id } };
      }
      if (st.price === undefined && st.tier > top) return toolUp(st.tier, st.name);
      return null;
    }
    case 'boss': {
      const b = BOSS_LEVELS[Number(id) - 1];
      if (!b || bossOpen(o, b.level) || b.tier <= top) return null;
      return toolUp(b.tier, b.name);
    }
    case 'brew': {
      const b = BREWS[Number(id) - 1];
      if (!b) return null;
      if (!(plant.robots?.beerbot ?? 0)) return { why: `${b.name} needs a beerbot to pour it.`, label: 'Get a beerbot first', go: { to: 'robot', id: 'beerbot' } };
      if (b.tier > (plant.brew ?? 1) + 1) return { why: `Brews go up a tier at a time: ${BREWS[b.tier - 2].name} first.`, label: `${BREWS[b.tier - 2].name} first`, go: null };
      return null;
    }
    case 'product': {
      const p = PRODUCT[id as ProductId];
      const prev = p && PRODUCTS.find((q) => q.tier === p.tier - 1);
      if (!p || o.products.includes(p.id) || !prev || o.products.includes(prev.id)) return null;
      return { why: `Tool up for the ${prev.name} first.`, label: `Unlock ${prev.name} first`, go: { to: 'product', id: prev.id } };
    }
    default:
      return null;
  }
}

/**
 * A station part with nowhere on the line to go: the stations it fits that the plant could get (bought next, or not
 * on this product's line yet), each a shortcut to it. Cheapest first, a few at most.
 */
export function partHomes(o: Owned, id: ModuleId, max = 4): { station: StationId; lock: Locked }[] {
  const x = MODULE[id];
  if (!x || x.scope !== 'station') return [];
  const onLine = new Set(routeFor(o.plant.product, o.plant.installed).map((s) => s.id));
  return SHOP_STATIONS.filter((s) => !onLine.has(s.id) && fitsStation(x, s))
    .map((s) => {
      const blocked = whyLocked(o, 'station', s.id);
      const stored = (o.stored ?? []).includes(s.id);
      const lock: Locked = blocked ?? {
        why: stored ? `${x.name} fits the ${s.name}, which is in storage: put it back on the line.` : `${x.name} fits the ${s.name}: buy it in the line builder.`,
        label: stored ? `Put ${s.name} back` : `Get ${s.name}`,
        go: { to: 'station', id: s.id },
      };
      return { station: s.id, lock, price: blocked ? Infinity : (s.price ?? 0) };
    })
    .sort((a, b) => a.price - b.price)
    .slice(0, max)
    .map(({ station, lock }) => ({ station, lock }));
}
