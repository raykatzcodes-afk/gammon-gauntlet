// Where the staff stand on the 3D line, worked out from the same numbers the
// simulation uses (no drawing here: Stage3D.tsx draws what this returns).
//
//   operators    one covers a stretch of the line (a process step needs 0.22 of an
//                operator, a test 0.12, an aid 0.1): each is drawn in the middle of
//                the stretch they cover. Short-handed, each covers a longer one
//   engineers    spread over the process steps (they cut process defects)
//   inspectors   at the test stations (they make the tests catch more)
//   technicians  at the test stations from the end of the line (they do the rework)
//   managers     walk the line
//   servicers    one machine a day each, Monday to Friday: the week's jobs
//                (LotResult.maintenance) are played out as the week goes by
//   HR, shareholders  not on the floor (the office and the owners): they have an
//                icon for the rest of the game, but no marker on the line

import { DAY_NAMES, ROLE, STAFF, STATION, WORK_DAYS, type Crew, type RoleId, type Station, type StationId } from '../factory/content.ts';

export type StaffRole = 'operator' | RoleId;

export interface StaffMarker {
  role: StaffRole;
  /** Index of the station on the route they stand at. */
  at: number;
  /** One line for the tooltip: who, and what they are doing there. */
  label: string;
}

export interface Staffing {
  /** Operators in this week (flu keeps some at home) and what the line needs. */
  onSite: number;
  need: number;
  crew: Crew;
}

export const STAFF_ICON: Record<StaffRole, string> = {
  operator: '👷', engineer: ROLE.engineer.icon, manager: ROLE.manager.icon, technician: ROLE.technician.icon,
  inspector: ROLE.inspector.icon, servicer: ROLE.servicer.icon, hr: ROLE.hr.icon, shareholder: ROLE.shareholder.icon,
};

const weight = (s: Station) => (s.kind === 'process' ? STAFF.perProcess : s.kind === 'test' ? STAFF.perTest : STAFF.perAid);

/** Index of `n` evenly spread picks out of `list` (the middle of each share). */
const spread = <T,>(list: readonly T[], n: number): T[] => (list.length === 0 ? [] : Array.from({ length: n }, (_, i) => list[Math.min(list.length - 1, Math.floor(((i + 0.5) * list.length) / n))]));

/** Everyone but the servicers and the managers: where they stand all week. */
export function staffPlan(route: readonly Station[], s: Staffing): StaffMarker[] {
  const out: StaffMarker[] = [];
  const n = route.length;
  if (n === 0) return out;

  // Operators: each covers an equal share of the line's work, in process order.
  const w = route.map(weight);
  const total = w.reduce((a, b) => a + b, 0);
  const ops = Math.max(0, Math.floor(s.onSite));
  const short = ops < s.need;
  for (let k = 0; k < ops; k++) {
    const from = (k * total) / ops, to = ((k + 1) * total) / ops, mid = (from + to) / 2;
    let acc = 0, at = n - 1, first = -1, last = -1;
    for (let i = 0; i < n; i++) {
      const lo = acc, hi = acc + w[i];
      if (hi > from && lo < to) {
        if (first < 0) first = i;
        last = i;
      }
      if (mid >= lo && mid < hi) at = i;
      acc = hi;
    }
    const stretch = first < 0 ? STATION[route[at].id]?.name : first === last ? route[first].name : `${route[first].name} to ${route[last].name}`;
    out.push({ role: 'operator', at, label: `Operator ${k + 1} of ${ops}${short ? ` (the line needs ${s.need}: short-handed)` : ''}: runs ${stretch}` });
  }

  const process = route.map((st, i) => [st, i] as const).filter(([st]) => st.kind === 'process').map(([, i]) => i);
  const tests = route.map((st, i) => [st, i] as const).filter(([st]) => st.kind === 'test').map(([, i]) => i);
  const count = (r: RoleId) => Math.max(0, Math.floor(s.crew[r] ?? 0));

  for (const at of spread(process, count('engineer'))) out.push({ role: 'engineer', at, label: `Process engineer at ${route[at].name}: every process step makes fewer defects` });
  tests.forEach((at, i) => {
    if (i < count('inspector')) out.push({ role: 'inspector', at, label: `Quality inspector at ${route[at].name}: the tests catch more` });
  });
  [...tests].reverse().forEach((at, i) => {
    if (i < count('technician')) out.push({ role: 'technician', at, label: `Rework technician at ${route[at].name}: saves more of the sets a test catches` });
  });
  return out;
}

/** Where the managers are at this moment: they walk the line, end to end and back, each from a different place. */
export function managersAt(route: readonly Station[], managers: number, now: number, lapMs = 24000): StaffMarker[] {
  const n = route.length;
  if (n === 0) return [];
  return Array.from({ length: Math.max(0, Math.floor(managers)) }, (_, i) => {
    const t = ((now / lapMs + i / Math.max(1, managers)) % 1 + 1) % 1;
    // Out and back: 0 → n-1 → 0.
    const at = Math.min(n - 1, Math.floor((t < 0.5 ? t * 2 : 2 - t * 2) * n));
    return { role: 'manager' as const, at, label: `Line manager walking the line (at ${route[at].name}): more sets a week` };
  });
}

/** The working day a share of the week falls on: Monday at the start, Friday at the end. */
export const dayOf = (progress: number) => Math.max(0, Math.min(WORK_DAYS - 1, Math.floor(progress * WORK_DAYS)));

export interface ServicerSpot extends StaffMarker {
  /** Which servicer (0, 1): each keeps their own place in the list. */
  servicer: number;
  day: number;
  kind: 'repair' | 'service' | 'idle';
  /** The tag shown over them: "Tue · servicing Carving". */
  tag: string;
}

/**
 * Where each servicer is on a day of the week. A servicer looks after one machine a day, so they move each day;
 * on a day with nothing to do (no machine worn enough) they wait where they last worked.
 */
export function servicersOn(
  route: readonly Station[],
  servicers: number,
  jobs: readonly { day: number; station: StationId; kind: 'repair' | 'service' }[],
  day: number,
): ServicerSpot[] {
  const index = new Map(route.map((s, i) => [s.id, i]));
  const out: ServicerSpot[] = [];
  const count = Math.max(0, Math.floor(servicers));
  for (let k = 0; k < count; k++) {
    // The k-th job of each day is the k-th servicer's (the simulation hands them out in that order).
    const mine = (d: number) => jobs.filter((j) => j.day === d)[k];
    const today = mine(day);
    let last: (typeof jobs)[number] | undefined;
    for (let d = day - 1; d >= 0 && !last; d--) last = mine(d);
    const where = today ?? last;
    const at = where ? (index.get(where.station) ?? 0) : Math.min(route.length - 1, Math.floor(((k + 0.5) * route.length) / count));
    const name = where ? STATION[where.station]?.name ?? where.station : null;
    const dayName = DAY_NAMES[day];
    const kind = today ? today.kind : 'idle';
    const tag = today ? `${dayName} · ${today.kind === 'repair' ? 'repairing' : 'servicing'} ${name}` : `${dayName} · nothing worn enough to service`;
    out.push({ role: 'servicer', servicer: k, day, kind, at, tag, label: `Servicer ${k + 1}: ${tag}` });
  }
  return out;
}
