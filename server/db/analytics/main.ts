// Starts the analytics loader (docker-compose.yml: db-analytics-loader).
//
//   ANALYTICS_HOST            the ColumnStore node (default db-analytics)
//   ANALYTICS_ADMIN_USER      default gg_admin
//   ANALYTICS_ADMIN_PASSWORD
//   DB_NODES                  the cluster's nodes: db-1,db-2,db-3,db-4
//   DB_NAME                   the MES database in the cluster (default mes)
//   DB_LINK_USER              the read-only account the Spider link logs in with (default gg_link)
//   DB_LINK_PASSWORD
//   ANALYTICS_LOAD_MS         how often new runs are loaded (default 15000)
//   LOG_DIR                   folder for db-analytics-YYYY-MM-DD.jsonl (default logs; "off" = console only)

import mysql, { type RowDataPacket } from 'mysql2/promise';
import { DbLog } from '../cluster/dbLog.ts';
import { hangUp } from '../cluster/mariaNode.ts';
import { AnalyticsLoader, type SourceNode } from './loader.ts';

const need = (name: string) => {
  const v = process.env[name];
  if (!v) {
    console.error(`${name} is not set`);
    process.exit(2);
  }
  return v;
};

const nodes = need('DB_NODES').split(',').map((s) => s.trim()).filter(Boolean);
const logDir = process.env.LOG_DIR ?? 'logs';
const log = new DbLog({ src: 'db-analytics', dir: logDir === 'off' ? undefined : logDir, echo: console.log });
const link = { port: 3306, database: process.env.DB_NAME ?? 'mes', user: process.env.DB_LINK_USER ?? 'gg_link', password: need('DB_LINK_PASSWORD') };

const pool = mysql.createPool({
  host: process.env.ANALYTICS_HOST ?? 'db-analytics',
  user: process.env.ANALYTICS_ADMIN_USER ?? 'gg_admin',
  password: need('ANALYTICS_ADMIN_PASSWORD'),
  database: 'mes_analytics',
  connectionLimit: 2,
  connectTimeout: 5000,
});

async function nodeStates(): Promise<SourceNode[]> {
  return Promise.all(
    nodes.map(async (name): Promise<SourceNode> => {
      try {
        const c = await mysql.createConnection({ host: name, port: link.port, user: link.user, password: link.password, connectTimeout: 2000 });
        try {
          const [[v]] = await c.query<RowDataPacket[]>('SELECT @@global.read_only AS ro');
          return { name, readOnly: Number(v.ro) === 1 };
        } finally {
          await hangUp(c);
        }
      } catch {
        return { name, readOnly: null };
      }
    }),
  );
}

const loader = new AnalyticsLoader({
  analytics: { query: async (sql, params) => (await pool.query<RowDataPacket[]>(sql, params))[0] as Record<string, unknown>[] },
  nodes: nodeStates,
  link,
  log,
});

log.add('loader_started', { analytics: process.env.ANALYTICS_HOST ?? 'db-analytics', nodes });
const every = Number(process.env.ANALYTICS_LOAD_MS ?? 15_000);
let stopped = false;
process.on('SIGTERM', () => { stopped = true; });
process.on('SIGINT', () => { stopped = true; });
while (!stopped) {
  await loader.load();
  await new Promise((r) => setTimeout(r, every));
}
log.add('loader_stopped', { loaded: loader.loaded });
await pool.end();
