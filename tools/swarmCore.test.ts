// Regression tests for the soak-test harness. Each `it.fails` pins an open
// finding in docs/FINDINGS.md: it passes while the bug is there. When you fix
// the bug, vitest reports "expected to fail" for that test: change it to `it`
// and mark the finding fixed.

import { describe, expect, it } from 'vitest';
import { botLoop, classifyHarnessLine, desktopShot, HarnessForwarder, shootRound } from './swarmCore.ts';

const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const never = () => new Promise<void>(() => {});

describe('swarm harness', () => {
  // F-004: swarm 2026-12-17 was set to 120 min and ran 187 min. Steps and
  // reopens that never settled held the loops past the deadline.
  it.fails('F-004: a bot step that never settles does not hold the loop past its deadline', async () => {
    const deadline = Date.now() + 50;
    const loop = botLoop({ step: never, recover: async () => {}, done: () => Date.now() >= deadline, idleMs: 1 });
    const result = await Promise.race([loop.then(() => 'stopped'), tick(500).then(() => 'still running')]);
    expect(result).toBe('stopped');
  });

  // F-005: at 22:00:19 seven bots failed together and all seven relaunched
  // Chromium at once; none of those launches came back.
  it.fails('F-005: windows that fail together are reopened one at a time', async () => {
    let open = 0;
    let most = 0;
    const loops = Array.from({ length: 7 }, () => {
      let steps = 0;
      return botLoop({
        step: async () => {
          steps++;
          throw new Error('locator.getAttribute: Timeout 30000ms exceeded.');
        },
        recover: async () => {
          most = Math.max(most, ++open);
          await tick(20);
          open--;
        },
        done: () => steps >= 1,
        idleMs: 1,
      });
    });
    await Promise.all(loops);
    expect(most).toBe(1);
  });

  // F-006: all 12 windows were screenshotted at the same instant (plus the
  // desktop); three rounds timed out on every window at once.
  it.fails('F-006: a screenshot round captures at most 4 windows at once', async () => {
    let open = 0;
    let most = 0;
    await shootRound(
      Array.from({ length: 12 }, (_, i) => i),
      async () => {
        most = Math.max(most, ++open);
        await tick(10);
        open--;
      },
      () => {},
    );
    expect(most).toBeLessThanOrEqual(4);
  });

  it('a failed screenshot is reported and the rest of the round still runs', async () => {
    const shot: number[] = [];
    const failed: number[] = [];
    await shootRound(
      [1, 2, 3],
      async (t) => {
        if (t === 2) throw new Error('Timeout 10000ms exceeded.');
        shot.push(t);
      },
      (t) => failed.push(t),
    );
    expect(shot).toEqual([1, 3]);
    expect(failed).toEqual([2]);
  });

  // F-007: desktop capture stopped after 21 shots (20:27:30) and nothing was
  // logged: a capture that fails must be reported.
  it.fails('F-007: a desktop capture that fails is reported, not silently skipped', async () => {
    const failingPowerShell = async () => 1;
    await expect(desktopShot('C:/x.jpg', { x: 0, y: 0, w: 10, h: 10 }, failingPowerShell, 'win32')).rejects.toThrow();
  });
});

describe('harness lines in the running log', () => {
  it.each([
    ['bot 08 error: locator.getAttribute: Timeout 30000ms exceeded.; reopening', { event: 'bot error', bot: 8, finding: 'F-006' }],
    ['shot bot 03 failed: page.screenshot: Timeout 10000ms exceeded.', { event: 'screenshot failed', bot: 3, finding: 'F-006' }],
    ['bot 09 reopen failed: browserType.launchPersistentContext: Timeout 180000ms exceeded.', { event: 'reopen failed', bot: 9, finding: 'F-005' }],
    ['reopen storm: 3 windows relaunching at once (bot 04 joined)', { event: 'reopen storm', finding: 'F-005' }],
    ['stall: no bot step has finished for 6 min', { event: 'stall', finding: 'F-004' }],
    ['desktop shot failed: no file written (1 so far; screen locked or off?)', { event: 'desktop shot failed', finding: 'F-007' }],
    ['bot 01 at 0,0 640x464', { event: 'info', bot: 1 }],
  ])('classifies "%s"', (line, want) => {
    expect(classifyHarnessLine(line)).toEqual(want);
  });

  it('forwards lines with a finding entry beside each fault, and never throws when the MES is away', async () => {
    const posts: unknown[][] = [];
    const f = new HarnessForwarder('http://mes', async (_url, body) => {
      posts.push(JSON.parse(body));
      if (posts.length === 1) throw new Error('ECONNREFUSED');
    });
    f.line('bot 01 at 0,0 640x464', Date.UTC(2026, 11, 18));
    f.line('stall: no bot step has finished for 6 min', Date.UTC(2026, 11, 18));
    await expect(f.flush()).resolves.toBeUndefined();
    expect(posts[0].map((e) => (e as { kind: string }).kind)).toEqual(['harness', 'harness', 'finding']);
    expect(posts[0][2]).toMatchObject({ src: 'harness', id: 'F-004' });
  });
});
