// Checks the production build in dist/: every file index.html references
// exists, and the gzipped JS and CSS stay under a budget (the game should load
// fast on the shop-floor tablets). Raise the budget on purpose, not by accident.
//
// Two JS budgets: what index.html loads straight away (the page must appear
// fast), and what is fetched later (three.js, for the 3D line and the rendered
// set, loaded when a run starts or the build spec is shown). The 3D code was
// let in on purpose in December 2026; it must stay out of the first load.
//
//   npm run build && node ci/check-bundle.ts
//   BUNDLE_JS_KB / BUNDLE_LAZY_KB / BUNDLE_CSS_KB override the budgets.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist');
// 100 kB until December 2026; 125 since the game grew from 7 stations to 104 with materials, part options,
// machines, staff, robots and the run review (about 58 kB of game on top of React), with the dashboard and 3D split out.
// 130 since 2026-12-19: the global counter, the name field and the leaderboard (about 1.2 kB) took it to 125.8.
// 140 since 2026-12-19 (later): the phone layout, the holiday dialog, HR, shareholders and the machine navigation took
// it to 132.7. The next trim is the shop's tabs, loaded when the shop opens (docs/TODO.md).
// 150 since 2026-12-19: the 106 line modules (each with its effects and its joke) and 8 more robots are game rules the
// sim needs from the first week, about 12 kB; their tab (Modules.tsx) loads later with the line builder.
// 160 since 2026-12-19 (later): the catalogue became 183 parts that modify stations, with traits and combos (155.1).
// Their screens (Parts.tsx) load later with the line builder. The next trim: split the parts' texts from their numbers.
// 170 since 2026-12-19 (station rework): 41 more stations, 41 rival stations and every station's upgrade paths (164.0).
// 175 since 2026-12-20 (wafer fab): 14 fab stations, chip faults and the tree layout of the line (171.2).
// 176 since 2026-12-20 (machine models): the models load later, but they read about thirty more names out of the
// first load's catalogue, and each name it has to export costs a few bytes (175.1).
const JS_KB = Number(process.env.BUNDLE_JS_KB ?? 176);
// 220 until 2026-12-20; 260 since every station got a 3D machine of its own (166 models, a different one per Mk for 24
// of them, props for every part option, improvement and giga project: about 45 kB) and the gold trim, celebrations
// and part gadgets on top (about 4 kB). All of it loads with the 3D stage, after the first screen (255.1).
const LAZY_KB = Number(process.env.BUNDLE_LAZY_KB ?? 260);
// 9 kB until the line builder (belt, parts bin, inspector, workbench tabs) added about 1 kB of styles on 2026-12-18;
// 12 since 2026-12-19 (the analytics pages and the leaderboard took it to 11.1).
// 13 since the phone layout and the holiday dialog (12.3); 12.4 with the staff on the line.
// 14: the station inspector's rivals, upgrade paths and parts (2026-12-19).
// 15 since 2026-12-20: weeks survived (the header's counter, the cheer, the end screen), the bill of materials and the
// wide-window layout (14.7); unused rules were removed first (the old cost list, the modal, the material cards).
const CSS_KB = Number(process.env.BUNDLE_CSS_KB ?? 15);
// Stylesheets that come with a lazy chunk (since 2026-12-20: the grade stamp's, 1.1 kB), counted apart like lazy JS.
const LAZY_CSS_KB = Number(process.env.BUNDLE_LAZY_CSS_KB ?? 3);
const errors: string[] = [];

if (!existsSync(join(DIST, 'index.html'))) throw new Error('dist/index.html missing: run npm run build first');
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
for (const [, ref] of html.matchAll(/(?:src|href)="\/?([^"#?]+)"/g)) {
  if (/^https?:/.test(ref)) errors.push(`index.html loads ${ref} from another origin`);
  else if (!existsSync(join(DIST, ref))) errors.push(`index.html references ${ref}, which is not in dist/`);
}

const assets = readdirSync(join(DIST, 'assets'));
// The first load is what index.html names, plus whatever those files import statically.
const size = (f: string) => gzipSync(readFileSync(join(DIST, 'assets', f))).length / 1024;
const first = new Set<string>();
const follow = (f: string) => {
  if (first.has(f) || !assets.includes(f)) return;
  first.add(f);
  const src = readFileSync(join(DIST, 'assets', f), 'utf8');
  for (const [, dep] of src.matchAll(/\bfrom\s*["']\.\/([^"']+\.js)["']|\bimport\s*["']\.\/([^"']+\.js)["']/g)) follow(dep);
  for (const m of src.matchAll(/\bimport\s*["']\.\/([^"']+\.js)["']/g)) follow(m[1]);
};
for (const [, ref] of html.matchAll(/(?:src|href)="\/?assets\/([^"#?]+\.js)"/g)) follow(ref);
const allJs = assets.filter((f) => f.endsWith('.js'));
const js = [...first].reduce((s, f) => s + size(f), 0);
const lazy = allJs.filter((f) => !first.has(f)).reduce((s, f) => s + size(f), 0);
// CSS the same way: what index.html links is the first load; a lazy chunk's own stylesheet (the grade stamp's) comes
// with that chunk.
const firstCss = new Set([...html.matchAll(/href="\/?assets\/([^"#?]+\.css)"/g)].map((m) => m[1]));
const allCss = assets.filter((f) => f.endsWith('.css'));
const css = allCss.filter((f) => firstCss.has(f)).reduce((s, f) => s + size(f), 0);
const lazyCss = allCss.filter((f) => !firstCss.has(f)).reduce((s, f) => s + size(f), 0);
if (first.size === 0) errors.push('index.html names no script in dist/assets');
console.log(`JS  ${js.toFixed(1)} kB gzip on first load (budget ${JS_KB})`);
console.log(`JS  ${lazy.toFixed(1)} kB gzip loaded later (budget ${LAZY_KB})`);
console.log(`CSS ${css.toFixed(1)} kB gzip on first load (budget ${CSS_KB})`);
console.log(`CSS ${lazyCss.toFixed(1)} kB gzip loaded later (budget ${LAZY_CSS_KB})`);
if (js > JS_KB) errors.push(`first-load JS ${js.toFixed(1)} kB gzip is over the ${JS_KB} kB budget`);
if (lazy > LAZY_KB) errors.push(`lazily loaded JS ${lazy.toFixed(1)} kB gzip is over the ${LAZY_KB} kB budget`);
if (css > CSS_KB) errors.push(`CSS ${css.toFixed(1)} kB gzip is over the ${CSS_KB} kB budget`);
if (lazyCss > LAZY_CSS_KB) errors.push(`lazily loaded CSS ${lazyCss.toFixed(1)} kB gzip is over the ${LAZY_CSS_KB} kB budget`);
if (firstCss.size === 0) errors.push('index.html links no stylesheet in dist/assets');
if (assets.some((f) => f.endsWith('.map'))) errors.push('source maps in dist/ would ship in the image');

if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('bundle OK');
