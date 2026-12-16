import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the API (and the HSMS host) run in `npm run server`; Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
