import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from '../../components/Feedback';
import { MorphButton } from '../../components/MorphButton';
import { BottomSheet } from '../../components/Sheet';
import { openResetLink, saveNewPassword } from '../../services/syncClient';
import { LIME, PasswordField } from './SignInForm';

/** Opened from the link in a password email. On iPhone that is Safari, not the installed app, so it signs nobody in here. */
export default function ResetLink({ accessToken, refreshToken, onClose }: { accessToken: string; refreshToken: string; onClose: () => void }) {
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    openResetLink(accessToken, refreshToken).then(setEmail, (e) => {
      toast((e as Error).message, 'error');
      onClose();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = async () => {
    try {
      if (password.length < 6) throw new Error('Choose a password of at least 6 characters');
      await saveNewPassword(password);
    } catch (e) {
      toast((e as Error).message, 'error');
      throw e;
    }
  };
  return (
    <BottomSheet open onClose={onClose} title={saved ? 'Password changed' : 'Choose a new password'}>
      {saved ? (
        <div className="space-y-4">
          <p className="text-[15px] text-muted">Open Forge the way you normally do and sign in with your new password.</p>
          <button className="btn-primary" onClick={onClose}>OK</button>
        </div>
      ) : email === null ? (
        <div className="py-8 flex justify-center"><Loader2 className="animate-spin" /></div>
      ) : (
        <div className="space-y-3">
          <p className="text-[15px] text-muted">For <b className="text-ink break-all">{email}</b></p>
          <PasswordField isNew value={password} onChange={setPassword} />
          <MorphButton height={56} className={LIME} onClick={save} afterDone={() => setSaved(true)}>Save new password</MorphButton>
        </div>
      )}
    </BottomSheet>
  );
}
