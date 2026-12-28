import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncOnce, type RemoteRow, type SyncBackend } from '../services/sync';
import { claim, createFor, databaseOf, isEmpty, ownerOf, resetThisDatabase, signedOutDatabase, switchTo, userData } from './accounts';
import { ACTIVE_KEY, ForgeDB, activeDbName, db } from './db';
import { loadDemoData } from './demo';
import { logFood } from './food';
import { initDb } from './init';
import { createStarterRoutine } from './routines';
import { setSetting } from './settings';
import { syncWritesSettled } from './syncLayer';
import { ensureScheduledSession } from './workouts';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
};
const reload = vi.fn();
beforeEach(async () => {
  await syncWritesSettled();
  for (const n of await Dexie.getDatabaseNames()) if (n !== 'forge') await Dexie.delete(n);
  await db.delete();
  await db.open();
  reload.mockClear();
  vi.stubGlobal('localStorage', store());
  vi.stubGlobal('sessionStorage', store());
  vi.stubGlobal('location', { hash: '', reload });
});

function server() {
  const sent: RemoteRow[] = [];
  const backend: SyncBackend = { push: async (r) => void sent.push(...r), pull: async () => [] };
  return { sent, backend };
}
const lunch = (name: string) => logFood('2026-12-28', 'Lunch', { name, calories: 500 });

describe('separate data per account', () => {
  it("never uploads one person's data to another account", async () => {
    const a = server();
    const b = server();
    await lunch('Ann lunch');
    await syncOnce(a.backend, 'ann');
    expect(a.sent.some((r) => r.table_name === 'foodLogs')).toBe(true);
    await lunch('Ann dinner');
    await expect(syncOnce(b.backend, 'ben')).rejects.toThrow('different account');
    expect(b.sent).toEqual([]);
    expect(await ownerOf()).toBe('ann');
    expect(await db.foodLogs.count()).toBe(2);
    await syncOnce(a.backend, 'ann'); // still queued for Ann
    expect(a.sent.filter((r) => (r.payload as { name?: string })?.name === 'Ann dinner' && r.table_name === 'foodLogs')).toHaveLength(1);
  });

  it('data synced by an earlier version already belongs to that account', async () => {
    await db.syncMeta.put({ key: 'userId', value: 'ann' }); // all that older versions stored
    expect(await databaseOf('ann')).toBe('forge');
    expect(await databaseOf('ben')).toBeNull();
    await expect(claim('ben')).rejects.toThrow();
  });

  it('a second account gets its own empty database, and each is found again', async () => {
    await lunch('Ann lunch');
    await claim('ann');
    const name = await createFor('ben');
    expect(name).not.toBe('forge');
    const ben = new ForgeDB(name);
    expect(await ben.foodLogs.count()).toBe(0);
    ben.close();
    expect(await databaseOf('ben')).toBe(name);
    expect(await databaseOf('ann')).toBe('forge');
    expect(await createFor('ben')).toBe(name); // signing in twice doesn't make another
    expect(await db.foodLogs.count()).toBe(1);
  });

  it('signed out: reuses the database with data nobody owns, otherwise makes a new one', async () => {
    await claim('ann');
    const fresh = await signedOutDatabase();
    expect(fresh).toMatch(/^forge-g-/);
    const empty = new ForgeDB('forge-g-1');
    await empty.open();
    const used = new ForgeDB('forge-g-2');
    await used.foodLogs.add({ id: 'x', date: '2026-12-28', meal: 'Lunch', name: 'Rice', updatedAt: '2026-12-28T10:00:00.000Z' } as never);
    empty.close();
    used.close();
    expect(await signedOutDatabase()).toBe('forge-g-2');
  });

  it('knows real data from what Forge made by itself', async () => {
    await initDb();
    await db.weekSchedule.count();
    expect(isEmpty(await userData())).toBe(true);
    await loadDemoData();
    await syncWritesSettled();
    expect(isEmpty(await userData())).toBe(true); // sample data isn't theirs
    await setSetting('geminiKey', 'x');
    expect(isEmpty(await userData())).toBe(false); // a private key must not move into someone's account unasked
  });

  it('an untouched automatic workout is not user data, a logged meal is', async () => {
    await initDb();
    await createStarterRoutine();
    const before = await userData();
    await ensureScheduledSession('2026-12-28');
    await syncWritesSettled();
    expect((await userData()).workouts).toBe(before.workouts);
    await lunch('Rice');
    expect((await userData()).meals).toBe(1);
  });

  it('switching saves the choice, forgets personal leftovers and reloads', async () => {
    localStorage.setItem('forge.healthToken', 'fitbit');
    localStorage.setItem('forge.look', 'keep');
    await switchTo('forge-u-ben', 'Hi');
    expect(activeDbName()).toBe('forge-u-ben');
    expect(localStorage.getItem('forge.healthToken')).toBeNull();
    expect(localStorage.getItem('forge.look')).toBe('keep');
    expect(reload).toHaveBeenCalledOnce();
  });

  it("deleting everything leaves other accounts' data alone", async () => {
    const ben = new ForgeDB(await createFor('ben'));
    await ben.foodLogs.add({ id: 'b', date: '2026-12-28', meal: 'Lunch', name: 'Ben' } as never);
    ben.close();
    await lunch('Ann lunch');
    await claim('ann');
    await syncWritesSettled();
    await resetThisDatabase();
    expect(localStorage.getItem(ACTIVE_KEY)).toBe('forge');
    await db.open();
    expect(await db.foodLogs.count()).toBe(0);
    expect(await ownerOf()).toBeNull();
    const again = new ForgeDB((await databaseOf('ben'))!);
    expect(await again.foodLogs.count()).toBe(1);
    again.close();
  });
});
