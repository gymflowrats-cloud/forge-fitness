// Workout history: one entry per session with completed sets, newest first. Pure; weights in lb.
import { totalVolume } from './calc';

interface SessionIn { id: string; date: string; templateNameSnapshot: string; startedAt: string | null; endedAt: string | null; rating: number | null; note: string }
interface SetIn { sessionId: string; sessionExerciseId: string; exerciseId: string; order: number; weight: number | null; reps: number | null; completed: boolean; setType: string; isPR: boolean }

export interface HistoryEntry<S extends SetIn = SetIn> {
  id: string;
  date: string;
  name: string;
  minutes: number | null;
  volume: number;
  sets: number;
  prs: number;
  rating: number | null;
  note: string;
  exercises: { id: string; name: string; sets: S[] }[];
}

export function buildHistory<S extends SetIn>(sessions: SessionIn[], sets: S[], exerciseOrder: Map<string, number>, names: Map<string, string>): HistoryEntry<S>[] {
  const bySession = new Map<string, S[]>();
  for (const s of sets) if (s.completed) (bySession.get(s.sessionId) ?? bySession.set(s.sessionId, []).get(s.sessionId)!).push(s);
  return sessions
    .filter((s) => bySession.has(s.id))
    .map((s) => {
      const mine = bySession.get(s.id)!;
      const groups = new Map<string, S[]>();
      for (const x of mine) (groups.get(x.sessionExerciseId) ?? groups.set(x.sessionExerciseId, []).get(x.sessionExerciseId)!).push(x);
      const mins = s.startedAt && s.endedAt ? Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60000) : 0;
      return {
        id: s.id, date: s.date, name: s.templateNameSnapshot, minutes: mins > 0 && mins < 600 ? mins : null, volume: totalVolume(mine),
        sets: mine.length, prs: mine.filter((x) => x.isPR).length, rating: s.rating, note: s.note,
        exercises: [...groups].sort(([a], [b]) => (exerciseOrder.get(a) ?? 0) - (exerciseOrder.get(b) ?? 0))
          .map(([id, list]) => ({ id, name: names.get(list[0]!.exerciseId) ?? 'Deleted exercise', sets: list.sort((a, b) => a.order - b.order) })),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** Every word must appear in the workout name, an exercise name or the note. */
export function searchHistory<E extends HistoryEntry>(list: E[], query: string): E[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((e) => {
    const text = [e.name, e.note, ...e.exercises.map((x) => x.name)].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Calendar cells for a month (YYYY-MM), Monday first; null = padding. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
