// Weeks survived: the number a run is played for. How far a plant got, what it is called at that age, what comes
// next, and how a finished run stands against the player's own record. Plain numbers and words, tested without the UI.

/** Weeks worth a cheer on the line as they are reached. */
export const MILESTONES: readonly number[] = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];

/** What a plant is called once it has survived this many weeks. */
export const RANKS: readonly { at: number; name: string; icon: string }[] = [
  { at: 0, name: 'Garage workshop', icon: '🛖' },
  { at: 5, name: 'Small shop', icon: '🔨' },
  { at: 10, name: 'Proper works', icon: '🏭' },
  { at: 15, name: 'Going concern', icon: '📈' },
  { at: 20, name: 'Regional plant', icon: '🏗️' },
  { at: 30, name: 'Household name', icon: '🌟' },
  { at: 50, name: 'Institution', icon: '🏛️' },
  { at: 75, name: 'Industry legend', icon: '👑' },
  { at: 100, name: 'Immortal line', icon: '♾️' },
];

export const rankAt = (weeks: number) => [...RANKS].reverse().find((r) => weeks >= r.at)!;
export const nextRank = (weeks: number) => RANKS.find((r) => r.at > weeks) ?? null;

export interface Survival {
  weeks: number;
  /** The player's best before this run (0 = no finished run yet). */
  best: number;
  rank: (typeof RANKS)[number];
  /** The next rank and how many weeks away it is; null at the top. */
  next: { name: string; icon: string; at: number; in: number } | null;
  /** This run has passed the old best. */
  record: boolean;
  /** Weeks still to go to pass the best (0 once it is passed, or when there is none). */
  toRecord: number;
  /** How far along to the nearest goal, 0..1: the record while it stands, else the next rank. */
  progress: number;
  /** What the bar is filling toward, in words. */
  goal: string;
}

/** Where a run stands after `weeks` survived, against a best of `best`. */
export function survival(weeks: number, best: number): Survival {
  const rank = rankAt(weeks);
  const nr = nextRank(weeks);
  const next = nr ? { ...nr, in: nr.at - weeks } : null;
  const record = best > 0 && weeks > best;
  const toRecord = best > 0 && !record ? best + 1 - weeks : 0;
  // Chase the record while it stands; once it falls (or there is none), the next rank.
  const chasing = toRecord > 0;
  const progress = chasing ? weeks / (best + 1) : next ? (weeks - rank.at) / (next.at - rank.at) : 1;
  const goal = chasing ? `${toRecord} week${toRecord === 1 ? '' : 's'} to beat your best (${best})` : next ? `${next.in} week${next.in === 1 ? '' : 's'} to ${next.icon} ${next.name}` : 'The top rank. Keep it alive.';
  return { weeks, best, rank, next, record, toRecord, progress: Math.max(0, Math.min(1, progress)), goal };
}

/** A cheer for the week just survived, when it earns one: a milestone, a new rank, the record falling. */
export function cheerAt(weeks: number, best: number): string | null {
  if (best > 0 && weeks === best + 1) return `🔥 NEW RECORD · ${weeks} WEEKS`;
  const rank = RANKS.find((r) => r.at === weeks && r.at > 0);
  if (rank) return `${rank.icon} ${weeks} WEEKS · ${rank.name.toUpperCase()}`;
  return MILESTONES.includes(weeks) ? `🏅 ${weeks} WEEKS SURVIVED` : null;
}

export interface Verdict {
  weeks: number;
  record: boolean;
  /** The line under the number: the record, or how near it was. */
  line: string;
  /** Where this run stands among the runs on record, this one included (1 = the longest). */
  place: number;
  of: number;
  /** What to go for next time. */
  hook: string;
  rank: (typeof RANKS)[number];
}

/** How a finished run stands: against the best before it and the earlier runs' weeks (oldest first). */
export function verdict(weeks: number, prevBest: number, earlier: readonly number[]): Verdict {
  const rank = rankAt(weeks);
  const record = weeks > prevBest;
  const first = prevBest === 0 && earlier.length === 0;
  const short = prevBest - weeks;
  const line = first
    ? 'Your first run on record. This is the number to beat.'
    : record
      ? `NEW RECORD: ${weeks - prevBest} week${weeks - prevBest === 1 ? '' : 's'} past your old best of ${prevBest}.`
      : short === 0
        ? `Tied your best of ${prevBest}. One more week and the record was yours.`
        : short <= 3
          ? `So close: ${short} week${short === 1 ? '' : 's'} short of your best (${prevBest}).`
          : `${short} weeks short of your best (${prevBest}).`;
  const place = 1 + earlier.filter((w) => w > weeks).length;
  const best = Math.max(prevBest, weeks);
  const nr = nextRank(best);
  const hook = nr ? `Next run: survive ${best + 1} weeks to set a new record. ${nr.icon} ${nr.name} waits at week ${nr.at}.` : `Next run: survive ${best + 1} weeks to set a new record.`;
  return { weeks, record: record && weeks > 0, line, place, of: earlier.length + 1, hook, rank };
}

/** How many past runs' weeks are kept for the report card's chart. */
export const WEEKS_KEPT = 12;
