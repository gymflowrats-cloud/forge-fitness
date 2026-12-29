import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from '../../components/Feedback';
import { BackHeader, Page } from '../../components/Layout';
import { deleteAccount } from '../../services/syncClient';
import { useSyncStatus } from '../../services/syncStatus';

export default function DeleteAccount() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const { email, account } = useSyncStatus();
  return (
    <Page>
      <BackHeader title="Delete account" />
      <div className="card p-5 space-y-4">
        {account !== 'ready' && !busy ? (
          <p className="text-[15px]">Sign in to the account you want to delete first.</p>
        ) : (
          <>
            <p className="text-[15px]">
              This permanently deletes the account <b className="break-all">{email}</b>, <b>everything it has stored online</b>, and <b>its data and photos on this phone</b>. It cannot be undone.
            </p>
            <p className="text-[15px] text-muted">
              Want to keep a copy? <Link to="/settings/backup" className="font-bold text-ink underline">Export a backup</Link> first. Other phones signed in to this account are signed out within about an hour, but keep their own copy until it's removed there.
            </p>
            <label className="block">
              <span className="label">Type DELETE to confirm</span>
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoCapitalize="characters" autoComplete="off" />
            </label>
            <button
              className="btn-primary btn-danger"
              disabled={busy || text !== 'DELETE'}
              onClick={async () => {
                setBusy(true);
                try {
                  await deleteAccount();
                } catch (e) {
                  toast((e as Error).message, 'error');
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
          </>
        )}
      </div>
    </Page>
  );
}
