// The MES contract: what parseEvent lets through from the wire, and what it
// turns away. Both the HTTP API and the HSMS host rely on it.

import { describe, expect, it } from 'vitest';
import { STATIONS } from '../factory/content.ts';
import { cleanPlayer, isPlayerName, parseEvent, type RunEvent } from './events.ts';

const at = Date.UTC(2026, 11, 16, 12);
const started: RunEvent = { type: 'RUN_STARTED', runId: 'run-1', seed: 7, source: 'web', upgradeLevels: 0, at };
const lot: RunEvent = {
  type: 'LOT_COMPLETED', runId: 'run-1', lotNo: 1, sets: 10, good: 7, reworked: 1, scrapped: 1, escaped: 1,
  capital: 160, cycleMs: 0, defects: [{ station: 'CNC', code: 'TOOL_CHATTER', count: 3 }], at,
};
const kaizen: RunEvent = { type: 'KAIZEN_PICKED', runId: 'run-1', lotNo: 3, kaizen: 'checker_scale', at };
const ended: RunEvent = { type: 'RUN_ENDED', runId: 'run-1', reason: 'QUALITY_HOLD', lots: 3, shipped: 25, capital: 400, kaizens: ['checker_scale'], at };

const wire = (e: object) => JSON.parse(JSON.stringify(e)) as unknown;
const bad = (e: RunEvent, patch: Record<string, unknown>) => parseEvent(wire({ ...e, ...patch }));

describe('telemetry validation', () => {
  it('accepts every event type as sent over the wire', () => {
    for (const e of [lot, kaizen, ended]) expect(parseEvent(wire(e))).toEqual(e);
    // A run start with no product or route is from a client older than products: the classic set down the old seven-station line.
    expect(parseEvent(wire(started))).toEqual({ ...started, product: 'classic', route: ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY', 'TEST', 'PACK'] });
    expect(parseEvent(wire({ ...started, source: 'tool', toolId: 'LINE-01' }))).not.toBeNull();
  });

  it('rejects things that are not events', () => {
    for (const raw of [null, undefined, 1, 'RUN_STARTED', [], {}]) expect(parseEvent(raw)).toBeNull();
    expect(bad(started, { type: 'RUN_PAUSED' })).toBeNull();
  });

  it('checks run ids and times', () => {
    expect(bad(started, { runId: '' })).toBeNull();
    expect(bad(started, { runId: 'x'.repeat(41) })).toBeNull();
    expect(bad(started, { runId: "run'; DROP TABLE runs; --" })).toBeNull();
    expect(bad(started, { at: -1 })).toBeNull();
    expect(bad(started, { at: 1.5 })).toBeNull();
    expect(bad(started, { at: '2026-12-16' })).toBeNull();
  });

  it('checks run starts', () => {
    expect(bad(started, { seed: 0x1_0000_0000 })).toBeNull();
    expect(bad(started, { seed: -1 })).toBeNull();
    expect(bad(started, { source: 'cli' })).toBeNull();
    expect(bad(started, { toolId: 'LINE-0000000000001' })).toBeNull();
    expect(bad(started, { upgradeLevels: 1001 })).toBeNull();
    expect(bad(started, { seed: 0xffffffff })).not.toBeNull();
  });

  it('checks lots add up and only name known defects', () => {
    expect(bad(lot, { good: 8 })).toBeNull();
    expect(bad(lot, { sets: 0, good: 0, reworked: 0, scrapped: 0, escaped: 0 })).toBeNull();
    expect(bad(lot, { lotNo: 0 })).toBeNull();
    expect(bad(lot, { capital: -1_000_001 })).toBeNull();
    expect(bad(lot, { capital: -400 })).not.toBeNull();
    expect(bad(lot, { cycleMs: 86_400_001 })).toBeNull();
    expect(bad(lot, { defects: 'none' })).toBeNull();
    expect(bad(lot, { defects: [{ station: 'NOT_A_STATION', code: 'TOOL_CHATTER', count: 1 }] })).toBeNull();
    expect(bad(lot, { defects: [{ station: 'CNC', code: 'NOT_A_CODE', count: 1 }] })).toBeNull();
    expect(bad(lot, { defects: [{ station: 'CNC', code: 'TOOL_CHATTER', count: 0 }] })).toBeNull();
  });

  it('F-013: takes a big week with more than 50 kinds of defect, but never more kinds than sets', () => {
    // 60 different station-and-cause pairs, one set each, in a 94-set week (a fully equipped autonomous plant).
    const kinds = STATIONS.flatMap((st) => st.defects.map((d) => ({ station: st.id, code: d.code, count: 1 }))).slice(0, 60);
    expect(kinds).toHaveLength(60);
    const big = { ...lot, sets: 94, good: 34, reworked: 40, scrapped: 15, escaped: 5, defects: kinds };
    expect(parseEvent(wire(big))).not.toBeNull();
    // The same list in a 50-set week names more kinds of defect than there are sets: not a real week.
    expect(parseEvent(wire({ ...big, sets: 50, good: 10, reworked: 25, scrapped: 10, escaped: 5 }))).toBeNull();
    expect(bad(lot, { defects: Array.from({ length: 51 }, () => ({ station: 'CNC', code: 'TOOL_CHATTER', count: 1 })) })).toBeNull();
  });

  it('checks kaizen picks and run ends', () => {
    expect(bad(kaizen, { kaizen: 'free_money' })).toBeNull();
    expect(bad(kaizen, { lotNo: -1 })).toBeNull();
    expect(bad(ended, { reason: 'CRASHED' })).toBeNull();
    expect(bad(ended, { capital: -1 })).toBeNull();
    expect(bad(ended, { kaizens: ['free_money'] })).toBeNull();
    expect(bad(ended, { kaizens: 'checker_scale' })).toBeNull();
    expect(bad(ended, { reason: 'STOPPED', kaizens: [] })).not.toBeNull();
  });
});

describe('leaderboard names', () => {
  it('a run start may carry a name; one that could break a page or a query is turned away', () => {
    expect(parseEvent({ ...started, player: 'Ray K.' })).toMatchObject({ player: 'Ray K.' });
    expect(parseEvent({ ...started, player: 'Zoë_2026' })).not.toBeNull();
    for (const player of ['', ' Ray', 'Ray ', '<script>', "Robert'); DROP", 'a'.repeat(21), 42, 'tab\there']) {
      expect(parseEvent({ ...started, player }), String(player)).toBeNull();
    }
    expect(isPlayerName('x')).toBe(true);
  });

  it('what someone types is made into a name the MES accepts', () => {
    expect(cleanPlayer('  Ray   K.  ')).toBe('Ray K.');
    expect(cleanPlayer('<b>Ray</b>')).toBe('bRayb');
    expect(cleanPlayer('🎲🎲')).toBe('');
    expect(cleanPlayer('a'.repeat(30))).toHaveLength(20);
    expect(cleanPlayer('abcdefghijklmnopqrs tuv')).toBe('abcdefghijklmnopqrs');
    for (const raw of ['  Ray   K.  ', 'Zoë', 'x'.repeat(40), 'abcdefghijklmnopqrs tuv']) expect(isPlayerName(cleanPlayer(raw)), raw).toBe(true);
  });
});
