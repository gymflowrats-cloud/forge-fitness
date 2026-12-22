// UPC-E decoding from one scan line. @zxing/library lists UPC-E but its reader loses the digits (0.23.0).
import { expandUpcE } from './barcode';

/** Module widths of digits 0-9, odd parity; even parity is the reverse. */
const ODD = [[3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2], [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]];
/** Which of the six digits are even (E) for each check digit, number system 0; system 1 swaps E and O. */
const PARITY = ['EEEOOO', 'EEOEOO', 'EEOOEO', 'EEOOOE', 'EOEEOO', 'EOOEEO', 'EOOOEE', 'EOEOEO', 'EOEOOE', 'EOOEOE'];
const RUNS = 33; // 3 start + 6 digits x 4 + 6 end
const MODULES = 51;

function digit(runs: number[]): { value: number; even: boolean } | null {
  const unit = runs.reduce((a, b) => a + b, 0) / 7;
  let best = { value: -1, even: false, err: 0.48 * 4 };
  ODD.forEach((w, value) => {
    for (const even of [false, true]) {
      const err = runs.reduce((a, r, i) => a + Math.abs(r / unit - w[even ? 3 - i : i]!), 0);
      if (err < best.err) best = { value, even, err };
    }
  });
  return best.value < 0 ? null : best;
}

/** `runs` are alternating run lengths starting with white. Returns the 12-digit UPC-A, or null. */
export function decodeUpcE(runs: number[]): string | null {
  for (let s = 1; s + RUNS <= runs.length; s += 2) {
    const r = runs.slice(s, s + RUNS);
    const unit = r.reduce((a, b) => a + b, 0) / MODULES;
    if (runs[s - 1]! < unit * 5 || (runs[s + RUNS] ?? Infinity) < unit * 5) continue; // quiet zones
    if ([...r.slice(0, 3), ...r.slice(27)].some((x) => Math.abs(x / unit - 1) > 0.6)) continue;
    const digits = Array.from({ length: 6 }, (_, i) => digit(r.slice(3 + i * 4, 7 + i * 4)));
    if (digits.some((d) => !d)) continue;
    const parity = digits.map((d) => (d!.even ? 'E' : 'O')).join('');
    const flipped = digits.map((d) => (d!.even ? 'O' : 'E')).join('');
    const system = PARITY.includes(parity) ? 0 : 1;
    const check = PARITY.indexOf(system ? flipped : parity);
    if (check < 0) continue;
    const full = expandUpcE(`${system}${digits.map((d) => d!.value).join('')}${check}`);
    if (full) return full;
  }
  return null;
}
