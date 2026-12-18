// Fails when a JUnit report ran fewer tests than expected. A test-name filter
// (vitest -t) that stops matching after a rename would otherwise skip every
// test and still pass.
//
//   node ci/assert-junit.ts reports/junit-secs2.xml [min=1]

import { readFileSync } from 'node:fs';

const [file, min = '1'] = process.argv.slice(2);
if (!file) throw new Error('usage: node ci/assert-junit.ts <junit.xml> [min]');
const xml = readFileSync(file, 'utf8');
let tests = 0;
let skipped = 0;
let failures = 0;
for (const m of xml.matchAll(/<testsuite\s[^>]*>/g)) {
  const attr = (n: string) => Number(new RegExp(`\\s${n}="(\\d+)"`).exec(m[0])?.[1] ?? 0);
  tests += attr('tests');
  skipped += attr('skipped');
  failures += attr('failures') + attr('errors');
}
const ran = tests - skipped;
console.log(`${file}: ${ran} ran, ${skipped} skipped, ${failures} failed`);
if (ran < Number(min)) {
  console.error(`ERROR expected at least ${min} test(s) to run`);
  process.exit(1);
}
