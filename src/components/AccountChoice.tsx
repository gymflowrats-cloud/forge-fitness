import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { LocalData } from '../db/accounts';
import { useSyncStatus } from '../services/syncStatus';
import { toast } from './Feedback';
import { BottomSheet } from './Sheet';

const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);
function describe(d: LocalData) {
  const parts = [count(d.workouts, 'workout', 'workouts'), count(d.meals, 'food entry', 'food entries')].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'some saved details';
}

/** Shown after signing in on a phone that already has data without an account. Nothing uploads until it's answered. */
export function AccountChoice() {
  const { account, found, email } = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const run = async (what: 'addToAccount' | 'keepSeparate' | 'cancelSignIn') => {
    if (busy) return;
    setBusy(true);
    try {
      await (await import('../services/syncClient'))[what]();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet open={account === 'choose' && !!found} onClose={() => run('cancelSignIn')} title="Is the data on this phone yours?">
      {found && (
        <div className="space-y-3">
          <p className="text-[15px] text-muted">
            This phone has {describe(found)} that {found.workouts + found.meals === 1 ? "isn't" : "aren't"} in any account. You're signing in as <b className="text-ink break-all">{email}</b>.
          </p>
          <button className="btn-primary min-h-[56px]" disabled={busy} onClick={() => run('addToAccount')}>
            {busy ? <Loader2 className="animate-spin" /> : "It's mine, add it to my account"}
          </button>
          <button className="btn-secondary w-full min-h-[56px]" disabled={busy} onClick={() => run('keepSeparate')}>
            It's not mine, keep it separate
          </button>
          <p className="text-[13px] text-muted">Kept separate, it stays on this phone and shows when nobody is signed in.</p>
          <button className="w-full min-h-[48px] font-semibold text-muted" disabled={busy} onClick={() => run('cancelSignIn')}>Cancel sign-in</button>
        </div>
      )}
    </BottomSheet>
  );
}
