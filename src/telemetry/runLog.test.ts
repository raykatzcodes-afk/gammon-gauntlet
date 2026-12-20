import { describe, expect, it } from 'vitest';
import type { RunEvent } from './events.ts';
import { entry, IDLE_PART_WEEKS, logDay, RunWatch } from './runLog.ts';

const T = Date.UTC(2026, 11, 18, 12);
const start = (runId: string, o: Partial<Extract<RunEvent, { type: 'RUN_STARTED' }>> = {}): RunEvent => ({
  type: 'RUN_STARTED', runId, seed: 1, source: 'tool', toolId: 'LINE-01', upgradeLevels: 3, product: 'classic', route: ['SOURCE', 'CNC'], at: T, ...o,
});
const lot = (runId: string, lotNo: number): RunEvent => ({
  type: 'LOT_COMPLETED', runId, lotNo, sets: 10, good: 9, reworked: 1, scrapped: 0, escaped: 0, capital: 250, defects: [], cycleMs: 0, at: T + lotNo,
});
const end = (runId: string): RunEvent => ({ type: 'RUN_ENDED', runId, reason: 'QUALITY_HOLD', lots: 2, shipped: 20, capital: 500, kaizens: [], at: T + 60_000 });

/** A week's detail with only what the F-040 detector reads: the parts and whether each worked. */
const detail = (runId: string, lotNo: number, modules: { id: string; at: string; active: boolean }[]) =>
  ({ type: 'LOT_DETAIL', runId, lotNo, modules: modules.map((m, i) => ({ ...m, slot: i + 1, trait: 'standard' })), at: T + lotNo }) as unknown as RunEvent;

describe('run watch (running log)', () => {
  it('F-040: flags a part that sits idle on the line for weeks, once a run', () => {
    const w = new RunWatch();
    w.onEvent(start('a'), T);
    const idle = [{ id: 'carbide_bits', at: 'MACH', active: false }, { id: 'secs_gem_host', at: 'PLANT', active: true }];
    for (let n = 1; n < IDLE_PART_WEEKS; n++) expect(w.onEvent(detail('a', n, idle), T + n).findings).toEqual([]);
    const { findings } = w.onEvent(detail('a', IDLE_PART_WEEKS, idle), T + 10);
    expect(findings.map((f) => f.id)).toEqual(['F-040']);
    expect(findings[0].msg).toContain('carbide_bits@MACH');
    expect(w.onEvent(detail('a', IDLE_PART_WEEKS + 1, idle), T + 11).findings).toEqual([]);
    // A part idle one week and working the next starts counting again.
    const b = new RunWatch();
    b.onEvent(start('b'), T);
    for (let n = 1; n <= 6; n++) expect(b.onEvent(detail('b', n, [{ id: 'sapling_erp', at: 'PLANT', active: n % 2 === 0 }]), T + n).findings).toEqual([]);
  });

  it('summarises a finished run', () => {
    const w = new RunWatch();
    w.onEvent(start('a'), T);
    w.onEvent(lot('a', 1), T + 1);
    const { run, findings } = w.onEvent(end('a'), T + 60_000);
    expect(findings).toEqual([]);
    expect(run).toEqual({
      runId: 'a', source: 'tool', toolId: 'LINE-01', product: 'classic', upgradeLevels: 3, stations: 2,
      lots: 2, shipped: 20, capital: 500, reason: 'QUALITY_HOLD', durationMs: 60_000,
    });
    expect(w.openCounts()).toEqual({ tool: 0, web: 0 });
  });

  it('flags F-002 when a line goes offline in the middle of a run', () => {
    const w = new RunWatch();
    w.onEvent(start('a'), T);
    w.onEvent(start('b', { toolId: 'LINE-02' }), T);
    const f = w.onToolOffline('LINE-01', T + 5000);
    expect(f.map((x) => x.id)).toEqual(['F-002']);
    expect(f[0].data).toMatchObject({ runId: 'a', toolId: 'LINE-01' });
    expect(w.orphaned).toBe(1);
    expect(w.openCounts()).toEqual({ tool: 1, web: 0 });
  });

  it('flags F-002 for a web run that goes quiet, and only once', () => {
    const w = new RunWatch({ silentMs: 60_000 });
    w.onEvent(start('w', { source: 'web', toolId: undefined }), T);
    expect(w.sweep(T + 59_000)).toEqual([]);
    expect(w.sweep(T + 61_000).map((x) => x.id)).toEqual(['F-002']);
    expect(w.sweep(T + 200_000)).toEqual([]);
  });

  it('flags F-001 once per run when lots arrive for a run that never started', () => {
    const w = new RunWatch();
    expect(w.onEvent(lot('ghost', 7), T).findings.map((x) => x.id)).toEqual(['F-001']);
    expect(w.onEvent(lot('ghost', 8), T).findings).toEqual([]);
    expect(w.unknownLots).toBe(2);
  });

  it('does not flag lots that straggle in after their run ended', () => {
    const w = new RunWatch();
    w.onEvent(start('a'), T);
    w.onEvent(end('a'), T);
    expect(w.onEvent(lot('a', 3), T).findings).toEqual([]);
  });

  it('flags F-003 when a line starts the same factory run after run', () => {
    const w = new RunWatch({ plateauRuns: 3 });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(...w.onEvent(start(`r${i}`), T).findings.map((x) => x.id));
    expect(ids).toEqual(['F-003']);
    // Buying something resets the count.
    expect(w.onEvent(start('r9', { upgradeLevels: 4 }), T).findings).toEqual([]);
  });

  it('leaves web runs out of the plateau check unless asked (the MES cannot tell players apart)', () => {
    const w = new RunWatch({ plateauRuns: 2 });
    const web = { source: 'web' as const, toolId: undefined };
    expect([w.onEvent(start('a', web), T), w.onEvent(start('b', web), T)].flatMap((r) => r.findings)).toEqual([]);
    const solo = new RunWatch({ plateauRuns: 2, plateauWeb: true });
    expect([solo.onEvent(start('a', web), T), solo.onEvent(start('b', web), T)].flatMap((r) => r.findings).map((x) => x.id)).toEqual(['F-003']);
  });

  it('stamps entries and names the day file in UTC', () => {
    const e = entry('mes', 'trend', { x: 1 }, Date.UTC(2026, 11, 18, 23, 59, 59));
    expect(e).toEqual({ t: '2026-12-18T23:59:59.000Z', src: 'mes', kind: 'trend', x: 1 });
    expect(logDay(e.t)).toBe('2026-12-18');
  });
});
