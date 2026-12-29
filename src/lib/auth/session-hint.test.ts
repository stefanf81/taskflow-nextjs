import { afterEach, describe, expect, it } from 'vitest';
import {
  SESSION_HINT_COOKIE,
  XSRF_COOKIE,
  getXsrfToken,
  hasRenewableSession,
  readCookie,
} from './session-hint';

function expireCookie(name: string) {
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

describe('session cookie helpers', () => {
  afterEach(() => {
    expireCookie(SESSION_HINT_COOKIE);
    expireCookie(XSRF_COOKIE);
  });

  it('reads and decodes URI-encoded cookie values', () => {
    document.cookie = `${XSRF_COOKIE}=token%20value; path=/`;
    expect(readCookie(XSRF_COOKIE)).toBe('token value');
  });

  it('returns malformed percent-encoded values verbatim instead of throwing', () => {
    document.cookie = `${SESSION_HINT_COOKIE}=bad%value; path=/`;
    expect(() => readCookie(SESSION_HINT_COOKIE)).not.toThrow();
    expect(readCookie(SESSION_HINT_COOKIE)).toBe('bad%value');
    expect(hasRenewableSession()).toBe(true);

    document.cookie = `${XSRF_COOKIE}=tok%; path=/`;
    expect(getXsrfToken()).toBe('tok%');
  });

  it('returns null when the requested cookie is absent', () => {
    expect(readCookie('missing')).toBeNull();
    expect(hasRenewableSession()).toBe(false);
    expect(getXsrfToken()).toBeNull();
  });
});
