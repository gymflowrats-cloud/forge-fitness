import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import type { WorkoutSession, WorkoutSet } from './types';
import { closeForgottenWorkouts, isRunning, workoutEnd } from './workouts';

const NOW = Date.parse('2026-12-22T07:00:00.000Z');
const session = (over: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 's', date: '2026-12-21', templateId: null, templateNameSnapshot: 'Push', startedAt: '2026-12-21T17:00:00.000Z', endedAt: null, status: 'in_progress', rating: null, note: '', ...over,
});
const set = (completedAt: string | null): WorkoutSet => ({
  id: 'x', sessionExerciseId: 'se', sessionId: 's', exerciseId: 'e', order: 0, setType: 'working', weight: 100, reps: 5, durationSec: null, distance: null, completed: !!completedAt, completedAt, isPR: false,
});

beforeEach(async () => {
  await db.workoutSessions.clear();
  await db.sets.clear();
});

describe('workouts nobody finished', () => {
  it('end at the last set when Finish is tapped the next morning, and now when tapped promptly', () => {
    expect(workoutEnd([set('2026-12-21T18:00:00.000Z')], NOW)).toBe('2026-12-21T18:00:00.000Z');
    expect(workoutEnd([set('2026-12-22T06:50:00.000Z')], NOW)).toBe(new Date(NOW).toISOString());
    expect(workoutEnd([], NOW)).toBe(new Date(NOW).toISOString());
  });

  it("closes yesterday's at its last set", async () => {
    await db.workoutSessions.add(session());
    await db.sets.add(set('2026-12-21T18:00:00.000Z'));
    expect(await closeForgottenWorkouts('2026-12-22', NOW)).toBe(1);
    expect(await db.workoutSessions.get('s')).toMatchObject({ status: 'done', endedAt: '2026-12-21T18:00:00.000Z' });
  });

  it("leaves today's, one running past midnight, and one with no sets alone", async () => {
    await db.workoutSessions.bulkAdd([session({ id: 'today', date: '2026-12-22' }), session(), session({ id: 'empty' })]);
    await db.sets.add(set('2026-12-22T06:30:00.000Z'));
    expect(await closeForgottenWorkouts('2026-12-22', NOW)).toBe(0);
  });
});

describe('a workout running past midnight', () => {
  it('counts as running until two hours after the last set', () => {
    const at = (iso: string) => Date.parse(iso);
    expect(isRunning(session({ startedAt: '2026-12-21T23:30:00.000Z' }), [], at('2026-12-22T00:10:00.000Z'))).toBe(true);
    expect(isRunning(session(), [set('2026-12-21T23:50:00.000Z')], at('2026-12-22T01:00:00.000Z'))).toBe(true);
    expect(isRunning(session(), [set('2026-12-21T23:50:00.000Z')], at('2026-12-22T02:00:00.000Z'))).toBe(false);
    expect(isRunning(session({ status: 'done' }), [], at('2026-12-21T17:05:00.000Z'))).toBe(false);
  });
});
