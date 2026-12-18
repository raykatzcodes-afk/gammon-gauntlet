// The parts of the swarm soak test that decide *when* things happen: the bot
// loop, a screenshot round and the desktop capture. Kept apart from swarm.ts
// (which drives real browsers) so the unit tests in swarmCore.test.ts can pin
// the soak-test failures logged in docs/FINDINGS.md.

import { spawn } from 'node:child_process';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface BotLoop {
  /** One look at the page. */
  step(): Promise<void>;
  /** Called when step throws: close and reopen the window. */
  recover(e: Error): Promise<void>;
  /** True once the soak should stop. */
  done(): boolean;
  /** Pause between looks, default 1000 ms. */
  idleMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Runs one bot until done(): a step, a pause, and a reopen whenever a step fails. */
export async function botLoop(b: BotLoop): Promise<void> {
  const pause = b.sleep ?? sleep;
  while (!b.done()) {
    try {
      await b.step();
    } catch (e) {
      await b.recover(e as Error);
    }
    await pause(b.idleMs ?? 1000);
  }
}

/** Screenshots every target; a failed shot is reported and does not stop the round. */
export async function shootRound<T>(targets: readonly T[], shoot: (t: T) => Promise<unknown>, failed: (t: T, e: Error) => void): Promise<void> {
  await Promise.all(targets.map((t) => shoot(t).catch((e: Error) => failed(t, e))));
}

export type Area = { x: number; y: number; w: number; h: number };

export interface HarnessEvent {
  event: 'bot error' | 'screenshot failed' | 'reopen failed' | 'reopen storm' | 'desktop shot failed' | 'stall' | 'info';
  bot?: number;
  /** The finding in docs/FINDINGS.md this line is a sign of. */
  finding?: 'F-004' | 'F-005' | 'F-006' | 'F-007';
}

/** What a swarm.log line means: which harness fault, and which finding it is a sign of. */
export function classifyHarnessLine(text: string): HarnessEvent {
  const bot = /\bbot (\d+)/.exec(text);
  const b = bot ? { bot: Number(bot[1]) } : {};
  if (/^stall:/.test(text)) return { event: 'stall', finding: 'F-004' };
  if (/^reopen storm:/.test(text)) return { event: 'reopen storm', finding: 'F-005' };
  if (/reopen failed/.test(text)) return { event: 'reopen failed', ...b, finding: 'F-005' };
  if (/^desktop shot failed/.test(text)) return { event: 'desktop shot failed', finding: 'F-007' };
  if (/^shot bot \d+ failed/.test(text)) return { event: 'screenshot failed', ...b, finding: 'F-006' };
  if (/^bot \d+ error: .*reopening/.test(text)) return { event: 'bot error', ...b, finding: 'F-006' };
  return { event: 'info', ...b };
}

/**
 * Sends harness log lines to the MES running log (POST /api/log) in batches.
 * Never throws and never blocks the soak: a line that cannot be sent is dropped.
 */
export class HarnessForwarder {
  private pending: Record<string, unknown>[] = [];
  private readonly url: string;
  private readonly post: (url: string, body: string) => Promise<unknown>;

  constructor(mesUrl: string, post?: (url: string, body: string) => Promise<unknown>) {
    this.url = `${mesUrl}/api/log`;
    this.post = post ?? ((url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(5000) }));
  }

  line(text: string, at = Date.now()) {
    const c = classifyHarnessLine(text);
    const t = new Date(at).toISOString();
    this.pending.push({ t, src: 'harness', kind: 'harness', ...c, text: text.slice(0, 300) });
    if (c.finding) this.pending.push({ t, src: 'harness', kind: 'finding', id: c.finding, msg: text.slice(0, 300), data: { event: c.event, bot: c.bot } });
    if (this.pending.length > 1000) this.pending = this.pending.slice(-1000);
  }

  async flush() {
    while (this.pending.length > 0) {
      const batch = this.pending.splice(0, 200);
      await this.post(this.url, JSON.stringify(batch)).catch(() => {});
    }
  }
}

/** Runs a PowerShell script and resolves with its exit code. */
export const runPowerShell = (script: string) =>
  new Promise<number | null>((r) => spawn('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' }).on('exit', (code) => r(code)));

/** Saves a JPEG of the given screen area (Windows only). */
export async function desktopShot(file: string, a: Area, run = runPowerShell, platform: string = process.platform): Promise<void> {
  if (platform !== 'win32') return;
  const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = New-Object System.Drawing.Bitmap ${a.w}, ${a.h}; $g = [System.Drawing.Graphics]::FromImage($b)
$g.CopyFromScreen(${a.x}, ${a.y}, 0, 0, $b.Size); $b.Save('${file}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`;
  await run(ps);
}
