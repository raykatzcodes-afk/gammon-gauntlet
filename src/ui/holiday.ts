// When a company holiday stops the line to ask (casino or cash prize), and when HR answers for the company.

import type { ActiveEvent } from '../factory/sim.ts';

/**
 * The holiday starting in the week about to be built, if it has not been answered yet: `key` names it (the same for
 * every week it lasts, so it is asked about once), and `hr` says the HR manager answers (cash, no casino, no stop).
 */
export function holidayDue(
  run: { runId: string; lotsDone: number; events: readonly ActiveEvent[]; hr: number },
  answered: string,
): { key: string; hr: boolean } | null {
  const h = run.events.find((e) => e.id === 'holiday');
  if (!h) return null;
  const key = `${run.runId}|${run.lotsDone + h.weeksLeft}`;
  return key === answered ? null : { key, hr: run.hr > 0 };
}
