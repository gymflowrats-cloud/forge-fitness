import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeftRight } from 'lucide-react';
import { useState } from 'react';
import { SectionTitle } from '../../components/Card';
import { SegmentedControl } from '../../components/Controls';
import { FullSheet } from '../../components/Sheet';
import { db } from '../../db/db';
import type { BodyWeight, Measurement } from '../../db/types';
import { prettyDate } from '../../lib/dates';
import { fmtNum, fmtSigned } from '../../lib/format';
import { nearestWeight, spanLabel } from '../../lib/photoCompare';
import { toDispW, wUnit, type Units } from '../../lib/units';
import { usePhotoUrl } from './MeasurementSheet';

function Photo({ id, alt, className }: { id: string; alt: string; className: string }) {
  const url = usePhotoUrl(id);
  return url ? <img src={url} alt={alt} draggable={false} className={className} /> : <div className={`${className} bg-track`} />;
}

/** Strip of check-in photos, oldest to newest, with a before/after comparison. */
export function ProgressPhotos({ measurements, weights, units, onOpen }: { measurements: Measurement[]; weights: BodyWeight[]; units: Units; onOpen: (m: Measurement) => void }) {
  // Photos aren't synced, so only offer check-ins whose photo is on this device.
  const here = useLiveQuery(() => db.photos.toCollection().primaryKeys().then((k) => new Set(k)), []);
  const shots = measurements.filter((m) => m.photoBlobId && here?.has(m.photoBlobId)).sort((a, b) => a.date.localeCompare(b.date));
  const [open, setOpen] = useState(false);
  if (!shots.length) return null;
  return (
    <>
      <SectionTitle
        title="Progress photos"
        sub={shots.length > 1 ? `${shots.length} photos over ${spanLabel(shots[0]!.date, shots[shots.length - 1]!.date).toLowerCase()}` : 'Add another to compare them'}
        action={shots.length > 1 && <button className="btn-secondary" onClick={() => setOpen(true)}><ArrowLeftRight size={17} /> Compare</button>}
      />
      <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4">
        {[...shots].reverse().map((m) => (
          <button key={m.id} className="shrink-0 w-[104px] text-left active:scale-[0.97] transition-transform" onClick={() => onOpen(m)}>
            <Photo id={m.photoBlobId!} alt={`Progress photo, ${prettyDate(m.date, 'd MMM yyyy')}`} className="h-[138px] w-full rounded-[18px] object-cover" />
            <div className="mt-1.5 text-[13px] font-semibold">{prettyDate(m.date, 'd MMM yy')}</div>
          </button>
        ))}
      </div>
      <FullSheet open={open} onClose={() => setOpen(false)} title="Compare photos">
        <Compare shots={shots} weights={weights} units={units} />
      </FullSheet>
    </>
  );
}

function Compare({ shots, weights, units }: { shots: Measurement[]; weights: BodyWeight[]; units: Units }) {
  const [aId, setA] = useState(shots[0]!.id);
  const [bId, setB] = useState(shots[shots.length - 1]!.id);
  const [side, setSide] = useState<'before' | 'after'>('before');
  const [mode, setMode] = useState<'slide' | 'side'>('slide');
  const [pos, setPos] = useState(50);
  const a = shots.find((s) => s.id === aId) ?? shots[0]!;
  const b = shots.find((s) => s.id === bId) ?? shots[shots.length - 1]!;
  const wa = nearestWeight(weights, a.date);
  const wb = nearestWeight(weights, b.date);
  const W = (lb: number | null) => (lb == null ? 'No weigh-in' : `${fmtNum(toDispW(lb, units))} ${wUnit(units)}`);
  const tag = 'absolute top-3 rounded-full bg-black/60 text-white px-3 py-1 text-[13px] font-bold pointer-events-none';
  const cur = side === 'before' ? a : b;
  return (
    <div className="space-y-4">
      <SegmentedControl size="sm" options={[{ value: 'slide', label: 'Slider' }, { value: 'side', label: 'Side by side' }]} value={mode} onChange={setMode} />
      {mode === 'slide' ? (
        <div className="relative aspect-[3/4] max-h-[56vh] mx-auto w-full overflow-hidden rounded-card bg-track select-none">
          <Photo id={b.photoBlobId!} alt={`After, ${prettyDate(b.date)}`} className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
            <Photo id={a.photoBlobId!} alt={`Before, ${prettyDate(a.date)}`} className="absolute inset-0 h-full w-full object-cover" />
          </div>
          <span className={`${tag} left-3`}>Before</span>
          <span className={`${tag} right-3`}>After</span>
          <div aria-hidden className="absolute inset-y-0 w-0.5 bg-white pointer-events-none" style={{ left: `${pos}%` }}>
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white text-black shadow-float flex items-center justify-center"><ArrowLeftRight size={20} /></span>
          </div>
          <input type="range" min={0} max={100} value={pos} aria-label="Reveal before or after" onChange={(e) => setPos(Number(e.target.value))} className="absolute inset-0 h-full w-full opacity-0 cursor-ew-resize touch-none" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {[a, b].map((m, i) => (
            <div key={i} className="relative">
              <Photo id={m.photoBlobId!} alt={`${i ? 'After' : 'Before'}, ${prettyDate(m.date)}`} className="aspect-[3/5] w-full rounded-card object-cover" />
              <span className={`${tag} left-3`}>{i ? 'After' : 'Before'}</span>
            </div>
          ))}
        </div>
      )}
      <div className="card px-4 py-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 tabular">
        <div><div className="text-[13px] text-muted">{prettyDate(a.date, 'd MMM yyyy')}</div><div className="font-extrabold">{W(wa)}</div></div>
        <div className="text-center"><div className="text-[13px] text-muted">{spanLabel(a.date, b.date)}</div>{wa != null && wb != null && <div className="font-extrabold text-primary">{fmtSigned(toDispW(wb - wa, units) ?? 0)} {wUnit(units)}</div>}</div>
        <div className="text-right"><div className="text-[13px] text-muted">{prettyDate(b.date, 'd MMM yyyy')}</div><div className="font-extrabold">{W(wb)}</div></div>
      </div>
      <div>
        <SegmentedControl size="sm" options={[{ value: 'before', label: 'Change before' }, { value: 'after', label: 'Change after' }]} value={side} onChange={setSide} />
        <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 py-1">
          {shots.map((m) => (
            <button key={m.id} aria-pressed={cur.id === m.id} onClick={() => (side === 'before' ? setA : setB)(m.id)} className="shrink-0 w-[68px]">
              <Photo id={m.photoBlobId!} alt={prettyDate(m.date, 'd MMM yyyy')} className={`h-[88px] w-full rounded-2xl object-cover ${cur.id === m.id ? 'ring-[3px] ring-primary' : ''}`} />
              <div className="mt-1 text-[12px] text-center">{prettyDate(m.date, 'd MMM')}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
