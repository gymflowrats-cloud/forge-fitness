// Local half of cloud sync: one Dexie middleware sees every write to a syncable table and
//  • stamps updatedAt (ISO UTC) on created/changed rows,
//  • queues them in syncOutbox (written right after the write's transaction commits),
//  • records deletions in syncTombstones (the row itself is really deleted, so no read path
//    anywhere in the app needs a "hide deleted rows" filter).
// The sync engine (services/sync.ts) drains the outbox and turns tombstones into deleted_at rows in Supabase.
import type { DBCore, DBCoreMutateRequest, DBCoreTable, Middleware } from 'dexie';

export const SYNC_TABLES = [
  'profile', 'exercises', 'templates', 'weekSchedule', 'workoutSessions', 'sessionExercises', 'sets', 'foods', 'foodLogs',
  'mealCombos', 'water', 'bodyWeights', 'measurements', 'wearableDays', 'coachMessages', 'settings',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];
const SYNC_SET = new Set<string>(SYNC_TABLES);

/** Device-only or secret settings: never leave the phone. */
export const NEVER_SYNC_SETTINGS = new Set([
  'geminiKey', 'proxyUrl', 'googleClientId', 'lastHealthSync', 'healthErrors', 'lastPushSync', 'dismissed', 'seenAchievements', 'backupReminderSnoozedAt',
]);

/** Primary key field per synced table (all keys are inbound). */
export const KEY_FIELD: Record<SyncTable, string> = {
  profile: 'id', exercises: 'id', templates: 'id', weekSchedule: 'weekday', workoutSessions: 'id', sessionExercises: 'id', sets: 'id',
  foods: 'id', foodLogs: 'id', mealCombos: 'id', water: 'date', bodyWeights: 'id', measurements: 'id', wearableDays: 'date',
  coachMessages: 'id', settings: 'key',
};
/** record_id is always text; these tables have numeric keys that must be restored on pull. */
export const NUMERIC_KEY = new Set<SyncTable>(['weekSchedule']);
export const toLocalKey = (table: SyncTable, recordId: string): string | number => (NUMERIC_KEY.has(table) ? Number(recordId) : recordId);

/** Should this record ever be synced? (sample data and device-only settings never are) */
export function isSyncable(table: string, recordId: string): boolean {
  if (!SYNC_SET.has(table)) return false;
  if (recordId.startsWith('demo-')) return false;
  if (table === 'settings' && NEVER_SYNC_SETTINGS.has(recordId)) return false;
  return true;
}

export const tombstoneId = (table: string, recordId: string) => `${table}\u0001${recordId}`;

export interface OutboxEntry { id?: number; tableName: string; recordId: string; queuedAt: string }
export interface Tombstone { id: string; tableName: string; recordId: string; deletedAt: string; pushedAt: string | null }
export interface SyncMetaRow { key: string; value: unknown }

export interface CommittedChange { tableName: string; recordId: string; kind: 'upsert' | 'delete'; at: string }

// ---- Suppression: writes that must not be stamped or queued (pulled rows, sample data, seeding) ----
let suppressDepth = 0;
const suppressedTx = new WeakSet<object>();
/** Run `fn` with syncing switched off for every write it makes (sample data, library seeding). */
export async function withoutSync<T>(fn: () => Promise<T>): Promise<T> {
  suppressDepth++;
  try {
    return await fn();
  } finally {
    suppressDepth--;
  }
}
/** Mark one native transaction as "applying remote changes": its writes are neither stamped nor queued. */
export const suppressTransaction = (idbTrans: object) => suppressedTx.add(idbTrans);

// ---- Per-transaction change collection, flushed after commit ----
const pending = new WeakMap<object, CommittedChange[]>();
const inFlight = new Set<Promise<void>>();

/** Resolves once every committed write so far has reached the outbox/tombstone tables (used by tests and the sync engine). */
export async function syncWritesSettled(): Promise<void> {
  while (inFlight.size) await Promise.all([...inFlight]);
}

export function createSyncMiddleware(flush: (changes: CommittedChange[]) => Promise<void>): Middleware<DBCore> {
  function collect(trans: object, changes: CommittedChange[]) {
    if (!changes.length) return;
    let list = pending.get(trans);
    if (!list) {
      list = [];
      pending.set(trans, list);
      const t = trans as IDBTransaction;
      // Tracked from the first change (not from commit), so syncWritesSettled() also waits for transactions
      // that have resolved for the caller but whose 'complete' event hasn't fired yet.
      const done = new Promise<void>((resolve) => {
        t.addEventListener('complete', () => void flush(list!).catch((e) => console.warn('sync outbox write failed', e)).finally(resolve));
        t.addEventListener('abort', () => resolve()); // rolled back: nothing to queue
      });
      inFlight.add(done);
      void done.finally(() => inFlight.delete(done));
    }
    list.push(...changes);
  }

  return {
    stack: 'dbcore',
    name: 'forgeSync',
    create(down: DBCore): DBCore {
      return {
        ...down,
        table(name: string): DBCoreTable {
          const table = down.table(name);
          if (!SYNC_SET.has(name)) return table;
          const keyField = KEY_FIELD[name as SyncTable];
          return {
            ...table,
            async mutate(req: DBCoreMutateRequest) {
              const trans = req.trans as unknown as IDBTransaction;
              const silent = suppressDepth > 0 || suppressedTx.has(trans) || trans.mode === 'versionchange';
              if (silent) return table.mutate(req);
              const now = new Date().toISOString();

              if (req.type === 'add' || req.type === 'put') {
                const values = req.values.map((v) => ({ ...v, updatedAt: now }));
                const res = await table.mutate({ ...req, values } as DBCoreMutateRequest);
                const changes: CommittedChange[] = [];
                values.forEach((v, i) => {
                  if (res.failures?.[i]) return;
                  const id = String(v[keyField]);
                  if (isSyncable(name, id)) changes.push({ tableName: name, recordId: id, kind: 'upsert', at: now });
                });
                collect(trans, changes);
                return res;
              }

              let keys: unknown[] = [];
              if (req.type === 'delete') keys = req.keys;
              else if (req.type === 'deleteRange') {
                const r = await table.query({ trans: req.trans, values: false, query: { index: table.schema.primaryKey, range: req.range } });
                keys = r.result;
              }
              const res = await table.mutate(req);
              collect(
                trans,
                keys.map(String).filter((id) => isSyncable(name, id)).map((id) => ({ tableName: name, recordId: id, kind: 'delete' as const, at: now })),
              );
              return res;
            },
          };
        },
      };
    },
  };
}
