// The Node major the project targets is written down in several places. They
// drift apart quietly (CI tests one Node, the image ships another), so this
// checks they agree with package.json "engines".
//
//   node ci/check-versions.ts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read('package.json'));

const engine = /^>=\s*(\d+)/.exec(pkg.engines?.node ?? '')?.[1];
if (!engine) throw new Error('package.json needs "engines": { "node": ">=NN" }');

const found: [string, string | undefined][] = [
  ['Dockerfile build stage', /^FROM node:(\d+)[^\s]* AS build$/m.exec(read('Dockerfile'))?.[1]],
  ['Dockerfile runtime stage', /^FROM node:(\d+)[^\s]* AS runtime$/m.exec(read('Dockerfile'))?.[1]],
  ['@types/node', /^\^?~?(\d+)\./.exec(pkg.devDependencies?.['@types/node'] ?? '')?.[1]],
  ['GitHub Actions node-version', /node-version:\s*(\d+)/.exec(read('.github/workflows/ci.yml'))?.[1]],
  ['.nvmrc', /^v?(\d+)/.exec(read('.nvmrc').trim())?.[1]],
  ['GitLab CI NODE_IMAGE', /^\s+NODE_IMAGE:\s*"node:(\d+)/m.exec(read('.gitlab-ci.yml'))?.[1]],
];

let bad = false;
for (const [where, major] of found) {
  const ok = major === engine;
  bad ||= !ok;
  console.log(`${ok ? 'ok ' : 'BAD'}  ${where}: ${major ?? 'not found'} (engines: >=${engine})`);
}

// Node below engines (22 runs the code today but is not promised) may only be
// tested as an allowed-to-fail GitLab job; every required job must run a Node
// that engines allows.
const ci = read('.gitlab-ci.yml');
const images = new Map([...ci.matchAll(/^\s+(NODE\w*_IMAGE):\s*"node:(\d+)/gm)].map((m) => [m[1], Number(m[2])]));
for (const block of ci.split(/^(?=[a-z][\w-]*:\s*$)/m)) {
  const job = /^([a-z][\w-]*):/.exec(block)?.[1];
  const image = /^\s+image:\s*\$(NODE\w*_IMAGE)\s*$/m.exec(block)?.[1];
  if (!job || !image) continue;
  const major = images.get(image);
  const optional = /^\s+allow_failure:\s*true\s*$/m.test(block);
  if (major === undefined) {
    console.log(`BAD  ${job}: image $${image} is not defined`);
    bad = true;
  } else if (major < Number(engine) && !optional) {
    console.log(`BAD  ${job}: runs Node ${major}, below engines >=${engine}, but is required (allow it to fail or raise engines)`);
    bad = true;
  } else {
    console.log(`ok   ${job}: Node ${major}${major < Number(engine) ? ' (below engines, allowed to fail)' : ''}`);
  }
}

if (bad) process.exit(1);
console.log('Node versions agree');
