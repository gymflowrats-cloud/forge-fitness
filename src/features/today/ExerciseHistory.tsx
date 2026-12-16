import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, History, Trophy } from 'lucide-react';
import { useState } from 'react';
import { BottomSheet } from '../../components/Sheet';
import { db } from '../../db/db';
import type { Exercise, WorkoutSet } from '../../db/types';
import { prettyDate, todayKey } from '../../lib/dates';
import { groupSessions, personalBests } from '../../lib/exerciseHistory';
import { fmtInt, fmtNum } from '../../lib/format';
import { lbToKg, toDispW, wUnit, type Units } from '../../lib/units';
import { describeSet } from './describe';

function useHistory(exerciseId: string | undefined) {
  return useLiveQuery(async () => {
    if (!exerciseId) return null;
    const sets = await db.sets.where('exerciseId').equals(exerciseId).toArray();
    const sessions = groupSessions(sets);
    return { sessions, bests: personalBests(sessions) };
  }, [exerciseId]);
}

const W = (lb: number, u: Units) => `${fmtNum(toDispW(lb, u) ?? 0)} ${wUnit(u)}`;

/** One-line summary of the all-time best that opens the full history. */
export function HistoryChip({ exercise, units }: { exercise: Exercise | undefined; units: Units }) {
  const h = useHistory(exercise?.id);
  const [open, setOpen] = useState(false);
  if (!exercise || !h || !h.sessions.length) return null;
  const type = exercise.type;
  const b = h.bests;
  const best =
    type === 'weight_reps' && b.heaviest ? `Best ${describeSet(b.heaviest as WorkoutSet, type, units)} ${wUnit(units)}`
    : type === 'bodyweight_reps' && b.mostReps ? `Best ${describeSet(b.mostReps as WorkoutSet, type, units)}`
    : (type === 'time' || type === 'cardio') && b.longest ? `Best ${describeSet(b.longest as WorkoutSet, type, units)}`
    : null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="mt-1.5 w-full min-h-[36px] rounded-full bg-gold/[0.12] px-3 flex items-center gap-2 text-left text-[13px]"
        aria-label={`Personal records and history for ${exercise.name}`}
      >
        <Trophy size={15} className="text-gold shrink-0" />
        <span className="font-bold tabular shrink-0">{best ?? 'Personal records'}</span>
        <span className="text-muted truncate min-w-0">· {h.sessions.length} session{h.sessions.length === 1 ? '' : 's'}</span>
        <span className="ml-auto flex items-center gap-0.5 font-semibold text-muted shrink-0"><History size={14} /> History <ChevronRight size={15} /></span>
      </button>
      <ExerciseHistorySheet open={open} onClose={() => setOpen(false)} exercise={exercise} units={units} />
    </>
  );
}

export function ExerciseHistorySheet({ open, onClose, exercise, units }: { open: boolean; onClose: () => void; exercise: Exercise; units: Units }) {
  const h = useHistory(open ? exercise.id : undefined);
  const type = exercise.type;
  const today = todayKey();
  const b = h?.bests;
  const lifts = type === 'weight_reps' || type === 'bodyweight_reps';

  const tiles: { label: string; value: string; sub?: string }[] = [];
  if (b) {
    if (type === 'weight_reps' && b.heaviest) tiles.push({ label: 'Heaviest', value: W(b.heaviest.weight ?? 0, units), sub: `× ${b.heaviest.reps} · ${prettyDate(b.heaviest.date ?? '', 'MMM d')}` });
    if (type === 'weight_reps' && b.bestE1rm) tiles.push({ label: 'Best est. 1-rep max', value: `${Math.round(toDispW(b.bestE1rm.value, units) ?? 0)} ${wUnit(units)}`, sub: `from ${describeSet(b.bestE1rm.set as WorkoutSet, type, units)}` });
    if (lifts && b.mostReps) tiles.push({ label: 'Most reps', value: `${b.mostReps.reps}`, sub: describeSet(b.mostReps as WorkoutSet, type, units) + (type === 'weight_reps' ? ` ${wUnit(units)}` : '') });
    if (type === 'weight_reps' && b.bestVolume) tiles.push({ label: 'Best session volume', value: `${fmtInt(units === 'metric' ? lbToKg(b.bestVolume.value) : b.bestVolume.value)} ${wUnit(units)}`, sub: prettyDate(b.bestVolume.date, 'MMM d') });
    if ((type === 'time' || type === 'cardio') && b.longest) tiles.push({ label: 'Longest', value: describeSet(b.longest as WorkoutSet, type, units), sub: prettyDate(b.longest.date ?? '', 'MMM d') });
    if (type === 'cardio' && b.farthest) tiles.push({ label: 'Farthest', value: describeSet(b.farthest as WorkoutSet, type, units) });
  }
  // Mini trend of each session's top effort (oldest → newest), last 12 sessions.
  const trend = (h?.sessions ?? []).slice(0, 12).reverse();
  const maxTop = Math.max(1, ...trend.map((s) => s.top));

  return (
    <BottomSheet open={open} onClose={onClose} title={exercise.name}>
      {!h ? null : !h.sessions.length ? (
        <div className="text-muted text-center py-8">No history yet. Log a set and it shows up here.</div>
      ) : (
        <div className="space-y-4">
          <div className="text-[13px] text-muted">
            {h.sessions.length} session{h.sessions.length === 1 ? '' : 's'} since {prettyDate(b!.firstDate!, 'MMM d, yyyy')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-2xl bg-gold/[0.1] p-3">
                <div className="text-[12px] text-muted flex items-center gap-1"><Trophy size={12} className="text-gold" /> {t.label}</div>
                <div className="num text-[24px] font-extrabold tabular leading-tight">{t.value}</div>
                {t.sub && <div className="text-[12px] text-muted truncate">{t.sub}</div>}
              </div>
            ))}
          </div>

          {trend.length > 1 && (
            <div>
              <div className="section-label mb-1.5">{lifts && type === 'weight_reps' ? 'Best est. 1RM per session' : 'Best per session'}</div>
              <div className="flex items-end gap-1 h-16">
                {trend.map((s) => (
                  <div key={s.sessionId} className="flex-1 flex flex-col justify-end h-full" title={prettyDate(s.date)}>
                    <div className={`rounded-t-md ${s.hadPR ? 'bg-gold' : 'bg-accent/60'}`} style={{ height: `${Math.max(8, (s.top / maxTop) * 100)}%` }} />
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[11px] text-muted mt-1">
                <span>{prettyDate(trend[0]!.date, 'MMM d')}</span>
                <span>{prettyDate(trend[trend.length - 1]!.date, 'MMM d')}</span>
              </div>
            </div>
          )}

          <div>
            <div className="section-label mb-1.5">All sessions</div>
            <div className="divide-y divide-line card overflow-hidden">
              {h.sessions.map((s) => (
                <div key={s.sessionId} className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{s.date === today ? 'Today' : prettyDate(s.date, 'EEE, MMM d')}</span>
                    {s.hadPR && <span className="text-[11px] font-bold rounded-full bg-gold/20 px-2 py-0.5 flex items-center gap-1"><Trophy size={11} className="text-gold" /> PR</span>}
                    {type === 'weight_reps' && s.volume > 0 && <span className="ml-auto text-[12px] text-muted tabular">{fmtInt(units === 'metric' ? lbToKg(s.volume) : s.volume)} {wUnit(units)}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {s.sets.map((x) => (
                      <span key={(x as WorkoutSet).id} className={`rounded-lg px-2 py-0.5 text-[13px] font-semibold tabular ${x.isPR ? 'bg-gold/20' : 'bg-track'}`}>
                        {describeSet(x as WorkoutSet, type, units)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
