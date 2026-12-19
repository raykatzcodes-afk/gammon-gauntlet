// Starts the MES: storage (MariaDB when DATABASE_URL is set, else memory),
// the HSMS host for tools and the HTTP API (+ the built game in production).
//
//   DATABASE_URL  mysql://user:pass@host:3306/db   (optional)
//   DATABASE_CA   CA certificate (PEM) to verify the database server's TLS certificate (optional)
//   DATABASE_NODES  the nodes of a database cluster, e.g. db-1,db-2,db-3,db-4 (optional): the account, database and
//                   options come from DATABASE_URL; writes go to whichever node is primary, also after a failover
//   DB_READS      replica (default with DATABASE_NODES: the dashboard reads from a replica that keeps up) or primary
//   STACK_NAME    the Docker stack this MES belongs to, written on every run result (optional)
//   CORS_ORIGIN   another site whose pages may use the API, e.g. https://someone.github.io (optional; '*' = any)
//   PORT          HTTP port, default 8080
//   HSMS_PORT     HSMS port, default 5000
//   STATIC_DIR    built front end to serve, e.g. dist (optional)
//   LOG_DIR       folder for the running log, game-YYYY-MM-DD.jsonl (default logs; "off" = no log)

import { MemoryStore } from './mes/memoryStore.ts';
import { RunLog, withRunLog } from './runLog.ts';
import { MariaDbStore } from './mes/mariaDbStore.ts';
import { startHost } from './host.ts';
import { startApi } from './api.ts';
import type { Store } from './mes/store.ts';
import { DbLog } from './db/cluster/dbLog.ts';

const port = Number(process.env.PORT ?? 8080);
const hsmsPort = Number(process.env.HSMS_PORT ?? 5000);
const url = process.env.DATABASE_URL;
const nodes = (process.env.DATABASE_NODES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const logDir = process.env.LOG_DIR ?? 'logs';

async function connectStore(): Promise<Store> {
  if (!url) {
    console.log('No DATABASE_URL: keeping MES data in memory');
    return new MemoryStore();
  }
  // The database may still be starting (docker compose): retry for a minute.
  for (let attempt = 1; ; attempt++) {
    try {
      const store = await MariaDbStore.connect(url, {
        nodes,
        stack: process.env.STACK_NAME,
        reads: process.env.DB_READS === 'primary' ? 'primary' : process.env.DB_READS === 'replica' ? 'replica' : undefined,
        log: new DbLog({ src: 'db-router', dir: logDir === 'off' ? undefined : logDir, echo: console.log }),
      });
      console.log(nodes.length ? `MES data in MariaDB (cluster of ${nodes.length}: ${nodes.join(', ')}; writing to ${store.db.writerName})` : 'MES data in MariaDB');
      return store;
    } catch (e) {
      if (attempt >= 30) throw e;
      console.log(`database not ready (${(e as Error).message}), retrying`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const runLog = logDir === 'off' ? undefined : new RunLog({ dir: logDir, echo: console.log });
const base = await connectStore();
const logged = runLog ? withRunLog(base, runLog) : undefined;
const store: Store = logged ?? base;
if (runLog) {
  runLog.add('mes', 'session', { pid: process.pid, database: url ? 'mariadb' : 'memory' });
  setInterval(() => logged!.tick(), 60_000).unref();
  console.log(`running log in ${logDir}/`);
}
const host = await startHost({ port: hsmsPort, store });
const api = await startApi({ port, store, host, runLog, staticDir: process.env.STATIC_DIR, corsOrigin: process.env.CORS_ORIGIN || undefined });
console.log(`HTTP on ${port}`);

async function shutdown() {
  console.log('shutting down');
  logged?.tick();
  api.close();
  await host.close();
  await store.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
