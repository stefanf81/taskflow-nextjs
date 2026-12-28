import { NextResponse, type NextRequest } from 'next/server';

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8080';
const MAX_PROXY_BODY_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 30_000;

class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload Too Large');
    this.name = 'PayloadTooLargeError';
  }
}

/**
 * Reads the incoming request body incrementally, cancelling the stream the instant the byte count
 * exceeds `maxBytes` so large chunked/unknown-length payloads are never buffered into memory.
 */
async function readBoundedBody(
  request: NextRequest,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  if (!request.body) {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > maxBytes) throw new PayloadTooLargeError();
    return buf.byteLength > 0 ? new Uint8Array(buf) : undefined;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (total === 0) return undefined;
  if (chunks.length === 1) return chunks[0];

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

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

/** Client-supplied forwarding metadata stripped unless TRUST_PROXY=true. */
const FORWARDING_REQUEST_HEADERS = new Set([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-prefix',
  'x-forwarded-proto',
  'x-real-ip',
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

export function isTrustedProxyEnabled(): boolean {
  return process.env.TRUST_PROXY?.trim().toLowerCase() === 'true';
}

function normalizeProto(raw: string | null | undefined, fallback: string): string {
  const candidate = raw?.split(',')[0]?.trim().toLowerCase();
  if (candidate === 'http' || candidate === 'https') {
    return candidate;
  }
  const cleanFallback = fallback.replace(/:$/, '').toLowerCase();
  return cleanFallback === 'https' ? 'https' : 'http';
}

function resolvePublicOrigin(request: NextRequest, trustedProxy: boolean): string | null {
  const host = trustedProxy
    ? (request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ??
      request.headers.get('host')?.trim())
    : request.headers.get('host')?.trim();
  if (!host) return null;
  const proto = normalizeProto(
    trustedProxy ? request.headers.get('x-forwarded-proto') : null,
    request.nextUrl.protocol,
  );
  return `${proto}://${host}`.toLowerCase();
}

export function buildForwardHeaders(request: NextRequest): Headers {
  const trustedProxy = isTrustedProxyEnabled();
  const publicOrigin = resolvePublicOrigin(request, trustedProxy);
  const headers = new Headers();

  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower) || FORWARDING_REQUEST_HEADERS.has(lower)) {
      return;
    }
    // Same-origin proxy normalization: when the browser sends a same-origin Origin matching this
    // Next.js server's own public origin, strip it before forwarding to the backend (whose Host
    // differs in local/container topologies) so Spring treats it as a same-origin proxied request.
    // Any truly cross-origin Origin is forwarded verbatim so Spring's CorsFilter rejects it.
    if (lower === 'origin' && publicOrigin && value.trim().toLowerCase() === publicOrigin) {
      return;
    }
    headers.append(key, value);
  });

  const forwardedProto = normalizeProto(
    trustedProxy ? request.headers.get('x-forwarded-proto') : null,
    request.nextUrl.protocol,
  );
  headers.set('x-forwarded-proto', forwardedProto);

  if (trustedProxy) {
    const forwardedFor = request.headers.get('x-forwarded-for')?.trim();
    if (forwardedFor) {
      headers.set('x-forwarded-for', forwardedFor);
    }
    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) {
      headers.set('x-real-ip', realIp);
    }
    const forwardedHost = request.headers.get('x-forwarded-host')?.trim();
    if (forwardedHost) {
      headers.set('x-forwarded-host', forwardedHost);
    }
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

function problemResponse(status: number, title: string): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status }), {
    status,
    headers: {
      'Content-Type': 'application/problem+json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function proxyApiRequest(
  request: NextRequest,
  upstreamPath: string,
): Promise<Response> {
  const search = request.nextUrl.search;
  const targetUrl = `${getBackendBaseUrl()}${upstreamPath}${search}`;
  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (hasBody && Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
    return problemResponse(413, 'Payload Too Large');
  }

  try {
    const body = hasBody ? await readBoundedBody(request, MAX_PROXY_BODY_BYTES) : undefined;

    const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
    const signal =
      typeof AbortSignal.any === 'function'
        ? AbortSignal.any([request.signal, timeoutSignal])
        : request.signal;

    const upstream = await fetch(targetUrl, {
      method,
      headers: buildForwardHeaders(request),
      body: body
        ? (body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer)
        : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal,
    });

    const responseHeaders = buildResponseHeaders(upstream.headers);
    if (method === 'HEAD' || upstream.status === 204 || upstream.status === 304) {
      return new Response(null, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    // Stream upstream responses directly instead of buffering the entire payload in memory.
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return problemResponse(413, 'Payload Too Large');
    }
    if (err instanceof Error && err.name === 'TimeoutError') {
      return problemResponse(504, 'Gateway Timeout');
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      return new NextResponse(null, { status: 499 });
    }
    return problemResponse(502, 'Bad Gateway');
  }
}
