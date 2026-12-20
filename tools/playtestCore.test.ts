import { describe, expect, it } from 'vitest';
import { pickPurchase, seedStorage } from './playtestCore.ts';
import { loadTour, tourOnArrival } from '../src/ui/tutorial.ts';

/** A Storage on a Map, installed as the global localStorage so the game's own readers see it. */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  const s = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
  (globalThis as { localStorage?: Storage }).localStorage = s;
  return s;
}

describe('playtest bot storage seed', () => {
  it('F-049: a bot on a fresh browser does not get the tutorial, whose welcome card covers Go', () => {
    const storage = memoryStorage();
    seedStorage({ player: '', bank: 0, tour: false }, storage);
    // The game's own check: no tour on arrival for a player with no runs.
    expect(tourOnArrival(loadTour(), 0)).toBe(false);
  });

  it('F-049: TOUR=1 leaves the tutorial on, and an earlier tour save is kept', () => {
    let storage = memoryStorage();
    seedStorage({ player: '', bank: 0, tour: true }, storage);
    expect(tourOnArrival(loadTour(), 0)).toBe(true);
    storage = memoryStorage();
    storage.setItem('gammon-gauntlet-tutorial', JSON.stringify({ at: 4, over: false }));
    seedStorage({ player: '', bank: 0, tour: false }, storage);
    expect(loadTour()).toEqual({ at: 4, over: false });
  });

  it('seeds the name and raises the bank, never lowers it', () => {
    const storage = memoryStorage();
    storage.setItem('gammon-gauntlet-save', JSON.stringify({ bank: 900, runs: 2 }));
    seedStorage({ player: 'Bot', bank: 500, tour: false }, storage);
    expect(storage.getItem('gammon-gauntlet-player')).toBe('Bot');
    expect(JSON.parse(storage.getItem('gammon-gauntlet-save')!)).toEqual({ bank: 900, runs: 2 });
    seedStorage({ player: '', bank: 5000, tour: false }, storage);
    expect(JSON.parse(storage.getItem('gammon-gauntlet-save')!).bank).toBe(5000);
  });
});

describe('playtest bot shop picks', () => {
  it('F-050: a machine chip that only opens the line builder is not a purchase', () => {
    // The enabled buttons of the Board materials tab on a fresh demo save ($0), 2026-12-20: all of them chips.
    const fresh = ['🔧 Kiln drying Mk II →', '🔧 Injection moulding Mk II →', '🔧 Billet saw Mk II →', '🔧 CNC routing Mk II →', '🔧 Finishing Mk II →'];
    expect(pickPurchase(fresh, 'cheapest')).toBe(-1);
    expect(pickPurchase(fresh, 'random', () => 0)).toBe(-1);
    // With money, the priced button is bought and the chip is still passed over.
    expect(pickPurchase(['🔧 Kiln drying Mk II →', 'Buy · $300', 'Buy · $120'], 'cheapest')).toBe(2);
  });

  it('picks the cheapest, or a random priced one, and nothing when nothing has a price', () => {
    expect(pickPurchase(['$1,200', '$900', '$5,400'], 'cheapest')).toBe(1);
    expect(pickPurchase(['Hire', '$40', '$90'], 'random', () => 0.99)).toBe(2);
    expect(pickPurchase(['Hire', 'Back to work'], 'cheapest')).toBe(-1);
  });
});
