// Serves the real production build (dist/) from the MES server the way the
// image does (STATIC_DIR=dist) and checks the browser would get a working game:
// the page, every script and stylesheet it loads with the right type and
// caching, the SPA fallback, and the API next to it.
//
//   npm run build && node ci/e2e-static.ts

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('run npm run build first');

const port = await new Promise<number>((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
});
const hsms = port + 1;
const server = spawn(process.execPath, ['server/main.ts'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), HSMS_PORT: String(hsms), STATIC_DIR: 'dist', NODE_ENV: 'production' },
  stdio: 'inherit',
});
const base = `http://127.0.0.1:${port}`;
const errors: string[] = [];

try {
  for (let i = 0; ; i++) {
    if (i > 80) throw new Error('server did not start');
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 250));
  }

  const page = await fetch(`${base}/`);
  const html = await page.text();
  if (page.headers.get('content-type') !== 'text/html; charset=utf-8') errors.push(`/ served as ${page.headers.get('content-type')}`);
  if (!html.includes('<div id="root">')) errors.push('index.html has no #root');
  const named = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  if (!named.some((r) => r.endsWith('.js'))) errors.push('index.html loads no script');
  // The page names only its first script. The 3D line, the rendered set and the dashboard are fetched later
  // (import()), so every file of the build is asked for, not only the ones the page names.
  const later = readdirSync(join(ROOT, 'dist', 'assets')).map((f) => `/assets/${f}`).filter((f) => !named.includes(f));
  if (!later.some((f) => f.endsWith('.js'))) errors.push('the build has no lazily loaded script: is the 3D code back in the first load?');
  const refs = [...named, ...later];
  const TYPE: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
  for (const ref of refs) {
    const r = await fetch(base + ref);
    const ext = ref.split('.').pop()!;
    if (!r.ok) errors.push(`${ref}: HTTP ${r.status}`);
    if (TYPE[ext] && r.headers.get('content-type') !== TYPE[ext]) errors.push(`${ref}: content-type ${r.headers.get('content-type')}`);
    if (ref.startsWith('/assets/') && !r.headers.get('cache-control')?.includes('immutable')) errors.push(`${ref}: hashed asset not cached immutable`);
    if ((await r.arrayBuffer()).byteLength === 0) errors.push(`${ref}: empty`);
  }
  const spa = await fetch(`${base}/mes`);
  if (!(await spa.text()).includes('<div id="root">')) errors.push('deep link does not fall back to index.html');
  const head = await fetch(`${base}/`, { method: 'HEAD' });
  if (!head.ok) errors.push(`HEAD / -> ${head.status}`);
  const dash = await fetch(`${base}/api/dashboard`);
  if (!dash.ok || !('kpis' in ((await dash.json()) as object))) errors.push('dashboard API not answering next to the static files');
  // A script that is gone (an old tab asking for last week's chunk) must be a 404, never the page: the browser
  // would try to run HTML as a module.
  const gone = await fetch(`${base}/assets/Stage3D-00000000.js`);
  if (gone.status !== 404) errors.push(`a missing script answers ${gone.status} (${gone.headers.get('content-type')}), not 404`);
  console.log(`checked / and ${refs.length} file(s): ${named.length} named by the page, ${later.length} loaded later`);
} finally {
  server.kill('SIGTERM');
}

if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('static serving OK');
