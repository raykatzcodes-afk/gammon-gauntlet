import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../src/telemetry/runLog.ts';
import { parseJsonl, summarize, toCsv } from './trendCore.ts';

const at = (min: number) => new Date(Date.UTC(2026, 11, 18, 12, min)).toISOString();
const mesMinute = (min: number, toolLots: number, webRuns = 0, extra: Record<string, unknown> = {}): LogEntry => ({
  t: at(min + 1), src: 'mes', kind: 'trend', minute: at(min), seconds: 60,
  tool: { lots: toolLots, sets: toolLots * 10, shipped: toolLots * 9, scrapped: 0, escapes: 1, runsStarted: 1, runsEnded: 1 },
  web: { lots: 2, sets: 20, shipped: 18, scrapped: 1, escapes: 0, runsStarted: webRuns, runsEnded: 0 },
  open: { tool: 12, web: 1 }, orphaned: 3, unknownLots: 0, toolsOnline: 12, ...extra,
});

describe('trend report', () => {
  const entries: LogEntry[] = [
    ...Array.from({ length: 20 }, (_, i) => mesMinute(i, i === 0 || i === 19 ? 10 : 1700, i % 5 === 0 ? 1 : 0)),
    ...['w1', 'w2', 'w3', 'w4'].map((runId, i): LogEntry => ({ t: at(3 + i), src: 'web', kind: 'run', runId, source: 'web' })),
    ...['w1', 'w3'].map((runId, i): LogEntry => ({ t: at(3 + i), src: 'mes', kind: 'run', runId, source: 'web', product: 'classic' })),
    { t: at(2), src: 'mes', kind: 'run', runId: 'r1', source: 'tool', toolId: 'LINE-01', product: 'classic', upgradeLevels: 4, stations: 7, reason: 'QUALITY_HOLD', lots: 50, shipped: 900, capital: 30000, durationMs: 23000 },
    { t: at(5), src: 'mes', kind: 'finding', id: 'F-002', msg: 'LINE-01 went offline' },
    { t: at(9), src: 'mes', kind: 'finding', id: 'F-002', msg: 'LINE-02 went offline' },
    { t: at(6), src: 'web', kind: 'finding', id: 'F-001', msg: 'post pending' },
    { t: at(1), src: 'harness', kind: 'harness', event: 'info', text: 'bots up' },
    { t: at(7), src: 'harness', kind: 'harness', event: 'bot error', bot: 3 },
    { t: at(11), src: 'harness', kind: 'harness', event: 'screenshot failed', bot: 4 },
  ];
  const { trend, minutes, runs, findings } = summarize(entries);

  it('gives the lines a steady rate that ignores the ramp-up and wind-down minutes, and projects a day', () => {
    expect(trend.steadyLotsPerMin).toBe(1700);
    expect(trend.lotsPerDay).toBe(1700 * 1440);
    expect(trend.linesOnline).toBe(12);
  });

  it('matches the runs browsers finished with the runs the MES has, by run id (F-001)', () => {
    expect(trend.webRunsPlayed).toBe(4);
    expect(trend.webRunsRecorded).toBe(2);
    expect(trend.webCapturePct).toBe(50);
  });

  it('reports open and abandoned runs as of the last minute (F-002)', () => {
    expect(trend.openRuns).toEqual({ tool: 12, web: 1 });
    expect(trend.orphanedRuns).toBe(3);
  });

  it('counts harness faults by kind and per hour', () => {
    expect(trend.harnessFaults).toEqual({ 'bot error': 1, 'screenshot failed': 1 });
    expect(trend.harnessFaultsPerHour).toBe(12);
  });

  it('groups findings by id with first and last sighting', () => {
    expect(trend.findings).toEqual([
      { id: 'F-001', count: 1, first: at(6), last: at(6), lastMsg: 'post pending' },
      { id: 'F-002', count: 2, first: at(5), last: at(9), lastMsg: 'LINE-02 went offline' },
    ]);
    expect(findings).toHaveLength(3);
  });

  it('writes lots per minute in the soak dashboard format, one row per source', () => {
    expect(minutes).toHaveLength(40);
    expect(minutes[2]).toEqual({ minute: at(1), source: 'tool', lots: 1700, sets: 17000, shipped: 15300, scrapped: 0, escapes: 1 });
    expect(toCsv(minutes.slice(0, 1), ['minute', 'source', 'lots', 'sets', 'shipped', 'scrapped', 'escapes'])).toBe(
      `minute,source,lots,sets,shipped,scrapped,escapes\n${at(0)},tool,10,100,90,0,1\n`,
    );
    expect(runs[0]).toEqual(expect.objectContaining({ runId: 'r1', toolId: 'LINE-01', upgradeLevels: 4, stations: 7 }));
    expect(runs).toHaveLength(3);
  });

  it('copes with an empty log', () => {
    expect(summarize([]).trend).toMatchObject({ from: null, steadyLotsPerMin: 0, webCapturePct: null, findings: [] });
  });

  it('quotes CSV cells that need it and skips torn log lines', () => {
    expect(toCsv([{ a: 'x,"y"' }], ['a'])).toBe('a\n"x,""y"""\n');
    expect(parseJsonl('{"t":"x","kind":"run"}\n{"t":"y","ki\n\nnot json\n')).toEqual([{ t: 'x', kind: 'run' }]);
  });
});
