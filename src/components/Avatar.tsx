import { useLiveQuery } from 'dexie-react-hooks';
import { Camera, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { db } from '../db/db';
import { defaultProfile } from '../db/settings';
import { uid } from '../lib/id';
import { initials } from '../lib/format';
import { toast } from './Feedback';

/** Object URL for the profile photo (revoked when it changes). Null when there is none. */
export function useProfilePhoto(): { url: string | null; name: string } {
  const data = useLiveQuery(async () => {
    const p = await db.profile.get('me');
    const photo = p?.photoId ? await db.photos.get(p.photoId) : undefined;
    return { blob: photo?.blob ?? null, name: p?.name ?? '' };
  }, []);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!data?.blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(data.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [data?.blob]);
  return { url, name: data?.name ?? '' };
}

/** Round avatar with a lime gradient ring: the photo, or initials. */
export function Avatar({ size = 48, ring = true, className = '' }: { size?: number; ring?: boolean; className?: string }) {
  const { url, name } = useProfilePhoto();
  return (
    <div
      className={`shrink-0 rounded-full ${ring ? 'p-[2px] bg-[conic-gradient(from_200deg,rgb(var(--c-primary)),rgb(var(--c-gold)),rgb(var(--c-primary)/0.2),rgb(var(--c-primary)))]' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      <div className="h-full w-full rounded-full overflow-hidden bg-soft border-2 border-bg flex items-center justify-center">
        {url ? (
          <img src={url} alt="Profile" className="h-full w-full object-cover" />
        ) : (
          <span className="font-extrabold text-primary" style={{ fontSize: size * 0.36 }}>{initials(name || 'You')}</span>
        )}
      </div>
    </div>
  );
}

/** Center-crop to a square and shrink to 512 px, so photos stay small in storage and backups. */
async function squareJpeg(file: File, px = 512): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = px;
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, px, px);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.85));
}

/** Big tappable avatar with a camera badge: pick or take a photo, or remove it. */
export function AvatarUploader({ onChange }: { onChange?: (photoId: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { url } = useProfilePhoto();
  const [busy, setBusy] = useState(false);

  async function save(file: File) {
    setBusy(true);
    try {
      const blob = await squareJpeg(file);
      const id = `profile-${uid()}`;
      const p = (await db.profile.get('me')) ?? defaultProfile();
      await db.transaction('rw', db.photos, db.profile, async () => {
        await db.photos.put({ id, blob, createdAt: new Date().toISOString() });
        if (p.photoId) await db.photos.delete(p.photoId);
        await db.profile.put({ ...p, photoId: id });
      });
      onChange?.(id);
      toast('Profile photo updated', 'success');
    } catch {
      toast("Couldn't read that photo. Try another one.", 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const p = await db.profile.get('me');
    if (!p?.photoId) return;
    await db.transaction('rw', db.photos, db.profile, async () => {
      await db.photos.delete(p.photoId!);
      await db.profile.update('me', { photoId: null });
    });
    onChange?.(null);
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button aria-label="Change profile photo" className="relative" onClick={() => input.current?.click()} disabled={busy}>
        <Avatar size={112} className={busy ? 'opacity-50 animate-pulse' : ''} />
        <span className="absolute bottom-1 right-1 h-9 w-9 rounded-full bg-primary text-primary-ink border-[3px] border-bg flex items-center justify-center shadow-float">
          <Camera size={17} />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) save(f);
        }}
      />
      {url ? (
        <button className="text-[13px] font-semibold text-muted flex items-center gap-1 min-h-[36px]" onClick={remove}><Trash2 size={14} /> Remove photo</button>
      ) : (
        <div className="text-[13px] text-muted min-h-[36px] flex items-center">Tap to add a photo</div>
      )}
    </div>
  );
}
