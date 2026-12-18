// Cloud sync engine (backend-agnostic; services/syncClient.ts plugs in Supabase).
// Push: drain syncOutbox → upsert rows into forge_records (last write wins by updated_at).
// Pull: fetch rows changed on the server since lastPulledAt → apply those newer than the local copy.
import Dexie from 'dexie';
import { db } from '../db/db';
import {
  KEY_FIELD, SYNC_TABLES, isSyncable, suppressTransaction, syncWritesSettled, toLocalKey, tombstoneId, type SyncTable,
} from '../db/syncLayer';

export interface RemoteRow {
  table_name: string;
  record_id: string;
  payload: Record<string, unknown> | null;
  updated_at: string; // ISO UTC
  deleted_at: string | null;
  server_updated_at?: string; // set by the server on every write; pull cursor
}

export interface SyncBackend {
  push(rows: RemoteRow[]): Promise<void>;
  /** Rows whose server_updated_at is after `since` (null = everything), oldest first. */
  pull(since: string | null, limit: number): Promise<RemoteRow[]>;
}

const TOMBSTONE_TTL_DAYS = 30;
const iso = (t: string) => new Date(t).toISOString(); // Postgres returns "+00:00"; compare as JS ISO

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  return (await db.syncMeta.get(key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await db.syncMeta.put({ key, value });
}

/** Strip binary fields so payloads are plain JSON. */
function toPayload(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!(v instanceof Blob)) out[k] = v;
  return out;
}

/** Queue every syncable row on this device (first sign-in with existing data). */
export async function enqueueAll(): Promise<number> {
  const now = new Date().toISOString();
  let n = 0;
  for (const t of SYNC_TABLES) {
    const keys = (await db.table(t).toCollection().primaryKeys()).map(String).filter((id) => isSyncable(t, id));
    if (!keys.length) continue;
    await db.syncOutbox.bulkAdd(keys.map((recordId) => ({ tableName: t, recordId, queuedAt: now })));
    n += keys.length;
  }
  return n;
}

export async function pendingCount(): Promise<number> {
  await syncWritesSettled();
  const all = await db.syncOutbox.toArray();
  return new Set(all.map((e) => `${e.tableName}:${e.recordId}`)).size;
}

/** Send queued changes; entries are removed only after the server accepted them. Returns rows sent. */
export async function pushPending(backend: SyncBackend, batch = 200): Promise<number> {
  await syncWritesSettled();
  let sent = 0;
  for (;;) {
    const entries = await db.syncOutbox.orderBy('id').limit(batch).toArray();
    if (!entries.length) break;
    const unique = new Map(entries.map((e) => [`${e.tableName}\u0001${e.recordId}`, e]));
    const rows: RemoteRow[] = [];
    const tombIds: string[] = [];
    for (const e of unique.values()) {
      if (!isSyncable(e.tableName, e.recordId)) continue;
      const table = e.tableName as SyncTable;
      const tomb = await db.syncTombstones.get(tombstoneId(table, e.recordId));
      if (tomb) {
        rows.push({ table_name: table, record_id: e.recordId, payload: null, updated_at: tomb.deletedAt, deleted_at: tomb.deletedAt });
        tombIds.push(tomb.id);
        continue;
      }
      const row = (await db.table(table).get(toLocalKey(table, e.recordId))) as Record<string, unknown> | undefined;
      if (!row) continue; // deleted without a tombstone (e.g. sample data): nothing to send
      rows.push({
        table_name: table, record_id: e.recordId, payload: toPayload(row),
        updated_at: (row.updatedAt as string | undefined) ?? new Date().toISOString(), deleted_at: null,
      });
    }
    if (rows.length) await backend.push(rows); // throws on failure → entries stay queued
    const pushedAt = new Date().toISOString();
    await db.transaction('rw', db.syncOutbox, db.syncTombstones, async () => {
      await db.syncOutbox.bulkDelete(entries.map((e) => e.id!));
      for (const id of tombIds) await db.syncTombstones.update(id, { pushedAt });
    });
    sent += rows.length;
  }
  // Tombstones are only needed until the server has them and conflicts are unlikely.
  const cutoff = new Date(Date.now() - TOMBSTONE_TTL_DAYS * 86400000).toISOString();
  await db.syncTombstones.filter((t) => !!t.pushedAt && t.deletedAt < cutoff).delete();
  return sent;
}

/** Apply server rows that are newer than what this device has. Never re-queues them. */
export async function applyRemote(rows: RemoteRow[]): Promise<number> {
  const relevant = rows.filter((r) => isSyncable(r.table_name, r.record_id));
  if (!relevant.length) return 0;
  const tables = [...new Set(relevant.map((r) => r.table_name))].map((t) => db.table(t));
  let applied = 0;
  await db.transaction('rw', [...tables, db.syncTombstones], async () => {
    suppressTransaction(Dexie.currentTransaction!.idbtrans);
    for (const r of relevant) {
      const table = r.table_name as SyncTable;
      const key = toLocalKey(table, r.record_id);
      const remoteAt = iso(r.updated_at);
      const local = (await db.table(table).get(key)) as { updatedAt?: string } | undefined;
      const tomb = await db.syncTombstones.get(tombstoneId(table, r.record_id));
      const localAt = [local?.updatedAt ?? '', tomb?.deletedAt ?? ''].sort().pop()!;
      if (remoteAt <= localAt) continue; // local copy is as new or newer: keep it (last write wins)
      if (r.deleted_at) {
        if (local) await db.table(table).delete(key);
        await db.syncTombstones.put({ id: tombstoneId(table, r.record_id), tableName: table, recordId: r.record_id, deletedAt: remoteAt, pushedAt: remoteAt });
      } else {
        await db.table(table).put({ ...(r.payload ?? {}), [KEY_FIELD[table]]: key, updatedAt: remoteAt });
        if (tomb) await db.syncTombstones.delete(tomb.id);
      }
      applied++;
    }
  });
  return applied;
}

/** Fetch everything changed on the server since the last pull. */
export async function pullChanges(backend: SyncBackend, limit = 1000): Promise<number> {
  let since = (await getMeta<string>('lastPulledAt')) ?? null;
  let applied = 0;
  for (;;) {
    const rows = await backend.pull(since, limit);
    if (!rows.length) break;
    applied += await applyRemote(rows);
    const last = rows[rows.length - 1]!;
    since = last.server_updated_at ?? last.updated_at;
    await setMeta('lastPulledAt', since);
    if (rows.length < limit) break;
  }
  return applied;
}

/** One full sync for `userId`. On the first sync for this account on this device, existing local data is uploaded too. */
export async function syncOnce(backend: SyncBackend, userId: string): Promise<{ pushed: number; pulled: number }> {
  if ((await getMeta<string>('userId')) !== userId) {
    await setMeta('userId', userId);
    await setMeta('lastPulledAt', null);
    await enqueueAll();
  }
  const pushed = await pushPending(backend);
  const pulled = await pullChanges(backend);
  await setMeta('lastSyncedAt', new Date().toISOString());
  return { pushed, pulled };
}
