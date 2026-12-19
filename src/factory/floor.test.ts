// The factory floor the player builds on: slots, storage and what is said about a machine.
import { describe, expect, it } from 'vitest';
import { routeFor, SHOP_STATIONS, STATION, STATIONS } from './content.ts';
import { floorSlots, moveStation, stationFacts } from './floor.ts';

describe('the factory floor', () => {
  it('shows every place a station can stand, in process order, built or not', () => {
    const slots = floorSlots('classic', [], []);
    const route = routeFor('classic', []);
    expect(slots.filter((s) => s.state === 'standard').map((s) => s.station.id)).toEqual(route.map((s) => s.id));
    // The rest are sockets: stations of this product that can be bought.
    const sockets = slots.filter((s) => s.state === 'socket');
    expect(sockets.length).toBeGreaterThan(3);
    expect(sockets.every((s) => s.station.price !== undefined && s.station.tier === 0 && s.step === null)).toBe(true);
    // Process order = the catalogue's order.
    const order = slots.map((s) => STATIONS.indexOf(s.station));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Nothing of a higher product is offered.
    expect(slots.some((s) => s.station.tier > 0)).toBe(false);
  });

  it('numbers the steps a set really goes through', () => {
    const first = SHOP_STATIONS.find((s) => s.tier === 0)!.id;
    const slots = floorSlots('classic', [first], []);
    const on = slots.filter((s) => s.step !== null);
    expect(on.map((s) => s.step)).toEqual(on.map((_, i) => i + 1));
    expect(on.map((s) => s.station.id)).toEqual(routeFor('classic', [first]).map((s) => s.id));
    expect(slots.find((s) => s.station.id === first)!.state).toBe('installed');
  });

  it('leaves out stations of another board material', () => {
    const wood = floorSlots('classic', [], [], 'wood').map((s) => s.station.id);
    const plastic = floorSlots('classic', [], [], 'plastic').map((s) => s.station.id);
    expect(wood).toContain('KILN');
    expect(plastic).not.toContain('KILN');
    expect(plastic).toContain('MOULD');
  });

  it('a bought station can be taken off the line and put back for nothing; a standard one stays', () => {
    const [a, b] = SHOP_STATIONS.filter((s) => s.tier === 0).map((s) => s.id);
    const off = moveStation({ installed: [a, b], stored: [] }, a, 'storage')!;
    expect(off).toEqual({ installed: [b], stored: [a] });
    expect(floorSlots('classic', off.installed, off.stored).find((s) => s.station.id === a)).toMatchObject({ state: 'stored', step: null });
    expect(routeFor('classic', off.installed).some((s) => s.id === a)).toBe(false);
    // Back on the line, in process order whatever the order of the moves.
    const back = moveStation(off, a, 'line')!;
    expect(back.stored).toEqual([]);
    expect(back.installed).toEqual(STATIONS.filter((s) => s.id === a || s.id === b).map((s) => s.id));
    // What cannot be done.
    expect(moveStation({ installed: [], stored: [] }, 'CNC', 'storage')).toBeNull(); // standard
    expect(moveStation({ installed: [], stored: [] }, a, 'line')).toBeNull(); // never bought
    expect(moveStation({ installed: [], stored: [a] }, a, 'storage')).toBeNull(); // already there
  });

  it('says what a process step makes go wrong and which tests can catch it', () => {
    const f = stationFacts('REFLOW', routeFor('smart', ['AOI']).map((s) => s.id));
    expect(f.kind).toBe('Process step');
    expect(f.makes.length).toBeGreaterThan(0);
    expect(f.base).toBe(STATION.REFLOW.baseDefect);
    // Only tests after it on the line count, and the ones on the line come first.
    expect(f.caughtBy.length).toBeGreaterThan(0);
    expect(f.caughtBy.every((c) => c.downstream)).toBe(true);
    expect(f.caughtBy[0]).toMatchObject({ onLine: true });
    expect(f.caughtBy.some((c) => !c.onLine)).toBe(true);
    expect(f.betterWith.some((b) => b.kind === 'improvement')).toBe(true);
  });

  it('names the kinds of fault that reach customers because no test on the line looks for them', () => {
    const bare = stationFacts('REFLOW', routeFor('smart', []).map((s) => s.id));
    const covered = stationFacts('REFLOW', routeFor('smart', SHOP_STATIONS.filter((s) => s.kind === 'test' && s.tier <= 1).map((s) => s.id)).map((s) => s.id));
    expect(bare.uncovered.length).toBeGreaterThan(covered.uncovered.length);
  });

  it('says what a test catches and measures, and what an aid helps', () => {
    const test = SHOP_STATIONS.find((s) => s.kind === 'test' && s.readings?.length)!;
    const t = stationFacts(test.id);
    expect(t.kind).toBe('Test station');
    expect(t.catches.length).toBeGreaterThan(0);
    expect(t.catches.map((c) => c.pct)).toEqual([...t.catches.map((c) => c.pct)].sort((a, b) => b - a));
    expect(t.readings[0].limits).toMatch(/\d/);
    expect(t.makes).toEqual([]);
    const aid = SHOP_STATIONS.find((s) => s.kind === 'aid')!;
    const a = stationFacts(aid.id);
    expect(a.kind).toBe('Process aid');
    expect(a.helps!.stations.length).toBeGreaterThan(0);
    expect(a.helps!.pct).toBeGreaterThan(0);
    expect(a.base).toBeNull();
  });

  it('lists the three tiers of a machine, and has something to say about every station', () => {
    expect(stationFacts('CNC').machine).toHaveLength(3);
    for (const s of STATIONS) {
      const f = stationFacts(s.id);
      expect(f.role.length, s.id).toBeGreaterThan(20);
      expect(s.does.length, s.id).toBeGreaterThan(10);
      if (s.kind === 'process') expect(f.makes.length, s.id).toBeGreaterThan(0);
      if (s.kind === 'test') expect(f.catches.length, s.id).toBeGreaterThan(0);
    }
  });
});

describe('upgrade cards', () => {
  it('every card shows at least one effect, read from its numbers', async () => {
    const { KAIZENS } = await import('./content.ts');
    const { cardEffects } = await import('./floor.ts');
    for (const k of KAIZENS) {
      const fx = cardEffects(k.id);
      expect(fx.length, k.id).toBeGreaterThan(0);
      for (const e of fx) expect(e.text, k.id).toMatch(/[+−]\d/);
    }
  });

  it('marks the cards that cost something as trade-offs, and says what the cost is', async () => {
    const { cardEffects, isTradeOff } = await import('./floor.ts');
    expect(isTradeOff('gemba_walk')).toBe(false);
    expect(cardEffects('gemba_walk')).toEqual([{ text: 'All defects −10%', good: true }]);
    expect(isTradeOff('ai_copilot')).toBe(true);
    expect(cardEffects('ai_copilot')).toEqual([{ text: 'All defects +15%', good: false }, { text: '+3 sets a week', good: true }]);
    expect(cardEffects('ticket_bankruptcy')).toContainEqual({ text: 'Shutdown limit −2 points', good: false });
    expect(cardEffects('defence_contract')).toEqual([{ text: 'Margin +25%', good: true }, { text: 'Returns cost +50%', good: false }]);
    expect(cardEffects('vibe_tests')).toEqual([{ text: 'Tests failing good sets +50%', good: false }, { text: 'Tests catch +12%', good: true }]);
  });
});
