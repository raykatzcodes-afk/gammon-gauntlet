// The events a factory run reports to the MES (the system of record). The
// browser sends them over HTTP; headless lines send the same facts as SECS-II
// event reports (S6F11) over HSMS. The MES stores both the same way.
//
// MES vocabulary: a RUN is one production campaign, from start-up to the
// shutdown. It makes LOTS of backgammon sets; each lot goes through every
// station. A set is GOOD (first pass), REWORKED (caught and saved), SCRAPPED
// (caught, not saved) or ESCAPED (shipped with a defect, comes back as a return).

import { parseDetail, type DetailEvent } from './detail.ts';
import { KAIZENS, LEGACY_ROUTE, PRODUCT_IDS, STATION_IDS, STATIONS, routeFor, type KaizenId, type ProductId, type StationId } from '../factory/content.ts';

export interface RunStarted {
  type: 'RUN_STARTED';
  runId: string;
  seed: number;
  source: 'web' | 'tool';
  toolId?: string;
  /** Sum of all permanent upgrade levels when the run started. */
  upgradeLevels: number;
  /** What the run builds. Older clients leave it out; parseEvent then fills in the classic set. */
  product?: ProductId;
  /** The stations every set goes through, in order (what the station yield is judged on). Filled in like `product`. */
  route?: StationId[];
  /** The name the player gave for the leaderboard (browser runs; a line is known by its tool id). */
  player?: string;
  at: number;
}

export const PLAYER_MAX = 20;
/** A leaderboard name: letters and digits of any script, spaces, and . _ - ; 1 to 20 characters, no space at either end. */
const PLAYER = /^[\p{L}\p{N}._-](?:[\p{L}\p{N} ._-]{0,18}[\p{L}\p{N}._-])?$/u;
export const isPlayerName = (s: unknown): s is string => typeof s === 'string' && s.length <= PLAYER_MAX && PLAYER.test(s);
/** What someone typed as a name, made into one the MES accepts ('' when nothing usable is left). */
export function cleanPlayer(raw: string): string {
  const s = raw.normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();
  // Cut by characters, not by UTF-16 halves, then lose a space the cut may have left at the end.
  return [...s].slice(0, PLAYER_MAX).join('').slice(0, PLAYER_MAX).trim();
}

export interface DefectCount {
  station: StationId;
  code: string;
  count: number;
}

export interface LotCompleted {
  type: 'LOT_COMPLETED';
  runId: string;
  lotNo: number;
  sets: number;
  good: number;
  reworked: number;
  scrapped: number;
  escaped: number;
  /** Profit from the lot (can be negative when returns cost more than it made). */
  capital: number;
  defects: DefectCount[];
  /** How long the lot took to watch, 0 when simulated instantly. */
  cycleMs: number;
  /** The stations this lot went through, sent only when the route changed since the last report (a new material, a station bought mid-run). */
  route?: StationId[];
  at: number;
}

export interface KaizenPicked {
  type: 'KAIZEN_PICKED';
  runId: string;
  /** Lots completed when it was picked. */
  lotNo: number;
  kaizen: KaizenId;
  at: number;
}

export interface RunEnded {
  type: 'RUN_ENDED';
  runId: string;
  reason: 'QUALITY_HOLD' | 'STOPPED';
  lots: number;
  shipped: number;
  capital: number;
  kaizens: KaizenId[];
  at: number;
}

/** The four events the books are kept from. */
export type CoreEvent = RunStarted | LotCompleted | KaizenPicked | RunEnded;
/** Everything a run reports: the books, and the detail on top of them (detail.ts). */
export type RunEvent = CoreEvent | DetailEvent;

/** A run start with its product and route filled in (classic for clients from before products). */
export function withRoute(e: RunStarted): RunStarted & { product: ProductId; route: StationId[] } {
  const product = e.product ?? 'classic';
  // No route: a client from before routes (the old seven-station classic line).
  return { ...e, product, route: e.route ?? (product === 'classic' ? [...LEGACY_ROUTE] : routeFor(product, []).map((s) => s.id)) };
}

const RUN_ID = /^[A-Za-z0-9-]{1,40}$/;
const STATION_SET = new Set<string>(STATION_IDS);
const PRODUCT_SET = new Set<string>(PRODUCT_IDS);
const KAIZEN_IDS = new Set<string>(KAIZENS.map((k) => k.id));
const CODES = new Set<string>(STATIONS.flatMap((s) => s.defects.map((d) => d.code)));

/** Checks an event that came over the wire; returns null when it is not one we accept. */
export function parseEvent(raw: unknown): RunEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  const int = (k: string, lo: number, hi: number) =>
    Number.isInteger(e[k]) && (e[k] as number) >= lo && (e[k] as number) <= hi;
  if (typeof e.runId !== 'string' || !RUN_ID.test(e.runId) || !int('at', 0, 9e15)) return null;

  switch (e.type) {
    case 'RUN_STARTED': {
      const ok =
        int('seed', 0, 0xffffffff) &&
        (e.source === 'web' || e.source === 'tool') &&
        (e.toolId === undefined || (typeof e.toolId === 'string' && e.toolId.length <= 16)) &&
        int('upgradeLevels', 0, 1000) &&
        (e.product === undefined || (typeof e.product === 'string' && PRODUCT_SET.has(e.product))) &&
        (e.player === undefined || isPlayerName(e.player)) &&
        (e.route === undefined ||
          (Array.isArray(e.route) && e.route.length <= STATION_IDS.length && e.route.every((s) => typeof s === 'string' && STATION_SET.has(s))));
      return ok ? withRoute(e as unknown as RunStarted) : null;
    }
    case 'LOT_COMPLETED': {
      const ok =
        int('lotNo', 1, 10000) &&
        int('sets', 1, 1000) &&
        int('good', 0, 1000) &&
        int('reworked', 0, 1000) &&
        int('scrapped', 0, 1000) &&
        int('escaped', 0, 1000) &&
        int('capital', -1_000_000, 1_000_000) &&
        int('cycleMs', 0, 86_400_000) &&
        Array.isArray(e.defects) &&
        // A set has at most one defect, so a week cannot list more kinds than it has sets (it was a flat 50 when a
        // week was 10 sets; a big plant makes over 90, and the MES threw away its fuller weeks: finding F-013).
        e.defects.length <= (e.sets as number) &&
        e.defects.every(
          (d: unknown) =>
            typeof d === 'object' && d !== null &&
            STATION_SET.has((d as DefectCount).station) &&
            CODES.has((d as DefectCount).code) &&
            Number.isInteger((d as DefectCount).count) && (d as DefectCount).count >= 1 && (d as DefectCount).count <= 1000,
        ) &&
        (e.route === undefined ||
          (Array.isArray(e.route) && e.route.length <= STATION_IDS.length && e.route.every((s) => typeof s === 'string' && STATION_SET.has(s))));
      if (!ok) return null;
      const l = e as unknown as LotCompleted;
      // The four outcomes must add up to the lot.
      return l.good + l.reworked + l.scrapped + l.escaped === l.sets ? l : null;
    }
    case 'KAIZEN_PICKED':
      return int('lotNo', 0, 10000) && typeof e.kaizen === 'string' && KAIZEN_IDS.has(e.kaizen) ? (e as unknown as KaizenPicked) : null;
    case 'RUN_ENDED':
      return (e.reason === 'QUALITY_HOLD' || e.reason === 'STOPPED') &&
        int('lots', 0, 10000) &&
        int('shipped', 0, 10_000_000) &&
        int('capital', 0, 100_000_000) &&
        Array.isArray(e.kaizens) &&
        e.kaizens.length <= KAIZENS.length &&
        e.kaizens.every((k) => typeof k === 'string' && KAIZEN_IDS.has(k))
        ? (e as unknown as RunEnded)
        : null;
    default:
      // Not one of the four: the detail events have their own checks.
      return parseDetail(raw);
  }
}
