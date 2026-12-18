// The MES host side of SECS/GEM. Production lines (the equipment) connect over
// HSMS, establish communications (S1F13), then stream event reports (S6F11)
// and alarms (S5F1). The host can send each connected line a remote command
// (S2F41: START a number of runs, or STOP).
//
// In a real fab the host usually dials out to each tool (tools are passive).
// HSMS allows either side to be passive; here the lines dial in so you can
// scale them with `docker compose up --scale line=N`.

import { createServer, type Server } from 'node:net';
import { HsmsConnection, type Message } from './secs/hsms.ts';
import { B, L, A, asNumber, asList, type Item } from './secs/secs2.ts';
import {
  hostCommand,
  parseAlarm,
  parseEstablishComms,
  parseEventReport,
  HCACK, SOFTREV } from './secs/gem.ts';
import { parseEvent } from '../src/telemetry/events.ts';
import type { Store } from './mes/store.ts';

export interface HostOptions {
  port: number;
  store: Store;
  log?: (s: string) => void;
  /** How long a tool's existing link has to answer a linktest when the same tool id connects again (ms). */
  linktestMs?: number;
}

/** Why a remote command could not be delivered: the caller's problem or the line's, never a server error. */
export class LineError extends Error {
  readonly code: 'not_connected' | 'dropped' | 'timeout';
  constructor(code: LineError['code'], toolId: string) {
    super(code === 'not_connected' ? `${toolId} is not connected` : code === 'dropped' ? `${toolId} dropped its link before answering` : `${toolId} did not answer in time`);
    this.name = 'LineError';
    this.code = code;
  }
}

export interface Host {
  server: Server;
  /** Tool ids with an open, established link. */
  tools(): string[];
  /** Sends S2F41 to a tool and returns its HCACK. */
  command(toolId: string, rcmd: 'START' | 'STOP', params?: Record<string, number>): Promise<number>;
  close(): Promise<void>;
}

/** Equipment ids come from the HSMS session (device) id the line connects with. */
export const toolIdFor = (session: number) => `LINE-${String(session).padStart(2, '0')}`;

export function startHost({ port, store, log = console.log, linktestMs = 1000 }: HostOptions): Promise<Host> {
  const links = new Map<string, HsmsConnection>();

  /** Whether a link still answers: a linktest, given a moment. */
  const alive = (conn: HsmsConnection) =>
    Promise.race([
      conn.linktest().then(() => true, () => false),
      new Promise<boolean>((r) => setTimeout(() => r(false), linktestMs)),
    ]);

  const server = createServer((socket) => {
    // Session id is learned from the tool's first data message.
    const conn = new HsmsConnection(socket, 0);
    let toolId: string | null = null;
    const peer = `${socket.remoteAddress}:${socket.remotePort}`;

    conn.on('error', (e: Error) => log(`hsms ${peer}: ${e.message}`));
    conn.on('close', () => {
      // Only if this link is still the tool's: a tool that reconnected before its old
      // socket closed must not be marked offline by the stale one.
      if (toolId && links.get(toolId) === conn) {
        links.delete(toolId);
        void store.toolOffline(toolId, Date.now());
        log(`${toolId} offline`);
      }
    });

    conn.on('message', (m: Message) => {
      void handle(m).catch((e: Error) => {
        log(`${toolId ?? peer} S${m.stream}F${m.fn}: ${e.message}`);
        // A body we cannot read: S9F7 "illegal data".
        conn.error(m, 7);
      });
    });

    async function handle(m: Message) {
      const at = Date.now();
      const key = `S${m.stream}F${m.fn}`;
      if (key === 'S1F13') {
        const { mdln, softrev } = parseEstablishComms(m.body);
        const id = toolIdFor(m.session);
        // The same tool id on a second link: a reconnect if the old link is dead, a duplicate DEVICE_ID if it still
        // answers. Two tools under one id would be merged into one in the MES, so the newcomer is turned away.
        const current = links.get(id);
        if (current && current !== conn && (await alive(current))) {
          conn.reply(m, L(B(1), L())); // COMMACK 1 = denied
          log(`${id} refused: that tool id is already online on another link (duplicate DEVICE_ID?)`);
          return;
        }
        toolId = id;
        conn.session = m.session;
        links.set(toolId, conn);
        await store.toolOnline(toolId, mdln, softrev, at);
        conn.reply(m, L(B(0), L(A('GG-MES'), A(SOFTREV))));
        log(`${toolId} online (${mdln} ${softrev})`);
        return;
      }
      if (!toolId) {
        // GEM: nothing but S1F13 until communications are established. S1F14 with COMMACK 1 = denied.
        if (m.wbit) conn.reply(m, L(B(1), L()));
        return;
      }
      switch (key) {
        case 'S1F1':
          conn.reply(m, L(A('GG-MES'), A(SOFTREV)));
          return;
        case 'S6F11': {
          const event = parseEvent(parseEventReport(m.body, toolId));
          if (!event) throw new Error('event failed validation');
          await store.record(event);
          conn.reply(m, B(0)); // ACKC6 = accepted
          return;
        }
        case 'S5F1': {
          const a = parseAlarm(m.body);
          await store.alarm(toolId, a.alid, a.text, a.set, at);
          conn.reply(m, B(0)); // ACKC5 = accepted
          if (a.set) log(`${toolId} ALARM ${a.alid}: ${a.text}`);
          return;
        }
        default:
          conn.error(m, m.stream === 1 || m.stream === 5 || m.stream === 6 ? 5 : 3);
      }
    }
  });

  return new Promise((resolve) => {
    server.listen(port, () => {
      log(`HSMS host listening on ${port}`);
      resolve({
        server,
        tools: () => [...links.keys()].sort(),
        async command(toolId, rcmd, params = {}) {
          const conn = links.get(toolId);
          if (!conn) throw new LineError('not_connected', toolId);
          let r: Message;
          try {
            r = await conn.request(2, 41, hostCommand(rcmd, params));
          } catch (e) {
            // The line went away between the check and the answer, or never answered (T3).
            throw new LineError(/timeout/i.test((e as Error).message) ? 'timeout' : 'dropped', toolId);
          }
          return asNumber(asList(r.body as Item, 2)[0]);
        },
        close: () =>
          new Promise<void>((done) => {
            for (const c of links.values()) c.separate();
            server.close(() => done());
          }),
      });
    });
  });
}

export { HCACK };
