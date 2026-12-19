// Fails if private or secret files are tracked by git. Looks at paths only and
// never opens, prints or quotes a file's contents.
//
//   - anything .gitignore ignores but is tracked anyway (e.g. `git add -f` of the
//     private interview-prep docs, dist/, coverage)
//   - interview / study-guide docs, wherever they are
//   - .env files (.env.example and .env.sample are fine)
//   - private keys and keystores
//
//   node ci/check-tracked-files.ts             the index (what the next commit holds)
//   node ci/check-tracked-files.ts --history   also every path in the history of HEAD:
//                                              a file deleted later is still published

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
const lines = (s: string) => s.split('\n').filter(Boolean);

const PRIVATE_PATHS: [RegExp, string][] = [
  [/(^|\/)[^/]*interview[^/]*$/i, 'interview-prep document'],
  [/(^|\/)[^/]*study[-_ ]?guide[^/]*$/i, 'study guide'],
  [/(^|\/)\.env(?!\.(example|sample|template)$)(\.[^/]*)?$/i, '.env file'],
  [/\.(pem|key|p12|pfx|ppk|jks|keystore|asc|gpg)$/i, 'key or keystore'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, 'SSH private key'],
  [/(^|\/)\.(npmrc|netrc|pgpass|my\.cnf)$/, 'credentials file'],
  [/(^|\/)([^/]*credentials[^/]*|service-account[^/]*|client_secret[^/]*|[^/]*-adminsdk-[^/]*|token)\.json$/i, 'cloud credentials file'],
  [/(^|\/)\.(aws|gcloud|azure)\//, 'cloud SDK credentials folder'],
  [/(^|\/)\.docker\/config\.json$/, 'Docker registry credentials'],
  [/\.(tfvars|tfstate|kdbx|secrets?)$/i, 'secrets file'],
  [/(^|\/)\.?secrets?\//i, 'secrets folder'],
];

const problems = new Set<string>();
const tracked = lines(git('ls-files', '-z').replace(/\0/g, '\n'));
for (const path of lines(git('ls-files', '--cached', '--ignored', '--exclude-standard'))) {
  problems.add(`${path}: tracked although .gitignore ignores it`);
}
const check = (path: string, where: string) => {
  for (const [re, what] of PRIVATE_PATHS) if (re.test(path)) problems.add(`${path}: ${what} ${where}`);
};
for (const path of tracked) check(path, 'is tracked');

if (process.argv.includes('--history')) {
  const seen = new Set(lines(git('log', '--format=', '--name-only', '--diff-filter=AMR', 'HEAD')));
  for (const path of seen) check(path, 'is in the git history (rewrite history or rotate the secret)');
  console.log(`checked ${tracked.length} tracked paths and ${seen.size} paths from history`);
} else {
  console.log(`checked ${tracked.length} tracked paths`);
}

if (problems.size) {
  for (const p of problems) console.error(`ERROR ${p}`);
  process.exit(1);
}
console.log('no private files tracked');
