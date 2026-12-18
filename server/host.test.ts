// The HSMS host with real TCP links: equipment state follows the tool's
// current link, not whichever socket happened to close last.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, type AddressInfo } from 'node:net';
import { LineError, startHost, type Host } from './host.ts';
import { HsmsConnection } from './secs/hsms.ts';
import { establishComms } from './secs/gem.ts';
import { asList, asNumber, type Item } from './secs/secs2.ts';
import { MemoryStore } from './mes/memoryStore.ts';

let host: Host;
let port: number;
const store = new MemoryStore();
const logged: string[] = [];

beforeAll(async () => {
  host = await startHost({ port: 0, store, log: (s) => logged.push(s), linktestMs: 150 });
  port = (host.server.address() as AddressInfo).port;
});
afterAll(() => host.close());

async function line(session: number) {
  const socket = connect(port, '127.0.0.1');
  await new Promise((r) => socket.once('connect', r));
  const conn = new HsmsConnection(socket, session);
  await conn.select();
  const reply = await conn.request(1, 13, establishComms());
  // COMMACK: 0 = accepted, 1 = denied.
  return { conn, socket, commack: asNumber(asList(reply.body as Item, 2)[0]) };
}

const state = async (toolId: string) => (await store.dashboard()).equipment.find((e) => e.toolId === toolId)?.state;
const settle = () => new Promise((r) => setTimeout(r, 100));

describe('HSMS host links', () => {
  it('keeps a tool ONLINE when its stale link closes after it reconnected', async () => {
    const old = await line(5);
    expect(await state('LINE-05')).toBe('ONLINE');
    // The tool reconnects (new link) before the old socket is torn down. The old link is dead on the tool's
    // side (it no longer reads, so it answers no linktest): that is what tells a reconnect from a duplicate id.
    old.socket.pause();
    const fresh = await line(5);
    expect(fresh.commack).toBe(0);
    old.socket.destroy();
    await settle();
    expect(await state('LINE-05')).toBe('ONLINE');
    expect(host.tools()).toContain('LINE-05');
    // Closing the current link does take it offline.
    fresh.socket.destroy();
    await settle();
    expect(await state('LINE-05')).toBe('OFFLINE');
    expect(host.tools()).not.toContain('LINE-05');
  });

  it('turns away a second tool that connects with an id that is already online (plan item 10)', async () => {
    const first = await line(6);
    // A second line started with the same DEVICE_ID while the first is alive and answering.
    const second = await line(6);
    expect(second.commack).toBe(1);
    expect(logged.some((l) => /LINE-06 refused/.test(l))).toBe(true);
    // The first tool is untouched, and the newcomer closing does not take it offline.
    second.socket.destroy();
    await settle();
    expect(await state('LINE-06')).toBe('ONLINE');
    expect(host.tools().filter((t) => t === 'LINE-06')).toHaveLength(1);
    first.socket.destroy();
    await settle();
    expect(await state('LINE-06')).toBe('OFFLINE');
  });

  it('says so when a line drops before it answers a command, or was never there (plan item 9)', async () => {
    await expect(host.command('LINE-77', 'START')).rejects.toMatchObject({ name: 'LineError', code: 'not_connected' });
    const tool = await line(8);
    // The line takes the command and goes away without answering it.
    tool.conn.on('message', () => tool.socket.destroy());
    const err = await host.command('LINE-08', 'START', { RUNS: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LineError);
    expect((err as LineError).code).toBe('dropped');
  });
});
