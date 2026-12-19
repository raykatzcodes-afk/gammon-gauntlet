import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

// In development the API (and the HSMS host) run in `npm run server`; Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8080' } },
  // gitlab-ci-local copies the repo into .gitlab-ci-local/; without this its copies run as tests too.
  test: { exclude: [...configDefaults.exclude, '.gitlab-ci-local/**'] },
});
