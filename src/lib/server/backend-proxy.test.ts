import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildForwardHeaders,
  buildResponseHeaders,
  getBackendBaseUrl,
  proxyApiRequest,
} from './backend-proxy';

describe('backend-proxy helpers', () => {
  const origTrustProxy = process.env.TRUST_PROXY;

  afterEach(() => {
    if (origTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = origTrustProxy;
  });

  it('strips trailing slashes from BACKEND_URL', () => {
    const previous = process.env.BACKEND_URL;
    process.env.BACKEND_URL = 'http://backend:8080///';
    try {
      expect(getBackendBaseUrl()).toBe('http://backend:8080');
    } finally {
      if (previous === undefined) delete process.env.BACKEND_URL;
      else process.env.BACKEND_URL = previous;
    }
  });

  it('drops hop-by-hop response headers and preserves Set-Cookie headers', () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      connection: 'keep-alive',
      'transfer-encoding': 'chunked',
      'x-custom': 'ok',
    });
    upstream.append('set-cookie', 'access_token=abc; HttpOnly; SameSite=Strict');
    upstream.append('set-cookie', 'taskflow_session=1; SameSite=Strict');

    const headers = buildResponseHeaders(upstream);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-custom')).toBe('ok');
    expect(headers.get('connection')).toBeNull();
    expect(headers.get('transfer-encoding')).toBeNull();
    expect(headers.getSetCookie()).toHaveLength(2);
  });

  it('strips same-origin Origin header so Spring treats proxied local requests as same-origin', () => {
    delete process.env.TRUST_PROXY;
    const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
      },
    });

    const headers = buildForwardHeaders(req);
    expect(headers.get('origin')).toBeNull();
    expect(headers.get('x-forwarded-proto')).toBe('http');
  });

  it('forwards cross-origin Origin headers intact so Spring CORS enforcement rejects them', () => {
    delete process.env.TRUST_PROXY;
    const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://evil.example',
      },
    });

    const headers = buildForwardHeaders(req);
    expect(headers.get('origin')).toBe('https://evil.example');
  });

  it('strips spoofed client forwarding headers when TRUST_PROXY is not enabled', () => {
    delete process.env.TRUST_PROXY;
    const req = new NextRequest('http://localhost:3000/api/v1/appointments', {
      method: 'GET',
      headers: {
        host: 'localhost:3000',
        forwarded: 'for=1.2.3.4;proto=https',
        'x-forwarded-for': '1.2.3.4',
        'x-forwarded-host': 'spoofed.example',
        'x-forwarded-proto': 'https',
        'x-real-ip': '1.2.3.4',
      },
    });

    const headers = buildForwardHeaders(req);
    expect(headers.get('forwarded')).toBeNull();
    expect(headers.get('x-forwarded-for')).toBeNull();
    expect(headers.get('x-forwarded-host')).toBeNull();
    expect(headers.get('x-real-ip')).toBeNull();
    expect(headers.get('x-forwarded-proto')).toBe('http');
  });

  it('preserves sanitized forwarding headers when TRUST_PROXY=true', () => {
    process.env.TRUST_PROXY = 'true';
    const req = new NextRequest('http://127.0.0.1:3000/api/v1/appointments', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3000',
        'x-forwarded-for': '203.0.113.9',
        'x-forwarded-host': 'barber.example.com',
        'x-forwarded-proto': 'https',
        origin: 'https://barber.example.com',
      },
    });

    const headers = buildForwardHeaders(req);
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.9');
    expect(headers.get('x-forwarded-host')).toBe('barber.example.com');
    expect(headers.get('x-forwarded-proto')).toBe('https');
    expect(headers.get('origin')).toBeNull();
  });

  it('rejects oversized request bodies with 413 Problem Details', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/appointments', {
      method: 'POST',
      headers: {
        'content-length': String(128 * 1024),
        'content-type': 'application/json',
      },
      body: 'x'.repeat(100),
    });

    const res = await proxyApiRequest(req, '/api/v1/appointments');
    expect(res.status).toBe(413);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
  });
});
