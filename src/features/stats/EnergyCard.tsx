import { useLiveQuery } from 'dexie-react-hooks';
import { Flame } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ProgressBar } from '../../components/Controls';
import { toast } from '../../components/Feedback';
import { BottomSheet } from '../../components/Sheet';
import { db } from '../../db/db';
import { setSetting } from '../../db/settings';
import { useProfile, useSettings, useUnits } from '../../hooks/useData';
import { useToday } from '../../hooks/useToday';
import { NEED, WAIT_DAYS, measureBurn, planTarget } from '../../lib/energy';
import { fmtInt, fmtSigned } from '../../lib/format';
import { addDays } from '../../lib/stats';
import { prettyDate } from '../../lib/dates';
import { toDispW, wUnit } from '../../lib/units';

/** Your real daily burn, measured from food logs and weigh-ins, with a one-tap target update. */
export function EnergyCard() {
  const today = useToday();
  const profile = useProfile();
  const units = useUnits();
  const { lowFoodDays, targetChangedOn } = useSettings();
  const [open, setOpen] = useState(false);
  const e = useLiveQuery(async () => {
    if (!profile) return undefined;
    const from = addDays(today, -28);
    const [weights, logs] = await Promise.all([db.bodyWeights.where('date').aboveOrEqual(from).toArray(), db.foodLogs.where('date').aboveOrEqual(from).toArray()]);
    const byDay = new Map<string, number>();
    for (const l of logs) byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.calories);
    return measureBurn(weights.map((w) => ({ date: w.date, value: w.weight })), [...byDay].map(([date, value]) => ({ date, value })), today, profile, lowFoodDays);
  }, [today, profile, lowFoodDays]);
  if (!e || !profile) return null;

  const answer = lowFoodDays && (
    <p className="mt-3 text-[13px] text-muted">
      Very low days are {lowFoodDays === 'eaten' ? 'counted as eaten' : 'left out as missing food'}.{' '}
      <button className="font-bold text-primary min-h-[44px] px-1" onClick={() => setSetting('lowFoodDays', null)}>Change</button>
    </p>
  );

  if (e.state === 'collecting')
    return (
      <Shell text="Forge can estimate this from your own logs instead of a formula. In the last 4 weeks you have:">
        <div className="mt-4 space-y-3">
          {([['Full days of food between weigh-ins', e.foodDays, e.foodNeed], ['Weigh-ins', e.weighIns, NEED.weighIns], ['Days from first to last weigh-in', e.spanDays, NEED.spanDays]] as const).map(([label, have, need]) => (
            <div key={label}>
              <div className="flex justify-between text-[14px]"><span>{label}</span><b className="tabular">{Math.min(have, need)} / {need}</b></div>
              <ProgressBar value={have} max={need} className="mt-1.5 !h-1.5" />
            </div>
          ))}
        </div>
        {answer}
      </Shell>
    );
  if (e.state === 'ask')
    return (
      <Shell text={`${e.lowDays} days in the last 4 weeks have very little food logged. Did you really eat that little, or is some food missing? It changes the answer a lot.`}>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button className="btn-secondary min-h-[52px]" onClick={() => setSetting('lowFoodDays', 'missed')}>Food is missing</button>
          <button className="btn-secondary min-h-[52px]" onClick={() => setSetting('lowFoodDays', 'eaten')}>I ate that little</button>
        </div>
      </Shell>
    );
  if (e.state === 'noisy') return <Shell text="Your weight or food varies too much right now for a useful estimate. Weighing in most mornings will help.">{answer}</Shell>;
  if (e.state === 'implausible') return <Shell text="Your logs don't add up to a believable number for your body, so there's no estimate. The usual cause is food that wasn't logged. Also check your height, birth year and sex in Profile.">{answer}</Shell>;
  const plan = planTarget(e, profile, targetChangedOn, today);

  return (
    <section className="card p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-[18px] font-extrabold leading-tight">Your real calorie burn</h3>
          <div className="text-[13px] text-muted mt-0.5">Estimated from the last 4 weeks of food and weight</div>
        </div>
        <Flame size={22} className="text-primary shrink-0" />
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="num text-[44px] font-extrabold tabular leading-none">{fmtInt(e.kcal)}</span>
        <span className="text-muted font-semibold">± {fmtInt(e.margin)} kcal a day</span>
      </div>
      <p className="text-[14px] text-muted mt-2">
        You ate about {fmtInt(e.avgIntake)} kcal a day while your weight moved {fmtSigned(toDispW(e.ratePerWeek, units) ?? 0)} {wUnit(units)} a week.
      </p>
      {plan.kind === 'change' ? (
        <button className="btn-primary mt-4" onClick={() => setOpen(true)}>Set target to {fmtInt(plan.calories)} kcal</button>
      ) : plan.kind === 'fits' ? (
        <p className="mt-3 text-[14px] font-semibold text-success">Your {fmtInt(profile.calorieTarget)} kcal target suits your goal. No change needed.</p>
      ) : plan.kind === 'wait' ? (
        <p className="mt-3 text-[14px] font-semibold">You changed your target recently. Check again from {prettyDate(plan.until)}, once your weight has had time to respond.</p>
      ) : (
        <p className="mt-3 text-[14px] font-semibold">Forge doesn't suggest targets under {fmtInt(plan.floor)} kcal. To go lower, talk to a doctor or dietitian.</p>
      )}
      {answer}
      <BottomSheet open={open && plan.kind === 'change'} onClose={() => setOpen(false)} title="Update your target?">
        {plan.kind === 'change' && (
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
            <p className="text-[14px] text-muted">This is an estimate, and food you didn't log makes your burn look lower than it is. Targets move by 300 kcal at most, and Forge waits {WAIT_DAYS / 7} weeks before suggesting another change.</p>
            <button
              className="btn-primary"
              onClick={async () => {
                const old = { calorieTarget: profile.calorieTarget, carbsG: profile.carbsG, fatG: profile.fatG };
                await db.profile.update('me', { calorieTarget: plan.calories, carbsG: plan.carbs, fatG: plan.fat });
                await setSetting('targetChangedOn', today);
                setOpen(false);
                toast(`Target is now ${fmtInt(plan.calories)} kcal`, 'success', { label: 'Undo', run: async () => { await db.profile.update('me', old); await setSetting('targetChangedOn', targetChangedOn); } });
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

function Shell({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <section className="card p-5">
      <h3 className="text-[18px] font-extrabold leading-tight">Your real calorie burn</h3>
      <p className="text-[14px] text-muted mt-1">{text}</p>
      {children}
    </section>
  );
}
