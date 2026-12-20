import { describe, expect, it } from 'vitest';
import { RUN_OPEN, SHOP_STATIONS, STATION, STATIONS, USE_TIER, routeFor } from './content.ts';
import { floorSlots, moduleEffects } from './floor.ts';
import { RIVAL, RIVALS, TAKT_CAP, TUNES, parseTune, treeFor, tuneIds } from './rivals.ts';
import { chooseRival, listPrice, nextPurchase, purchase, applyPurchase, weekFigures, type Owned } from './progress.ts';
import { lineFor, stationMods, type Plant } from './sim.ts';
import { parseDetail, plantItems } from '../telemetry/detail.ts';

const base: Plant = { product: 'classic', levels: {}, installed: [], materials: ['wood'], crew: {}, robots: {} };
const owned = (plant: Plant = base, runs = 0, products: Owned['products'] = ['classic']): Owned => ({ plant, products, runs });
const defects = (plant: Plant, id: string) => STATION[id].baseDefect * (lineFor(plant, []).defectMult[id] ?? 1);
/** The station ids the catalogue had before the station rework. */
const BEFORE = 104;

describe('stations: rivals, upgrade paths and more of them (F-041)', () => {
  it('F-041: the catalogue has 40+ more stations, and every process step you buy has a gain for the line and a defect it can make', () => {
    expect(STATIONS.length).toBeGreaterThanOrEqual(BEFORE + 40);
    expect(new Set(STATIONS.map((s) => s.id)).size).toBe(STATIONS.length);
    const bought = STATIONS.filter((s) => s.kind === 'process' && s.price !== undefined);
    expect(bought.length).toBeGreaterThanOrEqual(8);
    for (const s of bought) {
      expect(s.fx, s.id).toBeDefined();
      expect(moduleEffects(s.fx!).some((e) => e.good), s.id).toBe(true);
      expect(s.defects.length, s.id).toBeGreaterThan(0);
      expect(s.id.length, s.id).toBeLessThanOrEqual(8);
    }
    // The classic line, where most of a player's runs go, got the most new choices.
    expect(SHOP_STATIONS.filter((s) => s.tier === 0).length).toBeGreaterThanOrEqual(25);
  });

  it('F-041: every rival and every upgrade path gives something and costs something', () => {
    expect(RIVALS.length).toBeGreaterThanOrEqual(40);
    for (const x of RIVALS) {
      const fx = moduleEffects(x);
      expect(fx.some((e) => e.good) && fx.some((e) => !e.good), x.id).toBe(true);
      expect(STATION[x.of], x.id).toBeDefined();
    }
    for (const kind of ['process', 'test', 'aid'] as const) {
      const st = STATIONS.find((s) => s.kind === kind)!;
      for (const l of treeFor(st)) {
        for (const p of [l.a, l.b]) {
          const fx = moduleEffects(p.fx);
          expect(fx.some((e) => e.good) && fx.some((e) => !e.good), `${kind} ${l.level}${p.key}`).toBe(true);
        }
      }
    }
  });

  it('F-041: a rival standing in a step changes that step only, and the standard station can go back for nothing', () => {
    const o = owned(base, 0);
    const r = purchase(o, 'rival', 'waterjet', 1e6);
    expect(r).not.toBeNull();
    const withJet = r!.owned.plant;
    expect(withJet.chosen?.CNC).toBe('waterjet');
    expect(defects(withJet, 'CNC')).toBeCloseTo(defects(base, 'CNC') * RIVAL.waterjet.defects!, 6);
    expect(defects(withJet, 'CARVE')).toBeCloseTo(defects(base, 'CARVE'), 6);
    expect(lineFor(withJet, []).lotSize).toBeLessThanOrEqual(lineFor(base, []).lotSize);
    // Back to the router, then the waterjet again, free: it is owned.
    const back = chooseRival(withJet, 'CNC', null)!;
    expect(defects(back, 'CNC')).toBeCloseTo(defects(base, 'CNC'), 6);
    expect(chooseRival(back, 'CNC', 'waterjet')?.chosen?.CNC).toBe('waterjet');
    // Not a rival of that step, or not owned: refused.
    expect(chooseRival(back, 'CARVE', 'waterjet')).toBeNull();
    expect(chooseRival(base, 'CNC', 'waterjet')).toBeNull();
    // A rival opens with runs.
    expect(listPrice(owned(base, 0), 'rival', 'cnc_5axis')).toBeNull();
    expect(listPrice(owned(base, RIVAL.cnc_5axis.runs), 'rival', 'cnc_5axis')).not.toBeNull();
  });

  it('F-041: upgrade paths go level by level, one path a level, and switching a path costs again', () => {
    const o = owned(base);
    expect(listPrice(o, 'tune', 'CNC:2a')).toBeNull();
    const one = purchase(o, 'tune', 'CNC:1b', 1e6)!;
    expect(one.owned.plant.tune?.CNC).toBe('b');
    expect(defects(one.owned.plant, 'CNC')).toBeCloseTo(defects(base, 'CNC') * treeFor(STATION.CNC)[0].b.fx.defects!, 6);
    expect(listPrice(one.owned, 'tune', 'CNC:1b')).toBeNull();
    const two = purchase(one.owned, 'tune', 'CNC:2a', 1e6)!;
    expect(two.owned.plant.tune?.CNC).toBe('ba');
    const switched = purchase(two.owned, 'tune', 'CNC:1a', 1e6)!;
    expect(switched.cost).toBeGreaterThan(0);
    expect(switched.owned.plant.tune?.CNC).toBe('aa');
    // A station not on the line has no upgrades to buy.
    expect(listPrice(o, 'tune', 'VIBE:1a')).toBeNull();
    expect(parseTune('CNC:4a')).toBeNull();
    expect(tuneIds(STATION.CNC)).toHaveLength(6);
  });

  it('F-041: faster stations add whole sets, at most TAKT_CAP of them: the line runs at its slowest step\u2019s pace', () => {
    const lot = (plant: Plant) => lineFor(plant, []).lotSize;
    const one: Plant = { ...base, tune: { CNC: 'a' } };
    expect(lot(one)).toBe(lot(base) + 1);
    const many: Plant = { ...base, tune: { CNC: 'a', CARVE: 'a', SAND: 'a', PAINT: 'a', FINISH: 'a' } };
    expect(lot(many)).toBe(lot(base) + TAKT_CAP);
  });

  it('F-041: an aid\u2019s upgrade path makes its help stronger', () => {
    const plant: Plant = { ...base, installed: ['DUST'] };
    const stronger: Plant = { ...plant, tune: { DUST: 'a' } };
    expect(defects(stronger, 'SAND')).toBeLessThan(defects(plant, 'SAND'));
  });

  it('F-041: a classic line can grow past its tier: a higher test with work on it opens with finished runs', () => {
    expect(USE_TIER.VIBE).toBe(0);
    const early = owned(base, 0);
    const later = owned(base, RUN_OPEN[STATION.VIBE.tier]);
    expect(listPrice(early, 'station', 'VIBE')).toBeNull();
    expect(listPrice(later, 'station', 'VIBE')).not.toBeNull();
    const bought = applyPurchase(later, { kind: 'station', id: 'VIBE', cost: 0 });
    expect(routeFor('classic', bought.plant.installed).map((s) => s.id)).toContain('VIBE');
    expect(floorSlots('classic', [], [], 'wood', ['VIBE']).some((s) => s.station.id === 'VIBE')).toBe(true);
    expect(floorSlots('classic', [], [], 'wood').some((s) => s.station.id === 'VIBE')).toBe(false);
    // A test with nothing to do on a classic set (a GNSS simulator) never opens there.
    expect(USE_TIER.GNSSTEST).toBeGreaterThan(0);
  });

  it('F-041: a process step you buy acts on the whole line while it stands on it', () => {
    const plain = lineFor(base, []);
    const gift = lineFor({ ...base, installed: ['GIFT'] }, []);
    expect(gift.margin).toBeGreaterThan(plain.margin);
    expect(gift.route.map((s) => s.id)).toContain('GIFT');
    // The planer cuts the router's defects, not its own step's.
    expect(defects({ ...base, installed: ['PLANE'] }, 'CNC')).toBeLessThan(defects(base, 'CNC'));
    expect(stationMods({ ...base, installed: ['PLANE'] }, routeFor('classic', ['PLANE'])).map((m) => m.src)).toEqual(['station']);
  });

  it('F-041: the headless lines buy a rival or an upgrade path only when the week comes out better', () => {
    let o = owned({ ...base, workers: 8 }, 6);
    let bank = 1e9;
    for (let i = 0; i < 150; i++) {
      const p = nextPurchase(o, bank);
      if (!p) break;
      if (p.kind === 'rival' || p.kind === 'tune') {
        const after = applyPurchase(o, p).plant;
        expect(weekFigures(after, 1).value, `${p.kind} ${p.id}`).toBeGreaterThan(weekFigures(o.plant, 1).value);
      }
      o = applyPurchase(o, p);
      bank -= p.cost;
    }
  });

  it('F-041: the MES takes the rivals and upgrade paths a plant reports', () => {
    const plant: Plant = { ...base, rivals: ['waterjet', 'master_carver'], chosen: { CNC: 'waterjet' }, tune: { CNC: 'ab', SAND: 'b' } };
    const items = plantItems({ plant });
    expect(items).toContainEqual({ kind: 'rival', id: 'waterjet', qty: 2 });
    expect(items).toContainEqual({ kind: 'rival', id: 'master_carver', qty: 1 });
    expect(items).toContainEqual({ kind: 'tune', id: 'CNC:ab', qty: 2 });
    const ev = parseDetail({ type: 'PLANT_REPORTED', runId: 'r1', lotNo: 0, product: 'classic', items, at: 1 });
    expect(ev).not.toBeNull();
    for (const kind of ['rival', 'tune'] as const) {
      const id = kind === 'rival' ? 'waterjet' : 'CNC:2b';
      expect(parseDetail({ type: 'PURCHASE', runId: 'r1', lotNo: 1, kind, id, cost: 10, bank: 5, midRun: true, at: 1 }), kind).not.toBeNull();
    }
    expect(parseDetail({ type: 'PURCHASE', runId: 'r1', lotNo: 1, kind: 'tune', id: 'CNC:9z', cost: 10, bank: 5, midRun: true, at: 1 })).toBeNull();
    expect(TUNES).toContain('bbb');
  });
});
