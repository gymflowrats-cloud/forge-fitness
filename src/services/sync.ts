// Cloud sync engine (backend-agnostic; services/syncClient.ts plugs in Supabase).
// Push: drain syncOutbox → upsert rows into forge_records (last write wins by updated_at).
// Pull: fetch rows changed on the server since lastPulledAt → apply those newer than the local copy.
import Dexie from 'dexie';
import { claim } from '../db/accounts';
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

const rowKey = (table: string, recordId: string) => `${table}\u0001${recordId}`;

/**
 * Queue this device's real rows for upload. Rows without updatedAt were created automatically (exercise library,
 * empty weekday slots) and never touched, so they are skipped: every device makes its own and they must never
 * overwrite real data in the cloud. `skip` = records the cloud already has.
 */
export async function enqueueAll(skip: Set<string> = new Set()): Promise<number> {
  const now = new Date().toISOString();
  let n = 0;
  for (const t of SYNC_TABLES) {
    const keyField = KEY_FIELD[t];
    const rows = (await db.table(t).toArray()) as Record<string, unknown>[];
    const keys = rows
      .filter((row) => !!row.updatedAt)
      .map((row) => String(row[keyField]))
      .filter((id) => isSyncable(t, id) && !skip.has(rowKey(t, id)));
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
      if (!row.updatedAt) continue; // untouched automatic row: never overwrite the cloud with it
      rows.push({ table_name: table, record_id: e.recordId, payload: toPayload(row), updated_at: row.updatedAt as string, deleted_at: null });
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

/**
 * A workout for `date` arrived from another device: drop this device's automatic one if nobody touched it.
 * Nothing in it was ever uploaded, so no tombstone is needed. Must run inside applyRemote's transaction.
 */
async function dropUntouchedSessions(date: string, keepId: string) {
  for (const s of await db.workoutSessions.where('date').equals(date).toArray()) {
    if (s.id === keepId || s.updatedAt || !isSyncable('workoutSessions', s.id)) continue;
    const ses = await db.sessionExercises.where('sessionId').equals(s.id).toArray();
    const sets = await db.sets.where('sessionId').equals(s.id).toArray();
    if ([...ses, ...sets].some((r) => r.updatedAt)) continue; // touched a moment ago: it's the user's
    await db.sets.bulkDelete(sets.map((r) => r.id));
    await db.sessionExercises.bulkDelete(ses.map((r) => r.id));
    await db.workoutSessions.delete(s.id);
  }
}

/**
 * Apply server rows that are newer than what this device has. Never re-queues them.
 * preferRemote (first sign-in): the cloud copy wins whenever a record exists in both places.
 */
export async function applyRemote(rows: RemoteRow[], opts: { preferRemote?: boolean } = {}): Promise<number> {
  const relevant = rows.filter((r) => isSyncable(r.table_name, r.record_id));
  if (!relevant.length) return 0;
  const tables = [...new Set([...relevant.map((r) => r.table_name), 'bodyWeights', 'workoutSessions', 'sessionExercises', 'sets'])].map((t) => db.table(t));
  let applied = 0;
  await db.transaction('rw', [...tables, db.syncTombstones, db.syncOutbox], async () => {
    suppressTransaction(Dexie.currentTransaction!.idbtrans);
    for (const r of relevant) {
      const table = r.table_name as SyncTable;
      const key = toLocalKey(table, r.record_id);
      const remoteAt = iso(r.updated_at);
      const local = (await db.table(table).get(key)) as { updatedAt?: string } | undefined;
      const tomb = await db.syncTombstones.get(tombstoneId(table, r.record_id));
      const localAt = [local?.updatedAt ?? '', tomb?.deletedAt ?? ''].sort().pop()!;
      if (!opts.preferRemote && remoteAt <= localAt) continue; // local copy is as new or newer: keep it (last write wins)
      if (r.deleted_at) {
        if (local) await db.table(table).delete(key);
        await db.syncTombstones.put({ id: tombstoneId(table, r.record_id), tableName: table, recordId: r.record_id, deletedAt: remoteAt, pushedAt: remoteAt });
      } else {
        if (table === 'bodyWeights') {
          // One weigh-in per day (unique date index): a different local row for the same day gives way to the
          // cloud one, and its deletion is queued so other devices drop it too.
          const date = (r.payload as { date?: string } | null)?.date;
          const clash = date ? await db.bodyWeights.where('date').equals(date).first() : undefined;
          if (clash && clash.id !== key) {
            const now = new Date().toISOString();
            await db.bodyWeights.delete(clash.id);
            if (isSyncable('bodyWeights', clash.id)) {
              await db.syncTombstones.put({ id: tombstoneId('bodyWeights', clash.id), tableName: 'bodyWeights', recordId: clash.id, deletedAt: now, pushedAt: null });
              await db.syncOutbox.add({ tableName: 'bodyWeights', recordId: clash.id, queuedAt: now });
            }
          }
        }
        await db.table(table).put({ ...(r.payload ?? {}), [KEY_FIELD[table]]: key, updatedAt: remoteAt });
        if (tomb) await db.syncTombstones.delete(tomb.id);
        const day = (r.payload as { date?: string } | null)?.date;
        if (table === 'workoutSessions' && day) await dropUntouchedSessions(day, r.record_id);
      }
      applied++;
    }
  });
  return applied;
}

/** Fetch everything changed on the server since the last pull. */
export async function pullChanges(
  backend: SyncBackend,
  limit = 1000,
  opts: { preferRemote?: boolean; onRows?: (rows: RemoteRow[]) => void } = {},
): Promise<number> {
  let since = (await getMeta<string>('lastPulledAt')) ?? null;
  let applied = 0;
  for (;;) {
    const rows = await backend.pull(since, limit);
    if (!rows.length) break;
    opts.onRows?.(rows);
    applied += await applyRemote(rows, { preferRemote: opts.preferRemote });
    const last = rows[rows.length - 1]!;
    since = last.server_updated_at ?? last.updated_at;
    await setMeta('lastPulledAt', since);
    if (rows.length < limit) break;
  }
  return applied;
}

/**
 * One full sync for `userId`.
 * First sync for this account on this device: download everything first and let the cloud copy win for any record
 * that exists in both places (so a fresh phone's default profile or empty schedule can never overwrite real data),
 * then upload only records the cloud doesn't have (e.g. workouts logged before signing in). Untouched automatic rows
 * are never uploaded. The account is remembered only after this succeeds, so an interrupted first sync starts over.
 */
export async function syncOnce(backend: SyncBackend, userId: string): Promise<{ pushed: number; pulled: number }> {
  await claim(userId); // throws if this database is someone else's, before anything is sent or changed
  let pulled = 0;
  if ((await getMeta<string>('userId')) !== userId) {
    await syncWritesSettled();
    await setMeta('lastPulledAt', null);
    const inCloud = new Set<string>();
    pulled += await pullChanges(backend, 1000, { preferRemote: true, onRows: (rows) => rows.forEach((r) => inCloud.add(rowKey(r.table_name, r.record_id))) });
    await db.syncOutbox.clear(); // anything queued before sign-in is rebuilt from what's really local-only
    await enqueueAll(inCloud);
    await setMeta('userId', userId);
  }
  const pushed = await pushPending(backend);
  pulled += await pullChanges(backend);
  await setMeta('lastSyncedAt', new Date().toISOString());
  return { pushed, pulled };
}
