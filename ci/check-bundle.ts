// Checks the production build in dist/: every file index.html references
// exists, and the gzipped JS and CSS stay under a budget (the game should load
// fast on the shop-floor tablets). Raise the budget on purpose, not by accident.
//
//   npm run build && node ci/check-bundle.ts
//   BUNDLE_JS_KB / BUNDLE_CSS_KB override the budgets.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist');
const JS_KB = Number(process.env.BUNDLE_JS_KB ?? 100);
const CSS_KB = Number(process.env.BUNDLE_CSS_KB ?? 6);
const errors: string[] = [];

if (!existsSync(join(DIST, 'index.html'))) throw new Error('dist/index.html missing: run npm run build first');
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
for (const [, ref] of html.matchAll(/(?:src|href)="\/?([^"#?]+)"/g)) {
  if (/^https?:/.test(ref)) errors.push(`index.html loads ${ref} from another origin`);
  else if (!existsSync(join(DIST, ref))) errors.push(`index.html references ${ref}, which is not in dist/`);
}

const assets = readdirSync(join(DIST, 'assets'));
const gz = (ext: string) => assets.filter((f) => f.endsWith(ext)).reduce((s, f) => s + gzipSync(readFileSync(join(DIST, 'assets', f))).length, 0) / 1024;
const js = gz('.js');
const css = gz('.css');
console.log(`JS  ${js.toFixed(1)} kB gzip (budget ${JS_KB})`);
console.log(`CSS ${css.toFixed(1)} kB gzip (budget ${CSS_KB})`);
if (js > JS_KB) errors.push(`JS bundle ${js.toFixed(1)} kB gzip is over the ${JS_KB} kB budget`);
if (css > CSS_KB) errors.push(`CSS ${css.toFixed(1)} kB gzip is over the ${CSS_KB} kB budget`);
if (assets.some((f) => f.endsWith('.map'))) errors.push('source maps in dist/ would ship in the image');

if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('bundle OK');
