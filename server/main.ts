// Starts the MES: storage (MariaDB when DATABASE_URL is set, else memory),
// the HSMS host for tools and the HTTP API (+ the built game in production).
//
//   DATABASE_URL  mysql://user:pass@host:3306/db   (optional)
//   PORT          HTTP port, default 8080
//   HSMS_PORT     HSMS port, default 5000
//   STATIC_DIR    built front end to serve, e.g. dist (optional)

import { MemoryStore } from './mes/memoryStore.ts';
import { MariaDbStore } from './mes/mariaDbStore.ts';
import { startHost } from './host.ts';
import { startApi } from './api.ts';
import type { Store } from './mes/store.ts';

const port = Number(process.env.PORT ?? 8080);
const hsmsPort = Number(process.env.HSMS_PORT ?? 5000);
const url = process.env.DATABASE_URL;

async function connectStore(): Promise<Store> {
  if (!url) {
    console.log('No DATABASE_URL: keeping MES data in memory');
    return new MemoryStore();
  }
  // The database may still be starting (docker compose): retry for a minute.
  for (let attempt = 1; ; attempt++) {
    try {
      const store = await MariaDbStore.connect(url);
      console.log('MES data in MariaDB');
      return store;
    } catch (e) {
      if (attempt >= 30) throw e;
      console.log(`database not ready (${(e as Error).message}), retrying`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const store = await connectStore();
const host = await startHost({ port: hsmsPort, store });
const api = await startApi({ port, store, host, staticDir: process.env.STATIC_DIR });
console.log(`HTTP on ${port}`);

async function shutdown() {
  console.log('shutting down');
  api.close();
  await host.close();
  await store.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
