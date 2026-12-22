import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Repeat2, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SearchBox } from '../../components/ExercisePicker';
import { EmptyState, toast } from '../../components/Feedback';
import { BackHeader, Page } from '../../components/Layout';
import { ConfirmSheet, FullSheet } from '../../components/Sheet';
import { db } from '../../db/db';
import type { WorkoutSet } from '../../db/types';
import { repeatSession } from '../../db/workouts';
import { useUnits } from '../../hooks/useData';
import { useToday } from '../../hooks/useToday';
import { prettyDate } from '../../lib/dates';
import { fmtDuration, fmtInt, fmtNum } from '../../lib/format';
import { buildHistory, monthGrid, searchHistory, shiftMonth, type HistoryEntry } from '../../lib/history';
import { dUnit, toDispD, toDispW, wUnit, type Units } from '../../lib/units';

const PAGE = 30;

function setLabel(s: WorkoutSet, units: Units): string {
  const bits: string[] = [];
  if (s.weight) bits.push(`${fmtNum(toDispW(s.weight, units))} ${wUnit(units)}`);
  if (s.reps) bits.push(`${s.reps} rep${s.reps === 1 ? '' : 's'}`);
  if (s.durationSec) bits.push(fmtDuration(s.durationSec));
  if (s.distance) bits.push(`${fmtNum(toDispD(s.distance, units), 2)} ${dUnit(units)}`);
  return bits.join(' × ') || 'Done';
}

export default function History() {
  const nav = useNavigate();
  const units = useUnits();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<HistoryEntry | null>(null);
  const all = useLiveQuery(async () => {
    const [sessions, ses, sets, exercises] = await Promise.all([db.workoutSessions.toArray(), db.sessionExercises.toArray(), db.sets.filter((s) => s.completed).toArray(), db.exercises.toArray()]);
    return buildHistory(sessions, sets, new Map(ses.map((s) => [s.id, s.order])), new Map(exercises.map((e) => [e.id, e.name])));
  }, []);
  const trained = useMemo(() => {
    const m = new Map<string, boolean>(); // date → had a PR
    for (const e of all ?? []) m.set(e.date, m.get(e.date) || e.prs > 0);
    return m;
  }, [all]);
  if (!all) return <Page><BackHeader title="Workout history" /></Page>;

  const first = all[all.length - 1]?.date.slice(0, 7) ?? month;
  const searching = !!q.trim();
  const list = searching ? searchHistory(all, q) : all.filter((e) => (day ? e.date === day : e.date.startsWith(month)));
  const open = all.find((e) => e.id === openId) ?? null;
  const vol = (lb: number) => `${fmtInt(toDispW(lb, units) ?? 0)} ${wUnit(units)}`;
  const meta = (e: HistoryEntry) => [`${e.sets} sets`, e.volume > 0 && vol(e.volume), e.minutes && `${e.minutes} min`].filter(Boolean).join(' · ');
  const repeat = async (e: HistoryEntry, replace: boolean) => {
    const r = await repeatSession(e.id, today, replace);
    if (r === 'confirm') return setConfirm(e);
    if (typeof r === 'string') return toast(r === 'logged' ? "Today's workout already has logged sets, so it was left as it is." : 'That workout no longer exists.', 'error');
    toast(`${e.name} is ready for today`, 'success');
    nav('/today');
  };
  const go = (by: number) => { setMonth(shiftMonth(month, by)); setDay(null); };

  return (
    <Page>
      <BackHeader title="Workout history" />
      {all.length === 0 ? (
        <EmptyState icon={<CalendarDays size={30} />} title="No workouts yet" sub="Finished workouts show up here, with every set you logged." action={<button className="btn-primary" onClick={() => nav('/today')}>Go to today</button>} />
      ) : (
        <div className="space-y-4">
          <SearchBox value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} placeholder="Search exercises, workouts, notes" />
          {!searching && (
            <section className="card p-4">
              <div className="flex items-center justify-between">
                <button aria-label="Previous month" className="btn-ghost disabled:opacity-25" disabled={month <= first} onClick={() => go(-1)}><ChevronLeft size={22} /></button>
                <h2 className="font-extrabold text-[17px]">{prettyDate(`${month}-01`, 'MMMM yyyy')}</h2>
                <button aria-label="Next month" className="btn-ghost disabled:opacity-25" disabled={month >= today.slice(0, 7)} onClick={() => go(1)}><ChevronRight size={22} /></button>
              </div>
              <div className="grid grid-cols-7 gap-1 mt-1 text-center">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} aria-hidden className="text-[12px] font-bold text-muted py-1">{d}</span>)}
                {monthGrid(month).map((d, i) => {
                  if (!d) return <span key={`p${i}`} />;
                  const on = trained.has(d);
                  const label = `${prettyDate(d, 'd MMMM')}${on ? `, workout logged${trained.get(d) ? ' with a personal record' : ''}` : ''}`;
                  return (
                    <button
                      key={d}
                      disabled={!on}
                      aria-label={label}
                      aria-pressed={day === d}
                      onClick={() => setDay(day === d ? null : d)}
                      className={`relative h-11 rounded-xl text-[15px] tabular ${on ? 'bg-primary/20 text-ink font-extrabold' : 'text-muted'} ${day === d ? '!bg-primary !text-primary-ink' : ''} ${d === today ? 'ring-1 ring-primary' : ''}`}
                    >
                      {Number(d.slice(8))}
                      {trained.get(d) && <span aria-hidden className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-gold" />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center justify-between text-[13px] text-muted">
                <span>{[...trained.keys()].filter((d) => d.startsWith(month)).length} training days</span>
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-gold" /> Personal record</span>
              </div>
            </section>
          )}
          {searching && <div className="text-[14px] text-muted">{list.length} workout{list.length === 1 ? '' : 's'} found</div>}
          {day && !searching && <button className="text-[14px] font-bold text-primary min-h-[44px]" onClick={() => setDay(null)}>Show all of {prettyDate(day, 'MMMM')}</button>}
          {!list.length && !searching && <div className="card p-6 text-center text-muted">No workouts this month.</div>}
          <div className="space-y-2">
            {list.slice(0, limit).map((e) => (
              <button key={e.id} className="card w-full px-4 py-3.5 text-left active:scale-[0.99] transition-transform" onClick={() => setOpenId(e.id)}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-extrabold text-[17px] truncate">{e.name}</span>
                  <span className="text-[13px] text-muted shrink-0">{prettyDate(e.date, e.date.slice(0, 4) === today.slice(0, 4) ? 'EEE, d MMM' : 'd MMM yyyy')}</span>
                </div>
                <div className="text-[14px] text-muted mt-0.5 flex items-center gap-2">
                  <span className="truncate tabular">{meta(e)}</span>
                  {e.prs > 0 && <span className="shrink-0 inline-flex items-center gap-1 font-bold text-gold"><Trophy size={13} /> {e.prs}</span>}
                </div>
                <div className="text-[13px] text-muted truncate mt-1">{e.exercises.map((x) => x.name).join(', ')}</div>
              </button>
            ))}
          </div>
          {list.length > limit && <button className="btn-secondary w-full !rounded-btn min-h-[52px]" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
        </div>
      )}

      <FullSheet
        open={!!open}
        onClose={() => setOpenId(null)}
        title={open?.name ?? ''}
        footer={open && (
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button className="btn-secondary !rounded-btn min-h-[56px] px-5" onClick={() => nav(`/today?date=${open.date}&session=${open.id}`)}><Pencil size={18} /> Edit</button>
            <button
              className="btn-primary"
              onClick={() => repeat(open, false)}
            >
              <Repeat2 size={20} /> Do this today
            </button>
          </div>
        )}
      >
        {open && (
          <div className="space-y-4">
            <div>
              <div className="font-bold text-[17px]">{prettyDate(open.date, 'EEEE, d MMMM yyyy')}</div>
              <div className="text-muted tabular">{meta(open)}</div>
              {open.note && <p className="mt-2 text-[15px]">{open.note}</p>}
            </div>
            {open.exercises.map((x) => (
              <section key={x.id} className="card px-4 py-3">
                <h3 className="font-extrabold">{x.name}</h3>
                <ol className="mt-1.5 divide-y divide-line">
                  {x.sets.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-3 py-2 text-[15px]">
                      <span className="w-14 text-[13px] text-muted">{s.setType === 'warmup' ? 'Warm-up' : s.setType === 'drop' ? 'Drop' : `Set ${i + 1}`}</span>
                      <span className="font-bold tabular">{setLabel(s, units)}</span>
                      {s.isPR && <span className="ml-auto inline-flex items-center gap-1 text-[13px] font-bold text-gold"><Trophy size={14} /> PR</span>}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </FullSheet>
      <ConfirmSheet
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Replace today's workout?"
        message="You've already started or changed today's workout. Replacing it removes those changes, and you can't undo that."
        confirmLabel={`Replace with ${confirm?.name ?? ''}`}
        danger
        onConfirm={() => confirm && repeat(confirm, true)}
      />
    </Page>
  );
}
