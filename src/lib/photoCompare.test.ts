import { describe, expect, it } from 'vitest';
import { nearestWeight, spanLabel } from './photoCompare';

describe('photo comparison labels', () => {
  it('uses the closest weigh-in within a week', () => {
    const w = [{ date: '2026-12-01', weight: 180 }, { date: '2026-12-05', weight: 178 }];
    expect(nearestWeight(w, '2026-12-04')).toBe(178);
    expect(nearestWeight(w, '2026-12-20')).toBeNull();
    expect(nearestWeight([], '2026-12-20')).toBeNull();
  });
  it('describes the gap', () => {
    expect(spanLabel('2026-12-01', '2026-12-02')).toBe('1 day');
    expect(spanLabel('2026-11-01', '2026-12-13')).toBe('6 weeks');
    expect(spanLabel('2026-12-13', '2026-06-13')).toBe('6 months');
  });
});
