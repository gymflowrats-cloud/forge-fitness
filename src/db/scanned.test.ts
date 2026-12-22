import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { db } from './db';
import { logFood, logScanned } from './food';

it('a scanned product never takes over the values of a saved food with the same name', async () => {
  await logFood('2026-12-22', 'Lunch', { name: 'Acme Yogurt', servingDesc: '100 g', servings: 1, calories: 60 });
  const l = await logScanned('2026-12-22', 'Lunch', { name: 'Acme Yogurt', servingDesc: '170 g', servings: 1, calories: 250 });
  expect(await db.foods.get(l.foodId!)).toMatchObject({ name: 'Acme Yogurt (170 g)', calories: 250 });
  const again = await logScanned('2026-12-23', 'Lunch', { name: 'Acme Yogurt', servingDesc: '100 g', servings: 1, calories: 60 });
  expect(again.name).toBe('Acme Yogurt');
});
