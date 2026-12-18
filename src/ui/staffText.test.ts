import { describe, expect, it } from 'vitest';
import { FactoryRun, type Plant } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import { staffShort, staffSummary } from './staffText.ts';

const plant = (over: Partial<Plant> = {}): Plant => ({ product: 'classic', levels: {}, installed: [], workers: 4, ...over });

describe('staff in words', () => {
  it('F-009: someone hired while the weekly report is up shows at once, not after the next week', () => {
    const run = new FactoryRun({ runId: 'r', seed: 1, plant: plant(), rng: makeRng(1), source: 'web' });
    run.start(0);
    const { lot } = run.nextLot(1);
    // The report is up; the player hires two operators and an engineer.
    run.refit(plant({ workers: 6, crew: { engineer: 1 } }));
    // Last week's figures still say 4: the screens must not read the headcount from them.
    expect(lot.staff.workers).toBe(4);
    expect(staffSummary(run.line.staff, run.plant.crew)).toContain('6 operators');
    expect(staffSummary(run.line.staff, run.plant.crew)).toContain('1 engineer');
    expect(staffShort(run.line.staff, run.plant.crew)).toMatch(/^6\//);
  });

  it('says who is off sick, and keeps the payroll count', () => {
    const text = staffSummary({ need: 4, workers: 10, onSite: 7 }, { manager: 2 });
    expect(text).toBe('10 operators (line needs 4), 2 managers; 3 off sick this week');
    expect(staffShort({ need: 4, workers: 10, onSite: 7 })).toBe('10/4 (7 in)');
  });
});
