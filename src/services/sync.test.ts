import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { loadDemoData } from '../db/demo';
import { logFood } from '../db/food';
import { defaultProfile, setSetting } from '../db/settings';
import { initDb } from '../db/init';
import { createStarterRoutine } from '../db/routines';
import { closeForgottenWorkouts, createSession, ensureScheduledSession, getSessionForDate, toggleSetComplete } from '../db/workouts';
import { syncWritesSettled, tombstoneId } from '../db/syncLayer';
import { exportJSON, importBackup, inspectBackup } from './backup';
import { applyRemote, pendingCount, pushPending, pullChanges, syncOnce, type RemoteRow, type SyncBackend } from './sync';

/** In-memory stand-in for forge_records with the same last-write-wins rule as the SQL trigger. */
function fakeServer() {
  const rows = new Map<string, RemoteRow & { server_updated_at: string }>();
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const tick = () => new Date((clock += 1000)).toISOString();
  const backend: SyncBackend = {
    async push(batch) {
      for (const r of batch) {
        const k = `${r.table_name}/${r.record_id}`;
        const cur = rows.get(k);
        if (cur && cur.updated_at > r.updated_at) continue; // keep the newer server copy
        rows.set(k, { ...r, server_updated_at: tick() });
      }
    },
    async pull(since, limit) {
      return [...rows.values()].filter((r) => !since || r.server_updated_at > since).sort((a, b) => a.server_updated_at.localeCompare(b.server_updated_at)).slice(0, limit);
    },
  };
  return { rows, backend, tick };
}

beforeEach(async () => {
  await syncWritesSettled();
  await db.delete();
  await db.open();
});

describe('local write interception', () => {
  it('stamps updatedAt and queues the record', async () => {
    const before = new Date().toISOString();
    const log = await logFood('2026-12-18', 'Lunch', { name: 'Dal rice', calories: 600 });
    await syncWritesSettled();
    const row = await db.foodLogs.get(log.id);
    expect(row!.updatedAt! >= before).toBe(true);
    const out = await db.syncOutbox.toArray();
    expect(out.map((o) => `${o.tableName}:${o.recordId}`)).toEqual(expect.arrayContaining([`foodLogs:${log.id}`]));
  });

  it('turns deletes into tombstones (row is gone locally, deletion is queued)', async () => {
    const log = await logFood('2026-12-18', 'Lunch', { name: 'Apple', calories: 90 });
    await db.foodLogs.delete(log.id);
    await syncWritesSettled();
    expect(await db.foodLogs.get(log.id)).toBeUndefined();
    const tomb = await db.syncTombstones.get(tombstoneId('foodLogs', log.id));
    expect(tomb).toMatchObject({ tableName: 'foodLogs', recordId: log.id, pushedAt: null });
    // collection deletes (where().delete()) are caught too
    await logFood('2026-12-19', 'Dinner', { name: 'Soup', calories: 200 });
    await db.foodLogs.where('date').equals('2026-12-19').delete();
    await syncWritesSettled();
    expect(await db.syncTombstones.count()).toBe(2);
  });

  it('never queues secret/device settings or sample data', async () => {
    await setSetting('geminiKey', 'not-a-real-key');
    await setSetting('dismissed', { a: 'x' });
    await setSetting('mealTimes', { Lunch: '13:00' });
    await loadDemoData(1);
    await syncWritesSettled();
    const out = await db.syncOutbox.toArray();
    expect(out.some((o) => o.recordId === 'geminiKey' || o.recordId === 'dismissed')).toBe(false);
    expect(out.some((o) => o.recordId.startsWith('demo-'))).toBe(false);
    expect(out.some((o) => o.tableName === 'settings' && o.recordId === 'mealTimes')).toBe(true);
  });
});

describe('push and pull', () => {
  it('drains the outbox into the server, only after it accepts', async () => {
    const s = fakeServer();
    const log = await logFood('2026-12-18', 'Lunch', { name: 'Chicken bowl', calories: 550 });
    expect(await pendingCount()).toBeGreaterThan(0);
    const failing: SyncBackend = { push: async () => { throw new Error('offline'); }, pull: s.backend.pull };
    await expect(pushPending(failing)).rejects.toThrow('offline');
    expect(await pendingCount()).toBeGreaterThan(0); // still queued
    await pushPending(s.backend);
    expect(await pendingCount()).toBe(0);
    expect(s.rows.get(`foodLogs/${log.id}`)?.payload).toMatchObject({ name: 'Chicken bowl', calories: 550 });
  });

  it('pushes deletions as deleted_at rows', async () => {
    const s = fakeServer();
    const log = await logFood('2026-12-18', 'Lunch', { name: 'Toast', calories: 150 });
    await pushPending(s.backend);
    await db.foodLogs.delete(log.id);
    await pushPending(s.backend);
    expect(s.rows.get(`foodLogs/${log.id}`)?.deleted_at).toBeTruthy();
    expect((await db.syncTombstones.get(tombstoneId('foodLogs', log.id)))?.pushedAt).toBeTruthy();
  });

  it('pull applies newer rows, ignores older ones, and does not re-queue them', async () => {
    await db.bodyWeights.put({ id: 'w1', date: '2026-12-01', weight: 180 });
    await syncWritesSettled();
    await db.syncOutbox.clear();
    const localAt = (await db.bodyWeights.get('w1'))!.updatedAt!;
    const older = new Date(Date.parse(localAt) - 60000).toISOString();
    const newer = new Date(Date.parse(localAt) + 60000).toISOString();
    await applyRemote([
      { table_name: 'bodyWeights', record_id: 'w1', payload: { id: 'w1', date: '2026-12-01', weight: 999 }, updated_at: older, deleted_at: null },
      { table_name: 'bodyWeights', record_id: 'w2', payload: { id: 'w2', date: '2026-12-02', weight: 181 }, updated_at: newer, deleted_at: null },
      { table_name: 'weekSchedule', record_id: '1', payload: { weekday: 1, templateId: 't1' }, updated_at: newer, deleted_at: null },
    ]);
    await syncWritesSettled();
    expect((await db.bodyWeights.get('w1'))!.weight).toBe(180); // older server copy ignored
    expect((await db.bodyWeights.get('w2'))!.weight).toBe(181); // new record applied
    expect(await db.weekSchedule.get(1)).toMatchObject({ weekday: 1, templateId: 't1' }); // numeric key restored
    expect(await db.syncOutbox.count()).toBe(0); // pulled rows are not re-queued
    await applyRemote([{ table_name: 'bodyWeights', record_id: 'w2', payload: null, updated_at: new Date(Date.parse(newer) + 1000).toISOString(), deleted_at: newer }]);
    expect(await db.bodyWeights.get('w2')).toBeUndefined(); // remote deletion applied
  });

  it('two devices converge (first sign-in uploads existing data, second pulls it)', async () => {
    const s = fakeServer();
    await logFood('2026-12-18', 'Breakfast', { name: 'Eggs', calories: 140 });
    await setSetting('mealTimes', { Breakfast: '08:00' });
    const r1 = await syncOnce(s.backend, 'user-1');
    expect(r1.pushed).toBeGreaterThanOrEqual(2);
    const snapshot = [...s.rows.values()];

    // "Second device": wipe local and pull everything
    await syncWritesSettled();
    await db.delete();
    await db.open();
    s.rows.clear();
    for (const r of snapshot) s.rows.set(`${r.table_name}/${r.record_id}`, r);
    await syncOnce(s.backend, 'user-1');
    expect((await db.foodLogs.toArray()).map((l) => l.name)).toEqual(['Eggs']);
    expect((await db.settings.get('mealTimes'))?.value).toEqual({ Breakfast: '08:00' });
    expect(await pendingCount()).toBe(0);
  });

  it('backup import gets fresh updatedAt and is queued for sync', async () => {
    await logFood('2026-12-18', 'Lunch', { name: 'Paneer', calories: 400 });
    const text = await (await exportJSON()).text();
    await syncWritesSettled();
    await db.syncOutbox.clear();
    const before = new Date().toISOString();
    const parsed = inspectBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await importBackup(parsed.parsed, 'merge');
    await syncWritesSettled();
    const row = (await db.foodLogs.toArray())[0]!;
    expect(row.updatedAt! >= before).toBe(true);
    expect((await db.syncOutbox.toArray()).some((o) => o.tableName === 'foodLogs' && o.recordId === row.id)).toBe(true);
  });

  it('pullChanges advances the cursor', async () => {
    const s = fakeServer();
    await s.backend.push([{ table_name: 'water', record_id: '2026-12-18', payload: { date: '2026-12-18', oz: 32 }, updated_at: '2026-12-18T10:00:00.000Z', deleted_at: null }]);
    expect(await pullChanges(s.backend)).toBe(1);
    expect(await pullChanges(s.backend)).toBe(0); // nothing new
    expect((await db.water.get('2026-12-18'))?.oz).toBe(32);
  });

  it('REGRESSION: fresh device + sign-in to an account with data → cloud profile, schedule and settings are kept', async () => {
    const s = fakeServer();
    // The account already has real data from the user's phone (written days ago).
    const old = '2026-12-10T08:00:00.000Z';
    const realProfile = { ...defaultProfile(), name: 'Rakesh', goal: 'build', calorieTarget: 2650, proteinG: 180 };
    await s.backend.push([
      { table_name: 'profile', record_id: 'me', payload: { ...realProfile, updatedAt: old }, updated_at: old, deleted_at: null },
      { table_name: 'weekSchedule', record_id: '1', payload: { weekday: 1, templateId: 'push-template' }, updated_at: old, deleted_at: null },
      { table_name: 'settings', record_id: 'onboarded', payload: { key: 'onboarded', value: true }, updated_at: old, deleted_at: null },
      { table_name: 'settings', record_id: 'mealTimes', payload: { key: 'mealTimes', value: { Lunch: '12:30' } }, updated_at: old, deleted_at: null },
    ]);
    const before = new Map([...s.rows].map(([k, v]) => [k, JSON.stringify(v.payload)]));

    // Fresh browser: library seeding, onboarding saves the default "Athlete" profile, user logs one snack, then signs in.
    await initDb();
    await db.profile.put(defaultProfile());
    await setSetting('onboarded', true);
    await setSetting('mealTimes', { Lunch: '13:00' });
    const snack = await logFood('2026-12-18', 'Snacks', { name: 'Logged before sign-in', calories: 120 });
    expect((await db.profile.get('me'))!.name).toBe('Athlete');

    await syncOnce(s.backend, 'user-1');

    // Local now matches the account…
    const p = (await db.profile.get('me'))!;
    expect(p).toMatchObject({ name: 'Rakesh', goal: 'build', calorieTarget: 2650, proteinG: 180 });
    expect((await db.weekSchedule.get(1))?.templateId).toBe('push-template');
    expect((await db.settings.get('mealTimes'))?.value).toEqual({ Lunch: '12:30' });
    // …the cloud copies were not touched…
    for (const [k, payload] of before) expect(JSON.stringify(s.rows.get(k)!.payload)).toBe(payload);
    // …untouched automatic rows (exercise library, empty weekdays) were not uploaded…
    expect([...s.rows.keys()].some((k) => k.startsWith('exercises/'))).toBe(false);
    expect([...s.rows.keys()].filter((k) => k.startsWith('weekSchedule/'))).toEqual(['weekSchedule/1']);
    // …and data that only existed on this device was uploaded.
    expect(s.rows.get(`foodLogs/${snack.id}`)?.payload).toMatchObject({ name: 'Logged before sign-in' });

    // A later sync behaves normally: a new local edit wins again.
    await setSetting('mealTimes', { Lunch: '14:00' });
    await syncOnce(s.backend, 'user-1');
    expect(s.rows.get('settings/mealTimes')?.payload).toMatchObject({ value: { Lunch: '14:00' } });
  });

  it('a weigh-in pulled for a day that already has a different local weigh-in replaces it (no crash)', async () => {
    await db.bodyWeights.put({ id: 'local-w', date: '2026-12-18', weight: 182 });
    await syncWritesSettled();
    await applyRemote([{ table_name: 'bodyWeights', record_id: 'cloud-w', payload: { id: 'cloud-w', date: '2026-12-18', weight: 183.4 }, updated_at: new Date(Date.now() + 60000).toISOString(), deleted_at: null }]);
    expect((await db.bodyWeights.where('date').equals('2026-12-18').toArray()).map((w) => w.id)).toEqual(['cloud-w']);
    expect(await db.syncTombstones.get(tombstoneId('bodyWeights', 'local-w'))).toBeTruthy(); // its deletion will sync
  });
});

describe("automatic 'today' workouts", () => {
  // A new Monday per test: ensureScheduledSession remembers a date for 500 ms.
  let MONDAY = '2026-12-14';
  beforeEach(() => {
    MONDAY = new Date(Date.parse(MONDAY) + 7 * 86400000).toISOString().slice(0, 10);
  });
  const remoteSession = (id: string, startedAt: string | null): RemoteRow => ({
    table_name: 'workoutSessions', record_id: id, deleted_at: null, updated_at: '2026-12-21T09:00:00.000Z',
    payload: { id, date: MONDAY, templateId: null, templateNameSnapshot: 'Push', startedAt, endedAt: null, status: 'in_progress', rating: null, note: '' },
  });
  async function autoWorkout() {
    await initDb();
    await createStarterRoutine();
    const id = (await ensureScheduledSession(MONDAY))!;
    await syncWritesSettled();
    expect(await db.sets.where('sessionId').equals(id).count()).toBeGreaterThan(1); // really created in this test
    return id;
  }
  const uploaded = (s: ReturnType<typeof fakeServer>, t: string) => [...s.rows.keys()].filter((k) => k.startsWith(`${t}/`)).length;

  it('stays on the device until touched, then uploads complete', async () => {
    const s = fakeServer();
    const id = await autoWorkout();
    await syncOnce(s.backend, 'user-1');
    expect(uploaded(s, 'workoutSessions') + uploaded(s, 'sessionExercises') + uploaded(s, 'sets')).toBe(0);

    const sets = await db.sets.where('sessionId').equals(id).toArray();
    expect(sets.length).toBeGreaterThan(1);
    await toggleSetComplete(sets[0]!.id, true);
    await syncOnce(s.backend, 'user-1');
    expect(uploaded(s, 'workoutSessions')).toBe(1);
    expect(uploaded(s, 'sets')).toBe(sets.length);
    expect(uploaded(s, 'sessionExercises')).toBe(await db.sessionExercises.where('sessionId').equals(id).count());
  });

  it("gives way to another device's workout for the same day, leaving nothing behind", async () => {
    const id = await autoWorkout();
    await applyRemote([remoteSession('from-phone', '2026-12-21T09:00:00.000Z')]);
    await syncWritesSettled();
    expect((await db.workoutSessions.where('date').equals(MONDAY).toArray()).map((x) => x.id)).toEqual(['from-phone']);
    expect(await db.sets.where('sessionId').equals(id).count()).toBe(0);
    expect(await db.sessionExercises.where('sessionId').equals(id).count()).toBe(0);
    expect(await db.syncTombstones.get(tombstoneId('workoutSessions', id))).toBeUndefined();
  });

  it('never drops a workout the user touched', async () => {
    const id = await autoWorkout();
    await toggleSetComplete((await db.sets.where('sessionId').equals(id).first())!.id, true);
    await syncWritesSettled();
    await applyRemote([remoteSession('0-empty', null)]);
    expect(await db.workoutSessions.get(id)).toBeTruthy();
    expect((await getSessionForDate(MONDAY))!.id).toBe(id); // the started one wins over the empty duplicate
  });

  it('a workout the user creates still syncs right away', async () => {
    const s = fakeServer();
    const id = await createSession(MONDAY, null);
    await syncOnce(s.backend, 'user-1');
    expect(s.rows.has(`workoutSessions/${id}`)).toBe(true);
  });
});

describe('workout left open on a second device', () => {
  it('keeps the rating and note saved on the first one', async () => {
    const s = fakeServer();
    const day = '2026-12-14';
    const id = await createSession(day, null);
    await db.workoutSessions.update(id, { startedAt: '2026-12-14T17:00:00.000Z', status: 'in_progress' });
    await db.sets.add({ id: 'only-set', date: day, sessionExerciseId: 'se', sessionId: id, exerciseId: 'ex', order: 0, setType: 'working', weight: 100, reps: 5, durationSec: null, distance: null, completed: true, completedAt: '2026-12-14T18:00:00.000Z', isPR: false });
    await syncWritesSettled();
    await syncOnce(s.backend, 'user-1'); // this device now holds the unfinished copy
    // The other device finishes it.
    const k = `workoutSessions/${id}`;
    const r = s.rows.get(k)!;
    await new Promise((z) => setTimeout(z, 5));
    s.rows.set(k, { ...r, updated_at: new Date().toISOString(), server_updated_at: s.tick(), payload: { ...r.payload, status: 'done', rating: 5, note: 'Best yet', endedAt: '2026-12-14T18:00:00.000Z' } });
    await new Promise((z) => setTimeout(z, 5));
    expect(await closeForgottenWorkouts('2026-12-15', Date.parse('2026-12-15T08:00:00.000Z'))).toBe(1); // app opened here next day
    await syncWritesSettled();
    await syncOnce(s.backend, 'user-1');
    expect(s.rows.get(k)!.payload).toMatchObject({ rating: 5, note: 'Best yet' });
    expect(await db.workoutSessions.get(id)).toMatchObject({ status: 'done', rating: 5, note: 'Best yet' });
  });
});
