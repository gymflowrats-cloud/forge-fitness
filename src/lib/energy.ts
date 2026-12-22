// Measured energy expenditure: what you ate minus what your weight says you stored. Pure; weights in lb.
import { GOAL_ADJUST, bmr, movingAverage, weeklyRate, type Goal, type Point, type Sex } from './calc';
import { addDays } from './stats';

/** Usual energy value of one pound of body-weight change. An approximation, so results carry a margin. */
export const KCAL_PER_LB = 3500;
const WINDOW_DAYS = 28;
export const NEED = { foodDays: 14, weighIns: 10, spanDays: 20, coverage: 0.7 };
/** Wider than this and the answer is no use for setting a target. */
const MAX_MARGIN = 400;
/** Days between target changes, so weight has time to show what the last one did. */
export const WAIT_DAYS = 14;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const dayNum = (k: string) => Math.floor(Date.parse(k + 'T00:00:00Z') / 86400000);

export interface Person { sex: Sex; heightIn: number; birthYear: number }
/** Whether very low days were really eaten like that ('eaten') or are missing food ('missed'). Null = not asked yet. */
export type LowDays = 'eaten' | 'missed' | null;

export type Burn =
  /** Not enough data yet; foodNeed grows with the weigh-in span. */
  | { state: 'collecting'; foodDays: number; foodNeed: number; weighIns: number; spanDays: number }
  /** Some days are too low to tell a light day from a half-logged one: ask. */
  | { state: 'ask'; lowDays: number }
  /** Weight jumps around too much for a useful answer. */
  | { state: 'noisy' }
  /** Outside what a body of this size can burn, so the logs must be off. */
  | { state: 'implausible' }
  | { state: 'ready'; kcal: number; margin: number; avgIntake: number; ratePerWeek: number };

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
 * Average daily burn over up to 4 weeks. `intake` is one total per logged day. Food counts only between the first
 * and last weigh-in, because that is the period the weight change describes. The margin is about 95%.
 */
export function measureBurn(weights: Point[], intake: Point[], today: string, person: Person, lowDays: LowDays = null): Burn {
  const from = addDays(today, -WINDOW_DAYS);
  const w = weights.filter((p) => p.date >= from && p.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const first = w[0]?.date ?? from;
  const last = w[w.length - 1]?.date ?? from;
  const spanDays = dayNum(last) - dayNum(first);
  const kg = (w.length ? mean(w.map((p) => p.value)) : 160) / 2.2046226218;
  const rest = bmr(person.sex, kg, person.heightIn * 2.54, Number(today.slice(0, 4)) - person.birthYear);

  const logged = intake.filter((p) => p.date >= first && p.date < last && p.value > 0).map((p) => p.value);
  const isLow = (v: number) => v < rest * 0.6;
  const low = logged.filter(isLow).length;
  const full = lowDays === 'eaten' || (lowDays === null && low > 1) ? logged : logged.filter((v) => !isLow(v));
  const foodNeed = Math.max(NEED.foodDays, Math.ceil(spanDays * NEED.coverage));
  if (full.length < foodNeed || w.length < NEED.weighIns || spanDays < NEED.spanDays)
    return { state: 'collecting', foodDays: full.length, foodNeed, weighIns: w.length, spanDays };
  if (lowDays === null && low > 1) return { state: 'ask', lowDays: low };

  const rate = weeklyRate(w)!;
  const avgIntake = mean(full);
  const intakeError = Math.sqrt(full.reduce((a, v) => a + (v - avgIntake) ** 2, 0) / (full.length - 1) / full.length);
  const margin = Math.max(100, Math.ceil(((2 + 4 / w.length) * Math.hypot(slopeError(w, rate / 7) * KCAL_PER_LB, intakeError)) / 10) * 10);
  const kcal = Math.round((avgIntake - (rate / 7) * KCAL_PER_LB) / 10) * 10;
  if (margin > MAX_MARGIN) return { state: 'noisy' };
  if (kcal < rest * 1.1 || kcal > rest * 2.6) return { state: 'implausible' };
  return { state: 'ready', kcal, margin, avgIntake: Math.round(avgIntake), ratePerWeek: rate };
}

export type TargetPlan =
  | { kind: 'change'; calories: number; protein: number; carbs: number; fat: number; change: number }
  /** The current target is within the margin of error. */
  | { kind: 'fits' }
  /** It would go lower, but Forge doesn't suggest less than this. */
  | { kind: 'floor'; floor: number }
  /** Changed recently; look again on this date. */
  | { kind: 'wait'; until: string };

/**
 * A new calorie target for the goal, from the measured burn. Only when the gap is bigger than the margin of error,
 * at most 300 kcal at a time, two weeks apart, and never below 1,500 (men) / 1,200 (women).
 */
export function planTarget(e: Extract<Burn, { state: 'ready' }>, p: { goal: Goal; sex: Sex; calorieTarget: number; proteinG: number }, changedOn: string | null, today: string): TargetPlan {
  const gap = e.kcal + Math.max(GOAL_ADJUST[p.goal], -0.25 * e.kcal) - p.calorieTarget;
  if (Math.abs(gap) <= e.margin) return { kind: 'fits' };
  const until = changedOn ? addDays(changedOn, WAIT_DAYS) : null;
  if (until && until > today) return { kind: 'wait', until };
  const floor = p.sex === 'male' ? 1500 : 1200;
  const calories = Math.round(Math.max(floor, p.calorieTarget + Math.max(-300, Math.min(300, gap))) / 10) * 10;
  const change = calories - p.calorieTarget;
  if (gap < 0 && change >= 0) return { kind: 'floor', floor };
  const fat = Math.round((calories * 0.27) / 9);
  return { kind: 'change', calories, change, protein: p.proteinG, fat, carbs: Math.max(0, Math.round((calories - p.proteinG * 4 - fat * 9) / 4)) };
}

export type Forecast = { kind: 'reached' } | { kind: 'passed' } | { kind: 'away' } | { kind: 'date'; date: string; weeks: number } | null;

/** When the goal weight arrives at the pace of the last 4 weeks. Null without enough weigh-ins. */
export function forecastGoal(weights: Point[], goal: number | null | undefined, today: string, start?: number | null): Forecast {
  const recent = weights.filter((p) => p.date > addDays(today, -WINDOW_DAYS) && p.date <= today);
  if (goal == null || recent.length < 4) return null;
  const dates = recent.map((p) => p.date).sort();
  if (dayNum(dates[dates.length - 1]!) - dayNum(dates[0]!) < 10) return null;
  const now = movingAverage(recent, 7).pop()!.value;
  const rate = weeklyRate(recent)!;
  const left = goal - now;
  if (Math.abs(left) < 0.5) return { kind: 'reached' };
  // On the far side of the goal from where you started: you got there and kept going.
  if (start != null && (start - goal) * (now - goal) < 0) return { kind: 'passed' };
  const weeks = left / rate;
  if (Math.abs(rate) < 0.1 || weeks < 0 || weeks > 104) return { kind: 'away' };
  return { kind: 'date', weeks: Math.max(1, Math.round(weeks)), date: addDays(today, Math.round(weeks * 7)) };
}
