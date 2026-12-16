// Glossy "3D" illustrations drawn as SVG: gradients for volume, white highlights for gloss, a soft floor shadow.
// No image files, so they stay sharp at any size and work offline.
import { useId, type ReactNode } from 'react';

const LIME = ['#F2FFC2', '#C8F646', '#6E9C16'];
const GOLD = ['#FFF2C2', '#F5C85C', '#B07A12'];
const MINT = ['#D8FFF0', '#5FE3B0', '#167A58'];
const CORAL = ['#FFE0D6', '#FF8A6B', '#B8432A'];
const STEEL = ['#F3F5F2', '#B9C2B8', '#5E675E'];

function Frame({ size, children, float = true, title }: { size: number; children: ReactNode; float?: boolean; title: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title} className={float ? 'orb-float' : ''}>
      <ellipse cx="60" cy="108" rx="34" ry="6" fill="#000" opacity="0.28" />
      {children}
    </svg>
  );
}

function Grad({ id, c, x1 = 0.2, y1 = 0, x2 = 0.8, y2 = 1 }: { id: string; c: string[]; x1?: number; y1?: number; x2?: number; y2?: number }) {
  return (
    <linearGradient id={id} x1={x1} y1={y1} x2={x2} y2={y2}>
      <stop offset="0%" stopColor={c[0]} />
      <stop offset="45%" stopColor={c[1]} />
      <stop offset="100%" stopColor={c[2]} />
    </linearGradient>
  );
}

export function DumbbellArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Dumbbell">
      <defs><Grad id={`${id}p`} c={LIME} /><Grad id={`${id}b`} c={STEEL} x1={0} y1={0} x2={0} y2={1} /></defs>
      <g transform="rotate(-24 60 60)">
        <rect x="30" y="55" width="60" height="10" rx="5" fill={`url(#${id}b)`} />
        <rect x="14" y="36" width="16" height="48" rx="7" fill={`url(#${id}p)`} />
        <rect x="90" y="36" width="16" height="48" rx="7" fill={`url(#${id}p)`} />
        <rect x="6" y="44" width="10" height="32" rx="5" fill={`url(#${id}p)`} opacity="0.85" />
        <rect x="104" y="44" width="10" height="32" rx="5" fill={`url(#${id}p)`} opacity="0.85" />
        <rect x="17" y="40" width="4" height="28" rx="2" fill="#fff" opacity="0.55" />
        <rect x="93" y="40" width="4" height="28" rx="2" fill="#fff" opacity="0.55" />
      </g>
    </Frame>
  );
}

export function BowlArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Food bowl">
      <defs><Grad id={`${id}b`} c={STEEL} x1={0} y1={0} x2={0} y2={1} /><Grad id={`${id}g`} c={LIME} /><Grad id={`${id}s`} c={CORAL} /></defs>
      <ellipse cx="44" cy="50" rx="18" ry="11" fill={`url(#${id}g)`} />
      <ellipse cx="74" cy="46" rx="16" ry="10" fill={`url(#${id}s)`} />
      <ellipse cx="60" cy="56" rx="14" ry="8" fill="#FFF3D6" />
      <circle cx="56" cy="54" r="2" fill="#E6C98A" /><circle cx="63" cy="57" r="2" fill="#E6C98A" /><circle cx="60" cy="52" r="1.6" fill="#E6C98A" />
      <path d="M18 58 Q60 64 102 58 Q98 96 60 98 Q22 96 18 58 Z" fill={`url(#${id}b)`} />
      <path d="M18 58 Q60 66 102 58" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="2.5" />
      <path d="M28 68 Q34 86 48 92" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
    </Frame>
  );
}

export function ScaleArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Scale">
      <defs><Grad id={`${id}b`} c={STEEL} /><Grad id={`${id}d`} c={LIME} /></defs>
      <rect x="18" y="28" width="84" height="72" rx="20" fill={`url(#${id}b)`} />
      <rect x="22" y="31" width="76" height="8" rx="4" fill="#fff" opacity="0.45" />
      <rect x="38" y="44" width="44" height="24" rx="8" fill="#111811" />
      <path d="M44 62 A16 16 0 0 1 76 62" fill="none" stroke={`url(#${id}d)`} strokeWidth="4" strokeLinecap="round" />
      <line x1="60" y1="62" x2="68" y2="52" stroke="#C8F646" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="40" cy="86" r="5" fill="#fff" opacity="0.4" /><circle cx="80" cy="86" r="5" fill="#fff" opacity="0.4" />
    </Frame>
  );
}

export function TrophyArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Trophy">
      <defs><Grad id={`${id}g`} c={GOLD} /></defs>
      <path d="M30 26 h60 v18 a30 30 0 0 1 -60 0 z" fill={`url(#${id}g)`} />
      <path d="M30 32 q-16 0 -14 14 q2 12 18 12" fill="none" stroke={`url(#${id}g)`} strokeWidth="6" />
      <path d="M90 32 q16 0 14 14 q-2 12 -18 12" fill="none" stroke={`url(#${id}g)`} strokeWidth="6" />
      <rect x="54" y="72" width="12" height="14" fill={`url(#${id}g)`} />
      <rect x="40" y="86" width="40" height="12" rx="4" fill={`url(#${id}g)`} />
      <path d="M38 30 v14 a22 22 0 0 0 12 19" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="4" strokeLinecap="round" />
      <path d="M60 36 l3 7 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" fill="#fff" opacity="0.85" />
    </Frame>
  );
}

export function ChartArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Rising chart">
      <defs><Grad id={`${id}a`} c={MINT} /><Grad id={`${id}b`} c={LIME} /></defs>
      <rect x="20" y="64" width="18" height="34" rx="6" fill={`url(#${id}a)`} opacity="0.85" />
      <rect x="46" y="48" width="18" height="50" rx="6" fill={`url(#${id}b)`} opacity="0.9" />
      <rect x="72" y="30" width="18" height="68" rx="6" fill={`url(#${id}b)`} />
      <rect x="75" y="34" width="4" height="56" rx="2" fill="#fff" opacity="0.55" />
      <path d="M18 56 L48 38 L70 44 L100 18" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M90 16 L102 16 L102 28" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </Frame>
  );
}

export function MoonArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Rest">
      <defs><Grad id={`${id}m`} c={['#FFFBEA', '#F2E3A6', '#A8893A']} /></defs>
      <path d="M74 20 A38 38 0 1 0 98 74 A30 30 0 1 1 74 20 Z" fill={`url(#${id}m)`} />
      <path d="M52 34 A28 28 0 0 0 46 70" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="4" strokeLinecap="round" />
      <path d="M92 26 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#C8F646" />
      <circle cx="104" cy="48" r="2.5" fill="#fff" opacity="0.8" />
      <circle cx="84" cy="10" r="2" fill="#fff" opacity="0.6" />
    </Frame>
  );
}

export function FlameArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Streak">
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor="#FF5A2C" /><stop offset="55%" stopColor="#FFB23E" /><stop offset="100%" stopColor="#FFF0A8" /></linearGradient>
      </defs>
      <path d="M60 14 C74 34 92 46 88 72 C85 92 70 100 60 100 C46 100 32 90 32 72 C32 56 44 48 46 34 C52 44 56 46 58 50 C62 40 62 26 60 14 Z" fill={`url(#${id}f)`} />
      <path d="M60 58 C68 68 72 74 70 84 C68 92 64 96 60 96 C54 96 50 90 50 84 C50 76 56 72 60 58 Z" fill="#FFF6C8" opacity="0.9" />
    </Frame>
  );
}

export function DropArt({ size = 120 }: { size?: number }) {
  const id = useId();
  return (
    <Frame size={size} title="Water">
      <defs><Grad id={`${id}w`} c={['#E3F4FF', '#62B6F2', '#1D5E9C']} /></defs>
      <path d="M60 14 C74 36 90 54 90 72 A30 30 0 0 1 30 72 C30 54 46 36 60 14 Z" fill={`url(#${id}w)`} />
      <path d="M44 66 Q42 80 52 88" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="4" strokeLinecap="round" />
    </Frame>
  );
}
