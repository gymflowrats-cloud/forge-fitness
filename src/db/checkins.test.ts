import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveCheckIn } from './checkins';
import { db } from './db';
import type { Measurement } from './types';

const row = (over: Partial<Measurement> = {}): Measurement => ({
  id: 'm1', date: '2026-12-21', photoBlobId: null, note: '',
  chest: null, waist: 32, hips: null, neck: null, armL: null, armR: null, thighL: null, thighR: null, calves: null, bodyFat: null, ...over,
});
const jpeg = (s: string) => new Blob([s], { type: 'image/jpeg' });

beforeEach(async () => {
  vi.restoreAllMocks();
  await db.measurements.clear();
  await db.photos.clear();
});

describe('check-in photos', () => {
  it('links the saved photo to the check-in', async () => {
    const m = await saveCheckIn(row(), jpeg('a'));
    expect((await db.measurements.get('m1'))!.photoBlobId).toBe(m.photoBlobId);
    expect(await db.photos.get(m.photoBlobId!)).toBeTruthy();
  });

  it('keeps the photo when other fields are edited', async () => {
    const m = await saveCheckIn(row(), jpeg('a'));
    await saveCheckIn({ ...m, waist: 31 }, null, m.photoBlobId);
    expect((await db.measurements.get('m1'))!.photoBlobId).toBe(m.photoBlobId);
    expect(await db.photos.count()).toBe(1);
  });

  it('replacing or removing a photo leaves no orphan behind', async () => {
    const a = await saveCheckIn(row(), jpeg('a'));
    // Trash then pick another: the form's own photoBlobId is already null here.
    const b = await saveCheckIn({ ...a, photoBlobId: null }, jpeg('b'), a.photoBlobId);
    expect((await db.photos.toCollection().primaryKeys())).toEqual([b.photoBlobId]);
    await saveCheckIn({ ...b, photoBlobId: null }, null, b.photoBlobId);
    expect(await db.photos.count()).toBe(0);
  });

  it('saves nothing when the photo cannot be stored, so the user can retry', async () => {
    vi.spyOn(db.photos, 'add').mockRejectedValue(new Error('QuotaExceededError'));
    await expect(saveCheckIn(row(), jpeg('a'))).rejects.toThrow();
    expect(await db.measurements.count()).toBe(0);
  });
});
