import { Camera, Loader2, ScanBarcode, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Chip, Field, NumberInput } from '../../components/Controls';
import { toast } from '../../components/Feedback';
import { MorphButton } from '../../components/MorphButton';
import { logScanned } from '../../db/food';
import { useOnline } from '../../hooks/useOnline';
import { BarcodeError, lookupBarcode, type Product } from '../../services/barcode';

const loadReader = () => import('../../services/barcodeReader');

/** Live camera view that calls onCode once with the first valid barcode. */
function Scanner({ onCode, onFail }: { onCode: (code: string) => void; onFail: (message: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef({ onCode, onFail });
  done.current = { onCode, onFail };
  useEffect(() => {
    let stream = null as MediaStream | null;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    (async () => {
      try {
        const [{ readCanvas }, s] = await Promise.all([
          loadReader(),
          navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }).then((x) => (stream = x)),
        ]);
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        const canvas = document.createElement('canvas');
        const tick = () => {
          if (stopped) return;
          // Only the middle band under the guide: faster, and it ignores other codes in view.
          const w = v.videoWidth;
          const h = v.videoHeight;
          if (w && h) {
            canvas.width = w;
            canvas.height = Math.round(h * 0.5);
            canvas.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, h * 0.25, w, h * 0.5, 0, 0, canvas.width, canvas.height);
            const code = readCanvas(canvas);
            if (code) return done.current.onCode(code);
          }
          timer = setTimeout(tick, 160);
        };
        tick();
      } catch (e) {
        stream?.getTracks().forEach((t) => t.stop());
        if (stopped) return;
        const denied = (e as DOMException)?.name === 'NotAllowedError';
        done.current.onFail(denied ? 'Forge has no camera access. Allow it in your phone settings, or type the number.' : "The camera didn't start. Type the number instead.");
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="relative overflow-hidden rounded-card bg-black aspect-[4/3]">
      <video ref={video} muted playsInline className="h-full w-full object-cover" />
      <div aria-hidden className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-28 rounded-2xl border-[3px] border-primary shadow-[0_0_0_999px_rgb(0_0_0/0.45)]" />
      <div className="absolute inset-x-0 bottom-3 text-center text-white text-[14px] font-semibold">Hold the barcode inside the frame</div>
    </div>
  );
}

export function ScanAdd({ date, meal, onDone }: { date: string; meal: string; onDone: () => void }) {
  const online = useOnline();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [amount, setAmount] = useState<number | null>(null);

  const find = useCallback(async (c: string) => {
    setScanning(false);
    setCode(c);
    setError(null);
    setBusy(true);
    try {
      const p = await lookupBarcode(c);
      setProduct(p);
      setAmount(p.servingSize ?? 100);
    } catch (e) {
      setError(e instanceof BarcodeError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }, []);
  const fail = useCallback((m: string) => { setScanning(false); setError(m); }, []);

  if (product) {
    const { per100: n, unit, servingSize } = product;
    const k = (amount ?? 0) / 100;
    const missing = (['protein', 'carbs', 'fat', 'fiber'] as const).filter((x) => n[x] == null);
    const basis = servingSize ?? 100;
    return (
      <div className="space-y-4">
        <div className="card p-5">
          <h3 className="text-[20px] font-extrabold leading-tight">{product.name}</h3>
          <div className="mt-3 flex items-baseline gap-2"><span className="num text-[44px] font-extrabold tabular leading-none">{Math.round(n.calories * k)}</span><span className="text-muted font-semibold">kcal</span></div>
          <div className="mt-4 grid grid-cols-4 gap-2">
            {(['protein', 'carbs', 'fat', 'fiber'] as const).map((x) => (
              <div key={x}><div className="text-[13px] text-muted capitalize">{x}</div><div className="font-extrabold tabular">{n[x] == null ? '–' : `${Math.round(n[x]! * k * 10) / 10} g`}</div></div>
            ))}
          </div>
          {missing.length > 0 && <p className="mt-3 text-[13px] text-warn">The database has no {missing.join(' or ')} value, so it counts as 0.</p>}
        </div>
        <Field label={`How much did you have? (${unit})`}><NumberInput value={amount} onChange={setAmount} placeholder="0" ariaLabel={`Amount in ${unit}`} className="input text-[22px] font-extrabold" /></Field>
        <div className="flex gap-2 flex-wrap">
          {servingSize && [1, 2].map((m) => <Chip key={m} active={amount === servingSize * m} onClick={() => setAmount(servingSize * m)}>{m} serving{m > 1 ? 's' : ''} · {servingSize * m} {unit}</Chip>)}
          <Chip active={amount === 100} onClick={() => setAmount(100)}>100 {unit}</Chip>
        </div>
        <MorphButton
          height={56}
          disabled={!amount}
          afterDone={onDone}
          className="bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] text-[#11180A] text-[17px] shadow-[0_14px_32px_-10px_rgb(200_246_70/0.75)]"
          onClick={async () => {
            const per = (v: number | null) => ((v ?? 0) * basis) / 100;
            await logScanned(date, meal, {
              name: product.name, servingDesc: `${basis} ${unit}`, servings: Math.round((amount! / basis) * 1000) / 1000,
              calories: per(n.calories), protein: per(n.protein), carbs: per(n.carbs), fat: per(n.fat), fiber: per(n.fiber),
            });
            toast(`Logged ${product.name}`, 'success');
          }}
        >
          Add to {meal}
        </MorphButton>
        <button className="w-full min-h-[48px] font-semibold text-muted" onClick={() => { setProduct(null); setCode(''); }}>Scan something else</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!online && <div className="text-warn font-semibold text-[15px]">You're offline. Looking up a barcode needs internet.</div>}
      {scanning ? (
        <>
          <Scanner onCode={find} onFail={fail} />
          <button className="w-full min-h-[48px] font-semibold text-muted" onClick={() => setScanning(false)}>Stop scanning</button>
        </>
      ) : (
        <button className="btn-primary" disabled={!online || busy} onClick={() => { setError(null); setScanning(true); }}>
          {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />} {busy ? 'Looking it up…' : 'Scan a barcode'}
        </button>
      )}
      {error && <div role="alert" className="card p-4 text-[15px] font-semibold flex gap-3"><ScanBarcode size={20} className="text-warn shrink-0 mt-0.5" /> {error}</div>}
      <form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); if (code && !busy && online) find(code); }}>
        <div className="flex-1 min-w-0"><Field label="Or type the number under it"><input className="input tabular" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 14))} placeholder="3017620422003" /></Field></div>
        <button aria-label="Look up barcode" className="h-[52px] w-[52px] shrink-0 rounded-btn bg-primary text-primary-ink flex items-center justify-center disabled:opacity-40" disabled={!code || busy || !online}><Search size={20} /></button>
      </form>
      <p className="text-[13px] text-muted">Values come from Open Food Facts, a free database anyone can edit, so compare them with the label. Only the barcode number is sent.</p>
    </div>
  );
}
