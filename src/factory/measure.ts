// What a test station reads for a set, for the factory floor display. Pure and
// seeded from the set's serial, so it never touches the run's RNG: the same set
// shows the same numbers every time, and the simulation does not depend on them.
// A set that fails at a station shows one reading outside its limits; every
// other set reads inside them.

import { STATION, type Reading, type StationId } from './content.ts';
import { makeRng } from './rng.ts';

export interface Measured {
  name: string;
  /** Formatted value with its unit. */
  text: string;
  ok: boolean;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const fmt = (r: Reading, v: number) => {
  const n = v.toFixed(r.dp);
  return `${v > 0 && r.lo !== null && r.lo < 0 ? '+' : ''}${n}${r.unit ? ` ${r.unit}` : ''}`;
};

const roundTo = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

/** A value inside the limits: the nominal plus noise, kept clear of the edges. */
function inSpec(r: Reading, rng: () => number): number {
  const gauss = (rng() + rng() + rng() - 1.5) * 2; // roughly N(0, 1), bounded
  let v = r.nom + gauss * r.sd;
  if (r.lo !== null) v = Math.max(v, r.lo + 0.1 * Math.abs(r.nom - r.lo));
  if (r.hi !== null) v = Math.min(v, r.hi - 0.1 * Math.abs(r.hi - r.nom));
  // Rounded as shown, and still inside.
  v = roundTo(v, r.dp);
  if (r.lo !== null) v = Math.max(v, r.lo);
  if (r.hi !== null) v = Math.min(v, r.hi);
  return v;
}

/** A value past one of the limits, 5% to 60% of the margin beyond it (a count reads 1 to 3 over). */
function outOfSpec(r: Reading, rng: () => number): number {
  const counts = r.dp === 0 && r.sd === 0;
  const high = r.hi !== null && (r.lo === null || rng() < 0.5);
  const edge = high ? r.hi! : r.lo!;
  if (counts) return high ? edge + 1 + Math.floor(rng() * 3) : Math.max(0, edge - 1 - Math.floor(rng() * 3));
  const margin = Math.max(Math.abs(edge - r.nom), r.sd, Math.abs(edge) * 0.05, 10 ** -r.dp);
  const past = margin * (0.05 + 0.55 * rng());
  // Rounded as shown, and still past the limit.
  const step = 10 ** -r.dp;
  const v = roundTo(high ? edge + past : edge - past, r.dp);
  return high ? Math.max(v, roundTo(edge + step, r.dp)) : Math.min(v, roundTo(edge - step, r.dp));
}

/** The readings a test station shows for a set; `fail` puts one of them out of its limits. */
export function measure(station: StationId, serial: string, fail: boolean): Measured[] {
  const readings = STATION[station]?.readings ?? [];
  if (readings.length === 0) return [];
  const rng = makeRng(hash(`${station}|${serial}`));
  const bad = fail ? Math.floor(rng() * readings.length) : -1;
  return readings.map((r, i) => {
    const v = i === bad ? outOfSpec(r, rng) : inSpec(r, rng);
    return { name: r.name, text: fmt(r, v), ok: i !== bad };
  });
}
