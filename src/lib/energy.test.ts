import { describe, expect, it } from 'vitest';
import { forecastGoal, measureExpenditure, planTarget } from './energy';
import { addDays } from './stats';

const T = '2026-12-22';
/** n days ending yesterday (or today for weights), value from a function of days ago. */
const days = (n: number, f: (ago: number) => number, start = 1) => Array.from({ length: n }, (_, i) => ({ date: addDays(T, -(i + start)), value: f(i + start) }));
const losing = (perWeek: number) => days(28, (ago) => 180 + (perWeek / 7) * ago, 0);
const me = { goal: 'lose' as const, sex: 'male' as const, calorieTarget: 2000, proteinG: 160 };

describe('measured calorie burn', () => {
  it('losing 1 lb a week on 2,000 kcal means burning 2,500', () => {
    const e = measureExpenditure(losing(1), days(27, () => 2000), T);
    expect(e).toMatchObject({ ready: true, kcal: 2500, avgIntake: 2000 });
    expect(e.ratePerWeek).toBeCloseTo(-1);
  });
  it('steady weight means burn equals intake; gaining means less', () => {
    expect(measureExpenditure(losing(0), days(27, () => 2300), T).kcal).toBe(2300);
    expect(measureExpenditure(losing(-1), days(27, () => 2800), T).kcal).toBe(2300);
  });
  it('ignores today and half-logged days', () => {
    const food = [...days(27, (a) => (a % 5 === 0 ? 400 : 2000)), { date: T, value: 9000 }];
    const e = measureExpenditure(losing(0), food, T);
    expect(e).toMatchObject({ kcal: 2000, foodDays: 22 });
  });
  it('says what is missing instead of guessing', () => {
    expect(measureExpenditure(losing(1), days(10, () => 2000), T)).toMatchObject({ ready: false, kcal: null, foodDays: 10 });
    expect(measureExpenditure(days(9, () => 180, 0), days(27, () => 2000), T)).toMatchObject({ ready: false, spanDays: 8 });
  });
  it('noisy weigh-ins widen the margin', () => {
    const noisy = days(28, (a) => 180 + (a % 2 ? 2 : -2), 0);
    expect(measureExpenditure(noisy, days(27, () => 2000), T).margin!).toBeGreaterThan(measureExpenditure(losing(0), days(27, () => 2000), T).margin!);
  });
});

describe('target from measured burn', () => {
  const at = (kcal: number) => ({ ...measureExpenditure(losing(0), days(27, () => 2000), T), kcal });
  it('keeps a target that already fits', () => expect(planTarget(at(2500), me)).toBeNull());
  it('moves at most 300 kcal and macros add up', () => {
    const p = planTarget(at(3400), me)!;
    expect(p).toMatchObject({ calories: 2300, change: 300, protein: 160 });
    expect(Math.abs(p.protein * 4 + p.carbs * 4 + p.fat * 9 - p.calories)).toBeLessThan(10);
  });
  it('never goes under the floor', () => {
    expect(planTarget(at(1600), { ...me, calorieTarget: 1700 })!.calories).toBe(1500);
    expect(planTarget(at(1600), { ...me, calorieTarget: 1500 })).toBeNull();
  });
  it('rejects unreal numbers', () => expect(planTarget(at(900), me)).toBeNull());
});

describe('goal forecast', () => {
  it('gives a date at the current pace', () => expect(forecastGoal(losing(1), 170, T)).toMatchObject({ kind: 'date', weeks: 10 }));
  it('knows when you are there, or heading away', () => {
    expect(forecastGoal(losing(0), 180, T)).toEqual({ kind: 'reached' });
    expect(forecastGoal(losing(-1), 160, T)).toEqual({ kind: 'away' });
    expect(forecastGoal(losing(1), null, T)).toBeNull();
  });
});
