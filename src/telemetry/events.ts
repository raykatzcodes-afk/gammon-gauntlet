// The events a factory run reports to the MES (the system of record). The
// browser sends them over HTTP; headless lines send the same facts as SECS-II
// event reports (S6F11) over HSMS. The MES stores both the same way.
//
// MES vocabulary: a RUN is one production campaign, from start-up to the
// shutdown. It makes LOTS of backgammon sets; each lot goes through every
// station. A set is GOOD (first pass), REWORKED (caught and saved), SCRAPPED
// (caught, not saved) or ESCAPED (shipped with a defect, comes back as a return).

import { KAIZENS, STATIONS, type KaizenId, type StationId } from '../factory/content.ts';

export interface RunStarted {
  type: 'RUN_STARTED';
  runId: string;
  seed: number;
  source: 'web' | 'tool';
  toolId?: string;
  /** Sum of all permanent upgrade levels when the run started. */
  upgradeLevels: number;
  at: number;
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

export type RunEvent = RunStarted | LotCompleted | KaizenPicked | RunEnded;

const RUN_ID = /^[A-Za-z0-9-]{1,40}$/;
const STATION_IDS = new Set<string>(STATIONS.map((s) => s.id));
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
    case 'RUN_STARTED':
      return int('seed', 0, 0xffffffff) &&
        (e.source === 'web' || e.source === 'tool') &&
        (e.toolId === undefined || (typeof e.toolId === 'string' && e.toolId.length <= 16)) &&
        int('upgradeLevels', 0, 1000)
        ? (e as unknown as RunStarted)
        : null;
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
        e.defects.length <= 50 &&
        e.defects.every(
          (d: unknown) =>
            typeof d === 'object' && d !== null &&
            STATION_IDS.has((d as DefectCount).station) &&
            CODES.has((d as DefectCount).code) &&
            Number.isInteger((d as DefectCount).count) && (d as DefectCount).count >= 1 && (d as DefectCount).count <= 1000,
        );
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
      return null;
  }
}
