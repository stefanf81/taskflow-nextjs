import { NextResponse, type NextRequest } from 'next/server';
import {
  buildForwardHeaders,
  buildResponseHeaders,
  getBackendBaseUrl,
} from '@/lib/server/backend-proxy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Dedicated streaming proxy for the admin SSE endpoint (`GET /api/v1/appointments/events`).
 * Disables buffering and compression so live booking events and eviction notices reach the browser
 * immediately, while forwarding HttpOnly session cookies intact.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const targetUrl = `${getBackendBaseUrl()}/api/v1/appointments/events${request.nextUrl.search}`;
  const headers = buildForwardHeaders(request);
  headers.set('accept', 'text/event-stream');
  headers.delete('accept-encoding');

  try {
    const upstream = await fetch(targetUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      cache: 'no-store',
      signal: request.signal,
    });

    if (!upstream.ok || !upstream.body) {
      const responseHeaders = buildResponseHeaders(upstream.headers, {
        'Cache-Control': 'no-store',
      });
      const text = await upstream.text().catch(() => '');
      return new Response(text || null, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    const responseHeaders = buildResponseHeaders(upstream.headers, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { title: 'Bad Gateway', status: 502 },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
