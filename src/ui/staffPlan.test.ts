// Where the staff stand on the 3D line, and where the servicers go day by day.

import { describe, expect, it } from 'vitest';
import { ROLES, routeFor, STAFF } from '../factory/content.ts';
import { FactoryRun, staffNeed } from '../factory/sim.ts';
import { makeRng } from '../factory/rng.ts';
import { dayOf, managersAt, servicersOn, STAFF_ICON, staffPlan } from './staffPlan.ts';

const route = routeFor('smart', ['SPI', 'AOI', 'ICT']);

describe('staff on the line', () => {
  it('draws every operator on site, each in the middle of the stretch of line they run, in order along the line', () => {
    const plan = staffPlan(route, { onSite: 6, need: 6, crew: {} });
    const ops = plan.filter((m) => m.role === 'operator');
    expect(ops).toHaveLength(6);
    expect(ops.map((m) => m.at)).toEqual([...ops.map((m) => m.at)].sort((a, b) => a - b));
    // Spread over the whole line, not bunched at one end.
    expect(ops[0].at).toBeLessThan(route.length / 4);
    expect(ops.at(-1)!.at).toBeGreaterThan((3 * route.length) / 4);
    expect(ops[0].label).toMatch(/^Operator 1 of 6: runs .+ to .+/);
  });

  it('a short-handed line shows fewer operators, each covering more, and says so', () => {
    const need = staffNeed(route, { product: 'smart', levels: {}, installed: ['SPI', 'AOI', 'ICT'] });
    const ops = staffPlan(route, { onSite: need - 2, need, crew: {} }).filter((m) => m.role === 'operator');
    expect(ops).toHaveLength(need - 2);
    expect(ops[0].label).toContain(`the line needs ${need}: short-handed`);
    expect(staffPlan(route, { onSite: 0, need, crew: {} })).toEqual([]);
  });

  it('puts engineers on process steps, inspectors on tests from the start, technicians on tests from the end', () => {
    const plan = staffPlan(route, { onSite: 0, need: 5, crew: { engineer: 3, inspector: 2, technician: 1 } });
    const at = (role: string) => plan.filter((m) => m.role === role).map((m) => route[m.at]);
    expect(at('engineer')).toHaveLength(3);
    expect(at('engineer').every((s) => s.kind === 'process')).toBe(true);
    expect(new Set(at('engineer').map((s) => s.id)).size).toBe(3);
    const tests = route.filter((s) => s.kind === 'test');
    expect(at('inspector').map((s) => s.id)).toEqual(tests.slice(0, 2).map((s) => s.id));
    expect(at('technician').map((s) => s.id)).toEqual([tests.at(-1)!.id]);
  });

  it('managers walk the line end to end and back', () => {
    const lap = 24000;
    const spots = [0, 0.25, 0.49, 0.75, 0.99].map((f) => managersAt(route, 1, f * lap, lap)[0].at);
    expect(spots[0]).toBe(0);
    expect(spots[2]).toBeGreaterThanOrEqual(route.length - 2);
    expect(spots[1]).toBeGreaterThan(spots[0]);
    expect(spots[3]).toBeLessThan(spots[2]);
    // Two managers are never in step.
    expect(new Set(managersAt(route, 2, 0, lap).map((m) => m.at)).size).toBe(2);
  });
});

describe('servicers on the line', () => {
  const jobs = [
    { day: 0, station: 'CNC', kind: 'repair' as const }, { day: 0, station: 'SPI', kind: 'service' as const },
    { day: 1, station: 'CARVE', kind: 'service' as const }, { day: 1, station: 'REFLOW', kind: 'service' as const },
    { day: 2, station: 'FINISH', kind: 'service' as const },
  ];
  const where = (day: number, k: number) => route[servicersOn(route, 2, jobs, day)[k].at].id;

  it('each servicer goes to a different machine every day: the week\u2019s jobs, in order', () => {
    expect([0, 1, 2].map((d) => where(d, 0))).toEqual(['CNC', 'CARVE', 'FINISH']);
    expect([0, 1].map((d) => where(d, 1))).toEqual(['SPI', 'REFLOW']);
    expect(servicersOn(route, 2, jobs, 0)[0].tag).toBe('Mon · repairing CNC routing');
    expect(servicersOn(route, 2, jobs, 1)[1].tag).toBe('Tue · servicing Reflow oven');
  });

  it('on a day with nothing to do a servicer waits where they last worked, and says why', () => {
    const wed = servicersOn(route, 2, jobs, 2)[1];
    expect(route[wed.at].id).toBe('REFLOW');
    expect(wed.kind).toBe('idle');
    expect(wed.tag).toBe('Wed · nothing worn enough to service');
    expect(servicersOn(route, 0, jobs, 1)).toEqual([]);
  });

  it('the week is Monday to Friday as it plays', () => {
    expect([0, 0.19, 0.2, 0.5, 0.79, 0.8, 1].map(dayOf)).toEqual([0, 0, 1, 2, 3, 4, 4]);
  });

  it('the simulation keeps the servicer rule: one machine a day each, never two servicers on one machine', () => {
    let weeks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const run = new FactoryRun({ runId: `s${seed}`, seed, plant: { product: 'smart', levels: {}, installed: ['SPI', 'AOI', 'ICT'], crew: { servicer: 2 } }, rng: makeRng(seed), source: 'tool' });
      run.start(0);
      while (!run.over && run.lotsDone < 30) {
        const { lot } = run.nextLot(0);
        if (run.kaizenDue()) run.pickKaizen(run.offer()[0], 0);
        for (let d = 0; d < 5; d++) {
          const today = lot.maintenance.filter((m) => m.day === d);
          expect(today.length).toBeLessThanOrEqual(2);
          expect(new Set(today.map((m) => m.station)).size).toBe(today.length);
        }
        if (lot.maintenance.length) weeks++;
      }
    }
    expect(weeks).toBeGreaterThan(50);
    expect(STAFF.perProcess).toBeGreaterThan(0);
  });

  it('F-034: every role has an icon on the line, and the office roles (HR, shareholders) are not placed on the floor', () => {
    for (const r of ROLES) expect(STAFF_ICON[r.id], r.id).toBe(r.icon);
    const plan = staffPlan(route, { onSite: 6, need: 6, crew: { hr: 1, shareholder: 3, engineer: 1 } });
    expect(plan.some((m) => m.role === 'engineer')).toBe(true);
    expect(plan.filter((m) => m.role === 'hr' || m.role === 'shareholder')).toEqual([]);
  });
});
