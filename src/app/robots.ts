import type { MetadataRoute } from 'next';

export const dynamic = 'force-dynamic';

function getSiteUrl(): string {
  const raw = process.env.SITE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return (raw || 'https://taskflow.local').replace(/\/+$/, '');
}

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/customer'],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
