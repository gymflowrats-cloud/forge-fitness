import { daysBetween } from './dates';

/** The value logged nearest to `date`, if within `maxDays`. */
export function nearestWeight(weights: { date: string; weight: number }[], date: string, maxDays = 7): number | null {
  let best: { gap: number; weight: number } | null = null;
  for (const w of weights) {
    const gap = Math.abs(daysBetween(w.date, date));
    if (gap <= maxDays && (!best || gap < best.gap)) best = { gap, weight: w.weight };
  }
  return best?.weight ?? null;
}

/** "9 days", "6 weeks", "5 months" between two dates. */
export function spanLabel(a: string, b: string): string {
  const d = Math.abs(daysBetween(a, b));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (d === 0) return 'Same day';
  if (d < 14) return say(d, 'day');
  if (d < 90) return say(Math.round(d / 7), 'week');
  return say(Math.round(d / 30.44), 'month');
}
