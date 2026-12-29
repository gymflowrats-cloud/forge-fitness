import { BellRing, ChevronRight, Cloud, CalendarDays, Database, Dumbbell, HeartPulse, Library, Palette, Sparkles, User, Wrench, AlertTriangle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from '../../components/Feedback';
import { checkForUpdate } from '../../components/UpdatePrompt';
import { Download, EllipsisVertical, RefreshCw, Share, SquarePlus } from 'lucide-react';
import { BottomSheet } from '../../components/Sheet';
import { platform, promptInstall, useInstall } from '../../lib/install';
import { isStandalone } from '../../services/push';
import { Link } from 'react-router-dom';
import { BackHeader, Page } from '../../components/Layout';
import { useProfile, useSettings } from '../../hooks/useData';
import { cloudSignedIn } from '../../hooks/useReminders';
import { Avatar } from '../../components/Avatar';
import { syncConfigured } from '../../services/syncEnv';
import { GOAL_LABELS } from '../onboarding/Onboarding';
import { effectiveMealTimes } from '../../db/settings';

// iOS-style colourful tiles: one gradient per row so sections are easy to scan.
const TILE: Record<string, string> = {
  profile: 'from-[#D9FA79] to-[#8FC41E] text-[#14200A]', routines: 'from-[#6FF0C0] to-[#1C9E70] text-white', exercises: 'from-[#7CC4FF] to-[#2D6FD6] text-white',
  preferences: 'from-[#C9A2FF] to-[#7347D9] text-white', reminders: 'from-[#FFB36B] to-[#E5602B] text-white', sync: 'from-[#9FD8FF] to-[#3B7BDB] text-white', health: 'from-[#FF8FB3] to-[#D43C6E] text-white',
  ai: 'from-[#F5E07A] to-[#C99A1E] text-[#2A1F05]', backup: 'from-[#8FE3FF] to-[#2793C4] text-white', developer: 'from-[#B9C2B8] to-[#5E675E] text-white', reset: 'from-[#FF8A7A] to-[#C93A2B] text-white',
};

function Row({ to, icon, title, sub }: { to: string; icon: ReactNode; title: string; sub?: string }) {
  const tile = TILE[to.split('/').pop() ?? ''] ?? TILE.developer;
  return (
    <Link to={to} className="flex items-center gap-3.5 px-4 py-3 min-h-[64px] active:bg-track active:scale-[0.99]">
      <div className={`h-10 w-10 rounded-[13px] bg-gradient-to-br ${tile} flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_6px_14px_-6px_rgb(0_0_0/0.5)]`}>{icon}</div>
      <div className="flex-1 min-w-0">
        <div className="font-bold">{title}</div>
        {sub && <div className="text-[13px] text-muted truncate">{sub}</div>}
      </div>
      <ChevronRight size={20} className="text-muted" />
    </Link>
  );
}

/** Shown when Forge is open in a browser tab rather than installed. */
function InstallCard() {
  const canPrompt = useInstall((x) => !!x.prompt);
  const installed = useInstall((x) => x.installed);
  const [help, setHelp] = useState(false);
  if (installed || isStandalone()) return null;
  const os = platform();
  return (
    <>
      <button
        className="w-full card p-4 flex items-center gap-3 text-left active:scale-[0.99] transition-transform !border-accent"
        onClick={async () => {
          if (!(canPrompt && (await promptInstall()))) setHelp(true);
        }}
      >
        <div className="h-11 w-11 rounded-[14px] bg-accent text-accent-ink flex items-center justify-center shrink-0"><Download size={22} /></div>
        <div className="flex-1 min-w-0">
          <div className="font-extrabold">Install Forge on this phone</div>
          <div className="text-[13px] text-muted">Full screen, works offline, enables meal reminders</div>
        </div>
      </button>
      <BottomSheet open={help} onClose={() => setHelp(false)} title="Install Forge">
        <div className="space-y-4 text-[15px]">
          {(os === 'ios' || os === 'other') && (
            <div className="card p-4 space-y-1.5">
              <div className="font-bold">iPhone / iPad (Safari)</div>
              <div>1. Tap <Share size={15} className="inline -mt-1" /> Share at the bottom of Safari</div>
              <div>2. Tap <SquarePlus size={15} className="inline -mt-1" /> Add to Home Screen → Add</div>
              <div>3. Open Forge from your Home Screen</div>
            </div>
          )}
          {(os === 'android' || os === 'other') && (
            <div className="card p-4 space-y-1.5">
              <div className="font-bold">Android (Chrome)</div>
              <div>1. Tap <EllipsisVertical size={15} className="inline -mt-1" /> in the top-right corner of Chrome</div>
              <div>2. Tap Install app (or Add to Home screen → Install)</div>
              <div>3. Open Forge from your app drawer or Home screen</div>
            </div>
          )}
          <p className="text-[13px] text-muted">Your data stays in this browser, so open Forge the same way each time.</p>
        </div>
      </BottomSheet>
    </>
  );
}

function VersionRow() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="w-full card px-4 py-3 min-h-[64px] flex items-center gap-3 text-left active:bg-track"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await checkForUpdate();
        setBusy(false);
        if (r === 'latest') toast('You have the latest version', 'success');
        else if (r === 'offline') toast("Couldn't check. Are you online?", 'error');
        else toast('Update found. Tap Update at the top.', 'success');
      }}
    >
      <RefreshCw size={20} className={`text-muted shrink-0 ${busy ? 'animate-spin' : ''}`} />
      <div className="flex-1 min-w-0">
        <div className="font-bold">{busy ? 'Checking…' : 'Check for updates'}</div>
        <div className="text-[13px] text-muted">Version {__APP_VERSION__}</div>
      </div>
    </button>
  );
}

export default function SettingsHome() {
  const p = useProfile();
  const s = useSettings();
  return (
    <Page>
      <BackHeader title="Settings" />
      <div className="space-y-4">
        <Link to="/settings/profile" className="block rounded-card p-5 hero-surface text-white relative overflow-hidden">
          <div className="flex items-center gap-4">
            <Avatar size={72} />
            <div className="flex-1 min-w-0">
              <div className="text-[22px] font-extrabold truncate">{p?.name || 'Your profile'}</div>
              <div className="text-white/70 text-[14px]">{p ? `${GOAL_LABELS[p.goal]} · ${p.calorieTarget} kcal · ${p.proteinG} g protein` : 'Add your details'}</div>
              <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[13px] font-semibold">Edit profile <ChevronRight size={14} /></div>
            </div>
          </div>
        </Link>
        <InstallCard />
        <div className="card divide-y divide-line overflow-hidden">
          <Row to="/settings/profile" icon={<User size={20} />} title="Profile & goals" sub={p ? `${p.calorieTarget} kcal · ${p.proteinG} g protein` : undefined} />
          <Row to="/settings/routines" icon={<CalendarDays size={20} />} title="Routine & weekly schedule" sub="Templates, weekday mapping" />
          <Row to="/settings/exercises" icon={<Library size={20} />} title="Exercise library" sub="Search, create custom exercises" />
        </div>
        <div className="card divide-y divide-line overflow-hidden">
          <Row to="/settings/preferences" icon={<Palette size={20} />} title="Units, theme & logging" sub={`${p?.units === 'metric' ? 'kg / cm' : 'lb / in'} · ${s.theme} theme`} />
          {syncConfigured && <Row to="/settings/sync" icon={<Cloud size={20} />} title="Cloud sync" sub="Back up and sync across devices" />}
          <Row to="/settings/reminders" icon={<BellRing size={20} />} title="Notifications" sub={[s.mealReminders && `Meals ${Object.values(effectiveMealTimes(s.meals, s.mealTimes)).join(', ')}`, s.restAlerts && 'Rest timer'].filter(Boolean).join(' · ') || 'Meal reminders, rest timer alerts'} />
          <Row to="/settings/health" icon={<HeartPulse size={20} />} title="Fitbit (Google Health)" sub={s.lastHealthSync ? `Last sync ${new Date(s.lastHealthSync).toLocaleString()}` : 'Steps, calories, heart rate, sleep'} />
          <Row to="/settings/ai" icon={<Sparkles size={20} />} title="AI coach (Gemini)" sub={s.geminiKey || s.proxyUrl ? `Connected · ${s.geminiModel}` : 'Not set up'} />
          <Row to="/settings/backup" icon={<Database size={20} />} title="Backup & export" sub={s.lastBackupAt ? `Last backup ${new Date(s.lastBackupAt).toLocaleDateString()}` : 'Never backed up'} />
        </div>
        <div className="card divide-y divide-line overflow-hidden">
          <Row to="/settings/developer" icon={<Wrench size={20} />} title="Developer" sub="Sample data" />
          <Row to="/settings/reset" icon={<AlertTriangle size={20} />} title="Reset all data" />
        </div>
        <VersionRow />
        <p className="text-center text-xs text-muted pt-2 flex items-center justify-center gap-1.5">
          <Dumbbell size={14} /> Forge · {cloudSignedIn() ? 'synced with your account' : 'data stays on this device'}
        </p>
      </div>
    </Page>
  );
}
