import { NextResponse, type NextRequest } from 'next/server';

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8080';

/** Hop-by-hop headers that must never be forwarded across proxy boundaries (RFC 9110 §7.6.1). */
const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
]);

export function getBackendBaseUrl(): string {
  const raw = process.env.BACKEND_URL?.trim() || DEFAULT_BACKEND_URL;
  return raw.replace(/\/+$/, '');
}

export function buildForwardHeaders(request: NextRequest): Headers {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.append(key, value);
    }
  });

  const forwardedHost = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (forwardedHost) {
    headers.set('x-forwarded-host', forwardedHost);
  }
  const forwardedProto =
    request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(/:$/, '');
  if (forwardedProto) {
    headers.set('x-forwarded-proto', forwardedProto);
  }
  return headers;
}

export function buildResponseHeaders(
  upstreamHeaders: Headers,
  extra?: Record<string, string>,
): Headers {
  const headers = new Headers();
  upstreamHeaders.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) {
      return;
    }
    headers.append(key, value);
  });

  // Preserve multiple Set-Cookie headers intact (access_token, refresh_token, taskflow_session, XSRF-TOKEN).
  const setCookies =
    typeof upstreamHeaders.getSetCookie === 'function' ? upstreamHeaders.getSetCookie() : [];
  for (const cookie of setCookies) {
    headers.append('set-cookie', cookie);
  }

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

export async function proxyApiRequest(
  request: NextRequest,
  upstreamPath: string,
): Promise<Response> {
  const search = request.nextUrl.search;
  const targetUrl = `${getBackendBaseUrl()}${upstreamPath}${search}`;
  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  try {
    const body = hasBody ? await request.arrayBuffer() : undefined;
    const upstream = await fetch(targetUrl, {
      method,
      headers: buildForwardHeaders(request),
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: request.signal,
    });

    const responseHeaders = buildResponseHeaders(upstream.headers);
    if (method === 'HEAD' || upstream.status === 204 || upstream.status === 304) {
      return new Response(null, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    const responseBody = await upstream.arrayBuffer();
    return new Response(responseBody, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      {
        title: 'Bad Gateway',
        status: 502,
      },
      {
        status: 502,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }
}
