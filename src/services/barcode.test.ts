import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupBarcode, parseProduct, validBarcode } from './barcode';

const nutella = {
  product_name: 'Nutella', brands: 'Ferrero, Nutella', product_quantity_unit: 'g', serving_quantity: '15',
  nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: '57.5', fat_100g: 30.9 },
};
afterEach(() => vi.unstubAllGlobals());

describe('barcode lookup', () => {
  it('checks the check digit', () => {
    expect(['3017620422003', '036000291452', '96385074'].every(validBarcode)).toBe(true);
    expect(['3017620422004', '123', '', '30176204220o3'].some(validBarcode)).toBe(false);
  });
  it('reads a product and keeps unknown values unknown', () => {
    expect(parseProduct('1', nutella)).toEqual({
      barcode: '1', name: 'Ferrero Nutella', unit: 'g', servingSize: 15, per100: { calories: 539, protein: 6.3, carbs: 57.5, fat: 30.9, fiber: null },
    });
  });
  it('converts kJ, spots drinks, and rejects missing or impossible energy', () => {
    const drink = parseProduct('1', { product_name: 'Cola', product_quantity_unit: 'ml', nutriments: { 'energy-kj_100g': 180 } })!;
    expect(drink.unit).toBe('ml');
    expect(Math.round(drink.per100.calories)).toBe(43);
    expect(parseProduct('1', { product_name: 'X', nutriments: {} })).toBeNull();
    expect(parseProduct('1', { product_name: 'X', nutriments: { 'energy-kcal_100g': 5390 } })).toBeNull();
    expect(parseProduct('1', undefined)).toBeNull();
  });
  it('explains each failure', async () => {
    const reply = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
    reply(200, { status: 1, product: nutella });
    expect((await lookupBarcode('3017620422003')).name).toBe('Ferrero Nutella');
    reply(404, {});
    await expect(lookupBarcode('3017620422003')).rejects.toThrow(/isn't in the database/);
    reply(503, {});
    await expect(lookupBarcode('3017620422003')).rejects.toThrow(/Couldn't reach/);
    await expect(lookupBarcode('123')).rejects.toThrow(/full barcode/);
  });
});
