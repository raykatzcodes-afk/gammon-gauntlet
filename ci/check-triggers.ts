// The GitLab pipeline must start only when something lands on the default
// branch, or by hand ("Run pipeline"). Fails if .gitlab-ci.yml gains another
// trigger: merge request, branch, tag, schedule or API pipelines, job-level
// rules/only/except that narrow or widen when jobs run, or auto-cancelling of
// a merge's pipeline by the next merge.
//
//   node ci/check-triggers.ts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// (LF line ends: a Windows checkout may hold the file with CRLF, and the patterns below would miss.)
const yml = readFileSync(join(import.meta.dirname, '..', '.gitlab-ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const errors: string[] = [];

const workflow = /^workflow:\n((?:[ \t]+.*\n|\n)*)/m.exec(yml)?.[1] ?? '';
const ifs = [...workflow.matchAll(/^\s+- if: (.+)$/gm)].map((m) => m[1].trim());
const want = ['$CI_PIPELINE_SOURCE == "push" && $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH', '$CI_PIPELINE_SOURCE == "web"'];
if (JSON.stringify(ifs) !== JSON.stringify(want)) errors.push(`workflow rules are ${JSON.stringify(ifs)}, expected ${JSON.stringify(want)}`);
if (/^\s+when:/m.test(workflow)) errors.push('workflow rules must not use when:');
if (!/on_new_commit: none/.test(workflow)) errors.push('auto_cancel on_new_commit must be none: every merge gets its whole pipeline');

const body = yml.slice(yml.indexOf('\nstages:'));
for (const m of body.matchAll(/^([a-z.][\w.-]*):\s*\n((?:[ \t]+.*\n|\n)*)/gm)) {
  const [, job, block] = m;
  if (/^ {2}(rules|only|except):/m.test(block)) errors.push(`${job}: job-level rules/only/except; the whole pipeline runs on every merge`);
  if (/^ {2}when: (manual|delayed|never)/m.test(block)) errors.push(`${job}: when: ${/when: (\w+)/.exec(block)![1]} keeps it from running on every merge`);
}
const code = yml.replace(/^\s*#.*$/gm, '');
for (const word of ['merge_request_event', '"schedule"', '"api"', '"trigger"', '"pipeline"', 'CI_OPEN_MERGE_REQUESTS', 'CI_MERGE_REQUEST_', 'AST_ENABLE_MR_PIPELINES']) {
  if (code.includes(word)) errors.push(`mentions ${word}`);
}

console.log(`workflow rules: ${ifs.join(' | ')}`);
if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('pipeline runs only on default-branch pushes and manual runs');
