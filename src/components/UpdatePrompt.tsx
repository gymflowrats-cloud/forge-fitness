import { Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CHECK_EVERY = 60 * 60 * 1000;

/** "Update ready" card. The new version waits until you tap Update, or until Forge is next fully closed. */
export function UpdatePrompt() {
  const reg = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const last = useRef(Date.now());
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_url, r) => { reg.current = r; },
  });
  // Installed apps are resumed far more often than reloaded, so look for updates on resume too.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last.current < CHECK_EVERY) return;
      last.current = Date.now();
      reg.current?.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  if (!ready || hidden) return null;
  return createPortal(
    <div role="status" className="fixed inset-x-0 z-[55] px-3 animate-fade-in" style={{ top: 'max(env(safe-area-inset-top), 12px)' }}>
      <div className="mx-auto max-w-md rounded-[22px] border border-line bg-card shadow-float p-3 flex items-center gap-3">
        <span className="h-11 w-11 shrink-0 rounded-[14px] bg-accent text-accent-ink flex items-center justify-center"><Download size={20} /></span>
        <div className="flex-1 min-w-0">
          <div className="font-extrabold leading-tight">Update ready</div>
          <div className="text-[13px] text-muted">Your data stays as it is</div>
        </div>
        <button className="btn-secondary !min-h-[44px]" disabled={busy} onClick={() => { setBusy(true); updateServiceWorker(true); }}>
          {busy ? 'Updating…' : 'Update'}
        </button>
        <button aria-label="Later" className="btn-ghost text-muted" onClick={() => setHidden(true)}><X size={20} /></button>
      </div>
    </div>,
    document.body,
  );
}
