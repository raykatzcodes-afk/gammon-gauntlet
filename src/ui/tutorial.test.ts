import { describe, expect, it } from 'vitest';
import { TOUR, currentStep, tourOnArrival, type Query, type TourStep } from './tutorial.ts';
import { needText } from './Parts.tsx';
import { MODULE, MODULES, PLANT_ROW } from '../factory/modules.ts';
import { supplierFor, type Owned } from '../factory/progress.ts';
import type { Plant } from '../factory/sim.ts';

/** A page where exactly these selectors are on screen. */
const page = (...on: string[]): Query => (s) => on.includes(s);
const at = (id: string) => TOUR.findIndex((s) => s.id === id);

describe('the tutorial', () => {
  it('starts by itself only for a player who has not finished a run, and remembers being closed', () => {
    expect(tourOnArrival(null, 0)).toBe(true);
    expect(tourOnArrival(null, 3)).toBe(false);
    expect(tourOnArrival({ at: 4, over: false }, 1)).toBe(true);
    expect(tourOnArrival({ at: 4, over: true }, 0)).toBe(false);
  });

  it('every step has a unique id, and points at something unless it is the first or the last', () => {
    expect(new Set(TOUR.map((s) => s.id)).size).toBe(TOUR.length);
    TOUR.forEach((s, i) => expect(!!s.target || i === 0 || i === TOUR.length - 1, s.id).toBe(true));
  });

  it('moves on when the player does what a step asks: Go starts the run', () => {
    const go = at('go');
    expect(currentStep(go, page('[data-tour="go"]'), new Set())).toBe(go);
    expect(currentStep(go, page('.hud', '.stage3d'), new Set())).toBe(at('line'));
  });

  it('passes over the steps about a run once that run has ended', () => {
    const ended = page('[data-tour="go"]', '.between > .summary');
    expect(TOUR[currentStep(at('fail'), ended, new Set())].id).toBe('review');
    expect(TOUR[currentStep(at('upgrade'), ended, new Set())].id).toBe('review');
  });

  it('a step done by using its target is done once the target was seen and has gone', () => {
    const i = at('next-week');
    const shown = page('.hud', '.s3-next');
    const gone = new Set<string>();
    expect(currentStep(i, shown, gone)).toBe(i);
    expect(currentStep(i, page('.hud'), gone)).toBe(i); // never seen: still waiting
    gone.add('next-week');
    expect(currentStep(i, page('.hud'), gone)).toBeGreaterThan(i);
  });

  it('opening the tab or drawer it names finishes a step', () => {
    const tab = at('build-tab');
    expect(currentStep(tab, page('[data-tour="go"]', '[data-tour="tab-line"]'), new Set())).toBe(tab);
    expect(currentStep(tab, page('[data-tour="go"]', '[data-tour="tab-line"][aria-selected="true"]'), new Set())).toBe(at('belt'));
  });

  it('ends on the run review tab, then the MES dashboard, which finishes when it is opened', () => {
    const ids = TOUR.map((s) => s.id);
    expect(ids.slice(-3)).toEqual(['review-tab', 'mes', 'end']);
    const tabs = page('[data-tour="go"]', '[data-tour="tab-review"]', '[data-tour="mes-tab"]');
    expect(currentStep(at('review-tab'), tabs, new Set())).toBe(at('review-tab'));
    expect(currentStep(at('mes'), tabs, new Set())).toBe(at('mes'));
    expect(currentStep(at('mes'), page('[data-tour="mes-tab"][aria-selected="true"]'), new Set())).toBe(at('end'));
    // The dashboard hides the factory floor: these two must still show there.
    expect(TOUR[at('mes')].anywhere && TOUR[at('end')].anywhere).toBe(true);
  });

  it('passes over the run review tab when no run has ended yet', () => {
    expect(currentStep(at('review-tab'), page('[data-tour="go"]', '[data-tour="mes-tab"]'), new Set())).toBe(at('mes'));
  });

  it('runs off the end at TOUR.length', () => {
    const steps: TourStep[] = [{ id: 'a', title: '', text: '', done: () => true }];
    expect(currentStep(0, page(), new Set(), steps)).toBe(1);
  });
});

describe('F-048: a part that needs a layer leads to the part to get', () => {
  const plant: Plant = { product: 'classic', levels: {}, installed: [], materials: ['wood'], crew: {}, robots: {} };
  const o = (p: Partial<Plant> = {}, runs = 6): Owned => ({ plant: { ...plant, ...p }, products: ['classic', 'smart'], runs });
  const cheapestHost = MODULES.filter((x) => x.group === 'host').sort((a, b) => a.price - b.price)[0];

  it('F-048: with none owned, the cheapest open one is offered to buy, and the link says so', () => {
    const s = supplierFor(o(), 'host');
    expect(s).toEqual({ kind: 'buy', id: cheapestHost.id });
    expect(needText(o(), 'host', s, 80).go).toBe(`Get ${cheapestHost.name} · $80 →`);
  });

  it('F-048: a copy on the shelf comes before buying one; one in the plant row before that', () => {
    expect(supplierFor(o({ parts: [{ uid: 'h1', id: 'secs_gem_host', trait: 'standard' }] }), 'host')).toEqual({ kind: 'shelf', id: 'secs_gem_host', uid: 'h1' });
    expect(supplierFor(o({ parts: [{ uid: 'm1', id: 'homegrown_mes', trait: 'standard', at: PLANT_ROW }] }), 'mes')).toEqual({ kind: 'fitted', id: 'homegrown_mes', uid: 'm1' });
  });

  it('F-048: before any has unlocked it says when the first one does, with no link', () => {
    const fresh = o({}, 0);
    const s = supplierFor({ ...fresh, products: ['classic'] }, 'erp');
    expect(s?.kind).toBe('locked');
    const t = needText({ ...fresh, products: ['classic'] }, 'erp', s, null);
    expect(t.go).toBeNull();
    expect(t.note).toContain(MODULE[s!.id].name);
    expect(t.note).toMatch(/unlocks (when you tool up|after)/);
  });
});
