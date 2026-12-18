// Starts the failover controller (docker-compose.yml: db-failover).
//
//   DB_NODES             every node, first choice for primary first: db-1,db-2,db-3,db-4
//   DB_ADMIN_USER        the controller's account (default gg_admin)
//   DB_ADMIN_PASSWORD
//   DB_REPL_USER         the account replicas use (default gg_repl)
//   DB_REPL_PASSWORD
//   DB_CHECK_MS          how often the nodes are checked (default 2000)
//   DB_FAIL_AFTER        failed checks in a row before a failover (default 3)
//   DB_BOOTSTRAP_WAIT_MS how long a fresh cluster waits for all its nodes (default 30000)
//   LOG_DIR              folder for db-failover-YYYY-MM-DD.jsonl (default logs; "off" = console only)

import { DbLog } from './dbLog.ts';
import { FailoverController } from './controller.ts';
import { MariaCluster } from './mariaNode.ts';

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
const log = new DbLog({ src: 'db-failover', dir: logDir === 'off' ? undefined : logDir, echo: console.log });
const client = new MariaCluster({
  user: process.env.DB_ADMIN_USER ?? 'gg_admin',
  password: need('DB_ADMIN_PASSWORD'),
  replUser: process.env.DB_REPL_USER ?? 'gg_repl',
  replPassword: need('DB_REPL_PASSWORD'),
});
const controller = new FailoverController({
  nodes,
  client,
  log,
  failAfter: Number(process.env.DB_FAIL_AFTER ?? 3),
  bootstrapWaitMs: Number(process.env.DB_BOOTSTRAP_WAIT_MS ?? 30_000),
});
const loop = controller.run(Number(process.env.DB_CHECK_MS ?? 2000));

async function shutdown() {
  log.add('controller_stopped', { primary: controller.memory.primary, failovers: controller.failovers });
  loop.stop();
  await loop.done;
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
