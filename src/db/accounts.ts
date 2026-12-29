// One local database per account. Each database records its owner in syncMeta, so two people using the same phone
// never share rows. The database that existed before accounts did ('forge') simply belongs to whoever synced it.
// `db` is fixed for the life of the page: changing account saves the new name and reloads.
import Dexie from 'dexie';
import { ACTIVE_KEY, DEFAULT_DB, ForgeDB, db } from './db';
import { uid } from '../lib/id';
import { SYNC_TABLES, isSyncable, syncWritesSettled } from './syncLayer';

const PUSH_STALE = 'forge.pushStale';
const NOTICE = 'forge.notice';
/** Kept in localStorage but about one person, so it must not follow the phone into another account. */
const PERSONAL_KEYS = ['forge.healthToken', 'forge.healthState', 'forge.rest', 'forge.foodAiCache'];

/** The account a database belongs to, or null while it belongs to nobody (used without signing in). */
export async function ownerOf(d: Dexie = db): Promise<string | null> {
  if (d !== db && !d.tables.some((t) => t.name === 'syncMeta')) return null;
  const meta = d.table('syncMeta');
  // 'userId' (first sync finished) is what versions before separate accounts recorded.
  return ((await meta.get('owner'))?.value ?? (await meta.get('userId'))?.value ?? null) as string | null;
}

export async function claim(userId: string, d: Dexie = db): Promise<void> {
  const owner = await ownerOf(d);
  if (owner && owner !== userId) throw new Error("This phone's data belongs to a different account.");
  await d.table('syncMeta').put({ key: 'owner', value: userId });
}

export interface LocalData { workouts: number; meals: number; other: number }

/** What a person has put in a database. Sample data and rows Forge makes by itself don't count. */
export async function userData(d: Dexie = db): Promise<LocalData> {
  const out: LocalData = { workouts: 0, meals: 0, other: 0 };
  const has = new Set(d.tables.map((t) => t.name));
  for (const t of SYNC_TABLES) {
    if (!has.has(t)) continue;
    const rows = (await d.table(t).toArray()) as Record<string, unknown>[];
    const n = rows.filter((r) => {
      if (t === 'settings') return (r.key === 'geminiKey' || r.key === 'googleClientId') && !!r.value;
      if (t === 'exercises') return !!r.isCustom;
      if (t === 'weekSchedule') return !!r.updatedAt && r.templateId != null;
      return !!r.updatedAt && isSyncable(t, String(r.id ?? r.date));
    }).length;
    if (t === 'workoutSessions') out.workouts += n;
    else if (t === 'foodLogs') out.meals += n;
    else out.other += n;
  }
  if (has.has('photos')) out.other += (await d.table('photos').toCollection().primaryKeys()).filter((k) => !String(k).startsWith('demo-')).length;
  return out;
}
export const isEmpty = (x: LocalData) => !x.workouts && !x.meals && !x.other;

const names = async () => (await Dexie.getDatabaseNames()).filter((n) => n === DEFAULT_DB || n.startsWith(`${DEFAULT_DB}-`));

/** Look inside another of this phone's databases without upgrading or changing it. */
async function peek<T>(name: string, fn: (d: Dexie) => Promise<T>): Promise<T> {
  if (name === db.name) return fn(db);
  const d = new Dexie(name);
  try {
    await d.open();
    return await fn(d);
  } finally {
    d.close();
  }
}

/** The database on this phone that belongs to `userId`, if there is one. */
export async function databaseOf(userId: string): Promise<string | null> {
  if ((await ownerOf()) === userId) return db.name;
  for (const n of await names()) if (n !== db.name && (await peek(n, ownerOf)) === userId) return n;
  return null;
}

/** Make an empty database for `userId`. */
export async function createFor(userId: string): Promise<string> {
  const d = new ForgeDB(`${DEFAULT_DB}-u-${userId}`);
  try {
    await claim(userId, d);
    return d.name;
  } finally {
    d.close();
  }
}

/** The database to use while signed out: one that belongs to nobody (with data in it, if any has), or a new one. */
export async function signedOutDatabase(): Promise<string> {
  const all = await names();
  let empty: string | null = null;
  for (const n of all) {
    const r = await peek(n, async (d) => ((await ownerOf(d)) ? 'owned' : isEmpty(await userData(d)) ? 'empty' : 'data'));
    if (r === 'data') return n;
    if (r === 'empty') empty ??= n;
  }
  return empty ?? (all.includes(DEFAULT_DB) ? `${DEFAULT_DB}-g-${uid()}` : DEFAULT_DB);
}

/** Open another database from now on. Reloads, so no screen, timer or cache keeps the previous person's data. */
export async function switchTo(name: string, notice?: string): Promise<void> {
  await syncWritesSettled();
  localStorage.setItem(ACTIVE_KEY, name); // first: if storage is unavailable this throws and nothing has changed
  for (const k of PERSONAL_KEYS) localStorage.removeItem(k);
  localStorage.setItem(PUSH_STALE, '1');
  if (notice) sessionStorage.setItem(NOTICE, notice);
  location.hash = '#/today';
  location.reload();
}

/** Delete the open database for good. Other accounts on this phone are left alone. */
export async function resetThisDatabase(notice = 'Your data was deleted from this phone'): Promise<void> {
  await db.delete();
  localStorage.clear(); // also signs this phone out
  await switchTo(await signedOutDatabase(), notice);
}

/** A message left for after the reload. */
export function takeNotice(): string | null {
  const n = sessionStorage.getItem(NOTICE);
  sessionStorage.removeItem(NOTICE);
  return n;
}

export const pushIsStale = () => localStorage.getItem(PUSH_STALE) === '1';
export const pushRefreshed = () => localStorage.removeItem(PUSH_STALE);
