// The home dashboard shown on Today before a workout starts: greeting, activity rings, the workout hero,
// quick actions and the week strip. Once you tap Start, Today switches to the logger.
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, Bell, Check, Clock, Droplets, Dumbbell, Flame, Footprints, Repeat2, Scale, Sparkles, Utensils } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DumbbellArt, MoonArt } from '../../components/Art';
import { Avatar } from '../../components/Avatar';
import { CountUp } from '../../components/CountUp';
import { toast } from '../../components/Feedback';
import { db } from '../../db/db';
import { addWater, defaultMealForNow, sumLogs } from '../../db/food';
import { MUSCLE_LABELS } from '../../db/seedExercises';
import type { Exercise, Profile, SessionExercise, Template, WorkoutSession } from '../../db/types';
import { useSettings } from '../../hooks/useData';
import { useMounted } from '../../hooks/useMotion';
import { trainingStreak } from '../../lib/calc';
import { WEEKDAYS_SHORT, prettyDate, todayKey, weekdayOf } from '../../lib/dates';
import { addDays, mondayOf } from '../../lib/stats';

const RING = { workout: '#C8F646', food: '#FF8A5B', protein: '#4FE0C2' };

/** Three concentric, glowing rings that sweep in when the screen opens. */
function ActivityRings({ rings, size = 150 }: { rings: { pct: number; color: string }[]; size?: number }) {
  const mounted = useMounted();
  const stroke = 13;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden>
      {rings.map((r, i) => {
        const radius = size / 2 - stroke / 2 - i * (stroke + 4);
        const c = 2 * Math.PI * radius;
        const p = mounted ? Math.min(1, r.pct) : 0;
        return (
          <g key={i}>
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={r.color} strokeOpacity="0.16" strokeWidth={stroke} />
            <circle
              cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={r.color} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={c} strokeDashoffset={c * (1 - p)}
              style={{ transition: `stroke-dashoffset 1400ms cubic-bezier(.2,.8,.2,1) ${i * 160}ms`, filter: `drop-shadow(0 0 6px ${r.color}88)` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

function Greeting() {
  const h = new Date().getHours();
  return <>{h < 5 ? 'Late night grind' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}</>;
}

export function TodayHome({
  profile, session, ses, exMap, scheduledTemplate, templates, plannedSets, onStart, onSwitch, onPickDay,
}: {
  profile: Profile | undefined;
  session: WorkoutSession | undefined;
  ses: SessionExercise[];
  exMap: Map<string, Exercise>;
  scheduledTemplate: Template | undefined;
  templates: Template[];
  plannedSets: number;
  onStart: () => void;
  onSwitch: () => void;
  onPickDay: (d: string) => void;
}) {
  const nav = useNavigate();
  const settings = useSettings();
  const today = todayKey();

  const data = useLiveQuery(async () => {
    const monday = mondayOf(today);
    const from = addDays(today, -400);
    const [logs, wear, sessions, sets, schedule] = await Promise.all([
      db.foodLogs.where('date').equals(today).toArray(),
      db.wearableDays.get(today),
      db.workoutSessions.where('date').aboveOrEqual(from).toArray(),
      db.sets.where('date').aboveOrEqual(from).filter((s) => s.completed).toArray(),
      db.weekSchedule.toArray(),
    ]);
    const doneIds = new Set(sets.map((s) => s.sessionId));
    const trained = new Set(sessions.filter((s) => doneIds.has(s.id)).map((s) => s.date));
    const scheduled = new Set(schedule.filter((s) => s.templateId).map((s) => s.weekday));
    return {
      food: sumLogs(logs),
      steps: wear?.steps ?? null,
      trained,
      streak: trainingStreak(trained, (wd) => scheduled.has(wd), today),
      week: Array.from({ length: 7 }, (_, i) => addDays(monday, i)),
      scheduled,
    };
  }, [today]);

  const kcalGoal = profile?.calorieTarget ?? 2200;
  const proteinGoal = profile?.proteinG ?? 150;
  const eaten = data?.food.calories ?? 0;
  const protein = data?.food.protein ?? 0;
  const restDay = !session && !scheduledTemplate;
  const weekDone = data ? data.week.filter((d) => data.trained.has(d)).length : 0;
  const weekPlanned = data ? data.week.filter((d) => data.scheduled.has(weekdayOf(d))).length : 0;
  const active = ses.filter((s) => !s.skipped);
  const muscles = [...new Set(active.map((s) => exMap.get(s.exerciseId)?.primaryMuscle).filter(Boolean))].slice(0, 4) as string[];
  const minutes = Math.max(20, Math.round((plannedSets * 2.6) / 5) * 5);
  const name = session?.templateNameSnapshot ?? scheduledTemplate?.name ?? 'Rest';
  const firstName = (profile?.name ?? '').split(' ')[0];

  const actions = [
    { label: 'Log food', icon: Utensils, grad: 'from-[#FFB36B] to-[#E5602B]', run: () => nav(`/food?meal=${encodeURIComponent(defaultMealForNow(settings.meals))}`) },
    { label: 'Weight', icon: Scale, grad: 'from-[#7CC4FF] to-[#2D6FD6]', run: () => nav('/body') },
    { label: '+8 oz water', icon: Droplets, grad: 'from-[#6FF0E0] to-[#1C8E9E]', run: async () => { await addWater(today, 8); toast('Added 8 oz of water', 'success'); } },
    { label: 'Ask coach', icon: Sparkles, grad: 'from-[#E4FF8A] to-[#86B81A]', run: () => nav('/coach') },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <header className="flex items-center gap-3 pt-2">
        <button aria-label="Profile and settings" onClick={() => nav('/settings')}><Avatar size={52} /></button>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] text-muted"><Greeting /></div>
          <div className="text-[19px] font-extrabold truncate">{firstName || 'Athlete'}</div>
        </div>
        {!!data?.streak && (
          <div className="h-11 rounded-full pl-2.5 pr-3.5 flex items-center gap-1.5 bg-gradient-to-br from-[#FFB23E]/25 to-[#FF5A2C]/20 border border-[#FFB23E]/30 font-extrabold tabular">
            <Flame size={18} className="text-[#FFB23E] fill-[#FFB23E]/30" /> {data.streak}
          </div>
        )}
        <button aria-label="Notifications" className="h-11 w-11 rounded-full bg-card border border-line flex items-center justify-center" onClick={() => nav('/settings/reminders')}>
          <Bell size={20} />
        </button>
      </header>

      {/* Headline */}
      <h1 className="text-[38px] leading-[1.02] font-extrabold tracking-tight pt-1">
        {restDay ? 'Recover and' : 'Ready to crush'}
        <br />
        <span className="text-primary text-glow">{restDay ? 'recharge' : name}</span>
        {!restDay && <span> day</span>}
      </h1>
      <div className="text-[14px] text-muted -mt-2">{prettyDate(today, 'EEEE, d MMMM')}</div>

      {/* Activity rings */}
      <div className="card p-4 flex items-center gap-4">
        <ActivityRings
          rings={[
            { pct: weekPlanned ? weekDone / weekPlanned : weekDone ? 1 : 0, color: RING.workout },
            { pct: eaten / kcalGoal, color: RING.food },
            { pct: protein / proteinGoal, color: RING.protein },
          ]}
        />
        <div className="flex-1 min-w-0 space-y-2.5">
          <div>
            <div className="flex items-center gap-1.5 text-[12px] text-muted"><span className="h-2 w-2 rounded-full" style={{ background: RING.workout }} /> Workouts this week</div>
            <div className="font-extrabold text-[16px] leading-tight tabular">{weekDone} <span className="text-muted text-[13px] font-semibold">/ {weekPlanned || '–'}</span></div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[12px] text-muted"><span className="h-2 w-2 rounded-full" style={{ background: RING.food }} /> Calories</div>
            <div className="font-extrabold text-[16px] leading-tight tabular"><CountUp value={eaten} /> <span className="text-muted text-[13px] font-semibold">/ {kcalGoal.toLocaleString()}</span></div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[12px] text-muted"><span className="h-2 w-2 rounded-full" style={{ background: RING.protein }} /> Protein</div>
            <div className="font-extrabold text-[16px] leading-tight tabular"><CountUp value={protein} />g <span className="text-muted text-[13px] font-semibold">/ {proteinGoal}g</span></div>
          </div>
          {data?.steps != null && (
            <div className="flex items-center gap-1.5 text-[13px] text-muted"><Footprints size={14} /> <b className="text-ink tabular">{data.steps.toLocaleString()}</b> steps</div>
          )}
        </div>
      </div>

      {/* Workout hero */}
      <div className="relative overflow-hidden rounded-card hero-surface p-5 text-white">
        <div className="absolute -right-6 -top-4 opacity-95">{restDay ? <MoonArt size={150} /> : <DumbbellArt size={150} />}</div>
        <div className="relative max-w-[62%]">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider">
            <Dumbbell size={13} /> {restDay ? 'Rest day' : "Today's workout"}
          </div>
          <div className="text-[28px] font-extrabold leading-tight mt-2">{restDay ? 'Take it easy' : `${name} day`}</div>
          <div className="text-white/70 text-[14px] mt-0.5 flex items-center gap-2">
            {restDay ? 'Walk, stretch, eat your protein.' : <><span>{active.length} exercises</span><span className="h-1 w-1 rounded-full bg-white/40" /><Clock size={13} /> ~{minutes} min</>}
          </div>
        </div>
        {!restDay && muscles.length > 0 && (
          <div className="relative flex flex-wrap gap-1.5 mt-3">
            {muscles.map((m) => (
              <span key={m} className="rounded-full bg-white/10 border border-white/10 px-2.5 py-1 text-[12px] font-semibold">{MUSCLE_LABELS[m as keyof typeof MUSCLE_LABELS]}</span>
            ))}
          </div>
        )}
        {!restDay && active.length > 0 && (
          <div className="relative mt-4 space-y-1.5">
            {active.slice(0, 3).map((s, i) => (
              <div key={s.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.06] border border-white/[0.07] px-3 py-2">
                <span className="h-7 w-7 rounded-full bg-primary/20 text-primary text-[13px] font-extrabold flex items-center justify-center">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate font-semibold text-[15px]">{exMap.get(s.exerciseId)?.name}</span>
              </div>
            ))}
            {active.length > 3 && <div className="text-[13px] text-white/60 pl-1">+ {active.length - 3} more</div>}
          </div>
        )}
        <div className="relative flex gap-2 mt-5">
          <button
            className="flex-1 min-h-[56px] rounded-full font-extrabold text-[17px] flex items-center justify-center gap-2 text-primary-ink bg-[linear-gradient(180deg,#E2FF7A,#B6E536)] shadow-[0_12px_30px_-8px_rgb(200_246_70/0.7)] glow-breathe"
            onClick={restDay ? onSwitch : onStart}
          >
            {restDay ? 'Start a workout' : 'Start workout'} <span className="h-8 w-8 rounded-full bg-[#11180A] text-primary flex items-center justify-center"><ArrowRight size={18} /></span>
          </button>
          {!restDay && templates.length > 0 && (
            <button aria-label="Switch workout" className="h-14 w-14 rounded-full bg-white/10 border border-white/15 flex items-center justify-center" onClick={onSwitch}>
              <Repeat2 size={21} />
            </button>
          )}
        </div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-4 gap-2">
        {actions.map((a) => (
          <button key={a.label} onClick={a.run} className="flex flex-col items-center gap-1.5 py-1">
            <span className={`h-[58px] w-[58px] rounded-[20px] bg-gradient-to-br ${a.grad} text-white flex items-center justify-center shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_10px_22px_-10px_rgb(0_0_0/0.8)]`}>
              <a.icon size={24} strokeWidth={2.2} />
            </span>
            <span className="text-[12px] font-semibold text-muted">{a.label}</span>
          </button>
        ))}
      </div>

      {/* Week strip */}
      {data && (
        <div className="card p-3">
          <div className="flex items-center justify-between px-1 pb-2">
            <div className="font-extrabold">This week</div>
            <button className="text-[13px] font-bold text-primary min-h-[44px] -my-2.5" onClick={() => nav('/history')}>All workouts</button>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {data.week.map((d) => {
              const isT = d === today;
              const done = data.trained.has(d);
              const planned = data.scheduled.has(weekdayOf(d));
              return (
                <button key={d} onClick={() => onPickDay(d)} className={`flex flex-col items-center gap-1 rounded-2xl py-2 ${isT ? 'bg-primary text-primary-ink shadow-[0_8px_20px_-8px_rgb(200_246_70/0.7)]' : ''}`}>
                  <span className={`text-[11px] font-bold ${isT ? '' : 'text-muted'}`}>{WEEKDAYS_SHORT[weekdayOf(d)]!.slice(0, 1)}</span>
                  <span className="text-[16px] font-extrabold tabular">{Number(d.slice(8))}</span>
                  <span className={`h-5 w-5 rounded-full flex items-center justify-center ${done ? (isT ? 'bg-primary-ink text-primary' : 'bg-primary text-primary-ink') : planned ? (isT ? 'border-2 border-primary-ink/40' : 'border-2 border-line') : ''}`}>
                    {done && <Check size={12} strokeWidth={3.5} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
