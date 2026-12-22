import { useLiveQuery } from 'dexie-react-hooks';
import { Flame } from 'lucide-react';
import { useState } from 'react';
import { ProgressBar } from '../../components/Controls';
import { toast } from '../../components/Feedback';
import { BottomSheet } from '../../components/Sheet';
import { db } from '../../db/db';
import { useProfile, useUnits } from '../../hooks/useData';
import { useToday } from '../../hooks/useToday';
import { NEED, measureExpenditure, planTarget } from '../../lib/energy';
import { fmtInt, fmtSigned } from '../../lib/format';
import { addDays } from '../../lib/stats';
import { toDispW, wUnit } from '../../lib/units';

/** Your real daily burn, measured from food logs and weigh-ins, with a one-tap target update. */
export function EnergyCard() {
  const today = useToday();
  const profile = useProfile();
  const units = useUnits();
  const [open, setOpen] = useState(false);
  const e = useLiveQuery(async () => {
    const from = addDays(today, -28);
    const [weights, logs] = await Promise.all([db.bodyWeights.where('date').aboveOrEqual(from).toArray(), db.foodLogs.where('date').aboveOrEqual(from).toArray()]);
    const byDay = new Map<string, number>();
    for (const l of logs) byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.calories);
    return measureExpenditure(weights.map((w) => ({ date: w.date, value: w.weight })), [...byDay].map(([date, value]) => ({ date, value })), today);
  }, [today]);
  if (!e || !profile) return null;
  const plan = planTarget(e, profile);

  if (!e.ready)
    return (
      <section className="card p-5">
        <h3 className="text-[18px] font-extrabold leading-tight">Your real calorie burn</h3>
        <p className="text-[14px] text-muted mt-1">Forge can measure this from your own logs instead of a formula. In the last 4 weeks you have:</p>
        <div className="mt-4 space-y-3">
          {([['Full days of food', e.foodDays, NEED.foodDays], ['Weigh-ins', e.weighIns, NEED.weighIns], ['Days from first to last weigh-in', e.spanDays, NEED.spanDays]] as const).map(([label, have, need]) => (
            <div key={label}>
              <div className="flex justify-between text-[14px]"><span>{label}</span><b className="tabular">{Math.min(have, need)} / {need}</b></div>
              <ProgressBar value={have} max={need} className="mt-1.5 !h-1.5" />
            </div>
          ))}
        </div>
      </section>
    );

  return (
    <section className="card p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-[18px] font-extrabold leading-tight">Your real calorie burn</h3>
          <div className="text-[13px] text-muted mt-0.5">Measured from the last 4 weeks of food and weight</div>
        </div>
        <Flame size={22} className="text-primary shrink-0" />
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="num text-[44px] font-extrabold tabular leading-none">{fmtInt(e.kcal!)}</span>
        <span className="text-muted font-semibold">± {fmtInt(e.margin!)} kcal a day</span>
      </div>
      <p className="text-[14px] text-muted mt-2">
        You ate about {fmtInt(e.avgIntake!)} kcal a day while your weight moved {fmtSigned(toDispW(e.ratePerWeek, units) ?? 0)} {wUnit(units)} a week.
      </p>
      {plan ? (
        <button className="btn-primary mt-4" onClick={() => setOpen(true)}>Set target to {fmtInt(plan.calories)} kcal</button>
      ) : (
        <p className="mt-3 text-[14px] font-semibold text-success">Your {fmtInt(profile.calorieTarget)} kcal target fits this. No change needed.</p>
      )}
      <BottomSheet open={open && !!plan} onClose={() => setOpen(false)} title="Update your target?">
        {plan && (
          <div className="space-y-4">
            <div className="card divide-y divide-line">
              {([['Calories', profile.calorieTarget, plan.calories, ''], ['Protein', profile.proteinG, plan.protein, ' g'], ['Carbs', profile.carbsG, plan.carbs, ' g'], ['Fat', profile.fatG, plan.fat, ' g']] as const).map(([label, a, b, u]) => (
                <div key={label} className="flex items-center px-4 py-3 text-[15px]">
                  <span className="flex-1 font-semibold">{label}</span>
                  <span className="text-muted tabular">{fmtInt(a)}{u}</span>
                  <span className="w-24 text-right font-extrabold tabular">{fmtInt(b)}{u}</span>
                </div>
              ))}
            </div>
            <p className="text-[14px] text-muted">This is an estimate, and food you didn't log makes your burn look lower than it is. Targets move by 300 kcal at most each time.</p>
            <button
              className="btn-primary"
              onClick={async () => {
                const old = { calorieTarget: profile.calorieTarget, carbsG: profile.carbsG, fatG: profile.fatG };
                await db.profile.update('me', { calorieTarget: plan.calories, carbsG: plan.carbs, fatG: plan.fat });
                setOpen(false);
                toast(`Target is now ${fmtInt(plan.calories)} kcal`, 'success', { label: 'Undo', run: () => db.profile.update('me', old) });
              }}
            >
              Update target
            </button>
          </div>
        )}
      </BottomSheet>
    </section>
  );
}
