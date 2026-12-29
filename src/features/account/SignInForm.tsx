import { useEffect, useRef, useState } from 'react';
import { Field, SegmentedControl } from '../../components/Controls';
import { toast } from '../../components/Feedback';
import { MorphButton } from '../../components/MorphButton';
import { confirmSignUp, googleAvailable, resendSignUpCode, saveNewPassword, sendResetCode, signIn, signInWithGoogle, signUp, verifyResetCode } from '../../services/syncClient';
import { useSyncStatus } from '../../services/syncStatus';

export const LIME = 'bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] text-[#11180A] text-[17px] shadow-[0_14px_32px_-10px_rgb(200_246_70/0.75)]';
const LINK = 'min-h-[44px] px-2 font-semibold text-muted text-[14px]';

/** Run a button's work: problems show as a message, and the button goes back to normal. */
async function attempt(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    toast((e as Error).message, 'error');
    throw e;
  }
}
const okEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s.trim());
const need = (ok: boolean, message: string) => {
  if (!ok) throw new Error(message);
};

function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Email">
      <input className="input" type="email" autoComplete="email" autoCapitalize="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder="you@example.com" />
    </Field>
  );
}
export function PasswordField({ value, onChange, isNew }: { value: string; onChange: (v: string) => void; isNew?: boolean }) {
  return (
    <Field label={isNew ? 'New password' : 'Password'}>
      <input className="input" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder="At least 6 characters" />
    </Field>
  );
}
function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Code from the email">
      <input className="input tabular tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="123456" />
    </Field>
  );
}

/** Email a code, then choose a new password with it. Used for "Forgot password" and "Change password". */
export function ResetPassword({ initialEmail = '', fixedEmail, onDone, onBack }: { initialEmail?: string; fixedEmail?: boolean; onDone: () => void; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const verified = useRef(false); // a code works once, so don't send it again if only the password was refused
  const to = email.trim();

  const send = () =>
    attempt(async () => {
      need(okEmail(to), 'Enter your email address');
      await sendResetCode(to);
      verified.current = false;
      setCode('');
      setSent(true);
    });
  const save = () =>
    attempt(async () => {
      need(verified.current || code.length >= 6, 'Enter the code from the email');
      need(password.length >= 6, 'Choose a password of at least 6 characters');
      if (!verified.current) await verifyResetCode(to, code);
      verified.current = true;
      await saveNewPassword(password);
      await signIn(to, password);
      if (useSyncStatus.getState().account === 'ready') toast('Password changed', 'success');
      onDone();
    });

  if (!sent) {
    return (
      <div className="space-y-3">
        <p className="text-[15px] text-muted">{fixedEmail ? <>We'll email a code to <b className="text-ink break-all">{to}</b> to check it's you.</> : "Enter your email and we'll send you a code."}</p>
        {!fixedEmail && <EmailField value={email} onChange={setEmail} />}
        <MorphButton height={56} className={LIME} onClick={send}>Email me a code</MorphButton>
        <button className={`${LINK} w-full`} onClick={onBack}>{fixedEmail ? 'Cancel' : 'Back to sign in'}</button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[15px] text-muted">
        If <b className="text-ink break-all">{to}</b> has an account, an email is on its way. Check spam too. If it has a link and no code, open the link instead.
      </p>
      <CodeField value={code} onChange={setCode} />
      <PasswordField isNew value={password} onChange={setPassword} />
      <MorphButton height={56} className={LIME} onClick={save}>Save new password</MorphButton>
      <p className="text-[13px] text-muted">Your other phones will ask you to sign in again. Nothing on them is lost.</p>
      <div className="flex justify-between">
        <button className={LINK} onClick={onBack}>Cancel</button>
        <button className={LINK} onClick={() => setSent(false)}>Send a new code</button>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** Hidden until Google sign-in is switched on in Supabase. */
function GoogleButton() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void googleAvailable().then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  if (!on) return null;
  return (
    <>
      <button
        className="w-full min-h-[56px] rounded-[22px] bg-white text-[#1F1F1F] border border-[#747775] font-bold flex items-center justify-center gap-3 disabled:opacity-60"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          attempt(signInWithGoogle).catch(() => setBusy(false));
          setTimeout(() => setBusy(false), 8000); // came back without finishing
        }}
      >
        <GoogleMark /> Continue with Google
      </button>
      <div className="flex items-center gap-3 text-[13px] text-muted"><span className="flex-1 h-px bg-line" />or use your email<span className="flex-1 h-px bg-line" /></div>
    </>
  );
}

/** Sign in, create an account, or reset a password. Used on Settings → Cloud sync and on first launch. */
export function SignInForm({ onSignedIn, startMode = 'in' }: { onSignedIn?: () => void; startMode?: 'in' | 'up' }) {
  const [mode, setMode] = useState<'in' | 'up' | 'confirm' | 'forgot'>(startMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const to = email.trim();

  const done = () => {
    setPassword('');
    if (useSyncStatus.getState().account === 'ready') toast('Signed in. Syncing your data…', 'success');
    onSignedIn?.();
  };
  const submit = () =>
    attempt(async () => {
      need(okEmail(to) && password.length >= 6, 'Enter your email and a password of at least 6 characters');
      const result = mode === 'up' ? await signUp(to, password) : await signIn(to, password);
      if (result === 'signed_in') return done();
      setCode('');
      setMode('confirm');
    });
  const confirm = () =>
    attempt(async () => {
      need(code.length >= 6, 'Enter the code from the email');
      await confirmSignUp(to, code);
      done();
    });

  if (mode === 'forgot') return <ResetPassword initialEmail={to} onBack={() => setMode('in')} onDone={() => onSignedIn?.()} />;
  if (mode === 'confirm') {
    return (
      <div className="space-y-3">
        <p className="text-[15px] text-muted">
          Check <b className="text-ink break-all">{to}</b> for an email from Forge, and enter its code here. If it has a link and no code, open the link, then come back and sign in. No email? You may already have an account.
        </p>
        <CodeField value={code} onChange={setCode} />
        <MorphButton height={56} className={LIME} onClick={confirm}>Confirm email</MorphButton>
        <div className="flex justify-between">
          <button className={LINK} onClick={() => setMode('in')}>Back to sign in</button>
          <button className={LINK} onClick={() => attempt(() => resendSignUpCode(to)).then(() => toast('Email sent', 'success'), () => {})}>Send it again</button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <GoogleButton />
      <SegmentedControl size="sm" options={[{ value: 'in', label: 'Sign in' }, { value: 'up', label: 'Create account' }]} value={mode} onChange={setMode} />
      <EmailField value={email} onChange={setEmail} />
      <PasswordField key={mode} isNew={mode === 'up'} value={password} onChange={setPassword} />
      <MorphButton height={56} className={LIME} onClick={submit}>{mode === 'in' ? 'Sign in' : 'Create account'}</MorphButton>
      {mode === 'in' && <button className={`${LINK} w-full`} onClick={() => setMode('forgot')}>Forgot password?</button>}
    </div>
  );
}
