import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { loadDemoData } from '../db/demo';
import { logFood } from '../db/food';
import { setSetting } from '../db/settings';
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
});
