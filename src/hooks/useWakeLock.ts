import { useEffect } from 'react';

/** Keep the screen on while `on` (a workout is running). Browsers drop the lock in the background, so re-take it. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const take = async () => {
      if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const l = await navigator.wakeLock.request('screen');
        if (stopped) l.release().catch(() => {});
        else lock = l;
      } catch {
        /* low battery or not allowed: the screen just sleeps as usual */
      }
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', take);
      lock?.release().catch(() => {});
    };
  }, [on]);
}
