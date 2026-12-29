/**
 * The readable cookie the server sets next to the HttpOnly refresh credential. It carries no
 * secret, only "this browser can renew its session"; the credential itself never reaches
 * JavaScript.
 */
export const SESSION_HINT_COOKIE = 'taskflow_session';

/** Readable CSRF cookie written by Spring Security's CookieCsrfTokenRepository. */
export const XSRF_COOKIE = 'XSRF-TOKEN';

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const raw of document.cookie.split(';')) {
    const part = raw.trim();
    if (part.startsWith(prefix) && part.length > prefix.length) {
      const value = part.slice(prefix.length);
      try {
        return decodeURIComponent(value);
      } catch {
        // A malformed percent escape in a cookie must not crash auth bootstrap or API calls.
        return value;
      }
    }
  }
  return null;
}

/** Whether this browser holds a refresh session it may renew (false during SSR). */
export function hasRenewableSession(): boolean {
  return readCookie(SESSION_HINT_COOKIE) !== null;
}

export function getXsrfToken(): string | null {
  return readCookie(XSRF_COOKIE);
}
