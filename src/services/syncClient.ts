// Supabase side of cloud sync: auth, the forge_records adapter, status for the UI, and auto-sync scheduling.
// Loaded lazily (only when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY were set at build time).
import { createClient, isAuthError, type SupabaseClient } from '@supabase/supabase-js';
import { claim, createFor, databaseOf, isEmpty, ownerOf, resetThisDatabase, signedOutDatabase, switchTo, userData } from '../db/accounts';
import { toast } from '../components/Feedback';
import { activeDbName, db, onLocalChange } from '../db/db';
import { GOOGLE_PENDING, takeAuthReturn } from './authReturn';
import { getMeta, pendingCount, syncOnce, type RemoteRow, type SyncBackend } from './sync';
import { syncConfigured } from './syncEnv';
import { useSyncStatus } from './syncStatus';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const SESSION_KEY = 'forge.supabaseAuth';

let client: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (!syncConfigured) throw new Error('Cloud sync is not configured in this build.');
  client ??= createClient(URL!, ANON!, { auth: { persistSession: true, autoRefreshToken: true, storageKey: SESSION_KEY, detectSessionInUrl: false } });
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

const set = useSyncStatus.setState;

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
    const { userId, account } = useSyncStatus.getState();
    if (!userId || account !== 'ready') return;
    if (activeDbName() !== db.name) return location.reload(); // the account was changed in another tab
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

/** For a "Try again" button. Starts over if signing in never got as far as opening the account's database. */
export function retry() {
  if (useSyncStatus.getState().account === 'ready') void syncNow();
  else location.reload();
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
  try {
    await finishGoogle();
  } catch (e) {
    toast((e as Error).message, 'error');
  }
  const { data } = await sb().auth.getSession();
  await applySession(data.session?.user ?? null);
  set({ checked: true });
  sb().auth.onAuthStateChange((_event, session) => void applySession(session?.user ?? null));
  onLocalChange(() => useSyncStatus.getState().userId && scheduleSoon());
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => useSyncStatus.getState().userId && set({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncNow());
  await refreshCounts();
  void syncNow();
}

type User = { id: string; email?: string };
let deciding: { id: string; done: Promise<void> } | null = null;

/** Called for every session change (sign-in, restart, token refresh, sign-out). */
function applySession(user: User | null): Promise<void> {
  if (!user) {
    // Includes a session that expired by itself: the database stays open, so nothing disappears.
    deciding = null;
    set({ userId: null, email: null, state: 'signed_out', account: 'none', found: null, error: null });
    return Promise.resolve();
  }
  if (deciding?.id === user.id) return deciding.done;
  set({ userId: user.id, email: user.email ?? null, state: 'idle', account: 'checking', found: null, error: null });
  const done = openDatabaseFor(user).catch((e) => {
    if (deciding?.id === user.id) deciding = null; // try again on the next session event
    set({ state: 'error', error: (e as Error).message });
  });
  deciding = { id: user.id, done };
  return done;
}

const current = (user: User) => useSyncStatus.getState().userId === user.id;

/** Find the local database that belongs to `user`. Asks when this phone has data that belongs to nobody. */
async function openDatabaseFor(user: User) {
  const owner = await ownerOf();
  if (owner === user.id) return ready(user);
  const theirs = await databaseOf(user.id);
  const found = owner ? null : await userData();
  if (!current(user)) return;
  if (theirs) return switchTo(theirs, found && !isEmpty(found) ? 'Signed in. What was logged while signed out stays separate on this phone.' : 'Signed in');
  if (owner) return switchTo(await createFor(user.id), 'Signed in');
  if (isEmpty(found!)) {
    await claim(user.id);
    return ready(user);
  }
  set({ account: 'choose', found });
}

function ready(user: User) {
  if (!current(user)) return;
  set({ account: 'ready', found: null });
  void refreshCounts();
  void syncNow();
}

// ---- Answers to "Is the data on this phone yours?" ----
const pendingUser = (): User => {
  const { userId, email, account } = useSyncStatus.getState();
  if (!userId || account !== 'choose') throw new Error('Sign in again first.');
  return { id: userId, email: email ?? undefined };
};
export async function addToAccount() {
  const user = pendingUser();
  await claim(user.id);
  ready(user);
}
export async function keepSeparate() {
  await switchTo(await createFor(pendingUser().id), 'Signed in. The other data stays separate on this phone.');
}
export async function cancelSignIn() {
  await endSession();
}

// ---- Auth ----
const homeUrl = () => window.location.origin + import.meta.env.BASE_URL;

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  user_already_exists: 'There is already an account with this email. Sign in instead.',
  email_exists: 'There is already an account with this email. Sign in instead.',
  otp_expired: 'That code is wrong or has expired. Check it, or ask for a new one.',
  same_password: 'That is already your password. Choose a different one.',
  weak_password: 'That password is too easy to guess. Choose a longer one.',
  over_email_send_rate_limit: 'Too many emails in a short time. Wait a few minutes and try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes and try again.',
  email_address_not_authorized: "Forge can't send email to this address yet.",
  email_address_invalid: "That email address doesn't look right.",
};
function check(error: unknown) {
  if (!error) return;
  if (isAuthError(error)) {
    if (error.name === 'AuthRetryableFetchError') throw new Error("Couldn't connect. Check your internet and try again.");
    throw new Error((error.code && MESSAGES[error.code]) || error.message);
  }
  throw new Error((error as Error).message);
}

export async function signUp(email: string, password: string): Promise<'signed_in' | 'confirm_email'> {
  const { data, error } = await sb().auth.signUp({ email, password, options: { emailRedirectTo: homeUrl() } });
  check(error);
  if (!data.session) return 'confirm_email';
  await applySession(data.session.user);
  return 'signed_in';
}

/** Finish creating an account with the code from the email. */
export async function confirmSignUp(email: string, code: string) {
  const { data, error } = await sb().auth.verifyOtp({ email, token: code, type: 'signup' });
  check(error);
  await applySession(data.user);
}
export async function resendSignUpCode(email: string) {
  const { error } = await sb().auth.resend({ type: 'signup', email, options: { emailRedirectTo: homeUrl() } });
  check(error);
}

export async function signIn(email: string, password: string): Promise<'signed_in' | 'confirm_email'> {
  const { data, error } = await sb().auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed') return 'confirm_email';
  check(error);
  await applySession(data.user);
  return 'signed_in';
}

// ---- Google ----
let google: Promise<boolean> | null = null;
/** Whether Google sign-in is switched on in Supabase. The button stays hidden until it is. */
export function googleAvailable(): Promise<boolean> {
  google ??= fetch(`${URL}/auth/v1/settings`, { headers: { apikey: ANON! } })
    .then(async (r) => (r.ok ? !!(await r.json()).external?.google : Promise.reject(new Error(String(r.status)))))
    .catch(() => {
      google = null; // offline: ask again next time
      return false;
    });
  return google;
}

/** A separate client for the trip to Google: it uses PKCE, so a sign-in only completes on the phone that started it. */
const googleClient = () =>
  createClient(URL!, ANON!, { auth: { flowType: 'pkce', storageKey: 'forge.googleAuth', detectSessionInUrl: false, autoRefreshToken: false } });

/** Leaves the app for Google; finishGoogle picks up when it comes back. */
export async function signInWithGoogle() {
  if (!navigator.onLine) throw new Error("Couldn't connect. Check your internet and try again.");
  const { data, error } = await googleClient().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: homeUrl(), skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  check(error);
  localStorage.setItem(GOOGLE_PENDING, '1');
  location.assign(data.url!);
}

async function finishGoogle() {
  const back = takeAuthReturn('google');
  if (!back) return;
  try {
    const { data, error } = await googleClient().auth.exchangeCodeForSession(back.code);
    check(error);
    const { access_token, refresh_token } = data.session!;
    check((await sb().auth.setSession({ access_token, refresh_token })).error);
  } finally {
    for (const k of Object.keys(localStorage)) if (k.startsWith('forge.googleAuth')) localStorage.removeItem(k);
  }
}

// ---- Forgotten or changed password ----
// Uses its own client that remembers nothing, so resetting never changes who is signed in until it has worked.
let reset: SupabaseClient | null = null;
const resetClient = () => (reset ??= createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'forge.reset' } }));

export async function sendResetCode(email: string) {
  check((await resetClient().auth.resetPasswordForEmail(email, { redirectTo: homeUrl() })).error);
}
export async function verifyResetCode(email: string, code: string) {
  check((await resetClient().auth.verifyOtp({ email, token: code, type: 'recovery' })).error);
}
/** From the link in the email. Returns whose password it is. */
export async function openResetLink(accessToken: string, refreshToken: string): Promise<string> {
  const { data, error } = await resetClient().auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  check(error);
  return data.user?.email ?? '';
}
/** Supabase signs every other phone out when the password changes; their data stays on them. */
export async function saveNewPassword(password: string) {
  check((await resetClient().auth.updateUser({ password })).error);
  await atMost(3000, resetClient().auth.signOut({ scope: 'local' }));
  reset = null;
}

const atMost = (ms: number, p: Promise<unknown>) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

/** End the session on this phone only; other devices stay signed in. Works offline. */
async function endSession() {
  await atMost(4000, sb().auth.signOut({ scope: 'local' }));
  localStorage.removeItem(SESSION_KEY);
  await applySession(null);
}

/** Sign out. The account's database stays on this phone, closed, with anything not uploaded yet still queued. */
export async function signOut() {
  await atMost(8000, syncNow()); // last upload before leaving
  const next = await signedOutDatabase();
  await endSession();
  await switchTo(next, 'Signed out');
}

/** Delete the account and everything stored online, then this phone's copy. Needs internet. */
export async function deleteAccount() {
  if (!navigator.onLine) throw new Error('You need to be online to delete your account.');
  if (useSyncStatus.getState().account !== 'ready') throw new Error('Sign in first.');
  clearTimeout(debounceTimer);
  await running;
  const { error } = await sb().rpc('delete_my_account');
  if (error?.code === 'PGRST202') throw new Error("Deleting accounts isn't set up on the server yet.");
  check(error);
  await endSession();
  try {
    await resetThisDatabase('Your account was deleted');
  } catch {
    throw new Error("Your account is deleted, but this phone's copy isn't. Use Settings → Reset all data to remove it.");
  }
}
