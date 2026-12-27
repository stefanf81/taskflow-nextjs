import { NextResponse, type NextRequest } from 'next/server';

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/**
 * Next.js 16 proxy entrypoint: attaches Content-Security-Policy on document routes and ensures
 * sensitive authenticated routes are never stored in shared/browser disk caches.
 */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const { pathname } = request.nextUrl;

  if (!pathname.startsWith('/api/')) {
    response.headers.set('Content-Security-Policy', CSP_DIRECTIVES);
  }

  if (pathname.startsWith('/admin') || pathname.startsWith('/customer')) {
    response.headers.set('Cache-Control', 'no-store');
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|assets/).*)'],
};
