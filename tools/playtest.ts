// Headless playtest: one bot plays the game in a hidden browser against a live
// server, buying what it can afford between runs and playing at top speed.
// Records console errors, page errors and failed requests, and shoots the screen
// after every completed run.
//
// Provenance: written by a locally hosted Qwen model (qwen4:35b-a3b on Ollama, driven by Cline),
// then reviewed and corrected with Claude Code (the ERR_ABORTED filter, the PLAYER/SEED_BANK guard,
// purchase counting). See pull request #14.
//
//   node tools/playtest.ts
//
//   URL         game under test, default http://localhost:5173
//   RUNS         completed runs to play, default 8
//   MAX_MIN      hard stop, default 10
//   STRATEGY     cheapest | random | review (default cheapest)
//     review: between runs, buy the game's own ranked advice list (most useful
//     first) instead of guessing; falls back to cheapest when there is no advice yet.
//   PLAYER       leaderboard name to play as (default: none, the board says Anonymous)
//   SEED_BANK    starting bank seeded before the first run (default 0; not allowed with PLAYER)
//
// Output: captures/playtest-<stamp>/ with run-NN.jpg, errors.jsonl, summary.json

import { chromium } from 'playwright';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const URL = process.env.URL ?? 'http://localhost:5173';
const RUNS = Number(process.env.RUNS ?? 8);
const MAX_MIN = Number(process.env.MAX_MIN ?? 10);
const STRATEGY = (process.env.STRATEGY ?? 'cheapest') as 'cheapest' | 'random' | 'review';
const PLAYER = process.env.PLAYER ?? '';
const SEED_BANK = Number(process.env.SEED_BANK ?? '0');
if (PLAYER && SEED_BANK > 0) {
  // A seeded bank buys upgrades the player never earned: keep those runs off the leaderboard under a name.
  console.error('playtest: PLAYER and SEED_BANK cannot be used together (seeded runs would rank on the leaderboard)');
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = resolve('captures', `playtest-${stamp}`);
mkdirSync(out, { recursive: true });
const errors: string[] = [];
const errorLog = join(out, 'errors.jsonl');
const record = (kind: string, text: string) => {
  const line = JSON.stringify({ at: new Date().toISOString(), kind, text: text.split('\n')[0] });
  appendFileSync(errorLog, line + '\n');
  errors.push(line);
};

// A price from a button's text; Infinity when the text has no number (so a free item still counts as 0).
const money = (s: string) => {
  const digits = s.replace(/[^0-9.]/g, '');
  return digits === '' ? Infinity : Number(digits);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => m.type() === 'error' && record('console.error', m.text()));
page.on('pageerror', (e) => record('pageerror', String(e)));
// Set just before the harness navigates away: requests cut off by that are not the game's fault.
let leaving = false;
page.on('requestfailed', (r) => {
  const text = `${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`;
  // Only ignore ERR_ABORTED while leaving the page (AGENT-GUIDE trap 2). Anywhere else it is a real
  // failure, and the kind F-029 was about, so it must still be recorded.
  if (leaving && text.includes('ERR_ABORTED')) return;
  record('requestfailed', text);
});
page.on('response', (r) => r.status() >= 400 && record('http', `${r.status()} ${r.url()}`));

if (PLAYER || SEED_BANK > 0) {
  // Seed the browser's storage before the app reads it: the leaderboard name and a starting bank.
  await page.addInitScript(
    (seed: { player: string; bank: number }) => {
      if (seed.player) localStorage.setItem('gammon-gauntlet-player', seed.player);
      if (seed.bank > 0) {
        const KEY = 'gammon-gauntlet-save';
        let raw: Record<string, unknown> = {};
        try {
          raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
        } catch {
          raw = {};
        }
        if (typeof raw.bank !== 'number' || raw.bank < seed.bank) raw.bank = seed.bank;
        localStorage.setItem(KEY, JSON.stringify(raw));
      }
    },
    { player: PLAYER, bank: SEED_BANK },
  );
}

await page.goto(URL);
await page.waitForLoadState('networkidle').catch(() => {});
await page.screenshot({ path: join(out, '00-start.jpg'), type: 'jpeg', quality: 80 });

const start = page.locator('.start-row button.primary');
const endAt = Date.now() + MAX_MIN * 60_000;
let completed = 0;
let purchases = 0;
const runLog: string[] = [];
const grades: { run: number; grade: string; shipped: string; shipPct: string }[] = [];

// Written after every run and on termination signals, so a killed harness still leaves metrics behind.
const flushSummary = () => {
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ url: URL, runsCompleted: completed, purchases, errors: errors.length, strategy: STRATEGY, grades }, null, 2));
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => { flushSummary(); process.exit(0); });

while (completed < RUNS && Date.now() < endAt) {
  // Between runs: buy what the review recommends (or the shop's cheapest), then start.
  if (await start.isVisible().catch(() => false)) {
    const advice = page.locator('.advice .buy button:not([disabled])');
    if (STRATEGY === 'review' && (await advice.count()) > 0) {
      // The game's own ranked list, most useful first; it recomputes as things are bought.
      for (let guard = 0; guard < 40 && (await advice.count()) > 0; guard++) {
        if (await advice.first().click().then(() => true, () => false)) purchases++;
        await sleep(60);
      }
    } else {
      await page.locator('.workbench .dock-tabs button', { hasText: 'Shop' }).click().catch(() => {});
      const shopTabs = page.locator('.workbench .shop-tabs button');
      const nTabs = await shopTabs.count();
      for (let guard = 0; guard < 60; guard++) {
        let buttons = await page.locator('.shop button:not([disabled]):visible').all();
        for (let t = 0; t < Math.max(1, nTabs) && buttons.length === 0; t++) {
          await shopTabs.nth((guard + t) % nTabs).click().catch(() => {});
          buttons = await page.locator('.shop button:not([disabled]):visible').all();
        }
        if (buttons.length === 0) break;
        let pick = buttons[0];
        if (STRATEGY === 'random') pick = buttons[Math.floor(Math.random() * buttons.length)];
        else {
          let best = Infinity;
          for (const b of buttons) {
            const c = money((await b.textContent()) ?? '');
            if (c < best) [best, pick] = [c, b];
          }
        }
        if (await pick.click().then(() => true, () => false)) purchases++;
      }
    }
    await start.click();
    runLog.push(`run ${completed + 1}: started at ${new Date().toISOString()}`);
  }
  // Running: top speed, auto-pick on.
  const top = page.locator('.speeds button').last();
  if ((await top.count()) && !((await top.getAttribute('class'))?.includes('on'))) await top.click().catch(() => {});
  const auto = page.locator('.controls .toggle input');
  if ((await auto.count()) && !(await auto.isChecked())) await auto.check().catch(() => {});

  const before = completed;
  for (let t = 0; t < 900 && completed === before && Date.now() < endAt; t++) {
    await sleep(1000);
    if (await start.isVisible().catch(() => false)) {
      completed++;
      await page.screenshot({ path: join(out, `run-${String(completed).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 80 });
      // The end screen's own numbers: grade + score, and shipped sets with the ship rate.
      const gradeTxt = ((await page.locator('.review .grade').first().innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
      const booksTxt = (await page.locator('.review-books').first().innerText().catch(() => '')) ?? '';
      const ship = booksTxt.match(/([\d,]+)\s*\(([\d.]+)%\)/);
      grades.push({ run: completed, grade: gradeTxt, shipped: ship?.[1] ?? '', shipPct: ship?.[2] ?? '' });
      runLog.push(`run ${completed}: finished at ${new Date().toISOString()} grade ${gradeTxt || '?'} shipped ${ship?.[1] ?? '?'} (${ship?.[2] ?? '?'}%)`);
      flushSummary();
      break;
    }
  }
  if (completed === before) { runLog.push('run: timed out waiting for completion'); break; }
}

// One look at the MES dashboard when the game is served by the stack.
leaving = true;
await page.goto(`${URL}/#mes`).catch(() => {});
await page.reload().catch(() => {});
await sleep(2500);
await page.screenshot({ path: join(out, 'mes-dashboard.jpg'), type: 'jpeg', quality: 80, fullPage: true }).catch(() => {});

writeFileSync(join(out, 'runlog.txt'), runLog.join('\n') + '\n');
flushSummary();
await browser.close();
console.log(`playtest done: ${completed}/${RUNS} runs, ${purchases} purchases, ${errors.length} errors -> ${out}`);