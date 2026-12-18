// The HSMS host with real TCP links: equipment state follows the tool's
// current link, not whichever socket happened to close last.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, type AddressInfo } from 'node:net';
import { startHost, type Host } from './host.ts';
import { HsmsConnection } from './secs/hsms.ts';
import { establishComms } from './secs/gem.ts';
import { MemoryStore } from './mes/memoryStore.ts';

let host: Host;
let port: number;
const store = new MemoryStore();

beforeAll(async () => {
  host = await startHost({ port: 0, store, log: () => {} });
  port = (host.server.address() as AddressInfo).port;
});
afterAll(() => host.close());

async function line(session: number) {
  const socket = connect(port, '127.0.0.1');
  await new Promise((r) => socket.once('connect', r));
  const conn = new HsmsConnection(socket, session);
  await conn.select();
  await conn.request(1, 13, establishComms());
  return { conn, socket };
}

const state = async (toolId: string) => (await store.dashboard()).equipment.find((e) => e.toolId === toolId)?.state;
const settle = () => new Promise((r) => setTimeout(r, 100));

describe('HSMS host links', () => {
  it('keeps a tool ONLINE when its stale link closes after it reconnected', async () => {
    const old = await line(5);
    expect(await state('LINE-05')).toBe('ONLINE');
    // The tool reconnects (new link) before the old socket is torn down.
    const fresh = await line(5);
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
});
