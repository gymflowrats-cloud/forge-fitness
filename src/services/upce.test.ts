import { describe, expect, it } from 'vitest';
import { barcodeCandidates, expandUpcE, validBarcode } from './barcode';
import { decodeUpcE } from './upce';

// Bit patterns from the UPC spec, written separately from the decoder's own width tables.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).reverse().join(''));
const PARITY = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];
const bitsFor = (c: string) => '101' + [...PARITY[+c[7]!]!].map((p, i) => ((p === 'L') === (c[0] === '0') ? L : G)[+c[i + 1]!]).join('') + '010101';
/** Run lengths starting with white, 4 pixels a module, each edge moved by up to `blur` pixels. */
function runs(bits: string, blur = 0): number[] {
  const out: number[] = [];
  const s = '0'.repeat(12) + bits + '0'.repeat(12);
  for (let i = 0, n = 0; i < s.length; i++) {
    n += 4;
    if (s[i] !== s[i + 1]) { out.push(n); n = 0; }
  }
  return out.map((r, i) => (blur ? r + (i % 2 ? blur : -blur) : r));
}
/** A valid code for six digits. */
const withCheck = (system: string, six: string) => Array.from({ length: 10 }, (_, d) => system + six + d).find((c) => expandUpcE(c))!;

describe('UPC-E', () => {
  it('expands to the full UPC-A', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(expandUpcE('04252615')).toBeNull();
    expect(barcodeCandidates('04252614')).toEqual(['042100005264']);
    expect(barcodeCandidates('96385074')).toEqual(['96385074']); // EAN-8 is left alone
  });
  it('reads every check digit, both number systems, and slightly thick or thin bars', () => {
    const checks = new Set<string>();
    for (const system of ['0', '1'])
      for (let n = 0; n < 400; n++) {
        const code = withCheck(system, String((n * 7919 + 13) % 1000000).padStart(6, '0'));
        checks.add(system + code[7]);
        for (const blur of [0, 0.6, -0.6]) expect(decodeUpcE(runs(bitsFor(code), blur))).toBe(expandUpcE(code));
      }
    expect(checks.size).toBe(20);
  });
  it('finds nothing in an EAN-13 or in random stripes', () => {
    const R = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).join(''));
    const ean = '101' + ['0', '1', '7', '6', '2', '0'].map((d, i) => ('LLGGGL'[i] === 'L' ? L : G)[+d]).join('') + '01010' + [...'422003'].map((d) => R[+d]).join('') + '101';
    expect(validBarcode('3017620422003')).toBe(true);
    expect(decodeUpcE(runs(ean))).toBeNull();
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let hits = 0;
    for (let k = 0; k < 3000; k++) if (decodeUpcE(Array.from({ length: 80 }, () => 3 + Math.floor(rnd() * 14)))) hits++;
    expect(hits).toBeLessThan(3);
  });
});
