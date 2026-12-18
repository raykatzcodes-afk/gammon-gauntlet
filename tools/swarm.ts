// Hardware-in-the-loop style soak test: N bot players in visible browser windows,
// tiled in a grid, play the game nonstop while headless SECS/GEM lines feed the
// MES too. Every SHOT_SEC all windows are screenshotted at the same moment, plus
// one shot of the whole desktop. Stops itself after DURATION_MIN.
//
//   npm run swarm
//
//   URL           game, default http://localhost:8080 (starts db + mes with Docker if it is down)
//   BOTS          browser bots, default 12
//   COLS          grid columns, default 4
//   LINES         headless lines (DEVICE_ID 1..LINES), default 12, 0 = none
//   DURATION_MIN  default 120
//   SHOT_SEC      default 30
//   SCREEN        x,y,w,h of the grid area, default 0,0,2560,1392 (primary screen work area)
//
// Output: captures/<start>/bot-NN/*.jpg, desktop/*.jpg, summary.json, swarm.log

import { chromium, type BrowserContext, type Page } from 'playwright';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { botLoop, desktopShot, HarnessForwarder, shootRound, sleep } from './swarmCore.ts';
import { existsSync, mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const URL = process.env.URL ?? 'http://localhost:8080';
const BOTS = Number(process.env.BOTS ?? 12);
const COLS = Number(process.env.COLS ?? 4);
const LINES = Number(process.env.LINES ?? 12);
const DURATION_MIN = Number(process.env.DURATION_MIN ?? 120);
const SHOT_SEC = Number(process.env.SHOT_SEC ?? 30);
const [SX, SY, SW, SH] = (process.env.SCREEN ?? '0,0,2560,1392').split(',').map(Number);

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = resolve('captures', stamp);
mkdirSync(join(out, 'desktop'), { recursive: true });
const logFile = join(out, 'swarm.log');
// Every line also goes to the MES running log (logs/game-YYYY-MM-DD.jsonl), tagged with the finding it is a sign of.
const forward = new HarnessForwarder(URL);
const log = (s: string) => {
  const at = Date.now();
  const line = `${new Date(at).toISOString()} ${s}`;
  console.log(line);
  appendFileSync(logFile, line + '\n');
  forward.line(s, at);
};
const pad = (n: number) => String(n).padStart(2, '0');

type Bot = {
  id: number;
  strategy: 'cheapest' | 'random';
  ctx: BrowserContext;
  page: Page;
  runs: number;
  bestShipped: number;
  upgradesBought: number;
  restarts: number;
  busy: boolean;
};

async function mesUp(): Promise<boolean> {
  try {
    return (await fetch(`${URL}/api/health`)).ok;
  } catch {
    return false;
  }
}

async function ensureMes() {
  if (await mesUp()) return log(`MES already up at ${URL}`);
  log('MES down: docker compose up -d --build db mes');
  execFileSync('docker', ['compose', 'up', '-d', '--build', 'db', 'mes'], { stdio: 'inherit' });
  for (let i = 0; i < 90; i++) {
    if (await mesUp()) return log('MES up');
    await sleep(2000);
  }
  throw new Error('MES did not come up');
}

// Keeps the PC and the display awake while this process lives; Windows drops it when the process exits.
function stayAwake(): ChildProcess | null {
  if (process.platform !== 'win32') return null;
  const ps = `Add-Type -Name P -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);';
[W.P]::SetThreadExecutionState(0x80000003) | Out-Null; while ($true) { Start-Sleep 60 }`;
  return spawn('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
}

function startLines(): ChildProcess[] {
  const procs: ChildProcess[] = [];
  for (let i = 1; i <= LINES; i++) {
    const p = spawn(process.execPath, ['tools/line.ts'], {
      env: { ...process.env, HOST: 'localhost', HSMS_PORT: '5000', DEVICE_ID: String(i), RUNS: 'forever', PACE_MS: '400' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    p.stdout!.on('data', (d) => appendFileSync(join(out, 'lines.log'), d));
    p.stderr!.on('data', (d) => appendFileSync(join(out, 'lines.log'), d));
    procs.push(p);
  }
  log(`started ${LINES} headless lines`);
  return procs;
}

async function openBot(id: number, prev?: Bot): Promise<Bot> {
  const rows = Math.ceil(BOTS / COLS);
  const w = Math.floor(SW / COLS);
  const h = Math.floor(SH / rows);
  const x = SX + ((id - 1) % COLS) * w;
  const y = SY + Math.floor((id - 1) / COLS) * h;
  // A profile per bot: its own bank, upgrades and high scores, kept if the window is reopened.
  const ctx = await chromium.launchPersistentContext(join(out, 'profiles', `bot-${pad(id)}`), {
    headless: false,
    viewport: null,
    args: [
      `--window-position=${x},${y}`,
      `--window-size=${w},${h}`,
      // Keep every window running full speed even when it is behind another one.
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(URL);
  await page.evaluate(`document.title = "Bot ${pad(id)}"`);
  if (!prev) log(`bot ${pad(id)} at ${x},${y} ${w}x${h}`);
  return {
    id,
    strategy: prev?.strategy ?? (id % 2 ? 'cheapest' : 'random'),
    ctx,
    page,
    runs: prev?.runs ?? 0,
    bestShipped: prev?.bestShipped ?? 0,
    upgradesBought: prev?.upgradesBought ?? 0,
    restarts: prev?.restarts ?? 0,
    busy: false,
  };
}

const money = (s: string) => Number(s.replace(/[^0-9.]/g, '')) || Infinity;

// One look at the page: between runs buy upgrades and start; while running keep top speed and auto-pick on.
async function tick(bot: Bot) {
  const p = bot.page;
  const start = p.locator('.start-row button.primary');
  if (await start.isVisible().catch(() => false)) {
    const summary = await p.locator('.summary b').first().textContent().catch(() => null);
    const shipped = summary ? parseInt(summary) : NaN;
    if (!Number.isNaN(shipped)) bot.bestShipped = Math.max(bot.bestShipped, shipped);
    // The shop is a tab of the workbench: open it, and only press what is on show.
    await p.locator('.workbench .dock-tabs button', { hasText: 'Shop' }).click().catch(() => {});
    // The shop has tabs of its own (machines, test stations, staff...): look on each for something it can pay for.
    const shopTabs = p.locator('.workbench .shop-tabs button');
    const nTabs = await shopTabs.count();
    for (let guard = 0; guard < 50; guard++) {
      let buttons: Awaited<ReturnType<ReturnType<typeof p.locator>['all']>> = [];
      for (let t = 0; t < Math.max(1, nTabs) && buttons.length === 0; t++) {
        if (nTabs) await shopTabs.nth((guard + t) % nTabs).click().catch(() => {});
        buttons = await p.locator('.shop button:not([disabled]):visible').all();
      }
      if (buttons.length === 0) break;
      let pick = buttons[0];
      if (bot.strategy === 'random') pick = buttons[Math.floor(Math.random() * buttons.length)];
      else {
        let best = Infinity;
        for (const b of buttons) {
          const c = money((await b.textContent()) ?? '');
          if (c < best) [best, pick] = [c, b];
        }
      }
      await pick.click();
      bot.upgradesBought++;
    }
    await start.click();
    bot.runs++;
    return;
  }
  const top = p.locator('.speeds button').last();
  if ((await top.count()) && !(await top.getAttribute('class'))?.includes('on')) await top.click();
  const auto = p.locator('.controls .toggle input');
  if ((await auto.count()) && !(await auto.isChecked())) await auto.check();
}

async function main() {
  await ensureMes();
  const awake = stayAwake();
  const lines = startLines();
  const bots: Bot[] = [];
  for (let i = 1; i <= BOTS; i++) {
    mkdirSync(join(out, `bot-${pad(i)}`), { recursive: true });
    bots.push(await openBot(i));
  }
  log(`${BOTS} bots up; ${DURATION_MIN} min, shots every ${SHOT_SEC}s -> ${out}`);

  const endAt = Date.now() + DURATION_MIN * 60_000;
  let stopping = false;
  const stop = () => (stopping = true);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  const writeSummary = () =>
    writeFileSync(
      join(out, 'summary.json'),
      JSON.stringify(
        {
          startedAt: stamp,
          minutesLeft: Math.max(0, Math.round((endAt - Date.now()) / 60_000)),
          bots: bots.map(({ id, strategy, runs, bestShipped, upgradesBought, restarts }) => ({ id, strategy, runs, bestShipped, upgradesBought, restarts })),
        },
        null,
        2,
      ),
    );

  // Watchdog (F-004): the harness itself says when bots stop making progress or the soak overruns.
  let lastProgress = Date.now();
  let stallLogged = 0;
  const watchdog = setInterval(() => {
    const now = Date.now();
    if (now - stallLogged < 10 * 60_000) return;
    if (now - lastProgress > 5 * 60_000) {
      stallLogged = now;
      log(`stall: no bot step has finished for ${Math.round((now - lastProgress) / 60_000)} min`);
    } else if (now > endAt + 5 * 60_000) {
      stallLogged = now;
      log(`stall: ${Math.round((now - endAt) / 60_000)} min past the ${DURATION_MIN} min soak limit`);
    }
  }, 30_000);
  const forwarding = setInterval(() => void forward.flush(), 10_000);
  let reopening = 0;
  let desktopFails = 0;

  // Bot loops: one look per second each; a window that breaks is reopened in its slot.
  const loops = bots.map((_, i) =>
    botLoop({
      done: () => stopping || Date.now() >= endAt,
      step: async () => {
        bots[i].busy = true;
        try {
          await tick(bots[i]);
          lastProgress = Date.now();
        } finally {
          bots[i].busy = false;
        }
      },
      recover: async (e) => {
        const bot = bots[i];
        log(`bot ${pad(bot.id)} error: ${e.message.split('\n')[0]}; reopening`);
        await bot.ctx.close().catch(() => {});
        // F-005: several windows relaunching at the same moment.
        if (++reopening > 1) log(`reopen storm: ${reopening} windows relaunching at once (bot ${pad(bot.id)} joined)`);
        try {
          bots[i] = await openBot(bot.id, bot);
          bots[i].restarts++;
        } catch (e2) {
          log(`bot ${pad(bot.id)} reopen failed: ${(e2 as Error).message.split('\n')[0]}`);
          await sleep(5000);
        } finally {
          reopening--;
        }
      },
    }),
  );

  let n = 0;
  const shots = (async () => {
    while (!stopping && Date.now() < endAt) {
      const t = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
      const name = `${String(n).padStart(4, '0')}_${t}.jpg`;
      await Promise.all([
        shootRound(
          bots,
          (b) => b.page.screenshot({ path: join(out, `bot-${pad(b.id)}`, name), type: 'jpeg', quality: 70, timeout: 10_000 }),
          (b, e) => log(`shot bot ${pad(b.id)} failed: ${e.message.split('\n')[0]}`),
        ),
        desktopShot(join(out, 'desktop', name), { x: SX, y: SY, w: SW, h: SH }).then(() => {
          // F-007: the capture fails silently (screen locked or off), so check for the file.
          if (process.platform !== 'win32' || existsSync(join(out, 'desktop', name))) return;
          if (desktopFails++ % 20 === 0) log(`desktop shot failed: no file written (${desktopFails} so far; screen locked or off?)`);
        }),
      ]);
      n++;
      if (n % 2 === 0) writeSummary();
      const wait = SHOT_SEC * 1000 - (Date.now() % (SHOT_SEC * 1000));
      await sleep(Math.min(wait, Math.max(0, endAt - Date.now())));
    }
  })();

  await Promise.all([...loops, shots]);
  log(`done: ${n} screenshot rounds`);
  writeSummary();
  try {
    const p = bots[0].page;
    await p.goto(`${URL}/#mes`);
    await p.reload();
    await sleep(3000);
    await p.screenshot({ path: join(out, 'mes-dashboard.jpg'), type: 'jpeg', quality: 85, fullPage: true });
  } catch (e) {
    log(`dashboard shot failed: ${(e as Error).message}`);
  }
  for (const b of bots) await b.ctx.close().catch(() => {});
  for (const l of lines) l.kill();
  awake?.kill();
  log('finished; MES and database left running');
  clearInterval(watchdog);
  clearInterval(forwarding);
  await forward.flush();
  process.exit(0);
}

main().catch((e) => {
  log(`fatal: ${(e as Error).stack}`);
  process.exit(1);
});
