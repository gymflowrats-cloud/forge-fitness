import { useMounted } from '../hooks/useMotion';
import type { ReactNode } from 'react';

/** Circular progress ring (white on the hero card by default). */
export function Ring({ value, max, size = 112, stroke = 11, children, color = 'rgb(var(--c-accent))', track = 'rgba(255,255,255,0.18)', over = '#E8B1A6' }: {
  value: number; max: number; size?: number; stroke?: number; children?: ReactNode; color?: string; track?: string; over?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? value / max : 0;
  const mounted = useMounted();
  const shown = mounted ? Math.min(1, pct) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke={pct > 1 ? over : color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown)} style={{ transition: 'stroke-dashoffset 1100ms cubic-bezier(.2,.8,.2,1), stroke 300ms', filter: pct > 0 ? `drop-shadow(0 0 6px ${pct > 1 ? over : color})` : undefined }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
