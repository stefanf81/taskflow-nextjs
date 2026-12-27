import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, sessionCoordinator } from './http-client';
import {
  ApiError,
  extractApiError,
  NETWORK_ERROR_MESSAGE,
  RequestValidationError,
} from './validation';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('http-client', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = 'taskflow_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    sessionCoordinator.bumpEpoch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('attaches X-XSRF-TOKEN header on mutating requests', async () => {
    document.cookie = 'XSRF-TOKEN=test-csrf-token; path=/';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    await apiRequest('/api/v1/catalog', { method: 'POST', body: { name: 'Fade' } });

    const [, init] = fetchMock.mock.calls[0] ?? [];
    const headers = init?.headers as Headers;
    expect(headers.get('X-XSRF-TOKEN')).toBe('test-csrf-token');
  });

  it('renews session once on 401 when taskflow_session cookie is present and replays request', async () => {
    document.cookie = 'taskflow_session=1; path=/';
    document.cookie = 'XSRF-TOKEN=old-token; path=/';

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: 'Expired' }, 401))
      .mockImplementationOnce(async () => {
        document.cookie = 'XSRF-TOKEN=fresh-token; path=/';
        return jsonResponse({ username: 'admin', role: 'ROLE_ADMIN', emailVerified: true }, 200);
      })
      .mockResolvedValueOnce(jsonResponse({ items: [] }, 200));

    const result = await apiRequest('/api/v1/appointments', { method: 'POST', body: {} });
    expect(result).toEqual({ items: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const replayHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(replayHeaders.get('X-XSRF-TOKEN')).toBe('fresh-token');
  });

  it('does not attempt session renewal for public requests', async () => {
    document.cookie = 'taskflow_session=1; path=/';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: 'Invalid credentials' }, 401));

    await expect(
      apiRequest('/api/v1/auth/login', { method: 'POST', body: {}, isPublic: true }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('recovers from 403 on refresh by fetching CSRF token once and notifies session renewal listeners', async () => {
    document.cookie = 'taskflow_session=1; path=/';
    const renewed = vi.fn();
    const off = sessionCoordinator.onSessionRenewed(renewed);

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ detail: 'Expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ detail: 'CSRF missing' }, 403))
      .mockImplementationOnce(async () => {
        document.cookie = 'XSRF-TOKEN=refetched-token; path=/';
        return new Response(null, { status: 204 });
      })
      .mockResolvedValueOnce(
        jsonResponse({ username: 'alice@example.com', role: 'ROLE_CUSTOMER', emailVerified: true }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    try {
      const res = await apiRequest('/api/v1/customer/appointments', { method: 'GET' });
      expect(res).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(5);
      expect(renewed).toHaveBeenCalledWith({
        username: 'alice@example.com',
        role: 'ROLE_CUSTOMER',
        emailVerified: true,
      });
    } finally {
      off();
    }
  });
});

describe('extractApiError', () => {
  it('prefers RFC 9457 detail over generic title and fallback', () => {
    const err = new ApiError(400, { title: 'Bad Request', detail: 'Slot is already booked.' });
    expect(extractApiError(err, 'Fallback')).toBe('Slot is already booked.');
  });

  it('returns network error message for status 0', () => {
    expect(extractApiError(new ApiError(0, null), 'Fallback')).toBe(NETWORK_ERROR_MESSAGE);
  });

  it('returns validation error message for RequestValidationError', () => {
    expect(
      extractApiError(new RequestValidationError('Invalid email', 'email', null), 'Fallback'),
    ).toBe('Invalid email');
  });
});
