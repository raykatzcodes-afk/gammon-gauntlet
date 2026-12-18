import { describe, expect, it } from 'vitest';
import type { TelemetryStats } from './client.ts';
import type { RunEvent } from './events.ts';
import { GameLog, STALL_MS } from './gameLog.ts';
import type { LogEntry } from './runLog.ts';

const T = Date.UTC(2026, 11, 18, 12);

function setup(over: Partial<TelemetryStats> = {}) {
  let now = T;
  const stats: TelemetryStats = { queued: 0, pendingSince: null, postsOk: 0, postsFailed: 0, postsRejected: 0, dropped: 0, ...over };
  const saved = new Map<string, string>();
  const posted: LogEntry[][] = [];
  let accept = true;
  const log = new GameLog({
    client: 'c1',
    now: () => now,
    stats: () => stats,
    storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) },
    post: async (e) => {
      posted.push(e);
      return accept;
    },
  });
  return {
    log, stats, saved, posted,
    tick: (ms: number) => (now += ms),
    offline: () => (accept = false),
    online: () => (accept = true),
    kinds: () => log.entries().map((e) => e.kind),
    findings: () => log.entries().filter((e) => e.kind === 'finding') as (LogEntry & { id: string; msg: string })[],
  };
}

const start = (runId: string): RunEvent => ({ type: 'RUN_STARTED', runId, seed: 1, source: 'web', upgradeLevels: 0, at: T });
const lot = (runId: string, lotNo: number): RunEvent => ({
  type: 'LOT_COMPLETED', runId, lotNo, sets: 10, good: 8, reworked: 1, scrapped: 1, escaped: 0, capital: 200, defects: [], cycleMs: 0, at: T,
});
const end = (runId: string): RunEvent => ({ type: 'RUN_ENDED', runId, reason: 'QUALITY_HOLD', lots: 1, shipped: 9, capital: 200, kaizens: [], at: T + 1000 });

describe('game log (browser)', () => {
  it('opens with a session entry and records each finished run', () => {
    const s = setup();
    s.log.onReport([start('a'), lot('a', 1), end('a')], []);
    expect(s.kinds()).toEqual(['session', 'run']);
    expect(s.log.entries()[1]).toMatchObject({ src: 'web', kind: 'run', runId: 'a', source: 'web', lots: 1, shipped: 9 });
  });

  it('samples a minute of play and how the MES posts went, then starts the next minute at zero', () => {
    const s = setup({ queued: 4, postsOk: 7, postsFailed: 1 });
    s.log.onReport([start('a'), lot('a', 1), lot('a', 2)], []);
    s.log.sample();
    s.log.sample();
    const [first, second] = s.log.entries().filter((e) => e.kind === 'trend');
    expect(first).toMatchObject({ client: 'c1', runsStarted: 1, lots: 2, shipped: 18, open: 1, queued: 4, postsOk: 7, postsFailed: 1, pendingMs: 0 });
    expect(second).toMatchObject({ runsStarted: 0, lots: 0 });
  });

  it(`flags F-001 once when a post to the MES has been pending for ${STALL_MS / 1000} s`, () => {
    const s = setup({ pendingSince: T });
    s.tick(STALL_MS - 1);
    s.log.check();
    expect(s.findings()).toEqual([]);
    s.tick(1);
    s.log.check();
    s.tick(60_000);
    s.log.check();
    expect(s.findings().map((f) => f.id)).toEqual(['F-001']);
    expect(s.findings()[0].msg).toMatch(/pending for 15 s/);
  });

  it('flags F-001 when the full queue drops the start of a run', () => {
    const s = setup();
    s.log.onReport([start('b'), lot('b', 1)], [start('a'), lot('a', 1)]);
    expect(s.findings()).toHaveLength(1);
    expect(s.findings()[0]).toMatchObject({ id: 'F-001', data: { dropped: 2, runStarts: ['a'] } });
  });

  it('flags F-003 when the player keeps starting the same factory', () => {
    const s = setup();
    for (let i = 0; i < 20; i++) s.log.onReport([start(`r${i}`)], []);
    expect(s.findings().map((f) => f.id)).toEqual(['F-003']);
  });

  it('ships what the MES has not had, and keeps it when the post fails', async () => {
    const s = setup();
    s.log.onReport([start('a'), end('a')], []);
    s.offline();
    await s.log.ship();
    expect(s.posted).toHaveLength(1);
    s.online();
    await s.log.ship();
    expect(s.posted[1].map((e) => e.kind)).toEqual(['session', 'run']);
    await s.log.ship();
    expect(s.posted).toHaveLength(2);
  });

  it('keeps the log in storage across a reload and writes JSON lines', () => {
    const s = setup();
    s.log.onReport([start('a'), end('a')], []);
    const again = new GameLog({ client: 'c2', storage: { getItem: (k) => s.saved.get(k) ?? null, setItem: () => {} } });
    expect(again.entries().map((e) => e.kind)).toEqual(['session', 'run', 'session']);
    expect(again.jsonl().trim().split('\n').map((l) => JSON.parse(l).kind)).toEqual(['session', 'run', 'session']);
  });
});
