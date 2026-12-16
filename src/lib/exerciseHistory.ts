// Per-exercise history and personal bests, for the in-workout history sheet. Pure; weights in lb.
import { e1rm } from './calc';

export interface HistSet {
  sessionId: string;
  date?: string;
  order: number;
  setType: string;
  weight: number | null;
  reps: number | null;
  durationSec: number | null;
  distance: number | null;
  completed: boolean;
  isPR: boolean;
}

export interface HistSession<S extends HistSet = HistSet> {
  sessionId: string;
  date: string;
  sets: S[];
  /** Best estimated 1RM that day (weighted lifts), else most reps / longest duration. */
  top: number;
  volume: number;
  hadPR: boolean;
}

export interface Bests<S extends HistSet = HistSet> {
  heaviest: S | null; // heaviest weight lifted for >= 1 rep
  bestE1rm: { set: S; value: number } | null;
  mostReps: S | null; // most reps in one set (any weight)
  longest: S | null; // time / cardio
  farthest: S | null; // cardio
  bestVolume: { date: string; value: number } | null;
  sessions: number;
  firstDate: string | null;
}

/** Completed, non-warm-up sets grouped by session, newest first. */
export function groupSessions<S extends HistSet>(sets: S[]): HistSession<S>[] {
  const by = new Map<string, S[]>();
  for (const s of sets) {
    if (!s.completed || s.setType === 'warmup') continue;
    by.set(s.sessionId, [...(by.get(s.sessionId) ?? []), s]);
  }
  return [...by].map(([sessionId, list]) => {
    const sorted = list.sort((a, b) => a.order - b.order);
    const top = Math.max(...sorted.map((s) => e1rm(s.weight ?? 0, s.reps ?? 0) || s.reps || s.durationSec || 0));
    const volume = sorted.reduce((a, s) => a + (s.weight ?? 0) * (s.reps ?? 0), 0);
    return { sessionId, date: sorted[0]!.date ?? '', sets: sorted, top, volume, hadPR: sorted.some((s) => s.isPR) };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function personalBests<S extends HistSet>(sessions: HistSession<S>[]): Bests<S> {
  const all = sessions.flatMap((s) => s.sets);
  const maxBy = (f: (s: S) => number) => all.reduce<S | null>((best, s) => (f(s) > 0 && (!best || f(s) > f(best)) ? s : best), null);
  const heaviest = maxBy((s) => ((s.reps ?? 0) >= 1 ? s.weight ?? 0 : 0));
  const e1 = maxBy((s) => e1rm(s.weight ?? 0, s.reps ?? 0));
  const vol = sessions.reduce<{ date: string; value: number } | null>((b, s) => (s.volume > 0 && (!b || s.volume > b.value) ? { date: s.date, value: s.volume } : b), null);
  return {
    heaviest,
    bestE1rm: e1 ? { set: e1, value: e1rm(e1.weight ?? 0, e1.reps ?? 0) } : null,
    mostReps: maxBy((s) => s.reps ?? 0),
    longest: maxBy((s) => s.durationSec ?? 0),
    farthest: maxBy((s) => s.distance ?? 0),
    bestVolume: vol,
    sessions: sessions.length,
    firstDate: sessions.length ? sessions[sessions.length - 1]!.date : null,
  };
}
