// The people on the 3D line as walking figures: who is on the floor, where they stand at a machine, how they walk.

import { describe, expect, it } from 'vitest';
import { routeFor } from '../factory/content.ts';
import { crewOnFloor, flyStep, newWalker, orbitAt, railStep, ROBOT_LANE, ROBOT_MODE, robotsOnFloor, robotSpot, sendTo, standSpot, STAND_BACK, stepWalker, walkWay, WALK_SPEED, MAX_SPEED, type Floor, type Spot } from './crewMotion.ts';

const route = routeFor('smart', ['SPI', 'AOI', 'ICT']);
const staffing = { onSite: 6, need: 6, crew: { engineer: 2, inspector: 1, technician: 1, servicer: 2, manager: 1, hr: 1, shareholder: 1 } };
const base = { route, staffing, busy: new Set<number>(), jobs: [], day: 0, now: 0, weekOn: true };

/** A line laid out like the stage's: rows of 8 stations, 1.7 apart, rows 3.1 apart, snaking. */
const DX = 1.7, DZ = 3.1, COLS = 8;
const machine = (i: number): Spot => {
  const row = Math.floor(i / COLS), c = i % COLS;
  return { x: (row % 2 === 0 ? c : COLS - 1 - c) * DX, z: row * DZ };
};
const floor: Floor = { minX: -DX, maxX: COLS * DX };
/** Inside a machine's box (1.02 across) or on the belt between two of a row. */
const onMachine = (p: Spot, n: number) =>
  Array.from({ length: n }, (_, i) => machine(i)).some((m) => Math.abs(p.x - m.x) < 0.55 && Math.abs(p.z - m.z) < 0.55);

/** Walks a walker until it stops (or 30 s), recording every point. */
function walk(from: Spot, to: Spot): { path: Spot[]; steps: number[]; end: ReturnType<typeof newWalker> } {
  let w = sendTo(newWalker(from), to, floor);
  const path: Spot[] = [{ x: w.x, z: w.z }];
  const steps: number[] = [];
  // On until they stop and have turned to their machine.
  for (let t = 0; t < 30 && (w.way.length > 0 || Math.abs(w.heading) > 1e-9); t += 1 / 60) {
    const before = { x: w.x, z: w.z };
    w = stepWalker(w, 1 / 60);
    steps.push(Math.hypot(w.x - before.x, w.z - before.z));
    // Sample along the step too, so a step can't jump over a machine between frames.
    for (let k = 1; k <= 4; k++) path.push({ x: before.x + ((w.x - before.x) * k) / 4, z: before.z + ((w.z - before.z) * k) / 4 });
  }
  return { path, steps, end: w };
}

describe('people on the line as figures', () => {
  it('F-037: everyone the staff plan puts on the floor gets a figure, under a key that stays the same as they move', () => {
    const a = crewOnFloor({ ...base, now: 0 });
    const b = crewOnFloor({ ...base, now: 20000, busy: new Set([1, 2, 3, 9, 10]), day: 3 });
    // 6 operators, 2 engineers, 1 inspector, 1 technician, 2 servicers, 1 manager. HR and the owners are not on the floor.
    expect(a).toHaveLength(13);
    expect(a.filter((p) => p.role === 'hr' || p.role === 'shareholder')).toEqual([]);
    expect(new Set(a.map((p) => p.key)).size).toBe(a.length);
    expect(b.map((p) => p.key).sort()).toEqual(a.map((p) => p.key).sort());
    expect(a.filter((p) => p.badge).map((p) => p.badge)).toEqual([1, 2]);
  });

  it('F-037: operators work the machines that have a set on them, and stand waiting when their stretch is empty', () => {
    const busy = new Set([2, 3]);
    const ops = crewOnFloor({ ...base, busy }).filter((p) => p.role === 'operator');
    const working = ops.filter((p) => p.busy);
    expect(working.length).toBeGreaterThan(0);
    expect(working.every((p) => busy.has(p.at) && p.task === 'run')).toBe(true);
    expect(ops.filter((p) => !p.busy).every((p) => p.task === 'wait')).toBe(true);
    const quiet = crewOnFloor({ ...base, busy: new Set() }).filter((p) => p.role === 'operator');
    expect(quiet.every((p) => !p.busy)).toBe(true);
  });

  it('F-037: people sharing a machine stand side by side behind it, not on top of each other or in it', () => {
    const m = { x: 5, z: 3.1 };
    const spots = [0, 1, 2, 3, 4].map((n) => standSpot(m, n));
    expect(new Set(spots.map((s) => s.x.toFixed(2))).size).toBe(5);
    expect(spots.every((s) => s.z === m.z - STAND_BACK)).toBe(true);
    expect(spots.every((s) => Math.abs(s.z - m.z) > 0.51 + 0.1)).toBe(true);
    expect(spots[0].x).toBe(m.x);
  });

  it('F-037: a figure walks to its machine at a walking pace, never jumping, and ends facing the machine', () => {
    const { steps, end } = walk(standSpot(machine(0), 0), standSpot(machine(5), 0));
    expect(end.x).toBeCloseTo(standSpot(machine(5), 0).x, 5);
    expect(end.moving).toBe(false);
    expect(Math.max(...steps)).toBeLessThanOrEqual(MAX_SPEED / 60 + 1e-9);
    expect(Math.max(...steps)).toBeGreaterThanOrEqual(WALK_SPEED / 60 - 1e-9);
    // 8.5 along the aisle takes over a second: it is a walk, not a teleport.
    expect(steps.filter((s) => s > 0).length).toBeGreaterThan(60);
    expect(Math.abs(end.heading)).toBeLessThan(1e-6);
  });

  it('F-037: going to another row, a figure walks round the end of the line, never through a machine', () => {
    for (const [a, b] of [[1, 12], [6, 9], [14, 2], [3, 20]]) {
      const way = walkWay(standSpot(machine(a), 0), standSpot(machine(b), 0), floor);
      expect(way).toHaveLength(3);
      const { path, end } = walk(standSpot(machine(a), 0), standSpot(machine(b), 0));
      expect(path.filter((p) => onMachine(p, 24))).toEqual([]);
      expect(end.z).toBeCloseTo(machine(b).z - STAND_BACK, 5);
    }
  });

  it('F-037: a walker sent again to where it is already going keeps its way (no restart every frame)', () => {
    const to = standSpot(machine(12), 0);
    const w = sendTo(newWalker(standSpot(machine(1), 0)), to, floor);
    const moved = stepWalker(w, 0.2);
    expect(sendTo(moved, to, floor)).toBe(moved);
  });
});

describe('robots on the line', () => {
  const fleet = { roomba: 1, mule: 1, agv: 2, cobot: 2, tender: 1, drone: 1, segway: 1, blimp: 1, hexapod: 1, dog: 1, oht: 1, crane: 1, snake: 1, android: 2 };

  it('every robot the plant owns is on the floor, at a station of the line, with a label', () => {
    const bots = robotsOnFloor(route, fleet, new Set([2, 5]), 0);
    expect(bots).toHaveLength(Object.values(fleet).reduce((a, b) => a + b, 0));
    expect(new Set(bots.map((b) => b.key)).size).toBe(bots.length);
    for (const b of bots) {
      expect(b.at).toBeGreaterThanOrEqual(0);
      expect(b.at).toBeLessThan(route.length);
      expect(b.label).toContain(route[b.at].name);
      expect(b.mode).toBe(ROBOT_MODE[b.kind]);
    }
    expect(robotsOnFloor([], fleet, new Set(), 0)).toEqual([]);
    expect(robotsOnFloor(route, {}, new Set(), 0)).toEqual([]);
  });

  it('mounted arms stay on process steps and do not share one; movers go where the sets are', () => {
    const busy = new Set([3, 9]);
    const bots = robotsOnFloor(route, fleet, busy, 12345);
    const arms = bots.filter((b) => b.mode === 'fixed');
    for (const a of arms) expect(route[a.at].kind).toBe('process');
    expect(new Set(arms.map((a) => a.at)).size).toBe(arms.length);
    for (const b of bots.filter((x) => x.kind === 'agv' || x.kind === 'oht' || x.kind === 'crane' || x.kind === 'android')) expect(busy.has(b.at)).toBe(true);
    for (const d of bots.filter((x) => x.kind === 'drone')) expect(route[d.at].kind).toBe('test');
  });

  it('rounds move on over time, but the same moment gives the same places', () => {
    const at = (now: number) => robotsOnFloor(route, fleet, new Set(), now).map((b) => b.at).join();
    expect(at(1000)).toBe(at(1000));
    expect(at(0)).not.toBe(at(60_000));
  });

  it('ground robots keep to their lane, clear of the machines and the people behind them', () => {
    const m = machine(4);
    for (let n = 0; n < 4; n++) {
      const s = robotSpot(m, 'ground', n);
      expect(s.z).toBeCloseTo(m.z - ROBOT_LANE);
      expect(onMachine(s, 16)).toBe(false);
    }
    expect(robotSpot(m, 'ground', 1).x).not.toBe(robotSpot(m, 'ground', 2).x);
  });

  it('a circling robot stays on its circle round the machine', () => {
    const m = machine(2);
    for (const t of [0, 1.3, 7, 40]) expect(Math.hypot(orbitAt(m, t, 0.4).x - m.x, orbitAt(m, t, 0.4).z - m.z)).toBeCloseTo(0.9);
    expect(orbitAt(m, 1, 0)).not.toEqual(orbitAt(m, 2, 0));
  });

  it('flying goes straight at its speed and stops on the spot; a rail moves along the line', () => {
    let w = newWalker({ x: 0, z: 0 });
    for (let i = 0; i < 10; i++) w = flyStep(w, { x: 10, z: 0 }, 0.1, 4);
    expect(w.x).toBeCloseTo(4);
    expect(w.moving).toBe(true);
    for (let i = 0; i < 40; i++) w = flyStep(w, { x: 10, z: 0 }, 0.1, 4);
    expect(w).toMatchObject({ x: 10, z: 0, moving: false });
    let r = { s: 2, moving: true };
    for (let i = 0; i < 5; i++) r = railStep(r.s, 0, 0.1, 3);
    expect(r.s).toBeCloseTo(0.5);
    for (let i = 0; i < 5; i++) r = railStep(r.s, 0, 0.1, 3);
    expect(r).toEqual({ s: 0, moving: false });
  });
});
