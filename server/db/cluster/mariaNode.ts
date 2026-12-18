// The controller's hands: asks real MariaDB nodes how they are and carries out
// promotions and repointing, as the gg_admin account (docker/db/initdb).
// One short-lived connection per call: a node that hangs cannot hold the others up.

import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import type { ClusterClient } from './controller.ts';
import type { NodeState, ReplicaState } from './topology.ts';

export interface MariaClusterOptions {
  /** The controller's account on every node. */
  user: string;
  password: string;
  port?: number;
  /** The account replicas log in to their primary with. */
  replUser: string;
  replPassword: string;
  /** How long a node may take to answer before it counts as down. Default 1.5 s. */
  timeoutMs?: number;
  /** How long a replica being promoted may take to apply what it has already fetched. Default 10 s. */
  drainMs?: number;
  /** host[:port] for a node name, when the names are not the hosts (the tests on the host go through published ports). */
  address?: (node: string) => { host: string; port: number };
}

const yes = (v: unknown) => String(v) === 'Yes';

/** Closes a connection politely (so the server does not log an aborted connection), but never waits on a node that hangs. */
export async function hangUp(c: Connection): Promise<void> {
  await Promise.race([c.end().catch(() => {}), new Promise((r) => setTimeout(r, 500))]);
  c.destroy();
}

export function replicaState(row: RowDataPacket | undefined): ReplicaState | null {
  if (!row || !row.Master_Host) return null;
  return {
    masterHost: String(row.Master_Host),
    ioRunning: yes(row.Slave_IO_Running),
    sqlRunning: yes(row.Slave_SQL_Running),
    ioErrno: Number(row.Last_IO_Errno ?? 0),
    ioError: String(row.Last_IO_Error ?? ''),
    sqlErrno: Number(row.Last_SQL_Errno ?? 0),
    sqlError: String(row.Last_SQL_Error ?? ''),
    secondsBehind: row.Seconds_Behind_Master === null || row.Seconds_Behind_Master === undefined ? null : Number(row.Seconds_Behind_Master),
    gtidIoPos: String(row.Gtid_IO_Pos ?? ''),
  };
}

export class MariaCluster implements ClusterClient {
  private readonly o: MariaClusterOptions;

  constructor(o: MariaClusterOptions) {
    this.o = o;
  }

  private async open(node: string): Promise<Connection> {
    const { host, port } = this.o.address?.(node) ?? { host: node, port: this.o.port ?? 3306 };
    return mysql.createConnection({ host, port, user: this.o.user, password: this.o.password, connectTimeout: this.o.timeoutMs ?? 1500, multipleStatements: false });
  }

  private async on<T>(node: string, work: (c: Connection) => Promise<T>): Promise<T> {
    const c = await this.open(node);
    try {
      return await work(c);
    } finally {
      await hangUp(c);
    }
  }

  async status(node: string): Promise<NodeState> {
    const down = (error: string): NodeState => ({ name: node, reachable: false, error, readOnly: true, serverId: 0, gtidCurrentPos: '', replica: null });
    const limit = (this.o.timeoutMs ?? 1500) + 500;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.on(node, async (c) => {
          const [[v]] = await c.query<RowDataPacket[]>('SELECT @@global.read_only AS ro, @@server_id AS id, @@gtid_current_pos AS gtid');
          const [slave] = await c.query<RowDataPacket[]>('SHOW SLAVE STATUS');
          return { name: node, reachable: true, readOnly: Number(v.ro) === 1, serverId: Number(v.id), gtidCurrentPos: String(v.gtid ?? ''), replica: replicaState(slave[0]) };
        }),
        new Promise<NodeState>((resolve) => {
          timer = setTimeout(() => resolve(down(`no answer in ${limit} ms`)), limit);
        }),
      ]);
    } catch (e) {
      return down((e as { code?: string }).code ?? (e as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  async promote(node: string): Promise<void> {
    await this.on(node, async (c) => {
      const [slave] = await c.query<RowDataPacket[]>('SHOW SLAVE STATUS');
      if (slave[0]?.Master_Host) {
        // Stop fetching, let it apply everything it already fetched, then forget the old primary.
        await c.query('STOP SLAVE IO_THREAD');
        const until = Date.now() + (this.o.drainMs ?? 10_000);
        for (;;) {
          const [[s]] = await c.query<RowDataPacket[]>('SHOW SLAVE STATUS');
          const [[p]] = await c.query<RowDataPacket[]>('SELECT @@gtid_slave_pos AS pos');
          const applied = !yes(s?.Slave_SQL_Running) || String(s?.Gtid_IO_Pos ?? '') === String(p.pos ?? '') || /has read all relay log/i.test(String(s?.Slave_SQL_Running_State ?? ''));
          if (applied || Date.now() >= until) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        await c.query('STOP SLAVE');
        await c.query('RESET SLAVE ALL');
      }
      await c.query('SET GLOBAL read_only = 0');
    });
  }

  async follow(node: string, primary: string): Promise<void> {
    await this.on(node, async (c) => {
      await c.query('STOP SLAVE');
      await c.query('SET GLOBAL read_only = 1');
      // Carry on from everything this node has, whether it applied it as a replica or wrote it as a primary.
      await c.query('SET GLOBAL gtid_slave_pos = @@gtid_current_pos');
      await c.query(
        `CHANGE MASTER TO MASTER_HOST = ?, MASTER_PORT = ?, MASTER_USER = ?, MASTER_PASSWORD = ?,
           MASTER_USE_GTID = slave_pos, MASTER_CONNECT_RETRY = 2, MASTER_HEARTBEAT_PERIOD = 2`,
        [primary, this.o.port ?? 3306, this.o.replUser, this.o.replPassword],
      );
      await c.query('START SLAVE');
    });
  }

  async demote(node: string): Promise<void> {
    await this.on(node, (c) => c.query('SET GLOBAL read_only = 1'));
  }

  async startReplication(node: string): Promise<void> {
    await this.on(node, (c) => c.query('START SLAVE'));
  }
}
