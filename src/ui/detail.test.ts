import { describe, expect, it } from 'vitest';
import { detailFrom, LOW_BELOW_PX, otherDetail } from './detail.ts';

describe('the 3D line\'s detail switch', () => {
  it('keeps the saved choice whatever the window', () => {
    expect(detailFrom('low', 1920)).toBe('low');
    expect(detailFrom('high', 360)).toBe('high');
  });
  it('starts high on a computer and low on a phone when nothing is saved', () => {
    expect(detailFrom(null, 1920)).toBe('high');
    expect(detailFrom(null, LOW_BELOW_PX - 1)).toBe('low');
    expect(detailFrom('nonsense', LOW_BELOW_PX)).toBe('high');
  });
  it('flips between the two', () => {
    expect(otherDetail('high')).toBe('low');
    expect(otherDetail(otherDetail('high'))).toBe('high');
  });
});
