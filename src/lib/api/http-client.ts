import { loginResponseSchema } from '@taskflow/schemas';
import type { LoginResponse } from '@/types/api';
import { getXsrfToken, hasRenewableSession } from '@/lib/auth/session-hint';
import { ApiError, parseResponse } from './validation';

const XSRF_HEADER = 'X-XSRF-TOKEN';
const DEFAULT_TIMEOUT_MS = 15_000;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface RequestOptions {
  method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  /** True for endpoints callable without an authenticated session (mirrors Angular PUBLIC_REQUEST). */
  isPublic?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type SessionChangeKind = 'started' | 'ended';
type UnauthorizedListener = () => void;
type SessionRenewedListener = (session: LoginResponse) => void;
type SessionChangedListener = (kind: SessionChangeKind) => void;

/**
 * Raised when a sign-in or sign-out overtook an in-flight session renewal so stale cookies or
 * principals never overwrite the newer session state.
 */
export class SessionChangedError extends Error {
  constructor() {
    super('The session changed while it was being renewed.');
    this.name = 'SessionChangedError';
  }
}

function parseRetryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isNaN(timestamp)) {
    const delta = Math.ceil((timestamp - Date.now()) / 1000);
    return Math.max(0, delta);
  }
  return null;
}

class SessionCoordinator {
  epoch = 0;
  renewals = 0;
  private sessionAbortController = new AbortController();
  private inflightRenewal: { epoch: number; promise: Promise<LoginResponse> } | null = null;
  private inflightCsrf: { epoch: number; promise: Promise<void> } | null = null;
  private unauthorizedListeners = new Set<UnauthorizedListener>();
  private sessionRenewedListeners = new Set<SessionRenewedListener>();
  private sessionChangedListeners = new Set<SessionChangedListener>();

  get sessionSignal(): AbortSignal {
    return this.sessionAbortController.signal;
  }

  bumpEpoch(): void {
    this.epoch += 1;
    this.inflightRenewal = null;
    this.inflightCsrf = null;
    this.sessionAbortController.abort();
    this.sessionAbortController = new AbortController();
  }

  async ensureCsrfToken(): Promise<void> {
    if (getXsrfToken()) return;
    if (this.inflightCsrf && this.inflightCsrf.epoch === this.epoch) {
      return this.inflightCsrf.promise;
    }
    const startedUnder = this.epoch;
    const promise = executeFetch('/api/v1/auth/csrf', {
      method: 'GET',
      isPublic: true,
    }).then(() => undefined);
    const entry = { epoch: startedUnder, promise };
    this.inflightCsrf = entry;
    try {
      await promise;
    } finally {
      if (this.inflightCsrf === entry) {
        this.inflightCsrf = null;
      }
    }
  }

  onUnauthorized(listener: UnauthorizedListener): () => void {
    this.unauthorizedListeners.add(listener);
    return () => {
      this.unauthorizedListeners.delete(listener);
    };
  }

  onSessionRenewed(listener: SessionRenewedListener): () => void {
    this.sessionRenewedListeners.add(listener);
    return () => {
      this.sessionRenewedListeners.delete(listener);
    };
  }

  onSessionChanged(listener: SessionChangedListener): () => void {
    this.sessionChangedListeners.add(listener);
    return () => {
      this.sessionChangedListeners.delete(listener);
    };
  }

  notifyUnauthorized(): void {
    for (const listener of this.unauthorizedListeners) {
      listener();
    }
  }

  notifySessionChanged(kind: SessionChangeKind): void {
    for (const listener of this.sessionChangedListeners) {
      listener(kind);
    }
  }

  private notifySessionRenewed(session: LoginResponse): void {
    for (const listener of this.sessionRenewedListeners) {
      listener(session);
    }
  }

  async renewSession(): Promise<LoginResponse> {
    if (this.inflightRenewal && this.inflightRenewal.epoch === this.epoch) {
      return this.inflightRenewal.promise;
    }
    const startedUnder = this.epoch;
    const promise = (async () => {
      let raw: unknown;
      try {
        raw = await executeFetch('/api/v1/auth/refresh', {
          method: 'POST',
          isPublic: true,
        });
      } catch (err) {
        // Recover once from a missing or rotated XSRF cookie before giving up.
        if (err instanceof ApiError && err.status === 403 && this.epoch === startedUnder) {
          await executeFetch('/api/v1/auth/csrf', {
            method: 'GET',
            isPublic: true,
          });
          if (this.epoch !== startedUnder) {
            throw new SessionChangedError();
          }
          raw = await executeFetch('/api/v1/auth/refresh', {
            method: 'POST',
            isPublic: true,
          });
        } else {
          throw err;
        }
      }

      if (this.epoch !== startedUnder) {
        throw new SessionChangedError();
      }
      const parsed = parseResponse(loginResponseSchema, raw, 'POST /api/v1/auth/refresh');
      this.renewals += 1;
      this.notifySessionRenewed(parsed);
      return parsed;
    })();

    const entry = { epoch: startedUnder, promise };
    this.inflightRenewal = entry;
    try {
      return await promise;
    } finally {
      if (this.inflightRenewal === entry) {
        this.inflightRenewal = null;
      }
    }
  }
}

export const sessionCoordinator = new SessionCoordinator();

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 304) return undefined;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') || contentType.includes('+json')) {
    return response.json().catch(() => undefined);
  }
  const text = await response.text().catch(() => '');
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function executeFetch(
  url: string,
  options: RequestOptions = {},
  boundEpoch?: number,
): Promise<unknown> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');

  let serializedBody: string | undefined;
  if (options.body !== undefined && options.body !== null) {
    headers.set('Content-Type', 'application/json');
    serializedBody = JSON.stringify(options.body);
  }

  if (MUTATING_METHODS.has(method) && !headers.has(XSRF_HEADER)) {
    const token = getXsrfToken();
    if (token) {
      headers.set(XSRF_HEADER, token);
    }
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  const sessionSignal = !options.isPublic ? sessionCoordinator.sessionSignal : null;

  if (boundEpoch !== undefined && !options.isPublic && sessionCoordinator.epoch !== boundEpoch) {
    clearTimeout(timer);
    throw new SessionChangedError();
  }

  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new ApiError(0, null, 'Request aborted');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  if (sessionSignal) {
    if (sessionSignal.aborted) {
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener('abort', onExternalAbort);
      throw new SessionChangedError();
    }
    sessionSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: serializedBody,
      credentials: 'same-origin',
      signal: controller.signal,
    });

    if (boundEpoch !== undefined && !options.isPublic && sessionCoordinator.epoch !== boundEpoch) {
      throw new SessionChangedError();
    }

    const data = method === 'HEAD' ? undefined : await parseResponseBody(response);

    if (boundEpoch !== undefined && !options.isPublic && sessionCoordinator.epoch !== boundEpoch) {
      throw new SessionChangedError();
    }

    if (!response.ok) {
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('retry-after'));
      throw new ApiError(response.status, data, undefined, retryAfterSeconds);
    }
    return data;
  } catch (err) {
    if (err instanceof SessionChangedError) throw err;
    if (boundEpoch !== undefined && !options.isPublic && sessionCoordinator.epoch !== boundEpoch) {
      throw new SessionChangedError();
    }
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, null);
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
    if (sessionSignal) {
      sessionSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Performs a same-origin API request with automatic CSRF attachment and single-flight 401 session
 * renewal + replay (mirroring Angular's authInterceptor).
 */
export async function apiRequest<T = unknown>(
  url: string,
  options: RequestOptions = {},
): Promise<T> {
  const sentUnder = sessionCoordinator.epoch;
  const renewalsBefore = sessionCoordinator.renewals;
  const sessionUnchanged = () => sessionCoordinator.epoch === sentUnder;

  try {
    return (await executeFetch(url, options, sentUnder)) as T;
  } catch (err) {
    if (
      !(err instanceof ApiError) ||
      err.status !== 401 ||
      options.isPublic ||
      !sessionUnchanged()
    ) {
      throw err;
    }

    if (!hasRenewableSession()) {
      sessionCoordinator.notifyUnauthorized();
      throw err;
    }

    if (sessionCoordinator.renewals === renewalsBefore) {
      try {
        await sessionCoordinator.renewSession();
      } catch (renewalErr) {
        if (renewalErr instanceof SessionChangedError || !sessionUnchanged()) {
          throw err;
        }
        if (renewalErr instanceof ApiError && renewalErr.status === 401) {
          sessionCoordinator.notifyUnauthorized();
          throw err;
        }
        throw renewalErr;
      }
    }

    if (!sessionUnchanged()) {
      throw new SessionChangedError();
    }

    // Replay once; executeFetch re-reads the freshest XSRF-TOKEN cookie automatically.
    try {
      return (await executeFetch(url, options, sentUnder)) as T;
    } catch (replayErr) {
      if (replayErr instanceof ApiError && replayErr.status === 401 && sessionUnchanged()) {
        sessionCoordinator.notifyUnauthorized();
      }
      throw replayErr;
    }
  }
}
