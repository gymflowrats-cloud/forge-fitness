import { Cloud, CloudOff, KeyRound, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertRow, toast } from '../../components/Feedback';
import { BackHeader, Page } from '../../components/Layout';
import { MorphButton } from '../../components/MorphButton';
import { BottomSheet, ConfirmSheet } from '../../components/Sheet';
import { signOut, startSync, syncNow } from '../../services/syncClient';
import { syncConfigured } from '../../services/syncEnv';
import { useSyncStatus } from '../../services/syncStatus';
import { LIME, ResetPassword, SignInForm } from '../account/SignInForm';

function ago(iso: string | null) {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString();
}

export default function CloudSync() {
  const st = useSyncStatus();
  const [, tick] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    void startSync();
    const t = setInterval(() => tick((n) => n + 1), 30_000); // keep "x min ago" fresh
    return () => clearInterval(t);
  }, []);

  if (!syncConfigured) {
    return (
      <Page>
        <BackHeader title="Cloud sync" />
        <div className="card p-5 text-muted">Cloud sync isn't set up in this version of the app.</div>
      </Page>
    );
  }

  const signedIn = !!st.userId;
  const label = { disabled: 'Off', signed_out: 'Signed out', idle: 'Up to date', syncing: 'Syncing…', error: 'Problem syncing', offline: 'Offline. Will sync when back online' }[st.state];

  return (
    <Page>
      <BackHeader title="Cloud sync" />
      <div className="space-y-4">
        <div className="rounded-card p-5 text-white hero-surface shadow-float">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-[16px] bg-white text-[rgb(var(--c-hero-to))] flex items-center justify-center">
              {signedIn ? <Cloud size={24} /> : <CloudOff size={24} />}
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-[18px] truncate">{signedIn ? st.email : 'Not signed in'}</div>
              <div className="text-white/75 text-[13px]">{signedIn ? label : 'Back up and sync your data across devices'}</div>
            </div>
          </div>
          {signedIn && (
            <div className="grid grid-cols-2 gap-2 mt-4 text-[13px]">
              <div className="rounded-2xl bg-white/10 px-3 py-2"><div className="text-white/60">Last synced</div><div className="font-bold">{ago(st.lastSyncedAt)}</div></div>
              <div className="rounded-2xl bg-white/10 px-3 py-2"><div className="text-white/60">Changes waiting</div><div className="font-bold tabular">{st.pending}</div></div>
            </div>
          )}
        </div>

        {st.error && signedIn && (
          <AlertRow tone="danger">
            <div className="font-bold mb-0.5">Last sync didn't finish</div>
            <div className="text-[13px] break-words">{st.error}. Forge retries automatically; your data is safe on this phone.</div>
          </AlertRow>
        )}

        {signedIn ? (
          <>
            <MorphButton height={56} className={LIME} onClick={() => syncNow()}>
              <RefreshCw size={18} /> Sync now
            </MorphButton>
            <button
              className="w-full min-h-[52px] rounded-full bg-white/[0.06] border border-line font-semibold flex items-center justify-center gap-2"
              onClick={() => setLeaving(true)}
            >
              <LogOut size={18} /> Sign out
            </button>
            <button
              className="w-full min-h-[52px] rounded-full bg-white/[0.06] border border-line font-semibold flex items-center justify-center gap-2"
              onClick={() => setChanging(true)}
            >
              <KeyRound size={18} /> Change password
            </button>
            <BottomSheet open={changing} onClose={() => setChanging(false)} title="Change password">
              <ResetPassword initialEmail={st.email ?? ''} fixedEmail onBack={() => setChanging(false)} onDone={() => setChanging(false)} />
            </BottomSheet>
            <ConfirmSheet
              open={leaving}
              onClose={() => setLeaving(false)}
              title="Sign out on this phone?"
              message={
                <>
                  Your data won't show here until you sign in again, which needs internet. Nothing is deleted.
                  {st.pending > 0 && <b className="block mt-2 text-ink">{st.pending} {st.pending === 1 ? "change hasn't" : "changes haven't"} uploaded yet. If that can't finish now, {st.pending === 1 ? 'it stays' : 'they stay'} on this phone and will upload next time you sign in here.</b>}
                </>
              }
              confirmLabel="Sign out"
              onConfirm={() => signOut().catch((e) => toast(`Couldn't sign out: ${(e as Error).message}`, 'error'))}
            />
          </>
        ) : (
          <div className="card p-4">
            <SignInForm />
          </div>
        )}

        <div className="text-[12px] text-muted space-y-1.5 px-1">
          <p>Forge works fully offline; sync runs in the background when you're online. Each account has its own separate data on this phone.</p>
          <p>If the same item is changed on two devices, the most recent change wins. Photos and secrets (like your Gemini key) stay on this phone.</p>
        </div>
        {signedIn && <Link to="/settings/delete-account" className="flex min-h-[48px] items-center justify-center font-semibold text-danger">Delete account</Link>}
      </div>
    </Page>
  );
}
