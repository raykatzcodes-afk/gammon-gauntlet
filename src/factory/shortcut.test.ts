import { describe, expect, it } from 'vitest';
import { FAB_CHAIN, SHOP_STATIONS, STATION, WORKSHOP_OF, routeFor, type UpgradeId } from './content.ts';
import { fitsStation, MODULE, MODULES } from './modules.ts';
import { listPrice, NEW_FACTORY, placesFor, type Owned } from './progress.ts';
import { partHomes, whyLocked } from './shortcut.ts';
import type { Plant } from './sim.ts';

const classic: Owned = { plant: NEW_FACTORY.plant, products: ['classic'], runs: 0 };
const smart = (p: Partial<Plant> = {}, more: Partial<Owned> = {}): Owned => ({ plant: { ...NEW_FACTORY.plant, product: 'smart', ...p }, products: ['classic', 'smart'], runs: 0, ...more });

describe('shortcuts: a button that cannot be pressed goes to what it waits for', () => {
  it('says nothing about what can be bought, or what only money stands in the way of', () => {
    expect(listPrice(classic, 'station', 'MOIST')).not.toBeNull();
    expect(whyLocked(classic, 'station', 'MOIST')).toBeNull();
    expect(whyLocked(classic, 'robot', 'roomba')).toBeNull();
    // Owned or maxed: nothing to go and get.
    expect(whyLocked({ ...classic, plant: { ...classic.plant, installed: ['MOIST'] } }, 'station', 'MOIST')).toBeNull();
  });

  it('a later product\u2019s things go to that product: stations, machines, giga projects, robots, parts, the next product', () => {
    const toSmart = { to: 'product', id: 'smart' };
    expect(whyLocked(classic, 'station', 'POLYSI')?.go).toEqual(toSmart);
    expect(whyLocked(classic, 'robot', 'tender')?.go).toEqual(toSmart);
    const part = MODULES.find((x) => x.unlock.tier === 1)!;
    expect(whyLocked(classic, 'module', part.id)).toMatchObject({ go: toSmart, label: 'Tool up for Smart LED set' });
    // A product two tiers up waits for the one between.
    expect(whyLocked(classic, 'product', 'tracker')).toMatchObject({ go: toSmart, label: 'Unlock Smart LED set first' });
    expect(whyLocked(classic, 'product', 'smart')).toBeNull();
  });

  it('a wafer-fab step goes to the step before it', () => {
    expect(whyLocked(smart(), 'station', 'INGOT')).toMatchObject({ go: { to: 'station', id: 'POLYSI' }, label: `Opens after ${STATION.POLYSI.name}` });
    expect(whyLocked(smart({ installed: ['POLYSI'] }), 'station', 'INGOT')).toBeNull();
    // In storage counts as bought.
    expect(whyLocked(smart({}, { stored: ['POLYSI'] }), 'station', 'INGOT')).toBeNull();
    expect(whyLocked(smart({ installed: FAB_CHAIN.slice(0, 4) }), 'station', 'EXPOSE')?.go).toEqual({ to: 'station', id: 'RESIST' });
  });

  it('an improvement capped by its machine goes to the machine', () => {
    const [id, ws] = Object.entries(WORKSHOP_OF)[0] as [UpgradeId, string];
    const capped: Owned = { ...classic, plant: { ...classic.plant, levels: { [id]: 2 } } };
    expect(listPrice(capped, 'level', id)).toBeNull();
    expect(whyLocked(capped, 'level', id)).toMatchObject({ go: { to: 'machine', id: ws }, label: `Needs ${STATION[ws].name} Mk 2` });
  });

  it('a brew goes to the beerbot it needs; HR\u2019s limit has nowhere to go and says why', () => {
    expect(whyLocked(classic, 'brew', '2')).toMatchObject({ go: { to: 'robot', id: 'beerbot' }, label: 'Get a beerbot first' });
    const hr: Owned = { ...classic, plant: { ...classic.plant, robots: { beerbot: 1 }, crew: { hr: 1 } } };
    expect(whyLocked(hr, 'robot', 'beerbot')).toMatchObject({ go: null, why: 'Your HR manager allows one beerbot on the line.' });
  });

  it('waiting on finished runs has nowhere to go, and says how many', () => {
    const later = MODULES.find((x) => x.unlock.tier === 0 && x.unlock.runs > 0)!;
    const lock = whyLocked(classic, 'module', later.id)!;
    expect(lock.go).toBeNull();
    expect(lock.why).toContain(`${later.unlock.runs} finished runs`);
  });

  it('a part with no socket on the line lists the stations it fits, each a shortcut to it', () => {
    const o = smart();
    const onLine = new Set(routeFor('smart', []).map((s) => s.id));
    const homeless = MODULES.filter((x) => x.scope === 'station' && x.unlock.tier <= 1 && placesFor(o.plant, x.id).length === 0);
    const withHomes = homeless.filter((x) => partHomes(o, x.id).length > 0);
    expect(withHomes.length).toBeGreaterThan(0);
    for (const x of withHomes) {
      const homes = partHomes(o, x.id);
      expect(homes.length).toBeLessThanOrEqual(4);
      for (const h of homes) {
        expect(onLine.has(h.station), `${x.id} ${h.station}`).toBe(false);
        expect(fitsStation(MODULE[x.id], STATION[h.station])).toBe(true);
        expect(h.lock.go, `${x.id} ${h.station}`).not.toBeNull();
        // A station for sale now is the shortcut itself; a locked one goes to what unlocks it.
        if (listPrice(o, 'station', h.station) !== null) expect(h.lock.go).toEqual({ to: 'station', id: h.station });
      }
    }
    // The ones to buy now come before the ones still locked.
    const mixed = withHomes.map((x) => partHomes(o, x.id, SHOP_STATIONS.length).map((h) => listPrice(o, 'station', h.station) !== null));
    for (const m of mixed) expect(m).toEqual([...m].sort((a, b) => Number(b) - Number(a)));
    // A plant part has no station to go to.
    expect(partHomes(o, MODULES.find((x) => x.scope === 'plant')!.id)).toEqual([]);
  });
});
