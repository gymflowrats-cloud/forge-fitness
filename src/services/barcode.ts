// Packaged-food lookup by barcode in Open Food Facts (free, community-edited, no key).
// Only the barcode number leaves the device.

export interface Product {
  barcode: string;
  name: string;
  /** 'g' or 'ml' */
  unit: 'g' | 'ml';
  /** One serving in g/ml when the label states it. */
  servingSize: number | null;
  /** Per 100 g/ml. Null = the database has no value (not zero). */
  per100: { calories: number; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null };
}

export class BarcodeError extends Error {}

/** EAN-8, UPC-A, EAN-13 and GTIN-14 with a correct check digit. */
export function validBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((a, d, i) => a + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};

/** Turn an Open Food Facts product into ours. Null when it has no usable name or energy value. */
export function parseProduct(barcode: string, raw: unknown): Product | null {
  const p = (raw ?? {}) as Record<string, unknown>;
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  const calories = num(n['energy-kcal_100g']) ?? (kj == null ? null : kj / 4.184);
  const title = String(p.product_name ?? '').trim();
  // Pure fat is 900 kcal per 100 g, so more than that is a typing mistake in the database.
  if (!title || calories == null || calories > 905) return null;
  const brand = String(p.brands ?? '').split(',')[0]!.trim();
  const gram = (k: string) => {
    const v = num(n[`${k}_100g`]);
    return v != null && v <= 100 ? v : null;
  };
  const serving = num(p.serving_quantity);
  const unit = [p.serving_quantity_unit, p.product_quantity_unit].some((u) => /^(ml|cl|l)$/i.test(String(u ?? ''))) ? 'ml' : 'g';
  return {
    barcode, unit,
    name: (brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${title}` : title).slice(0, 80),
    servingSize: serving && serving <= 2000 ? serving : null,
    per100: { calories, protein: gram('proteins'), carbs: gram('carbohydrates'), fat: gram('fat'), fiber: gram('fiber') },
  };
}

const FIELDS = 'product_name,brands,serving_quantity,serving_quantity_unit,product_quantity_unit,nutriments';

export async function lookupBarcode(code: string): Promise<Product> {
  if (!validBarcode(code)) throw new BarcodeError("That isn't a full barcode. Check the digits and try again.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  let body: { status?: number; product?: unknown };
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) body = { status: 0 };
    else if (!res.ok) throw new Error(String(res.status));
    else body = await res.json();
  } catch {
    throw new BarcodeError("Couldn't reach the food database. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (!body.status) throw new BarcodeError("This product isn't in the database yet. Add it in Quick instead.");
  const product = parseProduct(code, body.product);
  if (!product) throw new BarcodeError('The database has this product but no calories for it. Add it in Quick instead.');
  return product;
}
