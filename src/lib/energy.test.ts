import { describe, expect, it } from 'vitest';
import { forecastGoal, measureBurn, planTarget, type Burn, type LowDays } from './energy';
import { addDays } from './stats';

const T = '2026-12-22';
/** n days ending yesterday (or today for weights), value from a function of days ago. */
const days = (n: number, f: (ago: number) => number, start = 1) => Array.from({ length: n }, (_, i) => ({ date: addDays(T, -(i + start)), value: f(i + start) }));
const losing = (perWeek: number) => days(28, (ago) => 180 + (perWeek / 7) * ago, 0);
const me = { goal: 'lose' as const, sex: 'male' as const, calorieTarget: 2000, proteinG: 160 };
const body = { sex: 'male' as const, heightIn: 70, birthYear: 1994 };
const measure = (w: ReturnType<typeof days>, f: ReturnType<typeof days>, low: LowDays = null) => measureBurn(w, f, T, body, low);
const ready = (b: Burn) => {
  if (b.state !== 'ready') throw new Error(`expected ready, got ${b.state}`);
  return b;
};

describe('measured calorie burn', () => {
  it('losing 1 lb a week on 2,000 kcal means burning 2,500', () => {
    const e = ready(measure(losing(1), days(27, () => 2000)));
    expect(e).toMatchObject({ kcal: 2500, avgIntake: 2000 });
    expect(e.ratePerWeek).toBeCloseTo(-1);
  });
  it('gaining means burning less than you eat, and today is ignored', () => {
    expect(ready(measure(losing(-1), [...days(27, () => 2800), { date: T, value: 9000 }])).kcal).toBe(2300);
  });
  it('asks about very low days instead of guessing, and follows the answer', () => {
    const fasting = days(27, (a) => (a % 7 < 2 ? 700 : 2500)); // real 5:2 dieting
    const avg = fasting.reduce((t, d) => t + d.value, 0) / 27;
    expect(measure(losing(1), fasting)).toMatchObject({ state: 'ask' });
    expect(Math.abs(ready(measure(losing(1), fasting, 'eaten')).kcal - (avg + 500))).toBeLessThanOrEqual(10);
    expect(ready(measure(losing(0), fasting, 'missed')).kcal).toBe(2500);
  });
  it('mostly half-logged food never becomes a low burn', () => {
    const half = days(27, (a) => (a % 5 < 3 ? 700 : 2300));
    expect(measure(losing(0), half).state).toBe('ask');
    expect(measure(losing(0), half, 'missed').state).toBe('collecting');
    expect(measure(losing(0), half, 'eaten').state).toBe('implausible');
    expect(measure(losing(0), days(27, () => 1300)).state).toBe('implausible');
  });
  it('counts only food eaten between the first and last weigh-in', () => {
    const w = days(21, (a) => 180 + a / 7, 0);
    expect(ready(measure(w, days(27, (a) => (a > 20 ? 3500 : 2000)))).kcal).toBe(2500);
    expect(measure(days(15, (a) => 180 + a / 7, 0), days(27, () => 2000)).state).toBe('collecting');
  });
});

describe('target from measured burn', () => {
  const at = (kcal: number, margin = 100) => ({ state: 'ready' as const, kcal, margin, avgIntake: 2000, ratePerWeek: 0 });
  it('keeps a target within the margin of error', () => {
    expect(planTarget(at(2500), me, null, T).kind).toBe('fits');
    expect(planTarget(at(2750, 250), me, null, T).kind).toBe('fits');
  });
  it('moves at most 300 kcal and macros add up', () => {
    const p = planTarget(at(3400), me, null, T);
    if (p.kind !== 'change') throw new Error(p.kind);
    expect(p).toMatchObject({ calories: 2300, change: 300, protein: 160 });
    expect(Math.abs(p.protein * 4 + p.carbs * 4 + p.fat * 9 - p.calories)).toBeLessThan(10);
  });
  it('waits two weeks between changes', () => {
    expect(planTarget(at(3400), me, T, T)).toEqual({ kind: 'wait', until: '2027-01-05' });
    expect(planTarget(at(3400), me, addDays(T, -14), T).kind).toBe('change');
  });
  it('never goes under the floor', () => {
    expect(planTarget(at(1600), { ...me, calorieTarget: 1700 }, null, T)).toMatchObject({ kind: 'change', calories: 1500 });
    expect(planTarget(at(1600), { ...me, calorieTarget: 1500 }, null, T)).toMatchObject({ kind: 'floor' });
  });
  it.each([['daily', 1], ['every other day', 2]])('with realistic noise (%s weigh-ins) rarely changes a target that is already right', (_, every) => {
    let seed = 7;
    const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
    let n = 0, changed = 0, covered = 0;
    for (let k = 0; k < 1000; k++) {
      const e = measure(days(29, (a) => 180 + a / 7 + 1.5 * g(), 0).filter((_, i) => i % every === 0), days(27, () => 2000 + 200 * g()));
      if (e.state !== 'ready') continue;
      n++;
      if (Math.abs(e.kcal - 2500) <= e.margin) covered++;
      if (planTarget(e, me, null, T).kind === 'change') changed++;
    }
    console.log(`noise test, every ${every}: ready ${n}, covered ${covered}, changed ${changed}`);
    expect(n).toBeGreaterThan(500);
    expect(covered / n).toBeGreaterThan(0.92);
    expect(changed / n).toBeLessThan(0.08);
  });
});

describe('goal forecast', () => {
  it('gives a date at the current pace', () => expect(forecastGoal(losing(1), 170, T)).toMatchObject({ kind: 'date', weeks: 10 }));
  it('knows when you are there, or heading away', () => {
    expect(forecastGoal(losing(0), 180, T)).toEqual({ kind: 'reached' });
    expect(forecastGoal(losing(-1), 160, T)).toEqual({ kind: 'away' });
    expect(forecastGoal(losing(1), null, T)).toBeNull();
    expect(forecastGoal(losing(1), 185, T, 200)).toEqual({ kind: 'passed' });
  });
});
