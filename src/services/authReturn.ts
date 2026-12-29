// Reads what Supabase put in the address when it sends someone back to Forge (Google sign-in, or a link in an email).
// Runs before the router, which would otherwise treat it as a page. Kept free of the Supabase library.
import { syncConfigured } from './syncEnv';

export type AuthReturn =
  | { kind: 'google'; code: string }
  | { kind: 'recovery'; accessToken: string; refreshToken: string }
  | { kind: 'confirmed' }
  | { kind: 'error'; message: string };

/** Set when leaving for Google, so a stray ?code= in a link is never treated as a sign-in. */
export const GOOGLE_PENDING = 'forge.googlePending';

export function parseAuthReturn(search: string, hash: string, googlePending: boolean): AuthReturn | null {
  const q = new URLSearchParams(search);
  const h = new URLSearchParams(/^#\w+=/.test(hash) ? hash.slice(1) : '');
  // The Fitbit connection also returns #access_token / #error, but never with a refresh token or an error_code.
  const failed = [q, h].find((p) => p.has('error') && p.has('error_code')) ?? (googlePending && q.has('error') ? q : null);
  if (failed) {
    const code = failed.get('error_code');
    if (code === 'otp_expired') return { kind: 'error', message: 'That email link has expired or was already used. Ask for a new one.' };
    if (failed.get('error') === 'access_denied') return { kind: 'error', message: 'Sign-in was cancelled.' };
    return { kind: 'error', message: "Sign-in didn't work. Please try again." };
  }
  if (googlePending && q.get('code')) return { kind: 'google', code: q.get('code')! };
  const accessToken = h.get('access_token');
  const refreshToken = h.get('refresh_token');
  if (!accessToken || !refreshToken) return null;
  // Only a password reset uses the tokens. Anything else would sign this browser in from a link, which nobody asked for.
  return h.get('type') === 'recovery' ? { kind: 'recovery', accessToken, refreshToken } : { kind: 'confirmed' };
}

let result: AuthReturn | null = null;
let fromGoogle = false;

export function captureAuthReturn(): void {
  if (!syncConfigured) return;
  result = parseAuthReturn(location.search, location.hash, localStorage.getItem(GOOGLE_PENDING) === '1');
  fromGoogle = result?.kind === 'google';
  localStorage.removeItem(GOOGLE_PENDING);
  if (result) history.replaceState(null, '', `${location.pathname}#/today`); // tokens must not stay in the address
}

/** This page load is the way back from Google, so sign-in is still finishing. */
export const cameFromGoogle = () => fromGoogle;
/** Hand the result over once. */
export function takeAuthReturn<K extends AuthReturn['kind']>(kind: K): Extract<AuthReturn, { kind: K }> | null {
  if (result?.kind !== kind) return null;
  const r = result as Extract<AuthReturn, { kind: K }>;
  result = null;
  return r;
}
