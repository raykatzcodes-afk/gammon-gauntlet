// HSMS (SEMI E37): SECS messages over TCP. Every frame is a 4-byte length,
// a 10-byte header, then the SECS-II body.
//
// Header: session (device) id [2] · byte 2: W-bit + stream · byte 3: function
// · PType [1] (0 = SECS-II) · SType [1] (0 = data, 1/2 select, 5/6 linktest,
// 9 separate) · system bytes [4], which pair a reply with its request.

import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';
import { decode, encode, type Item } from './secs2.ts';

export const SType = {
  data: 0,
  selectReq: 1,
  selectRsp: 2,
  deselectReq: 3,
  deselectRsp: 4,
  linktestReq: 5,
  linktestRsp: 6,
  rejectReq: 7,
  separateReq: 9,
} as const;

export interface Frame {
  session: number;
  stream: number;
  fn: number;
  wbit: boolean;
  stype: number;
  /** Byte 3 of the header: the function for data, a status for select.rsp. */
  status: number;
  system: number;
  body: Item | null;
}

/** Largest frame we accept; anything bigger is a broken or hostile peer. */
export const MAX_FRAME = 1_000_000;

export function encodeFrame(f: Frame): Buffer {
  const body = f.body ? encode(f.body) : Buffer.alloc(0);
  const head = Buffer.alloc(14);
  head.writeUInt32BE(10 + body.length, 0);
  head.writeUInt16BE(f.session, 4);
  head[6] = f.stype === SType.data ? (f.wbit ? 0x80 : 0) | (f.stream & 0x7f) : 0;
  head[7] = f.stype === SType.data ? f.fn : f.status;
  head[8] = 0;
  head[9] = f.stype;
  head.writeUInt32BE(f.system >>> 0, 10);
  return Buffer.concat([head, body]);
}

/** Pulls every complete frame off the front of `buf`; returns them and what is left over. */
export function decodeFrames(buf: Buffer): { frames: Frame[]; rest: Buffer } {
  const frames: Frame[] = [];
  let pos = 0;
  while (buf.length - pos >= 4) {
    const len = buf.readUInt32BE(pos);
    if (len < 10 || len > MAX_FRAME) throw new Error(`Bad HSMS length ${len}`);
    if (buf.length - pos - 4 < len) break;
    const h = buf.subarray(pos + 4, pos + 14);
    const stype = h[5];
    const body = buf.subarray(pos + 14, pos + 4 + len);
    frames.push({
      session: h.readUInt16BE(0),
      stream: h[2] & 0x7f,
      wbit: (h[2] & 0x80) !== 0,
      fn: h[3],
      stype,
      status: h[3],
      system: h.readUInt32BE(6),
      body: stype === SType.data && body.length > 0 ? decode(Buffer.from(body)) : null,
    });
    pos += 4 + len;
  }
  return { frames, rest: buf.subarray(pos) };
}

export interface Message {
  stream: number;
  fn: number;
  wbit: boolean;
  body: Item | null;
  system: number;
  session: number;
}

/**
 * One HSMS connection, either side. Emits 'message' for data messages that
 * are not replies, 'selected' once the link is up, and 'close'. Linktests are
 * answered automatically. Replies to our own requests resolve `request`.
 */
export class HsmsConnection extends EventEmitter {
  readonly socket: Socket;
  /** HSMS session (device) id. A passive host learns it from the first message. */
  session: number;
  selected = false;
  private buffer: Buffer = Buffer.alloc(0);
  private nextSystem = 1;
  private pending = new Map<number, { resolve: (m: Message) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  /** T3, the reply timeout. */
  replyTimeoutMs = 10_000;

  constructor(socket: Socket, session: number) {
    super();
    this.socket = socket;
    this.session = session;
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.onClose());
    socket.on('error', (e) => this.emit('error', e));
  }

  private onData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let frames: Frame[];
    try {
      ({ frames, rest: this.buffer } = decodeFrames(this.buffer));
    } catch (e) {
      this.emit('error', e);
      this.socket.destroy();
      return;
    }
    for (const f of frames) this.onFrame(f);
  }

  private onFrame(f: Frame) {
    switch (f.stype) {
      case SType.selectReq:
        this.selected = true;
        this.write({ ...f, stype: SType.selectRsp, status: 0, body: null });
        this.emit('selected', f.session);
        return;
      case SType.selectRsp:
        this.settle(f);
        return;
      case SType.linktestReq:
        this.write({ ...f, stype: SType.linktestRsp, status: 0, body: null });
        return;
      case SType.linktestRsp:
        this.settle(f);
        return;
      case SType.separateReq:
        this.socket.end();
        return;
      case SType.data: {
        const m: Message = { stream: f.stream, fn: f.fn, wbit: f.wbit, body: f.body, system: f.system, session: f.session };
        // Even functions are replies (secondary messages).
        if (f.fn % 2 === 0 && this.pending.has(f.system)) this.settle(f);
        else this.emit('message', m);
        return;
      }
      default:
        this.write({ ...f, stype: SType.rejectReq, status: 0, body: null });
    }
  }

  private settle(f: Frame) {
    const p = this.pending.get(f.system);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(f.system);
    p.resolve({ stream: f.stream, fn: f.fn, wbit: f.wbit, body: f.body, system: f.system, session: f.session });
  }

  private onClose() {
    this.selected = false;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Connection closed'));
    }
    this.pending.clear();
    this.emit('close');
  }

  private write(f: Frame) {
    if (!this.socket.destroyed) this.socket.write(encodeFrame(f));
  }

  private expectReply(system: number): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(system);
        reject(new Error(`T3 timeout waiting for reply ${system}`));
      }, this.replyTimeoutMs);
      this.pending.set(system, { resolve, reject, timer });
    });
  }

  /** Active side: open the link. */
  async select(): Promise<void> {
    const system = this.nextSystem++;
    const reply = this.expectReply(system);
    this.write({ session: 0xffff, stream: 0, fn: 0, wbit: false, stype: SType.selectReq, status: 0, system, body: null });
    const r = await reply;
    if (r.fn !== 0) throw new Error(`Select refused (status ${r.fn})`);
    this.selected = true;
  }

  async linktest(): Promise<void> {
    const system = this.nextSystem++;
    const reply = this.expectReply(system);
    this.write({ session: 0xffff, stream: 0, fn: 0, wbit: false, stype: SType.linktestReq, status: 0, system, body: null });
    await reply;
  }

  /** Sends a primary message with the W-bit set and waits for its reply. */
  request(stream: number, fn: number, body: Item | null): Promise<Message> {
    const system = this.nextSystem++;
    const reply = this.expectReply(system);
    this.write({ session: this.session, stream, fn, wbit: true, stype: SType.data, status: 0, system, body });
    return reply;
  }

  /** Sends a primary message that wants no reply. */
  send(stream: number, fn: number, body: Item | null): void {
    this.write({ session: this.session, stream, fn, wbit: false, stype: SType.data, status: 0, system: this.nextSystem++, body });
  }

  /** Answers `to` with function + 1, reusing its system bytes. */
  reply(to: Message, body: Item | null): void {
    this.write({ session: to.session, stream: to.stream, fn: to.fn + 1, wbit: false, stype: SType.data, status: 0, system: to.system, body });
  }

  /**
   * Stream 9 error about `to`, e.g. S9F3 unrecognized stream or S9F5
   * unrecognized function. The body is MHEAD: the 10-byte header of the
   * offending message.
   */
  error(to: Message, fn: 3 | 5 | 7): void {
    const head = Buffer.alloc(10);
    head.writeUInt16BE(to.session, 0);
    head[2] = (to.wbit ? 0x80 : 0) | to.stream;
    head[3] = to.fn;
    head.writeUInt32BE(to.system >>> 0, 6);
    this.send(9, fn, { f: 'B', v: [...head] });
  }

  separate(): void {
    this.write({ session: 0xffff, stream: 0, fn: 0, wbit: false, stype: SType.separateReq, status: 0, system: this.nextSystem++, body: null });
    this.socket.end();
  }
}
