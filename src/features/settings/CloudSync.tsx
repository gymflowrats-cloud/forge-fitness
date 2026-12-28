import { Cloud, CloudOff, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, SegmentedControl } from '../../components/Controls';
import { AlertRow, toast } from '../../components/Feedback';
import { BackHeader, Page } from '../../components/Layout';
import { MorphButton } from '../../components/MorphButton';
import { ConfirmSheet } from '../../components/Sheet';
import { signIn, signOut, signUp, startSync, syncNow } from '../../services/syncClient';
import { syncConfigured } from '../../services/syncEnv';
import { useSyncStatus } from '../../services/syncStatus';

const LIME = 'bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] text-[#11180A] text-[17px] shadow-[0_14px_32px_-10px_rgb(200_246_70/0.75)]';

function ago(iso: string | null) {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString();
}

/** Email + password sign in / create account. Used on Settings → Cloud sync and on onboarding. */
export function SignInForm({ onSignedIn, startMode = 'in' }: { onSignedIn?: () => void; startMode?: 'in' | 'up' }) {
  const [mode, setMode] = useState<'in' | 'up'>(startMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  async function submit() {
    if (!email.trim() || password.length < 6) {
      toast('Enter your email and a password of at least 6 characters', 'error');
      throw new Error('invalid');
    }
    try {
      if (mode === 'in') await signIn(email.trim(), password);
      else if ((await signUp(email.trim(), password)) === 'confirm_email') {
        toast('Check your email to confirm the account, then sign in.', 'success');
        setMode('in');
        return;
      }
      setPassword('');
      if (useSyncStatus.getState().account === 'ready') toast('Signed in. Syncing your data…', 'success');
      onSignedIn?.();
    } catch (e) {
      toast((e as Error).message, 'error');
      throw e;
    }
  }

  return (
    <div className="space-y-3">
      <SegmentedControl size="sm" options={[{ value: 'in', label: 'Sign in' }, { value: 'up', label: 'Create account' }]} value={mode} onChange={setMode} />
      <Field label="Email">
        <input className="input" type="email" autoComplete="email" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      </Field>
      <Field label="Password">
        <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
      </Field>
      <MorphButton height={56} className={LIME} onClick={submit}>{mode === 'in' ? 'Sign in' : 'Create account'}</MorphButton>
    </div>
  );
}

export default function CloudSync() {
  const st = useSyncStatus();
  const [, tick] = useState(0);
  const [leaving, setLeaving] = useState(false);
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
      </div>
    </Page>
  );
}
