import { describe, expect, it } from 'vitest';
import { createServer, connect, type AddressInfo } from 'node:net';
import { A, B, BOOLEAN, decode, encode, I2, L, toSml, U1, U2, U4, type Item } from './secs2.ts';
import { decodeFrames, encodeFrame, HsmsConnection, SType } from './hsms.ts';
import { alarmReport, CEID, eventReport, fromClock, hostCommand, parseAlarm, parseEventReport, parseHostCommand, toClock } from './gem.ts';
import type { RunEvent } from '../../src/telemetry/events.ts';

describe('SECS-II items', () => {
  it('encodes the bytes SEMI E5 specifies', () => {
    // <A "OK">: format A = 0o20 -> (0o20 << 2) | 1 length byte = 0x41
    expect([...encode(A('OK'))]).toEqual([0x41, 0x02, 0x4f, 0x4b]);
    // <U4 1>: 0o54 << 2 | 1 = 0xb1, 4 bytes
    expect([...encode(U4(1))]).toEqual([0xb1, 0x04, 0, 0, 0, 1]);
    // <L [2] <B 0x00> <U1 7>>: L = 0x01, length counts items
    expect([...encode(L(B(0), U1(7)))]).toEqual([0x01, 0x02, 0x21, 0x01, 0x00, 0xa5, 0x01, 0x07]);
    // <BOOLEAN T>
    expect([...encode(BOOLEAN(true))]).toEqual([0x25, 0x01, 0x01]);
  });

  it('uses 2 length bytes past 255', () => {
    const bytes = encode(A('x'.repeat(300)));
    expect(bytes[0]).toBe(0x42);
    expect(bytes.readUInt16BE(1)).toBe(300);
  });

  it('round-trips nested items', () => {
    const item: Item = L(A('lot-1'), L(U2(1, 2, 3), I2(-5)), B(1, 2), L());
    expect(decode(encode(item))).toEqual(item);
  });

  it('rejects truncated or bad data', () => {
    expect(() => decode(Buffer.from([0x41, 0x05, 0x41]))).toThrow(/truncated/);
    expect(() => decode(Buffer.from([0xfd, 0x00]))).toThrow(/format byte/);
    expect(() => decode(Buffer.from([0xa9, 0x03, 0, 0, 0]))).toThrow(/multiple/);
  });

  it('prints SML', () => {
    expect(toSml(L(A('x'), U1(1)))).toBe('<L [2]\n  <A "x">\n  <U1 1>\n>');
  });
});

describe('HSMS frames', () => {
  it('builds a data message header with the W-bit', () => {
    const buf = encodeFrame({ session: 7, stream: 6, fn: 11, wbit: true, stype: SType.data, status: 0, system: 42, body: U1(1) });
    expect(buf.readUInt32BE(0)).toBe(10 + 3);
    expect([...buf.subarray(4, 14)]).toEqual([0, 7, 0x86, 11, 0, 0, 0, 0, 0, 42]);
  });

  it('splits a stream into frames, keeping partial ones', () => {
    const one = encodeFrame({ session: 1, stream: 1, fn: 1, wbit: true, stype: SType.data, status: 0, system: 1, body: null });
    const two = encodeFrame({ session: 1, stream: 1, fn: 13, wbit: true, stype: SType.data, status: 0, system: 2, body: L() });
    const { frames, rest } = decodeFrames(Buffer.concat([one, two.subarray(0, 5)]));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ stream: 1, fn: 1, wbit: true, system: 1 });
    expect(rest).toHaveLength(5);
  });

  it('refuses absurd lengths', () => {
    expect(() => decodeFrames(Buffer.from([0xff, 0xff, 0xff, 0xff]))).toThrow(/length/);
  });

  it('selects, sends a request and gets the reply over TCP', async () => {
    const server = createServer((socket) => {
      const conn = new HsmsConnection(socket, 0);
      conn.on('message', (m) => conn.reply(m, B(0)));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const socket = connect(port, '127.0.0.1');
    await new Promise((r) => socket.once('connect', r));
    const client = new HsmsConnection(socket, 3);
    await client.select();
    await client.linktest();
    const reply = await client.request(1, 13, L(A('GG'), A('1')));
    expect(reply).toMatchObject({ stream: 1, fn: 14, body: B(0) });
    client.separate();
    server.close();
  });
});

describe('GEM reports', () => {
  const at = Date.UTC(2026, 11, 16, 15, 4, 5, 670);

  it('formats CLOCK', () => {
    expect(toClock(at)).toBe('2026121615040567');
    expect(fromClock(toClock(at))).toBe(at);
  });

  it('round-trips every run event through S6F11', () => {
    const events: RunEvent[] = [
      {
        type: 'RUN_STARTED', runId: 'r-1', seed: 4000000000, source: 'tool', toolId: 'LINE-03', upgradeLevels: 7,
        product: 'milspec', route: ['SOURCE', 'PASTE', 'SPI', 'GASKET', 'PRESS', 'IPTEST', 'TEST', 'PACK'], at,
      },
      {
        type: 'LOT_COMPLETED', runId: 'r-1', lotNo: 4, sets: 10, good: 6, reworked: 2, scrapped: 1, escaped: 1,
        capital: -15, cycleMs: 5600,
        defects: [{ station: 'CNC', code: 'TOOL_CHATTER', count: 2 }, { station: 'PACK', code: 'BOX_DAMAGE', count: 2 }],
        at,
      },
      { type: 'LOT_COMPLETED', runId: 'r-1', lotNo: 5, sets: 10, good: 10, reworked: 0, scrapped: 0, escaped: 0, capital: 250, cycleMs: 0, defects: [], at },
      { type: 'KAIZEN_PICKED', runId: 'r-1', lotNo: 3, kaizen: 'checker_scale', at },
      { type: 'RUN_ENDED', runId: 'r-1', reason: 'QUALITY_HOLD', lots: 9, shipped: 81, capital: 1840, kaizens: ['checker_scale', 'andon_cord'], at },
    ];
    for (const e of events) {
      const wire = decode(encode(eventReport(9, e)));
      expect(parseEventReport(wire, 'LINE-03')).toEqual(e);
    }
  });

  it('reads a run start from a line older than 0.3.0 as a classic run', () => {
    const old = L(U4(1), U4(CEID.RUN_STARTED), L(L(U4(101), L(A(toClock(at)), A('r-2'), U4(5), U2(0)))));
    expect(parseEventReport(decode(encode(old)), 'LINE-01')).toMatchObject({
      type: 'RUN_STARTED', product: 'classic', route: ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY', 'TEST', 'PACK'],
    });
  });

  it('encodes alarms and host commands', () => {
    expect(parseAlarm(decode(encode(alarmReport('QUALITY_HOLD', true))))).toEqual({
      alid: 2,
      set: true,
      text: 'Quality hold: line shut down',
    });
    expect(parseAlarm(decode(encode(alarmReport('QUALITY_WARNING', false))))).toMatchObject({ alid: 1, set: false });
    expect(parseHostCommand(hostCommand('START', { RUNS: 5 }))).toEqual({ rcmd: 'START', params: { RUNS: 5 } });
  });
});
