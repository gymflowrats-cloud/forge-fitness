import { BellPlus, Timer, SkipForward } from 'lucide-react';
import { enableRestAlerts, pushStatus } from '../../services/push';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSettings } from '../../hooks/useData';
import { useNow } from '../../hooks/useNow';
import { fmtDuration } from '../../lib/format';
import { beep, useRestTimer, vibrate } from './restTimer';
import { toast } from '../../components/Feedback';

/** Sticky mini timer bar shown above the tab bar while resting. */
export function RestTimerBar() {
  const { endsAt, total, label, adjust, skip } = useRestTimer();
  const settings = useSettings();
  const now = useNow(250, !!endsAt);
  const fired = useRef<number | null>(null);
  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;

  useEffect(() => {
    if (endsAt && left === 0 && fired.current !== endsAt) {
      fired.current = endsAt;
      vibrate([250, 120, 250]);
      if (settings.restSound) beep();
      toast('Rest over — next set! 💪', 'success');
      skip();
    }
  }, [left, endsAt, skip, settings.restSound]);

  if (!endsAt) return null;
  const pct = total ? (1 - left / total) * 100 : 0;
  const r = 19;
  const circ = 2 * Math.PI * r;
  return createPortal(
    <div className="fixed inset-x-0 z-40 px-3 animate-slide-up" style={{ bottom: 'calc(max(env(safe-area-inset-bottom), 10px) + 80px)' }}>
      <div className="mx-auto max-w-md rounded-[26px] border border-line bg-card/85 backdrop-blur-2xl shadow-float">
        <div className="flex items-center gap-2 px-2.5 py-2">
          <div className="relative h-12 w-12 shrink-0">
            <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90">
              <circle cx="24" cy="24" r={r} fill="none" stroke="rgb(var(--c-track))" strokeWidth="4" />
              <circle cx="24" cy="24" r={r} fill="none" stroke="rgb(var(--c-primary))" strokeWidth="4" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset 250ms linear' }} />
            </svg>
            <Timer size={18} className="absolute inset-0 m-auto text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="num text-[24px] font-extrabold tabular leading-none">{fmtDuration(left)}</div>
            <div className="text-[12px] text-muted truncate">Rest{label ? ` · ${label}` : ''}</div>
          </div>
          {!settings.restAlerts && pushStatus() === 'ready' && (
            <button
              aria-label="Alert me when rest ends, even with the phone locked"
              className="h-11 w-11 rounded-full bg-primary text-primary-ink flex items-center justify-center shrink-0"
              onClick={() =>
                enableRestAlerts().then(
                  () => toast("Rest alerts on. Lock your phone and you'll be notified when rest ends.", 'success'),
                  (e: Error) => toast(e.message === 'denied' ? 'Notifications are blocked for Forge in your phone settings.' : "Couldn't turn on rest alerts", 'error'),
                )
              }
            >
              <BellPlus size={20} />
            </button>
          )}
          <button aria-label="Subtract 15 seconds" className="h-11 px-2.5 rounded-full bg-track font-bold text-[14px]" onClick={() => adjust(-15)}>−15</button>
          <button aria-label="Add 15 seconds" className="h-11 px-2.5 rounded-full bg-track font-bold text-[14px]" onClick={() => adjust(15)}>+15</button>
          <button aria-label="Skip rest" className="h-11 w-11 rounded-full bg-track flex items-center justify-center shrink-0" onClick={skip}>
            <SkipForward size={19} />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
