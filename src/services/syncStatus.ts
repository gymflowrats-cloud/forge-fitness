// Sign-in and sync status for the screens. Separate from syncClient so screens don't load the Supabase library.
import { create } from 'zustand';
import type { LocalData } from '../db/accounts';
import { syncConfigured } from './syncEnv';

export type SyncState = 'disabled' | 'signed_out' | 'idle' | 'syncing' | 'error' | 'offline';
/**
 * none: signed out. checking: working out which local database is theirs. choose: this phone has data without an
 * account, so ask. ready: the open database is theirs. Nothing syncs unless ready.
 */
export type AccountState = 'none' | 'checking' | 'choose' | 'ready';
interface Status {
  state: SyncState;
  account: AccountState;
  /** The stored session has been read (before that, "signed out" isn't known yet). */
  checked: boolean;
  found: LocalData | null;
  email: string | null;
  userId: string | null;
  lastSyncedAt: string | null;
  pending: number;
  error: string | null;
}
export const useSyncStatus = create<Status>(() => ({
  state: syncConfigured ? 'signed_out' : 'disabled', account: 'none', checked: false, found: null, email: null, userId: null, lastSyncedAt: null, pending: 0, error: null,
}));
