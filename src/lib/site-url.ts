const DEFAULT_SITE_URL = 'https://taskflow.local';

/**
 * Resolve the configured public site URL (scheme + authority + optional base path).
 * Malformed or unsupported values fall back to the local default so metadata generation
 * in the root layout, robots.txt, and sitemap.xml can never throw during a request.
 */
export function getSiteUrl(): string {
  const raw = process.env.SITE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_SITE_URL;
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return DEFAULT_SITE_URL;
  }
}
