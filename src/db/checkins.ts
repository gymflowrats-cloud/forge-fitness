import { db } from './db';
import { uid } from '../lib/id';
import type { Measurement } from './types';

/**
 * Save a check-in and its photo together: either both are stored or neither is.
 * previousPhotoId is the photo the saved check-in had before editing; it is deleted once replaced or removed.
 */
export async function saveCheckIn(m: Measurement, newPhoto: Blob | null, previousPhotoId: string | null = null): Promise<Measurement> {
  return db.transaction('rw', db.measurements, db.photos, async () => {
    const photoBlobId = newPhoto ? uid() : m.photoBlobId;
    if (newPhoto) await db.photos.add({ id: photoBlobId!, blob: newPhoto, createdAt: new Date().toISOString() });
    const row = { ...m, photoBlobId };
    await db.measurements.put(row);
    if (previousPhotoId && previousPhotoId !== photoBlobId) await db.photos.delete(previousPhotoId);
    return row;
  });
}
