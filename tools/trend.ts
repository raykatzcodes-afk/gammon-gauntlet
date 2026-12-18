// Trend report from the running log, in the soak dashboard's format.
//
//   npm run trend                          # every logs/game-*.jsonl
//   npm run trend -- logs/game-2026-12-18.jsonl
//   OUT=docs/soak/2026-12-18-swarm npm run trend
//
// Writes to OUT (default logs/trend): trend.json (headline figures and findings),
// lots_per_minute.csv, runs.csv and findings.csv, and prints the headline figures.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJsonl, summarize, toCsv } from './trendCore.ts';

const args = process.argv.slice(2);
const files = args.length ? args : readdirSync('logs').filter((f) => /^game-.*\.jsonl$/.test(f)).sort().map((f) => join('logs', f));
if (files.length === 0) {
  console.error('No log files: run the MES (npm run server or docker compose up) and play, or pass a file.');
  process.exit(1);
}
const out = process.env.OUT ?? join('logs', 'trend');
mkdirSync(out, { recursive: true });

const { trend, minutes, runs, findings } = summarize(files.flatMap((f) => parseJsonl(readFileSync(f, 'utf8'))));
writeFileSync(join(out, 'trend.json'), JSON.stringify({ files, ...trend }, null, 2) + '\n');
writeFileSync(join(out, 'lots_per_minute.csv'), toCsv(minutes, ['minute', 'source', 'lots', 'sets', 'shipped', 'scrapped', 'escapes']));
writeFileSync(join(out, 'runs.csv'), toCsv(runs, ['t', 'source', 'toolId', 'runId', 'product', 'upgradeLevels', 'stations', 'reason', 'lots', 'shipped', 'capital', 'durationMs']));
writeFileSync(join(out, 'findings.csv'), toCsv(findings, ['t', 'src', 'id', 'msg']));

const f = new Intl.NumberFormat('en-US');
console.log(`${files.length} file(s), ${trend.from} to ${trend.to} (${trend.hours} h)`);
console.log(`lines: steady ${f.format(trend.steadyLotsPerMin)} lots/min -> ${f.format(trend.lotsPerDay)} lots in 24 h; ${trend.linesOnline} online at the end`);
console.log(`browsers: ${trend.webRunsRecorded} of ${trend.webRunsPlayed} runs reached the MES` + (trend.webCapturePct === null ? '' : ` (${trend.webCapturePct}%)`));
console.log(`runs open now ${trend.openRuns.tool} line / ${trend.openRuns.web} web; abandoned ${trend.orphanedRuns}; lots for unknown runs ${trend.unknownLots}`);
console.log(`harness faults: ${JSON.stringify(trend.harnessFaults)} (${trend.harnessFaultsPerHour}/h)`);
for (const x of trend.findings) console.log(`${x.id} x${x.count} (${x.first} .. ${x.last}): ${x.lastMsg}`);
console.log(`-> ${out}`);
