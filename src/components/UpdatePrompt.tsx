import { Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CHECK_EVERY = 60 * 1000;
const SHOW = 'forge:show-update';
let found = false; // an update was offered and not taken yet

/** For the button in Settings. 'ready' also brings back the card if it was dismissed. */
export async function checkForUpdate(): Promise<'ready' | 'latest' | 'offline'> {
  const r = await navigator.serviceWorker?.getRegistration();
  if (!r) return 'latest'; // not installed as an app (e.g. local development): every load is current
  try {
    await r.update();
  } catch {
    if (!r.waiting) return 'offline';
  }
  if (!r.waiting && !r.installing && !found) return 'latest';
  window.dispatchEvent(new Event(SHOW));
  return 'ready';
}

/** "Update ready" card. The new version waits until you tap Update, or until Forge is next fully closed. */
export function UpdatePrompt() {
  const reg = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const last = useRef(Date.now());
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_url, r) => { reg.current = r; },
  });
  useEffect(() => {
    const show = () => setHidden(false);
    window.addEventListener(SHOW, show);
    return () => window.removeEventListener(SHOW, show);
  }, []);
  // "Closing" an installed app usually only pauses it, so look for updates each time it comes back too.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last.current < CHECK_EVERY) return;
      last.current = Date.now();
      reg.current?.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  if (ready) found = true;
  const update = async () => {
    setBusy(true);
    const r = await navigator.serviceWorker.getRegistration().catch(() => undefined);
    // Nothing waiting means the new version is already active (e.g. on a first visit): a reload is all it needs.
    if (!r?.waiting) return location.reload();
    void updateServiceWorker(true); // reloads once the new version takes over
    setTimeout(() => location.reload(), 4000); // in case the browser never reports that
  };
  if (!ready || hidden) return null;
  return createPortal(
    <div role="status" className="fixed inset-x-0 z-[55] px-3 animate-fade-in" style={{ top: 'max(env(safe-area-inset-top), 12px)' }}>
      <div className="mx-auto max-w-md rounded-[22px] border border-line bg-card shadow-float p-3 flex items-center gap-3">
        <span className="h-11 w-11 shrink-0 rounded-[14px] bg-accent text-accent-ink flex items-center justify-center"><Download size={20} /></span>
        <div className="flex-1 min-w-0">
          <div className="font-extrabold leading-tight">Update ready</div>
          <div className="text-[13px] text-muted">Your data stays as it is</div>
        </div>
        <button className="btn-secondary !min-h-[44px]" disabled={busy} onClick={update}>
          {busy ? 'Updating…' : 'Update'}
        </button>
        <button aria-label="Later" className="btn-ghost text-muted" onClick={() => setHidden(true)}><X size={20} /></button>
      </div>
    </div>,
    document.body,
  );
}
