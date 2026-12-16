import { describe, expect, it } from 'vitest';
import { groupSessions, personalBests, type HistSet } from './exerciseHistory';

const set = (sessionId: string, date: string, order: number, weight: number, reps: number, extra: Partial<HistSet> = {}): HistSet => ({
  sessionId, date, order, setType: 'working', weight, reps, durationSec: null, distance: null, completed: true, isPR: false, ...extra,
});

describe('exercise history', () => {
  const sets = [
    set('a', '2026-11-01', 0, 135, 10),
    set('a', '2026-11-01', 1, 135, 8),
    set('b', '2026-11-08', 1, 145, 6, { isPR: true }),
    set('b', '2026-11-08', 0, 95, 15, { setType: 'warmup' }),
    set('c', '2026-11-15', 0, 155, 3),
    set('c', '2026-11-15', 1, 100, 20),
    set('d', '2026-11-20', 0, 200, 5, { completed: false }),
  ];
  it('groups completed working sets by session, newest first', () => {
    const g = groupSessions(sets);
    expect(g.map((s) => s.date)).toEqual(['2026-11-15', '2026-11-08', '2026-11-01']);
    expect(g[1]!.sets).toHaveLength(1); // warm-up dropped
    expect(g[1]!.hadPR).toBe(true);
    expect(g[2]!.volume).toBe(135 * 18);
  });
  it('finds personal bests', () => {
    const b = personalBests(groupSessions(sets));
    expect(b.heaviest).toMatchObject({ weight: 155, reps: 3 });
    expect(b.mostReps).toMatchObject({ reps: 20 });
    // Epley: 135×10 → 180 beats 145×6 → 174, 155×3 → 170.5 and 100×20 → 166.7
    expect(b.bestE1rm!.set).toMatchObject({ weight: 135, reps: 10 });
    expect(Math.round(b.bestE1rm!.value)).toBe(180);
    expect(b.sessions).toBe(3);
    expect(b.firstDate).toBe('2026-11-01');
    expect(b.bestVolume).toEqual({ date: '2026-11-15', value: 155 * 3 + 100 * 20 });
  });
});
