import { useEffect, useRef, useState } from 'react';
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

/** A day picker's state: follows today across midnight, but stays put if the user picked another day. */
export function useSelectedDate(initial?: string | null): [string, (d: string) => void, string] {
  const today = useToday();
  const [date, setDate] = useState(initial ?? today);
  const prev = useRef(today);
  useEffect(() => {
    const was = prev.current;
    prev.current = today;
    if (was !== today) setDate((d) => (d === was ? today : d));
  }, [today]);
  return [date, setDate, today];
}
