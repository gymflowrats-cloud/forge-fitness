import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { dismiss } from '../../db/settings';
import { fiberTarget, sumLogs } from '../../db/food';
import { useSettings } from '../../hooks/useData';
import { todayKey } from '../../lib/dates';
import { fmtInt } from '../../lib/format';

/** Glowing orb artwork (pure SVG, no image files). */
export function CoachOrb({ size = 118 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden className="orb-float shrink-0">
      <defs>
        <radialGradient id="orb-core" cx="38%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#F4FFC9" />
          <stop offset="45%" stopColor="#C8F646" />
          <stop offset="100%" stopColor="#4C7A12" />
        </radialGradient>
        <radialGradient id="orb-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C8F646" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#C8F646" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="58" fill="url(#orb-glow)" className="orb-pulse" style={{ transformOrigin: '60px 60px' }} />
      <ellipse cx="60" cy="62" rx="52" ry="16" fill="none" stroke="#C8F646" strokeOpacity="0.45" strokeWidth="1.2" transform="rotate(-18 60 62)" />
      <ellipse cx="60" cy="60" rx="46" ry="12" fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1" transform="rotate(24 60 60)" />
      <circle cx="60" cy="60" r="30" fill="url(#orb-core)" />
      <circle cx="50" cy="49" r="9" fill="#ffffff" opacity="0.55" />
      <path d="M60 46 l3.2 8.6 8.6 3.2 -8.6 3.2 -3.2 8.6 -3.2 -8.6 -8.6 -3.2 8.6 -3.2z" fill="#1B2A07" opacity="0.85" />
      <circle cx="104" cy="44" r="3" fill="#C8F646" />
      <circle cx="18" cy="80" r="2.2" fill="#ffffff" opacity="0.7" />
    </svg>
  );
}

/** "Your AI coach" card on Today: a one-line read of the day plus a shortcut into the coach. */
export function CoachCard() {
  const nav = useNavigate();
  const s = useSettings();
  const today = todayKey();
  const key = `coachcard-${today}`;
  const info = useLiveQuery(async () => {
    const [logs, profile] = await Promise.all([db.foodLogs.where('date').equals(today).toArray(), db.profile.get('me')]);
    const t = sumLogs(logs);
    const kcalLeft = (profile?.calorieTarget ?? 2200) - t.calories;
    const pLeft = (profile?.proteinG ?? 150) - t.protein;
    const fLeft = fiberTarget(profile) - t.fiber;
    return { kcalLeft, pLeft, fLeft, logged: logs.length };
  }, [today]);
  const configured = !!(s.geminiKey || s.proxyUrl);
  if (s.dismissed[key]) return null;
  const line = !info
    ? ''
    : !info.logged
      ? 'Nothing logged yet today. Ask me what to eat around your training.'
      : `${fmtInt(Math.max(0, info.kcalLeft))} kcal and ${Math.max(0, Math.round(info.pLeft))} g protein left${info.fLeft > 5 ? `, ${Math.round(info.fLeft)} g fiber to go` : ''}.`;
  return (
    <div className="relative overflow-hidden rounded-card p-5 pr-2 text-[#11180A] bg-[linear-gradient(135deg,#F1FFC4_0%,#D9FA79_45%,#B4E43A_100%)] shadow-[0_18px_40px_-16px_rgb(200_246_70/0.55)]">
      <div className="flex items-center gap-1">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider opacity-70"><Sparkles size={13} /> AI coach</div>
          <div className="text-[22px] font-extrabold leading-tight mt-1">Your coach is ready</div>
          <p className="text-[14px] leading-snug mt-1 opacity-80">{line}</p>
          <button
            className="mt-3 min-h-[44px] rounded-full bg-[#11180A] text-[#D9FA79] font-bold px-5 inline-flex items-center gap-1.5"
            onClick={() => nav(configured ? '/coach' : '/settings/ai')}
          >
            {configured ? 'Ask coach' : 'Set up AI'} <ArrowUpRight size={17} />
          </button>
        </div>
        <CoachOrb />
      </div>
      <button aria-label="Hide for today" className="absolute top-2 right-3 text-[12px] font-semibold opacity-50 min-h-[32px]" onClick={() => dismiss(key)}>
        Hide
      </button>
    </div>
  );
}

