// SECS-II (SEMI E5) data items: the typed, self-describing body of every
// SECS message. Each item is a format byte (6-bit format code + 2-bit count of
// length bytes), 1-3 big-endian length bytes, then the data. A list's length
// is its number of items; every other format's length is its byte count.

export type NumFormat = 'U1' | 'U2' | 'U4' | 'I1' | 'I2' | 'I4' | 'F4' | 'F8';
export type BigFormat = 'U8' | 'I8';

export type Item =
  | { f: 'L'; v: Item[] }
  | { f: 'A'; v: string }
  | { f: 'B'; v: number[] }
  | { f: 'BOOLEAN'; v: boolean[] }
  | { f: NumFormat; v: number[] }
  | { f: BigFormat; v: bigint[] };

export type Format = Item['f'];

/** Format codes from SEMI E5, written in octal as the standard does. */
export const FORMAT_CODE: Record<Format, number> = {
  L: 0o00,
  B: 0o10,
  BOOLEAN: 0o11,
  A: 0o20,
  I8: 0o30,
  I1: 0o31,
  I2: 0o32,
  I4: 0o34,
  F8: 0o40,
  F4: 0o44,
  U8: 0o50,
  U1: 0o51,
  U2: 0o52,
  U4: 0o54,
};

const BY_CODE = new Map<number, Format>(Object.entries(FORMAT_CODE).map(([f, c]) => [c, f as Format]));

const WIDTH: Record<NumFormat | BigFormat, number> = { U1: 1, I1: 1, U2: 2, I2: 2, U4: 4, I4: 4, F4: 4, F8: 8, U8: 8, I8: 8 };

export const MAX_LENGTH = 0xffffff;

// Builders, so messages read like the SML in the standard: L(A('x'), U4(1)).
export const L = (...v: Item[]): Item => ({ f: 'L', v });
export const A = (v: string): Item => ({ f: 'A', v });
export const B = (...v: number[]): Item => ({ f: 'B', v });
export const BOOLEAN = (...v: boolean[]): Item => ({ f: 'BOOLEAN', v });
export const U1 = (...v: number[]): Item => ({ f: 'U1', v });
export const U2 = (...v: number[]): Item => ({ f: 'U2', v });
export const U4 = (...v: number[]): Item => ({ f: 'U4', v });
export const I2 = (...v: number[]): Item => ({ f: 'I2', v });
export const I4 = (...v: number[]): Item => ({ f: 'I4', v });

function lengthBytes(n: number): number {
  if (n > MAX_LENGTH) throw new RangeError(`Item too long (${n})`);
  return n <= 0xff ? 1 : n <= 0xffff ? 2 : 3;
}

function header(f: Format, length: number): Buffer {
  const n = lengthBytes(length);
  const out = Buffer.alloc(1 + n);
  out[0] = (FORMAT_CODE[f] << 2) | n;
  out.writeUIntBE(length, 1, n);
  return out;
}

function numberBody(f: NumFormat | BigFormat, values: (number | bigint)[]): Buffer {
  const w = WIDTH[f];
  const out = Buffer.alloc(values.length * w);
  values.forEach((v, i) => {
    const o = i * w;
    switch (f) {
      case 'U1': out.writeUInt8(v as number, o); break;
      case 'U2': out.writeUInt16BE(v as number, o); break;
      case 'U4': out.writeUInt32BE(v as number, o); break;
      case 'I1': out.writeInt8(v as number, o); break;
      case 'I2': out.writeInt16BE(v as number, o); break;
      case 'I4': out.writeInt32BE(v as number, o); break;
      case 'F4': out.writeFloatBE(v as number, o); break;
      case 'F8': out.writeDoubleBE(v as number, o); break;
      case 'U8': out.writeBigUInt64BE(v as bigint, o); break;
      case 'I8': out.writeBigInt64BE(v as bigint, o); break;
    }
  });
  return out;
}

export function encode(item: Item): Buffer {
  switch (item.f) {
    case 'L':
      return Buffer.concat([header('L', item.v.length), ...item.v.map(encode)]);
    case 'A': {
      // SECS "A" is ASCII; anything else is replaced rather than sent as UTF-8.
      const body = Buffer.from(item.v.replace(/[^\x20-\x7e]/g, '?'), 'latin1');
      return Buffer.concat([header('A', body.length), body]);
    }
    case 'B':
      return Buffer.concat([header('B', item.v.length), Buffer.from(item.v)]);
    case 'BOOLEAN':
      return Buffer.concat([header('BOOLEAN', item.v.length), Buffer.from(item.v.map((b) => (b ? 1 : 0)))]);
    default: {
      const body = numberBody(item.f, item.v);
      return Buffer.concat([header(item.f, body.length), body]);
    }
  }
}

/** Decodes one item starting at `offset`; returns it and where the next one starts. */
export function decodeAt(buf: Buffer, offset = 0, depth = 0): { item: Item; next: number } {
  if (depth > 32) throw new Error('SECS-II list nested too deep');
  if (offset >= buf.length) throw new Error('SECS-II item truncated');
  const fb = buf[offset];
  const n = fb & 0b11;
  const f = BY_CODE.get(fb >> 2);
  if (!f || n === 0) throw new Error(`Bad SECS-II format byte 0x${fb.toString(16)}`);
  if (offset + 1 + n > buf.length) throw new Error('SECS-II length truncated');
  const length = buf.readUIntBE(offset + 1, n);
  let pos = offset + 1 + n;

  if (f === 'L') {
    const v: Item[] = [];
    for (let i = 0; i < length; i++) {
      const r = decodeAt(buf, pos, depth + 1);
      v.push(r.item);
      pos = r.next;
    }
    return { item: { f, v }, next: pos };
  }

  const end = pos + length;
  if (end > buf.length) throw new Error('SECS-II data truncated');
  const body = buf.subarray(pos, end);
  switch (f) {
    case 'A':
      return { item: { f, v: body.toString('latin1') }, next: end };
    case 'B':
      return { item: { f, v: [...body] }, next: end };
    case 'BOOLEAN':
      return { item: { f, v: [...body].map((b) => b !== 0) }, next: end };
    default: {
      const w = WIDTH[f];
      if (length % w !== 0) throw new Error(`${f} length ${length} is not a multiple of ${w}`);
      const count = length / w;
      if (f === 'U8' || f === 'I8') {
        const v: bigint[] = [];
        for (let i = 0; i < count; i++) v.push(f === 'U8' ? body.readBigUInt64BE(i * 8) : body.readBigInt64BE(i * 8));
        return { item: { f, v }, next: end };
      }
      const v: number[] = [];
      for (let i = 0; i < count; i++) {
        const o = i * w;
        switch (f) {
          case 'U1': v.push(body.readUInt8(o)); break;
          case 'U2': v.push(body.readUInt16BE(o)); break;
          case 'U4': v.push(body.readUInt32BE(o)); break;
          case 'I1': v.push(body.readInt8(o)); break;
          case 'I2': v.push(body.readInt16BE(o)); break;
          case 'I4': v.push(body.readInt32BE(o)); break;
          case 'F4': v.push(body.readFloatBE(o)); break;
          case 'F8': v.push(body.readDoubleBE(o)); break;
        }
      }
      return { item: { f, v }, next: end };
    }
  }
}

/** Decodes a whole message body, which must be exactly one item. */
export function decode(buf: Buffer): Item {
  const { item, next } = decodeAt(buf);
  if (next !== buf.length) throw new Error('Extra bytes after SECS-II item');
  return item;
}

/** SML, the text form used in logs and the SEMI standards: <L [2] <A "x"> <U4 1>>. */
export function toSml(item: Item, indent = ''): string {
  switch (item.f) {
    case 'L':
      if (item.v.length === 0) return `${indent}<L [0]>`;
      return `${indent}<L [${item.v.length}]\n${item.v.map((i) => toSml(i, indent + '  ')).join('\n')}\n${indent}>`;
    case 'A':
      return `${indent}<A "${item.v}">`;
    case 'B':
      return `${indent}<B ${item.v.map((b) => '0x' + b.toString(16).padStart(2, '0')).join(' ')}>`;
    case 'BOOLEAN':
      return `${indent}<BOOLEAN ${item.v.map((b) => (b ? 'T' : 'F')).join(' ')}>`;
    default:
      return `${indent}<${item.f} ${item.v.join(' ')}>`;
  }
}

// Readers that check the shape as they go, for picking messages apart.
export function asList(item: Item | undefined, length?: number): Item[] {
  if (!item || item.f !== 'L') throw new Error('Expected a list');
  if (length !== undefined && item.v.length !== length) throw new Error(`Expected a list of ${length}`);
  return item.v;
}
export function asText(item: Item | undefined): string {
  if (!item || item.f !== 'A') throw new Error('Expected ASCII');
  return item.v;
}
export function asNumber(item: Item | undefined): number {
  if (!item || item.f === 'L' || item.f === 'A' || item.f === 'BOOLEAN') throw new Error('Expected a number');
  const v = item.v[0];
  if (v === undefined) throw new Error('Expected one value');
  return typeof v === 'bigint' ? Number(v) : v;
}
