// The Node major the project targets is written down in several places. They
// drift apart quietly (CI tests one Node, the image ships another), so this
// checks they agree with package.json "engines".
//
//   node ci/check-versions.ts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const pkg = JSON.parse(read('package.json'));

const engine = /^>=\s*(\d+)/.exec(pkg.engines?.node ?? '')?.[1];
if (!engine) throw new Error('package.json needs "engines": { "node": ">=NN" }');

const found: [string, string | undefined][] = [
  ['Dockerfile build stage', /^FROM node:(\d+)[^\s]* AS build$/m.exec(read('Dockerfile'))?.[1]],
  ['Dockerfile runtime stage', /^FROM node:(\d+)[^\s]* AS runtime$/m.exec(read('Dockerfile'))?.[1]],
  ['@types/node', /^\^?~?(\d+)\./.exec(pkg.devDependencies?.['@types/node'] ?? '')?.[1]],
  ['GitHub Actions node-version', /node-version:\s*(\d+)/.exec(read('.github/workflows/ci.yml'))?.[1]],
  ['GitLab CI NODE_IMAGE', /^\s+NODE_IMAGE:\s*"node:(\d+)/m.exec(read('.gitlab-ci.yml'))?.[1]],
];

let bad = false;
for (const [where, major] of found) {
  const ok = major === engine;
  bad ||= !ok;
  console.log(`${ok ? 'ok ' : 'BAD'}  ${where}: ${major ?? 'not found'} (engines: >=${engine})`);
}

if (bad) process.exit(1);
console.log('Node versions agree');
