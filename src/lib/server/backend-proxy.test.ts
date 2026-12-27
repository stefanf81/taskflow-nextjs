import { describe, expect, it } from 'vitest';
import { buildResponseHeaders, getBackendBaseUrl } from './backend-proxy';

describe('backend-proxy helpers', () => {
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
});
