import { useState } from 'react';
import { toast } from '../../components/Feedback';
import { BackHeader, Page } from '../../components/Layout';
import { resetThisDatabase } from '../../db/accounts';
import { cloudSignedIn } from '../../hooks/useReminders';

export default function ResetData() {
  const [text, setText] = useState('');
  return (
    <Page>
      <BackHeader title="Reset all data" />
      <div className="card p-5 space-y-4">
        <p className="text-[15px]">
          This permanently deletes <b>every workout, food log, body measurement, photo, chat and setting</b> you have on this phone. It cannot be undone. Export a backup first. Other accounts used on this phone aren't affected.
        </p>
        {cloudSignedIn() && <p className="text-[15px] text-muted">You'll be signed out. What's already synced stays in your account and comes back when you sign in again, except photos.</p>}
        <label className="block">
          <span className="label">Type DELETE to confirm</span>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoCapitalize="characters" />
        </label>
        <button
          className="btn-primary !bg-danger"
          disabled={text !== 'DELETE'}
          onClick={async () => {
            try {
              await resetThisDatabase();
            } catch (e) {
              toast(`Couldn't delete everything: ${(e as Error).message}`, 'error');
            }
          }}
        >
          Delete everything
        </button>
      </div>
    </Page>
  );
}
