import { Check, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { prefersReducedMotion } from '../hooks/useMotion';

type Phase = 'idle' | 'loading' | 'done';

/**
 * A submit button that morphs: tap → it shrinks into a circle with a spinner → a check pops with a burst ring and
 * sparks → it expands back. Used only for the important "commit" actions (log set, save food, save weight…).
 */
export function MorphButton({
  onClick, children, className = '', height = 60, disabled, ariaLabel, afterDone,
}: { onClick: () => unknown | Promise<unknown>; children: ReactNode; className?: string; height?: number; disabled?: boolean; ariaLabel?: string; /** Runs after the check animation, e.g. to close a sheet. */ afterDone?: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // reset on (re)mount; React dev mode mounts effects twice
    return () => {
      alive.current = false;
    };
  }, []);

  async function run() {
    if (phase !== 'idle' || disabled) return;
    if (prefersReducedMotion()) {
      await onClick();
      afterDone?.();
      return;
    }
    setPhase('loading');
    const minWait = new Promise((r) => setTimeout(r, 380));
    try {
      await Promise.all([onClick(), minWait]);
    } catch {
      if (alive.current) setPhase('idle');
      return;
    }
    if (!alive.current) return;
    setPhase('done');
    setTimeout(() => {
      if (alive.current) setPhase('idle');
      afterDone?.();
    }, 900);
  }

  const small = phase !== 'idle';
  return (
    <div className="relative flex justify-center" style={{ height }}>
      {phase === 'done' && (
        <>
          <span aria-hidden className="burst-ring absolute rounded-full border-2 border-primary" style={{ width: height, height, top: 0, left: `calc(50% - ${height / 2}px)` }} />
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} aria-hidden className="spark absolute h-2 w-2 rounded-full bg-primary" style={{ top: height / 2 - 4, left: 'calc(50% - 4px)', ['--a' as string]: `${i * 45}deg` }} />
          ))}
        </>
      )}
      <button
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={run}
        className={`relative overflow-hidden font-extrabold flex items-center justify-center gap-2 transition-[width,border-radius,transform,box-shadow] duration-[420ms] ease-[cubic-bezier(.3,1.2,.4,1)] disabled:opacity-40 ${className}`}
        style={{ height, width: small ? height : '100%', borderRadius: small ? height / 2 : 22 }}
      >
        {phase === 'idle' && <span className="flex items-center gap-2 animate-fade-in whitespace-nowrap">{children}</span>}
        {phase === 'loading' && <Loader2 size={26} className="animate-spin" />}
        {phase === 'done' && <Check size={30} strokeWidth={3.4} className="check-pop" />}
      </button>
    </div>
  );
}
