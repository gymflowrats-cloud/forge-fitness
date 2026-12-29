import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster, toast } from './components/Feedback';
import { CelebrationLayer } from './components/Celebrate';
import { TabBar } from './components/Layout';
import { UpdatePrompt } from './components/UpdatePrompt';
import { useLiveQuery } from 'dexie-react-hooks';
import { AccountChoice } from './components/AccountChoice';
import { AuthReturn } from './components/AuthReturn';
import { takeNotice } from './db/accounts';
import { db } from './db/db';
import { initDb } from './db/init';
import { getSettings, justOnboarded } from './db/settings';
import { closeForgottenWorkouts } from './db/workouts';
import { useSettings } from './hooks/useData';
import { useToday } from './hooks/useToday';
import { setLook, setTheme, type Palette } from './lib/theme';
import { autoSync } from './services/googleHealth';
import { refreshRemindersOnOpen, replaceRemindersAfterSwitch, watchRestAlerts } from './services/push';
import { useRestTimer } from './features/today/restTimer';
const Onboarding = lazy(() => import('./features/onboarding/Onboarding'));
import Today from './features/today/Today';
import Food from './features/food/Food';
import Body from './features/body/Body';
const Stats = lazy(() => import('./features/stats/Stats'));
const Coach = lazy(() => import('./features/coach/Coach'));
const Achievements = lazy(() => import('./features/achievements/Achievements'));
const WeeklyRecap = lazy(() => import('./features/recap/WeeklyRecap'));
const History = lazy(() => import('./features/history/History'));
const RemindersSettings = lazy(() => import('./features/settings/RemindersSettings'));
const CloudSync = lazy(() => import('./features/settings/CloudSync'));
const DeleteAccount = lazy(() => import('./features/settings/DeleteAccount'));
import { syncConfigured } from './services/syncEnv';
import { AchievementWatcher } from './features/achievements/AchievementWatcher';
import SettingsHome from './features/settings/SettingsHome';
import ProfileSettings from './features/settings/ProfileSettings';
import Routines from './features/settings/Routines';
const TemplateEditor = lazy(() => import('./features/settings/TemplateEditor'));
import ExerciseLibrary from './features/settings/ExerciseLibrary';
import Preferences from './features/settings/Preferences';
const AISettings = lazy(() => import('./features/settings/AISettings'));
const Backup = lazy(() => import('./features/settings/Backup'));
const Developer = lazy(() => import('./features/settings/Developer'));
const HealthSettings = lazy(() => import('./features/settings/HealthSettings'));
import ResetData from './features/settings/ResetData';

function Shell({ onboarded }: { onboarded: boolean }) {
  const loc = useLocation();
  const settings = useSettings();
  // Live flag (undefined while loading) so finishing onboarding is picked up immediately.
  const today = useToday();
  useEffect(() => {
    closeForgottenWorkouts(today).catch(() => {});
  }, [today]);
  const live = useLiveQuery(() => db.settings.get('onboarded').then((r) => !!r?.value), []);
  // justOnboarded() covers the gap between saving the flag and the live query noticing it.
  const isOnboarded = justOnboarded() || (live ?? onboarded);
  useEffect(() => {
    setTheme(settings.theme);
  }, [settings.theme]);
  // Undefined while loading, so the defaults never briefly override the saved look.
  const look = useLiveQuery(() => getSettings().then((x) => `${x.palette}|${x.sportyNumbers}|${x.heroTexture}`), []);
  useEffect(() => {
    if (!look) return;
    const [palette, sporty, texture] = look.split('|');
    setLook({ palette: palette as Palette, sporty: sporty === 'true', texture: texture === 'true' });
  }, [look]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  // Pull fresh Fitbit data on open and whenever the app comes back to the foreground.
  useEffect(() => {
    // Cloud sync (only in builds with Supabase settings): restore session and auto-sync in the background.
    if (syncConfigured) import('./services/syncClient').then((m) => m.startSync()).catch(() => {});
    void replaceRemindersAfterSwitch().then(refreshRemindersOnOpen);
    const notice = takeNotice();
    if (notice) toast(notice, 'success');
    // Load every screen's code in the background so the first visit to a tab never flashes blank.
    const t = setTimeout(() => {
      [
        () => import('./features/stats/Stats'), () => import('./features/coach/Coach'), () => import('./features/achievements/Achievements'),
        () => import('./features/recap/WeeklyRecap'), () => import('./features/history/History'), () => import('./features/settings/RemindersSettings'), () => import('./features/settings/TemplateEditor'),
        () => import('./features/settings/AISettings'), () => import('./features/settings/Backup'), () => import('./features/settings/HealthSettings'),
      ].forEach((load) => load().catch(() => {}));
    }, 800);
    return () => clearTimeout(t);
  }, []);
  // Rest alerts: when the phone locks mid-rest, the push server notifies at the exact end time.
  const restAlertsOn = useRef(settings.restAlerts);
  restAlertsOn.current = settings.restAlerts;
  useEffect(() => {
    watchRestAlerts(() => useRestTimer.getState(), () => restAlertsOn.current);
  }, []);
  useEffect(() => {
    autoSync();
    const onVis = () => document.visibilityState === 'visible' && autoSync();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  // Screen transitions: deeper pages slide in from the right, going back slides from the left, tabs fade up.
  const prevPath = useRef(loc.pathname);
  const depth = (p: string) => p.split('/').filter(Boolean).length;
  // Between main tabs: a short sideways glide in the direction of the tab you picked (no fade from blank).
  const TAB_ORDER = ['/today', '/food', '/body', '/stats', '/coach'];
  const tabIdx = (p: string) => TAB_ORDER.findIndex((t) => p.startsWith(t));
  const fromTab = tabIdx(prevPath.current);
  const toTab = tabIdx(loc.pathname);
  const transition =
    fromTab >= 0 && toTab >= 0 && depth(loc.pathname) === 1 && depth(prevPath.current) === 1
      ? toTab > fromTab ? 'tab-next' : toTab < fromTab ? 'tab-prev' : ''
      : depth(loc.pathname) > depth(prevPath.current) ? 'page-right' : depth(loc.pathname) < depth(prevPath.current) ? 'page-left' : 'page-up';
  useEffect(() => {
    prevPath.current = loc.pathname;
  }, [loc.pathname]);
  const hideTabs = loc.pathname.startsWith('/onboarding');
  if (!isOnboarded && !hideTabs) return <Navigate to="/onboarding" replace />;
  return (
    <>
      <Suspense fallback={<div className="h-full bg-bg" />}>
      <div key={loc.pathname} className={transition}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/today" element={<Today />} />
        <Route path="/food" element={<Food />} />
        <Route path="/body" element={<Body />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/coach" element={<Coach />} />
        <Route path="/achievements" element={<Achievements />} />
        <Route path="/history" element={<History />} />
        <Route path="/recap" element={<WeeklyRecap />} />
        <Route path="/settings" element={<SettingsHome />} />
        <Route path="/settings/profile" element={<ProfileSettings />} />
        <Route path="/settings/routines" element={<Routines />} />
        <Route path="/settings/routines/:id" element={<TemplateEditor />} />
        <Route path="/settings/exercises" element={<ExerciseLibrary />} />
        <Route path="/settings/preferences" element={<Preferences />} />
        <Route path="/settings/ai" element={<AISettings />} />
        <Route path="/settings/backup" element={<Backup />} />
        <Route path="/settings/developer" element={<Developer />} />
        <Route path="/settings/health" element={<HealthSettings />} />
        <Route path="/settings/reminders" element={<RemindersSettings />} />
        <Route path="/settings/sync" element={<CloudSync />} />
        <Route path="/settings/delete-account" element={<DeleteAccount />} />
        <Route path="/settings/reset" element={<ResetData />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
      </div>
      </Suspense>
      {!hideTabs && <TabBar />}
      <Toaster />
      <UpdatePrompt />
      <AccountChoice />
      <AuthReturn />
      <CelebrationLayer />
      {isOnboarded && <AchievementWatcher />}
    </>
  );
}

export default function App() {
  const [ready, setReady] = useState<null | { onboarded: boolean }>(null);
  useEffect(() => {
    (async () => {
      await initDb();
      const s = await getSettings();
      setReady({ onboarded: s.onboarded });
    })().catch((e) => {
      console.error(e);
      setReady({ onboarded: true });
    });
  }, []);
  if (!ready) return <div className="h-full bg-bg" />;
  return (
    <ErrorBoundary>
      <HashRouter>
        <Shell onboarded={ready.onboarded} />
      </HashRouter>
    </ErrorBoundary>
  );
}
