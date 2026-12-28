// Meal reminder push notifications. The phone subscribes with its browser's push service and registers that
// address + meal times + time zone with our Cloudflare Worker (push-worker/), which sends at each meal time.
import config from '../pushConfig.json';
import { pushIsStale, pushRefreshed } from '../db/accounts';
import { effectiveMealTimes, getSettings, setSetting } from '../db/settings';
import { platform } from '../lib/install';

export type PushStatus = 'ready' | 'not_configured' | 'unsupported' | 'needs_install' | 'denied';

const isIOS = () => platform() === 'ios';
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function pushStatus(): PushStatus {
  if (!config.url || !config.publicKey) return 'not_configured';
  // iPhone only allows web push for apps added to the Home Screen (iOS 16.4+).
  if (isIOS() && !isStandalone()) return 'needs_install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

function keyBytes(b64url: string) {
  const s = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function post(path: string, body: unknown) {
  const res = await fetch(config.url.replace(/\/$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Reminder server error (${res.status})`);
  return data;
}

async function currentSubscription(create: boolean): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing || !create) return existing;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) });
}

let endpoint: string | null = null; // cached so the lock-screen handler can send without awaiting the service worker

/** Ask for permission (must be called from a tap) and subscribe this phone. */
async function ensureSubscribed(): Promise<void> {
  const status = pushStatus();
  if (status !== 'ready') throw new Error(status);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('denied');
  await syncReminders(true);
}

export async function enableReminders(): Promise<void> {
  await setSetting('mealReminders', true);
  try {
    await ensureSubscribed();
  } catch (e) {
    await setSetting('mealReminders', false);
    throw e;
  }
}

export async function enableRestAlerts(): Promise<void> {
  await setSetting('restAlerts', true);
  try {
    await ensureSubscribed();
  } catch (e) {
    await setSetting('restAlerts', false);
    throw e;
  }
}

/** Send the current meal times (none if meal reminders are off) + time zone to the server. */
export async function syncReminders(create = false): Promise<void> {
  const s = await getSettings();
  const sub = await currentSubscription(create);
  if (!sub) throw new Error('not_subscribed');
  endpoint = sub.endpoint;
  await post('/subscribe', {
    subscription: sub.toJSON(),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    times: s.mealReminders ? effectiveMealTimes(s.meals, s.mealTimes) : {},
  });
  await setSetting('lastPushSync', new Date().toISOString());
}

/** Unsubscribe the phone once neither meal reminders nor rest alerts need it. */
async function releaseIfUnused() {
  const s = await getSettings();
  if (pushStatus() === 'not_configured' || !('serviceWorker' in navigator)) return;
  if (s.mealReminders || s.restAlerts) {
    await syncReminders().catch(() => {});
    return;
  }
  const sub = await currentSubscription(false);
  if (!sub) return;
  await post('/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
  endpoint = null;
}

export async function disableReminders(): Promise<void> {
  await setSetting('mealReminders', false);
  await releaseIfUnused();
}

export async function disableRestAlerts(): Promise<void> {
  await setSetting('restAlerts', false);
  await releaseIfUnused();
}

// ---- Rest alerts: schedule on leaving the app mid-rest, cancel on return ----
let restScheduled = false;
const beacon = (path: string, body: unknown) =>
  fetch(config.url.replace(/\/$/, '') + path, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});

/**
 * Wire up rest alerts. `getRest` returns the running rest (end time + label) or null.
 * Uses keepalive requests so they still go out as iOS suspends the page.
 */
export function watchRestAlerts(getRest: () => { endsAt: number | null; label: string }, enabled: () => boolean) {
  if (!('serviceWorker' in navigator) || pushStatus() === 'not_configured') return;
  navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((sub) => { endpoint = sub?.endpoint ?? null; }).catch(() => {});
  const onChange = () => {
    if (!endpoint || !enabled()) return;
    if (document.visibilityState === 'hidden') {
      const { endsAt, label } = getRest();
      if (endsAt && endsAt - Date.now() > 3000) {
        beacon('/rest', { endpoint, at: endsAt, label });
        restScheduled = true;
      }
    } else if (restScheduled) {
      restScheduled = false;
      beacon('/rest/cancel', { endpoint });
    }
  };
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('pagehide', onChange);
}

export async function sendTestReminder(): Promise<void> {
  const sub = await currentSubscription(false);
  if (!sub) throw new Error('not_subscribed');
  const r = await post('/test', { endpoint: sub.endpoint });
  if (!r.ok) throw new Error(`Push service answered ${r.status}`);
}

/**
 * After changing account: this phone's reminders on the server are still the previous person's, so replace them
 * with the open account's (none, if it has reminders off). Tried again on the next open if it fails.
 */
export async function replaceRemindersAfterSwitch(): Promise<void> {
  if (!pushIsStale()) return;
  try {
    if (pushStatus() === 'ready' && Notification.permission === 'granted') {
      const s = await getSettings();
      if ((await currentSubscription(false)) || s.mealReminders || s.restAlerts) await syncReminders(s.mealReminders || s.restAlerts);
    }
    pushRefreshed();
  } catch {
    /* offline or server down */
  }
}

/** On app open: re-register at most once a day (keeps time zone and a rotated subscription current). */
export async function refreshRemindersOnOpen(): Promise<void> {
  try {
    const s = await getSettings();
    if (!(s.mealReminders || s.restAlerts) || pushStatus() !== 'ready' || Notification.permission !== 'granted') return;
    if (s.lastPushSync && Date.now() - Date.parse(s.lastPushSync) < 20 * 3600 * 1000) return;
    await syncReminders(true);
  } catch {
    /* offline or server down: try again next open */
  }
}
