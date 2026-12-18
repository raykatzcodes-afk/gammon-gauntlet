import { describe, expect, it } from 'vitest';
import type { RunEvent } from '../src/telemetry/events.ts';
import type { LogEntry } from '../src/telemetry/runLog.ts';
import { MemoryStore } from './mes/memoryStore.ts';
import { parseLogPost, RunLog, withRunLog } from './runLog.ts';

const T = Date.UTC(2026, 11, 18, 23, 59, 30);

function setup() {
  let now = T;
  const lines: { file: string; e: LogEntry }[] = [];
  const echoed: string[] = [];
  const log = new RunLog({ dir: 'logs', now: () => now, append: (file, line) => lines.push({ file, e: JSON.parse(line) }), echo: (s) => echoed.push(s) });
  const store = withRunLog(new MemoryStore(), log);
  return { log, store, lines, echoed, tick: (ms: number) => (now += ms), of: (kind: string) => lines.filter((l) => l.e.kind === kind).map((l) => l.e) };
}

const start = (runId: string, source: 'tool' | 'web', toolId?: string): RunEvent => ({ type: 'RUN_STARTED', runId, seed: 1, source, toolId, upgradeLevels: 0, at: T });
const lot = (runId: string, lotNo: number): RunEvent => ({
  type: 'LOT_COMPLETED', runId, lotNo, sets: 10, good: 7, reworked: 1, scrapped: 1, escaped: 1, capital: 160, defects: [], cycleMs: 0, at: T,
});
const end = (runId: string): RunEvent => ({ type: 'RUN_ENDED', runId, reason: 'QUALITY_HOLD', lots: 1, shipped: 8, capital: 160, kaizens: [], at: T + 30_000 });

describe('MES running log', () => {
  it('still records into the store it wraps', async () => {
    const s = setup();
    await s.store.record(start('a', 'tool', 'LINE-01'));
    await s.store.record(lot('a', 1));
    expect((await s.store.dashboard()).kpis).toMatchObject({ runsStarted: 1, lotsCompleted: 1 });
  });

  it('writes a trend line a minute, split by source, the way the soak dashboard counts', async () => {
    const s = setup();
    await s.store.toolOnline('LINE-01', 'GG-LINE', '0.3.0', T);
    await s.store.record(start('a', 'tool', 'LINE-01'));
    await s.store.record(lot('a', 1));
    await s.store.record(lot('a', 2));
    await s.store.record(start('w', 'web'));
    await s.store.record(lot('w', 1));
    await s.store.alarm('LINE-01', 1, 'warning', true, T);
    s.tick(60_000);
    s.store.tick();
    const [trend] = s.of('trend');
    expect(trend).toMatchObject({
      src: 'mes', minute: new Date(T).toISOString(), seconds: 60, toolsOnline: 1, alarms: 1, open: { tool: 1, web: 1 },
      tool: { lots: 2, sets: 20, shipped: 16, scrapped: 2, escapes: 2, runsStarted: 1, runsEnded: 0 },
      web: { lots: 1, runsStarted: 1 },
    });
    s.store.tick();
    expect(s.of('trend')[1]).toMatchObject({ tool: { lots: 0 }, web: { lots: 0 } });
  });

  it('writes each finished run', async () => {
    const s = setup();
    await s.store.record(start('a', 'tool', 'LINE-01'));
    await s.store.record(end('a'));
    expect(s.of('run')).toEqual([expect.objectContaining({ src: 'mes', runId: 'a', toolId: 'LINE-01', shipped: 8, durationMs: 30_000 })]);
  });

  it('logs F-002 to the file and the console when a line drops out mid-run', async () => {
    const s = setup();
    await s.store.toolOnline('LINE-03', 'GG-LINE', '0.3.0', T);
    await s.store.record(start('a', 'tool', 'LINE-03'));
    await s.store.toolOffline('LINE-03', T + 1000);
    expect(s.of('finding')).toEqual([expect.objectContaining({ src: 'mes', id: 'F-002' })]);
    expect(s.echoed[0]).toMatch(/^FINDING F-002: LINE-03 went offline/);
    s.store.tick();
    expect(s.of('trend')[0]).toMatchObject({ orphaned: 1, toolsOnline: 0, open: { tool: 0, web: 0 } });
  });

  it('starts a new file at midnight UTC', () => {
    const s = setup();
    s.log.add('mes', 'session', {});
    s.tick(60_000);
    s.log.add('mes', 'session', {});
    expect(s.lines.map((l) => l.file.replace(/\\/g, '/'))).toEqual(['logs/game-2026-12-18.jsonl', 'logs/game-2026-12-19.jsonl']);
  });

  it('keeps going when the disk write fails', () => {
    const echoed: string[] = [];
    const log = new RunLog({ dir: 'x', append: () => { throw new Error('ENOSPC'); }, echo: (s) => echoed.push(s) });
    expect(() => log.add('mes', 'session', {})).not.toThrow();
    expect(echoed[0]).toMatch(/ENOSPC/);
  });
});

describe('POST /api/log entries', () => {
  const now = Date.UTC(2026, 11, 18, 12);

  it('takes browser and harness entries, stamped with the MES clock', () => {
    const got = parseLogPost([{ t: '2020-01-01T00:00:00Z', kind: 'trend', lots: 3 }, { src: 'harness', kind: 'finding', id: 'F-006' }], now);
    expect(got).toEqual([
      { t: '2026-12-18T12:00:00.000Z', clientT: '2020-01-01T00:00:00Z', src: 'web', kind: 'trend', lots: 3 },
      { t: '2026-12-18T12:00:00.000Z', clientT: undefined, src: 'harness', kind: 'finding', id: 'F-006' },
    ]);
  });

  it('never lets a sender write as the MES', () => {
    expect(parseLogPost([{ src: 'mes', kind: 'run' }], now)?.[0].src).toBe('web');
  });

  it('refuses anything that is not a list of log entries', () => {
    expect(parseLogPost({ kind: 'run' }, now)).toBeNull();
    expect(parseLogPost([{ kind: 'nonsense' }], now)).toBeNull();
    expect(parseLogPost([null], now)).toBeNull();
    expect(parseLogPost(Array.from({ length: 201 }, () => ({ kind: 'run' })), now)).toBeNull();
    expect(parseLogPost([{ kind: 'run', blob: 'x'.repeat(5000) }], now)).toBeNull();
  });
});
