import { afterEach, describe, expect, it } from 'vitest';
import { getSiteUrl } from './site-url';

const originalSiteUrl = process.env.SITE_URL;
const originalPublicSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

function restoreEnv() {
  if (originalSiteUrl === undefined) delete process.env.SITE_URL;
  else process.env.SITE_URL = originalSiteUrl;
  if (originalPublicSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = originalPublicSiteUrl;
}

describe('getSiteUrl', () => {
  afterEach(restoreEnv);

  it('normalizes a configured origin and strips trailing slashes', () => {
    process.env.SITE_URL = 'https://shop.example.com/';
    expect(getSiteUrl()).toBe('https://shop.example.com');

    process.env.SITE_URL = 'https://shop.example.com/base///';
    expect(getSiteUrl()).toBe('https://shop.example.com/base');
  });

  it('uses NEXT_PUBLIC_SITE_URL when SITE_URL is unset and drops query/hash noise', () => {
    delete process.env.SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = 'https://shop.example.com/?utm=1#top';
    expect(getSiteUrl()).toBe('https://shop.example.com');
  });

  it('falls back to the default for malformed URLs instead of throwing', () => {
    process.env.SITE_URL = 'barber.example.com';
    expect(getSiteUrl()).toBe('https://taskflow.local');

    process.env.SITE_URL = 'https://exa mple.com';
    expect(getSiteUrl()).toBe('https://taskflow.local');
  });

  it('rejects non-http(s) schemes and falls back to the default', () => {
    process.env.SITE_URL = 'javascript:alert(1)';
    expect(getSiteUrl()).toBe('https://taskflow.local');

    process.env.SITE_URL = 'ftp://shop.example.com';
    expect(getSiteUrl()).toBe('https://taskflow.local');
  });

  it('uses the default when neither variable is set', () => {
    delete process.env.SITE_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(getSiteUrl()).toBe('https://taskflow.local');
  });
});
