// Measured energy expenditure: what you ate minus what your weight says you stored. Pure; weights in lb.
import { GOAL_ADJUST, movingAverage, weeklyRate, type Goal, type Point, type Sex } from './calc';
import { addDays } from './stats';

/** Usual energy value of one pound of body-weight change. An approximation, so results carry a margin. */
export const KCAL_PER_LB = 3500;
const WINDOW_DAYS = 28;
export const NEED = { foodDays: 14, weighIns: 8, spanDays: 14 };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const dayNum = (k: string) => Math.floor(Date.parse(k + 'T00:00:00Z') / 86400000);

export interface Expenditure {
  ready: boolean;
  /** Full food-log days, weigh-ins and days between first and last weigh-in in the window. */
  foodDays: number;
  weighIns: number;
  spanDays: number;
  /** Set only when ready. */
  kcal: number | null;
  margin: number | null;
  avgIntake: number | null;
  ratePerWeek: number | null;
}

/** Standard error of a least-squares slope, per day. */
function slopeError(points: Point[], perDay: number): number {
  const xs = points.map((p) => dayNum(p.date));
  const mx = mean(xs);
  const my = mean(points.map((p) => p.value));
  const sse = points.reduce((a, p, i) => a + (p.value - my - perDay * (xs[i]! - mx)) ** 2, 0);
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return Math.sqrt(sse / Math.max(1, points.length - 2) / sxx);
}

/**
 * Average daily burn over the last 4 weeks. `intake` is one total per logged day. Today is ignored (it isn't over),
 * and so are half-logged days (under 60% of your usual), which would make the burn look too low.
 */
export function measureExpenditure(weights: Point[], intake: Point[], today: string): Expenditure {
  const from = addDays(today, -WINDOW_DAYS);
  const w = weights.filter((p) => p.date >= from && p.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const logged = intake.filter((p) => p.date >= from && p.date < today && p.value > 0).map((p) => p.value).sort((a, b) => a - b);
  const median = logged[Math.floor(logged.length / 2)] ?? 0;
  const full = logged.filter((v) => v >= median * 0.6);
  const spanDays = w.length ? dayNum(w[w.length - 1]!.date) - dayNum(w[0]!.date) : 0;
  const base = { foodDays: full.length, weighIns: w.length, spanDays };
  const rate = weeklyRate(w);
  if (full.length < NEED.foodDays || w.length < NEED.weighIns || spanDays < NEED.spanDays || rate == null)
    return { ...base, ready: false, kcal: null, margin: null, avgIntake: null, ratePerWeek: null };
  const avgIntake = mean(full);
  const intakeError = Math.sqrt(full.reduce((a, v) => a + (v - avgIntake) ** 2, 0) / (full.length - 1) / full.length);
  const margin = Math.hypot(slopeError(w, rate / 7) * KCAL_PER_LB, intakeError);
  return {
    ...base, ready: true, avgIntake: Math.round(avgIntake), ratePerWeek: rate,
    kcal: Math.round((avgIntake - (rate / 7) * KCAL_PER_LB) / 10) * 10,
    margin: Math.max(100, Math.round(margin / 10) * 10),
  };
}

export interface TargetPlan { calories: number; protein: number; carbs: number; fat: number; change: number }

/**
 * A new calorie target for the goal, from the measured burn. Moves at most 300 kcal at a time and never below
 * 1,500 (men) / 1,200 (women). Null when the current target is already close enough, or the numbers look unreal.
 */
export function planTarget(e: Expenditure, p: { goal: Goal; sex: Sex; calorieTarget: number; proteinG: number }): TargetPlan | null {
  if (!e.ready || e.kcal == null || e.kcal < 1200 || e.kcal > 6000) return null;
  const adjust = Math.max(GOAL_ADJUST[p.goal], -0.25 * e.kcal);
  const floor = p.sex === 'male' ? 1500 : 1200;
  const step = Math.max(-300, Math.min(300, e.kcal + adjust - p.calorieTarget));
  const calories = Math.round(Math.max(floor, p.calorieTarget + step) / 10) * 10;
  const change = calories - p.calorieTarget;
  if (Math.abs(change) < Math.max(75, e.margin! / 2)) return null;
  const fat = Math.round((calories * 0.27) / 9);
  return { calories, change, protein: p.proteinG, fat, carbs: Math.max(0, Math.round((calories - p.proteinG * 4 - fat * 9) / 4)) };
}

export type Forecast = { kind: 'reached' } | { kind: 'away' } | { kind: 'date'; date: string; weeks: number } | null;

/** When the goal weight arrives at the pace of the last 4 weeks. Null without enough weigh-ins. */
export function forecastGoal(weights: Point[], goal: number | null | undefined, today: string): Forecast {
  const recent = weights.filter((p) => p.date > addDays(today, -WINDOW_DAYS) && p.date <= today);
  if (goal == null || recent.length < 4) return null;
  const dates = recent.map((p) => p.date).sort();
  if (dayNum(dates[dates.length - 1]!) - dayNum(dates[0]!) < 10) return null;
  const now = movingAverage(recent, 7).pop()!.value;
  const rate = weeklyRate(recent)!;
  const left = goal - now;
  if (Math.abs(left) < 0.5) return { kind: 'reached' };
  const weeks = left / rate;
  if (Math.abs(rate) < 0.1 || weeks < 0 || weeks > 104) return { kind: 'away' };
  return { kind: 'date', weeks: Math.max(1, Math.round(weeks)), date: addDays(today, Math.round(weeks * 7)) };
}
