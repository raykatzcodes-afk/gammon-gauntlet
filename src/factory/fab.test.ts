import { describe, expect, it } from 'vitest';
import { FAB_CHAIN, FAB_FEEDS, FAB_STAGES, OWN_SILICON, STATION, STATIONS, routeFor } from './content.ts';
import { floorSlots } from './floor.ts';
import { listPrice, NEW_FACTORY, weekFigures, type Owned } from './progress.ts';
import { lineFor, ownSilicon, type Plant } from './sim.ts';

// A staffed plant: the fab's steps need three more operators.
const smart: Plant = { ...NEW_FACTORY.plant, product: 'smart', workers: 40 };
const owned = (plant: Plant, stored: string[] = []): Owned => ({ plant, products: ['classic', 'smart'], runs: 0, stored });
const fabPrice = FAB_CHAIN.reduce((s, id) => s + STATION[id].price!, 0);

describe('the wafer fab: sand to chips, before the board shop', () => {
  it('has the eight stages of chip making, in order, and a station for every step of each', () => {
    expect(FAB_STAGES.map((s) => s.name)).toEqual([
      'Wafer manufacturing', 'Oxidation', 'Photolithography', 'Etching', 'Deposition & ion implantation', 'Metal wiring',
      'Electrical die sorting (EDS)', 'Packaging',
    ]);
    // The stages are the chain, cut in eight: nothing left out, nothing twice, nothing out of order.
    expect(FAB_STAGES.flatMap((s) => s.stations)).toEqual(FAB_CHAIN);
    const of = (stage: string) => FAB_STAGES.find((s) => s.name === stage)!.stations.map((id) => `${STATION[id].name}: ${STATION[id].does}`).join(' | ');
    // Wafer manufacturing: sand melted to pure silicon, an ingot, sliced thin, polished.
    for (const word of [/sand/i, /liquid silicon/i, /ingot/i, /slices/i, /polish/i]) expect(of('Wafer manufacturing')).toMatch(word);
    // Oxidation: oxygen or water vapour, an oxide film against leakage.
    for (const word of [/oxygen or water vapour/i, /oxide film/i, /leaking/i]) expect(of('Oxidation')).toMatch(word);
    // Photolithography: a photomask, light onto photoresist, developed, inspected.
    for (const word of [/photomask/i, /photoresist/i, /light/i, /develops/i, /inspects/i]) expect(of('Photolithography')).toMatch(word);
    // Etching: dry (gas, plasma) and wet (liquid chemicals).
    for (const word of [/dry etching/i, /plasma/i, /wet etching/i, /liquid chemicals/i]) expect(of('Etching')).toMatch(word);
    for (const word of [/insulating films/i, /impurities/i, /conduct/i]) expect(of('Deposition & ion implantation')).toMatch(word);
    for (const word of [/aluminium/i, /titanium/i, /tungsten/i, /signals/i]) expect(of('Metal wiring')).toMatch(word);
    for (const word of [/every chip/i, /defective/i, /yield/i]) expect(of('Electrical die sorting (EDS)')).toMatch(word);
    // Packaging: diced, placed on a substrate, wire-bonded, moulded, labelled, final-tested.
    for (const word of [/cuts the finished wafer/i, /substrate/i, /gold wire/i, /moulds/i, /label/i, /final test/i]) expect(of('Packaging')).toMatch(word);

    expect(FAB_CHAIN.map((id) => STATION[id].area)).toEqual(FAB_CHAIN.map(() => 'FAB'));
    // Three of them test: the pattern after it is developed, every die on the wafer, every packaged chip.
    expect(FAB_CHAIN.filter((id) => STATION[id].kind === 'test')).toEqual(['ADI', 'EDS', 'FT']);
    expect(FAB_CHAIN.filter((id) => STATION[id].kind === 'process')).toHaveLength(17);
    // In process order, first of all: the fab comes before the wood.
    expect(STATIONS.slice(0, FAB_CHAIN.length).map((s) => s.id)).toEqual(FAB_CHAIN);
    // Each step opens once the one before it is bought.
    FAB_CHAIN.forEach((id, i) => expect(STATION[id].after, id).toBe(i === 0 ? undefined : FAB_CHAIN[i - 1]));
    expect(STATION[FAB_FEEDS].area).toBe('PCBA');
  });

  it('opens with the first circuit board (the smart LED set), never on the classic line', () => {
    const classic: Owned = { plant: NEW_FACTORY.plant, products: ['classic'], runs: 99 };
    expect(listPrice(classic, 'station', 'POLYSI')).toBeNull();
    expect(floorSlots('classic', [], []).some((s) => s.station.area === 'FAB')).toBe(false);
    expect(listPrice(owned(smart), 'station', 'POLYSI')).toBe(STATION.POLYSI.price);
    expect(floorSlots('smart', [], []).filter((s) => s.station.area === 'FAB').length).toBe(FAB_CHAIN.length + 1);
  });

  it('opens one step at a time: the crystal puller needs the polysilicon, the scanner needs the resist track', () => {
    expect(listPrice(owned(smart), 'station', 'INGOT')).toBeNull();
    expect(listPrice(owned({ ...smart, installed: ['POLYSI'] }), 'station', 'INGOT')).toBe(STATION.INGOT.price);
    // A step taken off the line into storage still counts as bought.
    expect(listPrice(owned(smart, ['POLYSI']), 'station', 'INGOT')).toBe(STATION.INGOT.price);
    expect(listPrice(owned({ ...smart, installed: ['POLYSI', 'INGOT', 'WAFER', 'OXIDE'] }), 'station', 'EXPOSE')).toBeNull();
    expect(listPrice(owned(smart), 'station', 'FABCLEAN')).toBeNull();
  });

  it('is optional: without it the smart line is the same as before', () => {
    expect(routeFor('smart', []).some((s) => s.area === 'FAB')).toBe(false);
    expect(ownSilicon(routeFor('smart', []))).toBe(false);
  });

  it('pays off massively once the whole chain stands on the line: chips at cost and a set that sells for 60% more', () => {
    const half = { ...smart, installed: FAB_CHAIN.slice(0, 6) };
    const whole = { ...smart, installed: [...FAB_CHAIN] };
    expect(ownSilicon(routeFor('smart', half.installed))).toBe(false);
    expect(ownSilicon(routeFor('smart', whole.installed))).toBe(true);
    const plain = lineFor(smart, []);
    const own = lineFor(whole, []);
    expect(own.margin / plain.margin).toBeGreaterThan(OWN_SILICON.marginMult);
    // Half a fab sells a little spare output, nothing like the whole one.
    expect(lineFor(half, []).margin / plain.margin).toBeLessThan(1.1);
    const gain = weekFigures(whole).value - weekFigures(smart).value;
    expect(gain).toBeGreaterThan(0);
    // Even on a bare smart line (no upgrades, 12 sets a week) it pays its price back in under 90 weeks; the
    // tracked set in about half that, and more sets a week shorten both.
    expect(fabPrice / gain).toBeLessThan(90);
    const tracker = { ...smart, product: 'tracker' as const };
    const trackerGain = weekFigures({ ...tracker, installed: [...FAB_CHAIN] }).value - weekFigures(tracker).value;
    expect(trackerGain).toBeGreaterThan(gain);
    expect(fabPrice / trackerGain).toBeLessThan(50);
  });

  it('costs quality: every fab step can spoil a chip, and only the fab\u2019s own tests catch it before the board', () => {
    for (const id of FAB_CHAIN.filter((x) => STATION[x].kind === 'process')) {
      expect(STATION[id].defects.every((d) => d.cls === 'CHIP'), id).toBe(true);
    }
    expect(STATIONS.filter((s) => s.kind === 'test' && (s.covers?.CHIP ?? 0) > 0).map((s) => s.id)).toEqual(['ADI', 'EDS', 'FT']);
    // Die sorting is the gate that counts; inspection and final test add to it.
    expect(STATION.EDS.covers!.CHIP).toBeGreaterThan(STATION.FT.covers!.CHIP!);
    expect(STATION.FT.covers!.CHIP).toBeGreaterThan(STATION.ADI.covers!.CHIP!);
  });
});
