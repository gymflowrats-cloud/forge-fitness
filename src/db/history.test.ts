import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildHistory, monthGrid, searchHistory, shiftMonth } from '../lib/history';
import { db } from './db';
import { initDb } from './init';
import { createStarterRoutine } from './routines';
import { createSession, ensureScheduledSession, getSessionForDate, repeatSession, toggleSetComplete, updateSet } from './workouts';

const MON = '2026-11-02';
const load = async () => buildHistory(await db.workoutSessions.toArray(), await db.sets.toArray(), new Map((await db.sessionExercises.toArray()).map((s) => [s.id, s.order])), new Map((await db.exercises.toArray()).map((e) => [e.id, e.name])));

beforeEach(async () => {
  await db.delete();
  await db.open();
  await initDb();
  await createStarterRoutine();
});

/** Log the first two sets of the scheduled Monday workout. */
async function logged(date: string) {
  const id = (await ensureScheduledSession(date))!;
  const se = (await db.sessionExercises.where('sessionId').equals(id).sortBy('order'))[0]!;
  const sets = (await db.sets.where('sessionExerciseId').equals(se.id).sortBy('order')).slice(0, 2);
  for (const s of sets) {
    await updateSet(s.id, { weight: 100, reps: 8 });
    await toggleSetComplete(s.id, true);
  }
  return id;
}

describe('workout history', () => {
  it('lists only workouts with logged sets, and searches by exercise', async () => {
    await logged(MON);
    await ensureScheduledSession('2026-11-09'); // never touched
    const h = await load();
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ date: MON, sets: 2, volume: 1600 });
    const word = h[0]!.exercises[0]!.name.split(' ')[0]!;
    expect(searchHistory(h, word.toUpperCase())).toHaveLength(1);
    expect(searchHistory(h, `${word} zzz`)).toHaveLength(0);
  });

  it('repeats a workout with its weights, unticked, replacing an untouched one', async () => {
    const src = await logged('2026-11-16');
    await ensureScheduledSession('2026-11-23');
    const r = await repeatSession(src, '2026-11-23');
    if (typeof r === 'string') throw new Error(r);
    const { id } = r;
    expect((await db.workoutSessions.where('date').equals('2026-11-23').toArray()).map((s) => s.id)).toEqual([id]);
    const sets = await db.sets.where('sessionId').equals(id).toArray();
    expect(sets).toHaveLength(2);
    expect(sets.every((s) => s.weight === 100 && s.reps === 8 && !s.completed && !s.completedAt && s.date === '2026-11-23')).toBe(true);
    expect((await db.sets.where('sessionId').equals(src).toArray()).filter((s) => s.completed)).toHaveLength(2);
  });

  it('refuses to replace a workout that has logged sets', async () => {
    const src = await logged('2026-11-30');
    const today = await logged('2026-12-07');
    expect(await repeatSession(src, '2026-12-07', true)).toBe('logged');
    expect(await db.sets.where('sessionId').equals(today).count()).toBeGreaterThan(0);
  });

  it('asks before replacing a workout you changed but have not ticked', async () => {
    const src = await logged('2026-12-14');
    const id = (await ensureScheduledSession('2026-12-21'))!;
    const s0 = (await db.sets.where('sessionId').equals(id).toArray())[0]!;
    await updateSet(s0.id, { weight: 315, reps: 3 });
    expect(await repeatSession(src, '2026-12-21')).toBe('confirm');
    expect(await db.sets.get(s0.id)).toMatchObject({ weight: 315 });
    expect(typeof (await repeatSession(src, '2026-12-21', true))).toBe('object');
    expect(await db.workoutSessions.get(id)).toBeUndefined();
  });

  it('opens the workout you asked for when a day has two', async () => {
    const a = await logged('2026-12-28');
    const b = await createSession('2026-12-28', null);
    expect((await getSessionForDate('2026-12-28', b))!.id).toBe(b);
    expect((await getSessionForDate('2026-12-28', a))!.id).toBe(a);
  });

  it('lays out months from Monday', () => {
    expect(monthGrid('2026-11').filter((d) => d === null)).toHaveLength(6); // 1 Nov 2026 is a Sunday
    expect(monthGrid('2028-02').filter(Boolean)).toHaveLength(29);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});
