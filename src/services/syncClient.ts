// Supabase side of cloud sync: auth, the forge_records adapter, status for the UI, and auto-sync scheduling.
// Loaded lazily (only when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY were set at build time).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { onLocalChange } from '../db/db';
import { getMeta, pendingCount, syncOnce, type RemoteRow, type SyncBackend } from './sync';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const syncConfigured = !!(URL && ANON);

let client: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (!syncConfigured) throw new Error('Cloud sync is not configured in this build.');
  client ??= createClient(URL!, ANON!, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'forge.supabaseAuth' } });
  return client;
}

const iso = (t: string) => new Date(t).toISOString();

function backendFor(userId: string): SyncBackend {
  return supabaseBackend(sb(), userId);
}

/** forge_records adapter for any Supabase client (exported so the live test uses exactly this code). */
export function supabaseBackend(c: SupabaseClient, userId: string): SyncBackend {
  return {
    async push(rows: RemoteRow[]) {
      const { error } = await c
        .from('forge_records')
        .upsert(
          rows.map((r) => ({ user_id: userId, table_name: r.table_name, record_id: r.record_id, payload: r.payload ?? {}, updated_at: r.updated_at, deleted_at: r.deleted_at })),
          { onConflict: 'user_id,table_name,record_id' },
        );
      if (error) throw new Error(error.message);
    },
    async pull(since, limit) {
      let q = c
        .from('forge_records')
        .select('table_name,record_id,payload,updated_at,deleted_at,server_updated_at')
        .eq('user_id', userId)
        .order('server_updated_at', { ascending: true })
        .limit(limit);
      if (since) q = q.gt('server_updated_at', since);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      // Keep the server's own cursor string (microsecond precision); normalise the record timestamps.
      return (data ?? []).map((r) => ({ ...r, updated_at: iso(r.updated_at), deleted_at: r.deleted_at ? iso(r.deleted_at) : null })) as RemoteRow[];
    },
  };
}

// ---- Status for the Settings screen ----
export type SyncState = 'disabled' | 'signed_out' | 'idle' | 'syncing' | 'error' | 'offline';
interface Status { state: SyncState; email: string | null; userId: string | null; lastSyncedAt: string | null; pending: number; error: string | null }
export const useSyncStatus = create<Status>(() => ({
  state: syncConfigured ? 'signed_out' : 'disabled', email: null, userId: null, lastSyncedAt: null, pending: 0, error: null,
}));
const set = (p: Partial<Status>) => useSyncStatus.setState(p);

async function refreshCounts() {
  set({ pending: await pendingCount(), lastSyncedAt: (await getMeta<string>('lastSyncedAt')) ?? null });
}

// ---- Sync runner with backoff ----
const BACKOFF_MS = [10_000, 30_000, 120_000, 300_000, 900_000];
let running: Promise<void> | null = null;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

/** Sync now if signed in. Never throws; problems show in the Cloud sync section only. */
export function syncNow(): Promise<void> {
  if (running) return running;
  running = (async () => {
    const { userId } = useSyncStatus.getState();
    if (!userId) return;
    if (!navigator.onLine) {
      set({ state: 'offline' });
      return;
    }
    clearTimeout(retryTimer);
    set({ state: 'syncing', error: null });
    try {
      await syncOnce(backendFor(userId), userId);
      failures = 0;
      set({ state: 'idle' });
    } catch (e) {
      failures++;
      set({ state: 'error', error: (e as Error).message || 'Sync failed' });
      retryTimer = setTimeout(() => void syncNow(), BACKOFF_MS[Math.min(failures - 1, BACKOFF_MS.length - 1)]);
    } finally {
      await refreshCounts().catch(() => {});
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

function scheduleSoon() {
  void refreshCounts();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void syncNow(), 5000);
}

let started = false;
/** Called once at app start: restores the session and wires up auto-sync. */
export async function startSync() {
  if (!syncConfigured || started) return;
  started = true;
  const { data } = await sb().auth.getSession();
  applySession(data.session?.user ?? null);
  sb().auth.onAuthStateChange((_event, session) => applySession(session?.user ?? null));
  onLocalChange(() => useSyncStatus.getState().userId && scheduleSoon());
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => useSyncStatus.getState().userId && set({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncNow());
  await refreshCounts();
  void syncNow();
}

function applySession(user: { id: string; email?: string } | null) {
  const prev = useSyncStatus.getState().userId;
  set({ userId: user?.id ?? null, email: user?.email ?? null, state: user ? 'idle' : 'signed_out', error: null });
  if (user && user.id !== prev) void syncNow();
}

// ---- Auth ----
export async function signUp(email: string, password: string): Promise<'signed_in' | 'confirm_email'> {
  const { data, error } = await sb().auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } });
  if (error) throw new Error(error.message);
  if (!data.session) return 'confirm_email';
  applySession(data.session.user);
  return 'signed_in';
}

export async function signIn(email: string, password: string) {
  const { data, error } = await sb().auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  applySession(data.user);
}

/** Signs out of the cloud. Data on this phone stays as it is. */
export async function signOut() {
  await syncNow().catch(() => {}); // last push before leaving
  await sb().auth.signOut();
  applySession(null);
}
