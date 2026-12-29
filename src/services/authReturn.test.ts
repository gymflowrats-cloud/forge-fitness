import { describe, expect, it } from 'vitest';
import { parseAuthReturn } from './authReturn';

describe('parseAuthReturn', () => {
  it('ignores normal pages and the Fitbit connection', () => {
    expect(parseAuthReturn('', '#/today', false)).toBeNull();
    expect(parseAuthReturn('', '#/history?session=1', true)).toBeNull();
    expect(parseAuthReturn('', '#access_token=a&expires_in=3600&state=s', false)).toBeNull();
    expect(parseAuthReturn('', '#error=access_denied&state=s', false)).toBeNull();
  });
  it('accepts a Google code only when this phone started the sign-in', () => {
    expect(parseAuthReturn('?code=c', '', true)).toEqual({ kind: 'google', code: 'c' });
    expect(parseAuthReturn('?code=c', '', false)).toBeNull();
  });
  it('reads a reset link, and does not hand over tokens from any other link', () => {
    expect(parseAuthReturn('', '#access_token=a&refresh_token=r&type=recovery', false)).toEqual({ kind: 'recovery', accessToken: 'a', refreshToken: 'r' });
    expect(parseAuthReturn('', '#access_token=a&refresh_token=r&type=signup', false)).toEqual({ kind: 'confirmed' });
  });
  it('explains failures', () => {
    expect(parseAuthReturn('', '#error=access_denied&error_code=otp_expired&error_description=x', false)).toMatchObject({ kind: 'error', message: expect.stringContaining('expired') });
    expect(parseAuthReturn('?error=access_denied', '', true)).toMatchObject({ kind: 'error', message: expect.stringContaining('cancelled') });
  });
});
