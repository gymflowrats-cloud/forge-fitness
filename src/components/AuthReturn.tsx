import { Suspense, lazy, useEffect, useState } from 'react';
import { takeAuthReturn } from '../services/authReturn';
import { toast } from './Feedback';

const ResetLink = lazy(() => import('../features/account/ResetLink'));

/** Deals with arriving from a link in an email, or from a Google sign-in that didn't finish. */
export function AuthReturn() {
  const [recovery, setRecovery] = useState<{ accessToken: string; refreshToken: string } | null>(null);
  useEffect(() => {
    const failed = takeAuthReturn('error');
    if (failed) toast(failed.message, 'error');
    if (takeAuthReturn('confirmed')) toast('Email confirmed. Now sign in with your password.', 'success');
    const r = takeAuthReturn('recovery');
    if (r) setRecovery(r);
  }, []);
  if (!recovery) return null;
  return (
    <Suspense fallback={null}>
      <ResetLink {...recovery} onClose={() => setRecovery(null)} />
    </Suspense>
  );
}
