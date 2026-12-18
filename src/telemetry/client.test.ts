// Regression tests for the browser's MES reporter. Each `it.fails` pins an
// open finding in docs/FINDINGS.md; turn it into `it` when the bug is fixed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunEvent } from './events.ts';

const started = (runId: string): RunEvent => ({ type: 'RUN_STARTED', runId, seed: 1, source: 'web', upgradeLevels: 0, at: 0 });

const sentRunIds = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.flatMap(([, init]) => (JSON.parse((init as RequestInit).body as string) as RunEvent[]).map((e) => e.runId));

describe('telemetry client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('posts reported events to the MES', async () => {
    const fetchMock = vi.fn(async () => new Response('{"accepted":1}'));
    vi.stubGlobal('fetch', fetchMock);
    const { report } = await import('./client.ts');
    report([started('a')]);
    await vi.advanceTimersByTimeAsync(10);
    expect(sentRunIds(fetchMock)).toEqual(['a']);
  });

  it('keeps events through a network error and sends them on the retry', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const { report } = await import('./client.ts');
    report([started('a')]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(sentRunIds(fetchMock)).toEqual(['a', 'a']);
  });

  // F-001: in swarm 2026-12-17 the bots played 661 runs but the MES got 124,
  // and web events arrived only just after a window was reopened. A post that
  // never settles leaves `sending` stuck, so that tab never reports again.
  it.fails('F-001: one post that never settles does not stop all later reporting', async () => {
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const { report } = await import('./client.ts');
    report([started('a')]);
    await vi.advanceTimersByTimeAsync(60_000);
    report([started('b')]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sentRunIds(fetchMock)).toContain('b');
  });

  // F-001 (second defect): during a long outage the queue keeps only the newest
  // 300 events, so a run's RUN_STARTED is dropped while its lots are kept, and
  // the MES then gets lots for a run it never saw start.
  it.fails('F-001: an outage that overflows the queue never drops a RUN_STARTED whose lots are kept', async () => {
    let online = false;
    const delivered: RunEvent[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (!online) throw new TypeError('Failed to fetch');
      delivered.push(...(JSON.parse(init.body as string) as RunEvent[]));
      return new Response('{}');
    });
    const { report } = await import('./client.ts');
    report([started('a')]);
    for (let lotNo = 1; lotNo <= 350; lotNo++) {
      report([{ type: 'LOT_COMPLETED', runId: 'a', lotNo, sets: 10, good: 10, reworked: 0, scrapped: 0, escaped: 0, capital: 250, defects: [], cycleMs: 0, at: lotNo }]);
    }
    online = true;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(delivered.some((e) => e.type === 'LOT_COMPLETED' && e.runId === 'a')).toBe(true);
    expect(delivered.some((e) => e.type === 'RUN_STARTED' && e.runId === 'a')).toBe(true);
  });
});
