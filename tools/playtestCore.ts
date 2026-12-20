// The playtest bot's decisions (tools/playtest.ts), kept apart so they can be tested.
//
// seedStorage: what the bot writes to the browser's storage before the game loads. Playwright sends this function to the page as text (addInitScript), so it must not use anything from outside
// its own body: the storage keys are written out here. tools/playtestCore.test.ts checks them against the game's.

export interface PlaytestSeed {
  /** Leaderboard name, '' for none. */
  player: string;
  /** Starting bank, 0 to leave the save alone. */
  bank: number;
  /** Take the tutorial (TOUR=1). Off by default: its welcome card covers the Go button (F-049). */
  tour: boolean;
}

export function seedStorage(seed: PlaytestSeed, storage: Storage = localStorage): void {
  if (seed.player) storage.setItem('gammon-gauntlet-player', seed.player);
  if (seed.bank > 0) {
    const KEY = 'gammon-gauntlet-save';
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(storage.getItem(KEY) ?? 'null') ?? {};
    } catch {
      raw = {};
    }
    if (typeof raw.bank !== 'number' || raw.bank < seed.bank) raw.bank = seed.bank;
    storage.setItem(KEY, JSON.stringify(raw));
  }
  // A fresh browser gets the tutorial, whose first card sits over the page until it is answered.
  if (!seed.tour && storage.getItem('gammon-gauntlet-tutorial') === null) {
    storage.setItem('gammon-gauntlet-tutorial', JSON.stringify({ at: 0, over: true }));
  }
}

/** A price from a button's text; Infinity when the text has no number. */
export const priceOf = (text: string): number => {
  const digits = text.replace(/[^0-9.]/g, '');
  return digits === '' ? Infinity : Number(digits);
};

/**
 * Which shop button to press, by the buttons' texts: -1 for none. Only buttons that buy something count: they show a
 * price. A button ending in → only takes you somewhere (a machine chip opens that machine in the line builder), and
 * pressing one used to lose the bot the shop for minutes (F-050).
 */
export function pickPurchase(texts: readonly string[], strategy: 'cheapest' | 'random' | 'review', random: () => number = Math.random): number {
  const buys = texts.map((t, i) => ({ i, price: priceOf(t), go: t.includes('→') })).filter((b) => !b.go && Number.isFinite(b.price));
  if (buys.length === 0) return -1;
  if (strategy === 'random') return buys[Math.floor(random() * buys.length)].i;
  return buys.reduce((a, b) => (b.price < a.price ? b : a)).i;
}
