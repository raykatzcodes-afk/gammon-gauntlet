// What the MES is sent when the plant manager stops a run. The week on the line
// when Stop is pressed has already been built (FactoryRun.nextLot) and is counted
// in the run's end report: its weeks, sets shipped and profit. Its own report is
// sent first, so the MES's weeks add up to the run's (finding F-030).

import type { RunEvent } from '../telemetry/events.ts';

/**
 * The events to send on a stop: the reports of the week that was on the line (null when none was), stamped now,
 * then the end of the run. Nothing when the run had already ended.
 */
export function stopEvents(pending: readonly RunEvent[] | null, end: RunEvent | null, now: number): RunEvent[] {
  if (!end) return [];
  return [...(pending ?? []).map((e) => ({ ...e, at: now })), end];
}
