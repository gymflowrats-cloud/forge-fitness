import { useCallback, useEffect, useRef, useState } from 'react';
import { todayKey } from '../lib/dates';

/** Today's date key. Updates at midnight and when Forge returns to the foreground (phones suspend timers). */
export function useToday(): string {
  const [today, setToday] = useState(todayKey);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      setToday(todayKey());
      clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      timer = setTimeout(check, midnight - now.getTime() + 500);
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);
  return today;
}

/**
 * A day picker's state. Follows today across midnight unless the user picked another day. While `hold` is true
 * (a workout is running, a form is open) it waits, then moves on once that ends.
 */
export function useSelectedDate(opts: { initial?: string | null; hold?: boolean } = {}) {
  const today = useToday();
  const [date, set] = useState(opts.initial ?? today);
  const following = useRef(date === today);
  const setDate = useCallback((d: string) => {
    following.current = d === todayKey();
    set(d);
  }, []);
  const hold = !!opts.hold;
  useEffect(() => {
    if (following.current && !hold) set(today);
  }, [today, hold]);
  return { date, setDate, today, /** Still on yesterday only because of `hold`. */ held: following.current && date !== today };
}
