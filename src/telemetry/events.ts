// The events a run reports to the MES (the factory's system of record). The browser sends
// them over HTTP; the headless tools send the same facts as SECS-II event
// reports over HSMS. The MES on the server stores both the same way.
//
// MES vocabulary used throughout: a run is a LOT, each floor is a process
// STEP, winning the floor is a PASS, losing is a FAIL that sends the lot to
// REWORK (replay the floor), and a run that hits 0 HP is SCRAPPED.

export type LossCode = 'LOST' | 'GAMMONED' | 'BACKGAMMONED' | 'DROPPED';
export type WinKind = 'SINGLE' | 'GAMMON' | 'BACKGAMMON' | 'DROP';

export interface RunStarted {
  type: 'RUN_STARTED';
  runId: string;
  seed: number;
  source: 'web' | 'tool';
  toolId?: string;
  at: number;
}

export interface MatchEnded {
  type: 'MATCH_ENDED';
  runId: string;
  floor: number;
  opponent: string;
  result: 'PASS' | 'FAIL';
  /** Points on the board when it ended, cube included. */
  points: number;
  /** How we lost, when result is FAIL. */
  lossCode: LossCode | null;
  winKind: WinKind | null;
  turns: number;
  /** Our pips still to go when the match ended (0 when we bore off). */
  pipsLeft: number;
  hitsFor: number;
  hitsAgainst: number;
  durationMs: number;
  hpAfter: number;
  at: number;
}

export interface RelicPicked {
  type: 'RELIC_PICKED';
  runId: string;
  floor: number;
  relic: string;
  at: number;
}

export interface RunEnded {
  type: 'RUN_ENDED';
  runId: string;
  outcome: 'CLEARED' | 'SCRAPPED';
  floor: number;
  chips: number;
  relics: string[];
  at: number;
}

export type RunEvent = RunStarted | MatchEnded | RelicPicked | RunEnded;

const RUN_ID = /^[A-Za-z0-9-]{1,40}$/;

/** Checks an event that came over the wire; returns null when it is not one we accept. */
export function parseEvent(raw: unknown): RunEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  const str = (k: string, max = 40) => typeof e[k] === 'string' && (e[k] as string).length <= max;
  const int = (k: string, lo: number, hi: number) =>
    Number.isInteger(e[k]) && (e[k] as number) >= lo && (e[k] as number) <= hi;
  if (typeof e.runId !== 'string' || !RUN_ID.test(e.runId) || !int('at', 0, 9e15)) return null;

  switch (e.type) {
    case 'RUN_STARTED':
      return int('seed', 0, 0xffffffff) && (e.source === 'web' || e.source === 'tool') && (e.toolId === undefined || str('toolId', 16))
        ? (e as unknown as RunStarted)
        : null;
    case 'MATCH_ENDED':
      return int('floor', 1, 9) &&
        str('opponent') &&
        (e.result === 'PASS' || e.result === 'FAIL') &&
        int('points', 0, 192) &&
        int('turns', 0, 10000) &&
        int('pipsLeft', 0, 400) &&
        int('hitsFor', 0, 1000) &&
        int('hitsAgainst', 0, 1000) &&
        int('durationMs', 0, 86_400_000) &&
        int('hpAfter', -200, 200)
        ? (e as unknown as MatchEnded)
        : null;
    case 'RELIC_PICKED':
      return int('floor', 1, 9) && str('relic', 24) ? (e as unknown as RelicPicked) : null;
    case 'RUN_ENDED':
      return (e.outcome === 'CLEARED' || e.outcome === 'SCRAPPED') &&
        int('floor', 1, 9) &&
        int('chips', 0, 1_000_000) &&
        Array.isArray(e.relics) &&
        e.relics.length <= 20 &&
        e.relics.every((r) => typeof r === 'string' && r.length <= 24)
        ? (e as unknown as RunEnded)
        : null;
    default:
      return null;
  }
}
