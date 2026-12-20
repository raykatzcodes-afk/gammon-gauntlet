import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import { execSync } from 'node:child_process';

// The build's commit, shown in the header so anyone can tell which version a page runs (F-047). CI gives
// GITHUB_SHA; elsewhere git is asked, and a copy without git says "dev".
function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}
process.env.VITE_BUILD ??= commit();

// In development the API (and the HSMS host) run in `npm run server`; Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8080' } },
  // gitlab-ci-local copies the repo into .gitlab-ci-local/; without this its copies run as tests too.
  test: { exclude: [...configDefaults.exclude, '.gitlab-ci-local/**'] },
});
