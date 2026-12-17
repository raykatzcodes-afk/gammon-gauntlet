// Serves the real production build (dist/) from the MES server the way the
// image does (STATIC_DIR=dist) and checks the browser would get a working game:
// the page, every script and stylesheet it loads with the right type and
// caching, the SPA fallback, and the API next to it.
//
//   npm run build && node ci/e2e-static.ts

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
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
  const refs = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  if (!refs.some((r) => r.endsWith('.js'))) errors.push('index.html loads no script');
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
  console.log(`checked / and ${refs.length} referenced file(s)`);
} finally {
  server.kill('SIGTERM');
}

if (errors.length) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}
console.log('static serving OK');
