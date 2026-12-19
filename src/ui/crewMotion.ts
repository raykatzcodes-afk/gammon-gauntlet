// The people on the 3D line as figures that walk: who is on the floor this moment
// (from staffPlan.ts, the same numbers the simulation uses), where around a machine
// each of them stands, the way they walk there (along the aisle behind a row, round
// the end of a row to change rows, never through a machine) and one step of a walk.
// No three.js here: Stage3D.tsx builds the figures and poses them, the tests check this.

import type { Station, StationId } from '../factory/content.ts';
import { managersAt, operatorsAt, servicersOn, staffPlan, type StaffRole, type Staffing } from './staffPlan.ts';

export interface Spot {
  x: number;
  z: number;
}

/** What a person is doing at their station, which picks the pose the figure works in. */
export type Task = 'run' | 'wait' | 'repair' | 'service' | 'check' | 'inspect' | 'engineer' | 'rework' | 'walk';

export interface OnFloor {
  /** Stable from frame to frame (operator 3 is always `operator-2`), so a figure walks instead of being made again. */
  key: string;
  role: StaffRole;
  /** The station (route index) they are going to or working at. */
  at: number;
  task: Task;
  /** Their station has a set on it (or they have a machine to look after): the figure works, else it stands. */
  busy: boolean;
  label: string;
  /** Servicers are numbered, so each can be found in the day panel. */
  badge?: number;
}

export interface FloorInput {
  route: readonly Station[];
  staffing: Staffing;
  /** Stations (route indexes) with a set on them now. */
  busy: ReadonlySet<number>;
  /** The servicers' jobs this week and the working day (0 = Monday). */
  jobs: readonly { day: number; station: StationId; kind: 'repair' | 'service' }[];
  day: number;
  now: number;
  /** A week is on the line (between weeks the servicers rest where Friday left them). */
  weekOn: boolean;
}

/** Everyone on the floor at this moment: operators, the crew at their stations, servicers and managers. */
export function crewOnFloor(f: FloorInput): OnFloor[] {
  const { route, staffing, busy } = f;
  if (route.length === 0) return [];
  const plan = staffPlan(route, staffing);
  const out: OnFloor[] = [];
  operatorsAt(plan.filter((m) => m.role === 'operator'), busy, f.now).forEach((o, k) =>
    out.push({
      key: `operator-${k}`, role: 'operator', at: o.at, task: o.working ? 'run' : 'wait', busy: o.working,
      label: o.working ? `${o.label} (working at ${route[o.at].name})` : `${o.label} (waiting for sets)`,
    }),
  );
  const seen: Partial<Record<StaffRole, number>> = {};
  for (const m of plan) {
    if (m.role === 'operator') continue;
    const k = (seen[m.role] = (seen[m.role] ?? -1) + 1);
    const task: Task = m.role === 'engineer' ? 'engineer' : m.role === 'inspector' ? 'inspect' : 'rework';
    // Engineers always have something to look at; inspectors and technicians work when a set is at their test.
    out.push({ key: `${m.role}-${k}`, role: m.role, at: m.at, task, busy: m.role === 'engineer' || busy.has(m.at), label: m.label });
  }
  for (const v of servicersOn(route, staffing.crew.servicer ?? 0, f.jobs, f.day)) {
    out.push({
      key: `servicer-${v.servicer}`, role: 'servicer', at: v.at, task: v.kind === 'idle' ? 'check' : v.kind, busy: f.weekOn,
      label: f.weekOn ? v.label : `Servicer ${v.servicer + 1}: between weeks`, badge: v.servicer + 1,
    });
  }
  managersAt(route, staffing.crew.manager ?? 0, f.now).forEach((m, k) =>
    out.push({ key: `manager-${k}`, role: 'manager', at: m.at, task: 'walk', busy: false, label: m.label }),
  );
  return out;
}

/** How far behind a machine's centre the people at it stand (the machine is 1.02 across). */
export const STAND_BACK = 0.82;
/** How far apart people at one machine stand. */
export const SIDE_STEP = 0.4;

/**
 * Where the `nth` person at a machine stands: behind it (the side away from the camera, so the machine is in front
 * of them and they face out of the screen), side by side from the middle out: 0, left, right, further left...
 */
export function standSpot(machine: Spot, nth: number): Spot {
  const side = nth === 0 ? 0 : (nth % 2 === 1 ? -1 : 1) * Math.ceil(nth / 2);
  return { x: machine.x + side * SIDE_STEP, z: machine.z - STAND_BACK };
}

/** The floor's edges (the line's first and last points, every row): where the aisles round the rows run. */
export interface Floor {
  minX: number;
  maxX: number;
}

/** How far past the end of the line the walkway round the rows runs. */
export const ROUND_END = 1.1;

/**
 * The way from where someone is to where they are going. In one row's aisle: straight there. To another row: along
 * the aisle to the nearer end of the line, along the end to the other row's aisle, then along it. Rows are a long
 * way apart (3.1) and each aisle is behind its row, so a walk that keeps its z never crosses a machine.
 */
export function walkWay(from: Spot, to: Spot, floor: Floor): Spot[] {
  if (Math.abs(from.z - to.z) < 0.3) return [to];
  const left = floor.minX - ROUND_END;
  const right = floor.maxX + ROUND_END;
  const viaLeft = Math.abs(from.x - left) + Math.abs(to.x - left);
  const viaRight = Math.abs(from.x - right) + Math.abs(to.x - right);
  const edge = viaLeft <= viaRight ? left : right;
  return [{ x: edge, z: from.z }, { x: edge, z: to.z }, to];
}

export interface Walker extends Spot {
  /** Which way the figure faces: 0 = out of the screen (+z), as at a machine. */
  heading: number;
  /** Where the legs are in their swing; goes on with the distance walked. */
  gait: number;
  /** The points still to walk to, the last being where they work. */
  way: Spot[];
  /** Walking now (the figure swings its legs), else standing at its place. */
  moving: boolean;
}

export const WALK_SPEED = 2.1;
/**
 * The most anyone goes: running. A working day passes in about a second at 1x, so a servicer sent to the far end of
 * a long line has to run to be there while it is still that day.
 */
export const MAX_SPEED = 9;
/** Leg swing per unit walked (radians of the gait). */
export const STRIDE = 7.5;

export const newWalker = (at: Spot): Walker => ({ ...at, heading: 0, gait: 0, way: [], moving: false });

/** The shortest turn from one heading to another, in (-π, π]. */
export function turn(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * One frame of a walk: along the way at walking pace (quicker the further there is to go, so nobody falls far behind
 * the line), turning towards where they go; at the end they turn to face the machine. Never moves more than the
 * pace allows, so nobody jumps across the floor.
 */
export function stepWalker(w: Walker, dt: number): Walker {
  let { x, z, heading, gait } = w;
  const way = [...w.way];
  let left = way.reduce((s, p, i) => s + Math.hypot(p.x - (i === 0 ? x : way[i - 1].x), p.z - (i === 0 ? z : way[i - 1].z)), 0);
  const speed = Math.min(MAX_SPEED, Math.max(WALK_SPEED, left * 2.5));
  let budget = speed * dt;
  let face = 0;
  while (way.length && budget > 0) {
    const p = way[0];
    const dx = p.x - x, dz = p.z - z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) face = Math.atan2(dx, dz);
    if (d <= budget) {
      x = p.x;
      z = p.z;
      budget -= d;
      gait += d * STRIDE;
      left -= d;
      way.shift();
    } else {
      x += (dx / d) * budget;
      z += (dz / d) * budget;
      gait += budget * STRIDE;
      budget = 0;
    }
  }
  const moving = way.length > 0;
  // Turn smoothly, quickly enough to look where they are going; at their place, face the machine (out of the screen).
  const want = moving ? face : 0;
  const d = turn(heading, want);
  heading += Math.sign(d) * Math.min(Math.abs(d), 10 * dt);
  return { x, z, heading, gait, way, moving };
}

/** Sends a walker to a new place, by the aisles; unchanged when they are already going there. */
export function sendTo(w: Walker, to: Spot, floor: Floor): Walker {
  const end = w.way.at(-1) ?? { x: w.x, z: w.z };
  if (Math.abs(end.x - to.x) < 1e-3 && Math.abs(end.z - to.z) < 1e-3) return w;
  return { ...w, way: walkWay({ x: w.x, z: w.z }, to, floor) };
}
