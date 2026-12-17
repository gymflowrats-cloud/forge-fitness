import { Repeat, Route, Timer, Weight } from 'lucide-react';
import { Check, ChevronRight, Disc3, Link2, Minus, MoreHorizontal, NotebookPen, Plus, SkipForward, Sparkles, TrendingUp, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '../../components/Feedback';
import { celebrate } from '../../components/Celebrate';
import { db } from '../../db/db';
import { MUSCLE_LABELS } from '../../db/seedExercises';
import type { Exercise, ExerciseType, SessionExercise, SetType, WorkoutSet } from '../../db/types';
import { addSet, applyToOpenWorkingSets, toggleSetComplete, toggleSupersetWithNext, updateSet } from '../../db/workouts';
import { suggestNext } from '../../lib/progression';
import { PlateSheet } from './PlateSheet';
import { MorphButton } from '../../components/MorphButton';
import { MuscleTile } from '../../components/MuscleIcon';
import { HistoryChip } from './ExerciseHistory';
import { SetOptionsSheet } from './SetOptionsSheet';
import { fmtNum } from '../../lib/format';
import { dUnit, fromDispD, fromDispW, toDispD, toDispW, wUnit, type Units } from '../../lib/units';
import { describeSet, describeSets } from './describe';
import { useRestTimer, vibrate } from './restTimer';

const TYPE_LABEL: Record<SetType, string> = { working: 'Working set', warmup: 'Warm-up', drop: 'Drop set', failure: 'To failure' };

/** Big ± control (thumb-sized). Tap the number to type. */
function BigStepper({ label, unit, value, step, decimals = 1, onChange }: { label: string; unit: string; value: number | null; step: number; decimals?: number; onChange: (v: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const round = (n: number) => Math.round(n * 10 ** decimals) / 10 ** decimals;
  const bump = (d: number) => {
    vibrate(8);
    onChange(Math.max(0, round((value ?? 0) + d)));
  };
  const btn = 'h-[56px] w-10 shrink-0 rounded-full bg-white/[0.06] border border-line text-primary flex items-center justify-center active:scale-90 active:bg-primary/20 transition-transform';
  const UnitIcon = label === 'reps' ? Repeat : label === 'seconds' || label === 'minutes' ? Timer : label === 'distance' ? Route : Weight;
  return (
    <div className="min-w-0 rounded-[22px] bg-black/20 border border-line p-1 pt-2">
      <div className="text-[11px] font-bold text-muted uppercase tracking-wide text-center mb-1 flex items-center justify-center gap-1"><UnitIcon size={12} className="text-primary" /> {unit}</div>
      <div className="flex items-center gap-0.5">
        <button aria-label={`Decrease ${label}`} onClick={() => bump(-step)} className={btn}>
          <Minus size={24} strokeWidth={2.6} />
        </button>
        <div className="flex-1 min-w-0">
          {editing ? (
            <input
              autoFocus
              aria-label={label}
              inputMode={decimals ? 'decimal' : 'numeric'}
              value={text}
              onChange={(e) => /^\d*[.,]?\d*$/.test(e.target.value) && setText(e.target.value)}
              onBlur={() => {
                setEditing(false);
                const n = text.trim() === '' ? null : Number(text.replace(',', '.'));
                if (n == null || !Number.isNaN(n)) onChange(n == null ? null : round(n));
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="w-full h-[60px] rounded-[16px] bg-card border-2 border-primary text-center text-[30px] font-extrabold tabular outline-none"
            />
          ) : (
            <button
              aria-label={`${label}: ${value ?? 'empty'}. Tap to type`}
              onClick={() => {
                setText(value == null ? '' : String(value));
                setEditing(true);
              }}
              className={`num w-full h-[60px] rounded-[16px] active:bg-track leading-none font-extrabold tabular truncate ${(n => (n > 3 ? 'text-[24px]' : n === 3 ? 'text-[31px]' : 'text-[38px]'))(fmtNum(value ?? 0, decimals).length)}`}
            >
              {value == null ? '–' : fmtNum(value, decimals)}
            </button>
          )}
        </div>
        <button aria-label={`Increase ${label}`} onClick={() => bump(step)} className={btn}>
          <Plus size={24} strokeWidth={2.6} />
        </button>
      </div>
    </div>
  );
}

function SetEditor({ s, type, units, step }: { s: WorkoutSet; type: ExerciseType; units: Units; step: number }) {
  if (type === 'time') return <BigStepper label="seconds" unit="seconds" value={s.durationSec} step={15} decimals={0} onChange={(v) => updateSet(s.id, { durationSec: v })} />;
  if (type === 'cardio')
    return (
      <div className="grid grid-cols-2 gap-3">
        <BigStepper label="minutes" unit="minutes" value={s.durationSec != null ? Math.round(s.durationSec / 6) / 10 : null} step={1} onChange={(v) => updateSet(s.id, { durationSec: v == null ? null : Math.round(v * 60) })} />
        <BigStepper label="distance" unit={dUnit(units)} value={toDispD(s.distance, units)} step={0.1} decimals={2} onChange={(v) => updateSet(s.id, { distance: v == null ? null : fromDispD(v, units) })} />
      </div>
    );
  return (
    <div className="grid grid-cols-2 gap-3">
      <BigStepper
        label="weight"
        unit={type === 'bodyweight_reps' ? `+${wUnit(units)}` : wUnit(units)}
        value={toDispW(s.weight, units)}
        step={step}
        onChange={(v) => updateSet(s.id, { weight: v == null ? null : fromDispW(v, units) })}
      />
      <BigStepper label="reps" unit="reps" value={s.reps} step={1} decimals={0} onChange={(v) => updateSet(s.id, { reps: v })} />
    </div>
  );
}

export function FocusLogger({
  ses, sets, exMap, lastMap, units, step, onAddExercise, onFinish,
}: {
  ses: SessionExercise[];
  sets: WorkoutSet[];
  exMap: Map<string, Exercise>;
  lastMap: Map<string, WorkoutSet[]>;
  units: Units;
  step: number;
  onAddExercise: () => void;
  onFinish: () => void;
}) {
  const active = ses.filter((s) => !s.skipped);
  const setsOf = (id: string) => sets.filter((s) => s.sessionExerciseId === id).sort((a, b) => a.order - b.order);
  const hasOpen = (id: string) => setsOf(id).some((s) => !s.completed);
  const [viewId, setViewId] = useState<string | null>(null);
  const [selSetId, setSelSetId] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [pop, setPop] = useState(false);
  const [plates, setPlates] = useState(false);
  const [optsOpen, setOptsOpen] = useState(false);
  const startRest = useRestTimer((s) => s.start);
  const stripRef = useRef<HTMLDivElement>(null);

  const current = (viewId && active.find((s) => s.id === viewId)) || active.find((s) => hasOpen(s.id)) || null;
  const allDone = active.length > 0 && active.every((s) => !hasOpen(s.id));
  const exSets = current ? setsOf(current.id) : [];
  const sel = exSets.find((s) => s.id === selSetId) ?? exSets.find((s) => !s.completed) ?? exSets[exSets.length - 1] ?? null;
  const ex = current ? exMap.get(current.exerciseId) : undefined;
  const type = ex?.type ?? 'weight_reps';
  const last = current ? lastMap.get(current.exerciseId) ?? [] : [];
  const lastWorking = last.filter((s) => s.setType !== 'warmup');
  const selIdx = sel ? exSets.indexOf(sel) : -1;
  const workingIdx = sel ? exSets.slice(0, selIdx + 1).filter((x) => x.setType !== 'warmup').length - 1 : -1;
  const prevForSel = sel && sel.setType !== 'warmup' ? lastWorking[workingIdx] : undefined;
  const [note, setNote] = useState(current?.note ?? '');
  const liftType = type === 'weight_reps' || type === 'bodyweight_reps';
  const stepLb = fromDispW(step, units);
  const openWorking = exSets.filter((x) => !x.completed && x.setType !== 'warmup');
  const sugg = liftType && current && openWorking.length
    ? suggestNext(last, { repsMin: current.targetRepsMin, repsMax: current.targetRepsMax, stepLb, bodyweight: type === 'bodyweight_reps' })
    : null;
  const allWorking = exSets.filter((x) => x.setType !== 'warmup');
  const targetFor = (x: WorkoutSet) => sugg!.sets[Math.min(allWorking.indexOf(x), sugg!.sets.length - 1)]!;
  const suggApplied = !!sugg && openWorking.every((x) => Math.abs((x.weight ?? 0) - (targetFor(x).weight ?? 0)) < 0.01 && x.reps === targetFor(x).reps);
  const sugHead = sugg ? targetFor(openWorking[0]!) : null;
  const sugRest = sugg && openWorking.length > 1 && openWorking.slice(1).some((x) => { const t = targetFor(x); return t.weight !== sugHead!.weight || t.reps !== sugHead!.reps; })
    ? openWorking.slice(1).map((x) => describeSet({ ...x, ...targetFor(x) }, type, units)).join(', ')
    : null;
  const barbell = ex?.equipment === 'barbell';
  const group = current?.group ?? null;
  const groupMembers = group ? active.filter((x) => x.group === group) : [];

  useEffect(() => {
    setNote(current?.note ?? '');
    setNoteOpen(!!current?.note);
    stripRef.current?.querySelector(`[data-se="${current?.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function logSet() {
    if (!sel || !current) return;
    setPop(true);
    setTimeout(() => setPop(false), 250);
    if (sel.completed) {
      // already done: this button just confirms edits and moves on
      setSelSetId(null);
      return;
    }
    vibrate(15);
    const { isPR } = await toggleSetComplete(sel.id, true);
    if (isPR) {
      vibrate([30, 60, 30]);
      if (!(await celebrate('pr', ex?.name ?? 'New PR', describeSet({ ...sel, completed: true }, type, units)))) toast(`🏆 New PR on ${ex?.name}!`, 'success');
    }
    setSelSetId(null);
    const remaining = exSets.filter((x) => !x.completed && x.id !== sel.id);
    // Superset: hop to the next partner with open sets; rest only after the last partner of the round.
    if (groupMembers.length > 1) {
      const gi = groupMembers.findIndex((x) => x.id === current.id);
      const order = [...groupMembers.slice(gi + 1), ...groupMembers.slice(0, gi + 1)];
      const nextInGroup = order.find((x) => (x.id === current.id ? remaining.length > 0 : hasOpen(x.id)));
      if (nextInGroup) {
        const wrapped = groupMembers.indexOf(nextInGroup) <= gi;
        if (wrapped) startRest(current.restSec ?? 90, `next: ${exMap.get(nextInGroup.exerciseId)?.name}`);
        if (nextInGroup.id !== current.id) setTimeout(() => setViewId(nextInGroup.id), 950);
        return;
      }
    }
    if (remaining.length) startRest(current.restSec ?? 90, ex?.name);
    else {
      const idx = active.findIndex((x) => x.id === current.id);
      const next = [...active.slice(idx + 1), ...active.slice(0, idx)].find((x) => x.id !== current.id && hasOpen(x.id));
      startRest(current.restSec ?? 90, next ? `next: ${exMap.get(next.exerciseId)?.name}` : ex?.name);
      setTimeout(() => setViewId(next?.id ?? null), 950);
    }
  }

  if (!active.length) return null;

  return (
    <div className="space-y-3">
      {/* Exercise strip */}
      <div ref={stripRef} className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 py-0.5">
        {active.map((s) => {
          const list = setsOf(s.id);
          const done = list.filter((x) => x.completed).length;
          const complete = list.length > 0 && done === list.length;
          const on = current?.id === s.id;
          return (
            <button
              key={s.id}
              data-se={s.id}
              onClick={() => {
                setViewId(s.id);
                setSelSetId(null);
              }}
              className={`shrink-0 min-h-[48px] rounded-full pl-1.5 pr-3.5 border text-[14px] font-semibold flex items-center gap-2 transition-all duration-300 ${
                on ? 'bg-[linear-gradient(135deg,#F1FFC4,#D9FA79_45%,#B4E43A)] border-transparent text-[#11180A] shadow-[0_8px_20px_-8px_rgb(200_246_70/0.7)]' : complete ? 'bg-success/15 border-transparent text-success' : 'bg-card border-line'
              }`}
            >
              <MiniRing done={done} total={list.length} on={on} />
              {s.group && <Link2 size={14} className={on ? 'opacity-80' : 'text-accent'} aria-label="Superset" />}
              <span className="max-w-[130px] truncate">{exMap.get(s.exerciseId)?.name}</span>
            </button>
          );
        })}
        <button onClick={onAddExercise} aria-label="Add exercise" className="shrink-0 h-11 w-11 rounded-full border border-dashed border-line flex items-center justify-center text-muted">
          <Plus size={20} />
        </button>
      </div>

      {allDone && !viewId ? (
        <div className="card p-6 text-center">
          <div className="text-[44px]">🎉</div>
          <div className="text-[22px] font-extrabold">All sets done</div>
          <p className="text-muted mt-1">Great session. Wrap it up to see your summary.</p>
          <button className="btn-primary mt-5 !min-h-[60px] text-[18px]" onClick={onFinish}>Finish workout</button>
          <button className="btn-secondary w-full !rounded-btn min-h-[48px] mt-2" onClick={onAddExercise}><Plus size={18} /> Add another exercise</button>
        </div>
      ) : current && sel ? (
        <div key={current.id} className="card p-4 animate-fade-in">
          <div className="flex items-start gap-3">
            <MuscleTile muscle={ex?.primaryMuscle} />
            <div className="flex-1 min-w-0">
              <h3 className="text-[22px] font-extrabold leading-tight">{ex?.name}</h3>
              <div className="flex items-center gap-2 mt-1 flex-wrap text-[13px]">
                {ex && <span className="font-semibold rounded-full bg-soft text-primary px-2.5 py-0.5">{MUSCLE_LABELS[ex.primaryMuscle]}</span>}
                {current.isExtra && <span className="font-bold uppercase text-[11px] rounded-full bg-warn/15 text-warn px-2 py-0.5">Extra</span>}
                {groupMembers.length > 1 && (
                  <span className="font-bold text-[11px] rounded-full bg-accent/15 text-ink px-2 py-0.5 inline-flex items-center gap-1 text-left">
                    <Link2 size={12} /> Superset with {groupMembers.filter((x) => x.id !== current.id).map((x) => exMap.get(x.exerciseId)?.name).join(', ')}
                  </span>
                )}
                {current.targetRepsMin ? <span className="text-muted">Target {current.targetRepsMin === current.targetRepsMax || !current.targetRepsMax ? current.targetRepsMin : `${current.targetRepsMin}–${current.targetRepsMax}`} reps</span> : null}
              </div>
              <div className="text-[13px] text-muted mt-1 truncate">{last.length ? `Last time: ${describeSets(last, type, units)}` : 'First time — no history yet'}</div>
              <HistoryChip exercise={ex} units={units} />
            </div>
            <button
              aria-label={group ? 'Unlink superset' : 'Superset with next exercise'}
              className={`btn-ghost ${group ? 'text-accent' : 'text-muted'}`}
              onClick={async () => {
                const r = await toggleSupersetWithNext(current.id);
                if (r) toast(r, 'success');
              }}
            >
              <Link2 size={20} />
            </button>
            <button aria-label="Exercise note" className={`btn-ghost -mr-2 ${noteOpen ? 'text-primary' : 'text-muted'}`} onClick={() => setNoteOpen(!noteOpen)}>
              <NotebookPen size={20} />
            </button>
          </div>
          {noteOpen && (
            <input
              className="input !min-h-[44px] mt-3"
              placeholder="Note, e.g. seat height 4"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== current.note && db.sessionExercises.update(current.id, { note })}
            />
          )}

          {sugg && !suggApplied ? (
            <div className="mt-3 space-y-2">
              {sugg && sugHead && !suggApplied && (
                <div className="rounded-[20px] px-3.5 py-3 flex items-center gap-3 text-[#11180A] bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] shadow-[0_12px_28px_-14px_rgb(200_246_70/0.7)]">
                  <span className="h-10 w-10 shrink-0 rounded-full bg-[#11180A] text-[#D9FA79] flex items-center justify-center"><TrendingUp size={19} /></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider opacity-70"><Sparkles size={11} /> Coach tip</div>
                    <div className="font-extrabold text-[15px] tabular">
                      Try {sugHead.weight ? `${fmtNum(toDispW(sugHead.weight, units), 2)} ${wUnit(units)} × ` : ''}{sugHead.reps}
                      {!sugHead.weight ? ' reps' : ''}
                      {sugRest && <span className="font-semibold opacity-70 text-[13px]">, then {sugRest}</span>}
                    </div>
                    <div className="text-[12px] opacity-75 leading-snug">{sugg.reason}</div>
                  </div>
                  <button className="shrink-0 min-h-[40px] rounded-full bg-[#11180A] text-[#D9FA79] font-bold px-4 text-[14px]" onClick={() => applyToOpenWorkingSets(current.id, sugg.sets)}>
                    Apply
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {/* Set chips */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar mt-3 -mx-1 px-1 pt-1.5 pb-1">
            {exSets.map((s, i) => {
              const on = s.id === sel.id;
              const wi = exSets.slice(0, i + 1).filter((x) => x.setType !== 'warmup').length;
              return (
                <button
                  key={s.id}
                  onClick={() => setSelSetId(s.id)}
                  aria-label={`Set ${i + 1}${s.completed ? ' done' : ''}`}
                  className={`relative shrink-0 min-w-[66px] h-[58px] rounded-[18px] px-2.5 flex flex-col items-center justify-center gap-0.5 border transition-all duration-300 ${
                    s.completed ? 'bg-primary/[0.16] border-primary/40 text-ink' : on ? 'border-primary bg-card shadow-[0_0_0_3px_rgb(var(--c-primary)/0.18),0_0_22px_-6px_rgb(var(--c-primary)/0.7)] scale-[1.04]' : 'border-line bg-track/40 text-muted'
                  }`}
                >
                  <span className="flex items-center gap-1 text-[11px] font-bold">
                    {s.completed ? (
                      <span className="h-4 w-4 rounded-full bg-primary text-primary-ink flex items-center justify-center check-pop"><Check size={11} strokeWidth={3.5} /></span>
                    ) : on ? (
                      <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                    ) : null}
                    <span className="opacity-80">{s.setType === 'warmup' ? 'Warm' : s.setType === 'drop' ? 'Drop' : s.setType === 'failure' ? 'Fail' : `Set ${wi}`}</span>
                  </span>
                  <span className="text-[14px] font-extrabold tabular leading-tight">{describeSet(s, type, units)}</span>
                  {s.isPR && <Trophy size={14} className="absolute -top-1.5 -right-1.5 text-warn fill-warn" />}
                </button>
              );
            })}
            <button aria-label="Add set" onClick={() => addSet(current.id)} className="shrink-0 w-[58px] h-[58px] rounded-[18px] border border-dashed border-line text-muted flex items-center justify-center">
              <Plus size={20} />
            </button>
          </div>

          {/* Current set */}
          <div className="mt-2 flex items-center justify-between">
            <button
              className="text-[12px] font-bold text-muted min-h-[44px] flex items-center gap-1 whitespace-nowrap min-w-0"
              onClick={() => setOptsOpen(true)}
              aria-label="Set options: change type or delete"
            >
              SET {selIdx + 1} OF {exSets.length} · <span className={sel.setType === 'working' ? 'text-primary' : 'text-warn'}>{sel.setType === 'working' ? 'Normal' : TYPE_LABEL[sel.setType]}</span> <MoreHorizontal size={14} />
            </button>
            <div className="flex items-center gap-1.5">
            {barbell && (
              <button aria-label="Plate calculator" className="text-primary bg-soft rounded-full h-9 w-9 flex items-center justify-center" onClick={() => setPlates(true)}>
                <Disc3 size={18} />
              </button>
            )}
            {prevForSel && (
              <button
                className="text-[13px] font-semibold text-primary bg-soft rounded-full px-3 min-h-[36px]"
                onClick={() => updateSet(sel.id, { weight: prevForSel.weight, reps: prevForSel.reps, durationSec: prevForSel.durationSec, distance: prevForSel.distance })}
              >
                Last: {describeSet(prevForSel, type, units)}
              </button>
            )}
            </div>
          </div>
          <div className="mt-2">
            <SetEditor s={sel} type={type} units={units} step={step} />
          </div>

          <div className="mt-4">
            <MorphButton
              height={64}
              onClick={logSet}
              className={`text-[20px] ${sel.completed ? 'bg-success text-[#0B1A0E]' : 'text-[#11180A] bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] shadow-[0_14px_32px_-10px_rgb(200_246_70/0.75)] glow-breathe'} ${pop ? 'animate-pop' : ''}`}
            >
              <span className="h-9 w-9 rounded-full bg-[#11180A] text-[#D9FA79] flex items-center justify-center"><Check size={20} strokeWidth={3} /></span>
              {sel.completed ? 'Saved · next' : `Log set ${selIdx + 1}`}
            </MorphButton>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {sel.completed ? (
              <button className="min-h-[48px] rounded-full bg-white/[0.06] border border-line font-semibold flex items-center justify-center gap-1.5" onClick={() => toggleSetComplete(sel.id, false)}>
                <Undo2 size={18} /> Undo
              </button>
            ) : (
              <button
                className="min-h-[48px] rounded-full bg-white/[0.06] border border-line font-semibold flex items-center justify-center gap-1.5"
                onClick={async () => {
                  await db.sessionExercises.update(current.id, { skipped: true });
                  setViewId(null);
                  toast(`Skipped ${ex?.name}`, 'default', { label: 'Undo', run: () => db.sessionExercises.update(current.id, { skipped: false }) });
                }}
              >
                <SkipForward size={18} /> Skip
              </button>
            )}
            <button
              className="min-h-[48px] rounded-full bg-white/[0.06] border border-line font-semibold flex items-center justify-center gap-1.5"
              onClick={() => {
                const idx = active.findIndex((x) => x.id === current.id);
                const next = active[idx + 1] ?? active[0];
                setViewId(next?.id ?? null);
                setSelSetId(null);
              }}
            >
              Next <ChevronRight size={18} />
            </button>
          </div>
        </div>
      ) : null}
      <SetOptionsSheet set={optsOpen ? sel : null} title={`Set ${selIdx + 1} options`} onClose={() => { setOptsOpen(false); setSelSetId(null); }} />
      <PlateSheet
        open={plates}
        onClose={() => setPlates(false)}
        units={units}
        initial={sel ? toDispW(sel.weight, units) : null}
        onUse={(v) => sel && updateSet(sel.id, { weight: fromDispW(v, units) })}
      />
      {!allDone && (
        <button className="w-full min-h-[48px] rounded-btn border border-line bg-card font-bold flex items-center justify-center gap-2" onClick={onFinish}>
          Finish workout
        </button>
      )}
    </div>
  );
}

/** Tiny progress ring for the exercise strip: sets done out of total. */
function MiniRing({ done, total, on }: { done: number; total: number; on: boolean }) {
  const r = 14;
  const c = 2 * Math.PI * r;
  const p = total ? done / total : 0;
  const complete = total > 0 && done === total;
  return (
    <span className="relative h-9 w-9 shrink-0">
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke={on ? '#11180A' : 'rgb(var(--c-track))'} strokeOpacity={on ? 0.18 : 1} strokeWidth="3.5" />
        <circle cx="18" cy="18" r={r} fill="none" stroke={on ? '#11180A' : 'rgb(var(--c-primary))'} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold tabular">
        {complete ? <Check size={14} strokeWidth={3.5} /> : `${done}/${total}`}
      </span>
    </span>
  );
}
