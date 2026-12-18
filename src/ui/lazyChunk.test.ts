import { describe, expect, it } from 'vitest';
import { onChunkError } from './lazyChunk.ts';

describe('a part of the game that cannot be fetched (F-014)', () => {
  it('reloads the page once, then gives up, so a broken build cannot loop', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(onChunkError(storage)).toBe('reload');
    expect(onChunkError(storage)).toBe('fail');
    expect(onChunkError(storage)).toBe('fail');
  });

  it('does not reload where it cannot remember that it did', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {},
    };
    expect(onChunkError(blocked)).toBe('fail');
  });
});
