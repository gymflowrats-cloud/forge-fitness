import { useCountUp } from '../hooks/useMotion';

/** A number that counts up to its value. `format` turns the animated value into text. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('en-US'), ms }: { value: number; format?: (n: number) => string; ms?: number }) {
  const v = useCountUp(value, ms);
  return <>{format(v)}</>;
}
