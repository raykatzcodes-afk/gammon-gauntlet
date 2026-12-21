import { describe, expect, it } from 'vitest';
import { STATIONS, WORKSHOPS } from './content.ts';
import { MODULES, copyPrice } from './modules.ts';
import { glory, gloryTier, stationWorth, GLORY_FROM, GLORY_FULL } from './glory.ts';
import type { Plant } from './sim.ts';

const base: Plant = { product: 'classic', levels: {}, installed: [] };

describe('glory: what a station has had spent on it', () => {
  it('a bare line is worth nothing and has no glory', () => {
    expect(stationWorth(base)).toEqual({});
    expect(glory(0)).toBe(0);
    expect(gloryTier(0)).toBe(0);
  });

  it('counts a bought station, its Mk, and the parts fitted there (not the ones on the shelf)', () => {
    const st = STATIONS.find((s) => s.price)!;
    const w = WORKSHOPS[0];
    const part = MODULES.find((x) => x.scope === 'station')!;
    const plant: Plant = {
      ...base,
      installed: [st.id],
      mk: { [w.id]: 3 },
      parts: [
        { uid: `${part.id}#1`, id: part.id, trait: 'standard', at: st.id },
        { uid: `${part.id}#2`, id: part.id, trait: 'standard' },
      ],
    };
    const worth = stationWorth(plant);
    expect(worth[st.id]).toBe(st.price! + copyPrice(part, 'standard') + (w.id === st.id ? w.tiers[1].cost + w.tiers[2].cost : 0));
    if (w.id !== st.id) expect(worth[w.id]).toBe(w.tiers[1].cost + w.tiers[2].cost);
  });

  it('grows with the price, on a log scale, and stays within 0..1', () => {
    expect(glory(50)).toBeGreaterThan(0);
    expect(glory(GLORY_FROM * 10)).toBeGreaterThan(glory(GLORY_FROM * 2));
    expect(glory(GLORY_FULL)).toBe(1);
    expect(glory(GLORY_FULL * 50)).toBe(1);
    expect(gloryTier(100)).toBe(1);
    expect(gloryTier(GLORY_FULL)).toBe(5);
    // Ten times the money is the same step anywhere on the scale.
    expect(glory(20_000) - glory(2_000)).toBeCloseTo(glory(200_000) - glory(20_000), 6);
  });
});
