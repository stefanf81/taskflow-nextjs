import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { ApiError } from '@/lib/api/validation';
import { FlashProvider, useFlash } from '@/lib/ui/flash-context';
import { AuthProvider, SESSION_CHANNEL_NAME, useAuth } from './auth-context';

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  constructor(public readonly name: string) {
    FakeBroadcastChannel.instances.push(this);
  }

  postMessage(data: unknown) {
    for (const ch of FakeBroadcastChannel.instances) {
      if (ch !== this && !ch.closed && ch.name === this.name) {
        ch.onmessage?.({ data } as MessageEvent);
      }
    }
  }

  close() {
    this.closed = true;
  }
}

function AuthHarness() {
  const auth = useAuth();
  const flash = useFlash();
  return (
    <div>
      <span data-testid="role">{auth.role || 'ANON'}</span>
      <span data-testid="username">{auth.username || 'NONE'}</span>
      <span data-testid="signing-out">{String(auth.isSigningOut)}</span>
      <span data-testid="flash">{flash.successMessage ?? 'EMPTY'}</span>
      <button type="button" onClick={() => flash.setSuccessMessage('Private booking TF-0001')}>
        SetFlash
      </button>
      <button
        type="button"
        onClick={() => void auth.login('alice@example.com', 'pass1234').catch(() => undefined)}
      >
        Login
      </button>
      <button type="button" onClick={() => void auth.logout().catch(() => undefined)}>
        Logout
      </button>
    </div>
  );
}

describe('AuthProvider & FlashProvider session lifecycle', () => {
  const origBroadcast = globalThis.BroadcastChannel;

  beforeEach(() => {
    FakeBroadcastChannel.instances = [];
    globalThis.BroadcastChannel = FakeBroadcastChannel as unknown as typeof BroadcastChannel;
    document.cookie = 'taskflow_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    sessionCoordinator.bumpEpoch();
  });

  afterEach(() => {
    globalThis.BroadcastChannel = origBroadcast;
    vi.restoreAllMocks();
  });

  it('keeps local session intact when server logout fails and clears it when server confirms', async () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      username: 'alice@example.com',
      role: 'ROLE_CUSTOMER',
      emailVerified: true,
    });
    const logoutSpy = vi
      .spyOn(authApi, 'logout')
      .mockRejectedValueOnce(new ApiError(503, { detail: 'Backend unavailable' }))
      .mockResolvedValueOnce(undefined);

    render(
      <FlashProvider>
        <AuthProvider>
          <AuthHarness />
        </AuthProvider>
      </FlashProvider>,
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Login' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ROLE_CUSTOMER'));

    await act(async () => {
      screen.getByRole('button', { name: 'SetFlash' }).click();
    });
    expect(screen.getByTestId('flash')).toHaveTextContent('Private booking TF-0001');

    // First logout fails with 503 -> role MUST remain ROLE_CUSTOMER
    await act(async () => {
      screen.getByRole('button', { name: 'Logout' }).click();
    });
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('role')).toHaveTextContent('ROLE_CUSTOMER');
    expect(screen.getByTestId('signing-out')).toHaveTextContent('false');

    // Second logout succeeds -> role clears AND flash messages wipe automatically
    await act(async () => {
      screen.getByRole('button', { name: 'Logout' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ANON'));
    expect(screen.getByTestId('flash')).toHaveTextContent('EMPTY');
  });

  it('recovers from 403 CSRF failure during logout by fetching a fresh token once', async () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      username: 'admin',
      role: 'ROLE_ADMIN',
      emailVerified: true,
    });
    const csrfSpy = vi.spyOn(authApi, 'fetchCsrfToken').mockResolvedValue(undefined);
    const logoutSpy = vi
      .spyOn(authApi, 'logout')
      .mockRejectedValueOnce(new ApiError(403, { detail: 'CSRF missing' }))
      .mockResolvedValueOnce(undefined);

    render(
      <FlashProvider>
        <AuthProvider>
          <AuthHarness />
        </AuthProvider>
      </FlashProvider>,
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Login' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ROLE_ADMIN'));

    await act(async () => {
      screen.getByRole('button', { name: 'Logout' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ANON'));
    expect(csrfSpy).toHaveBeenCalledTimes(1);
    expect(logoutSpy).toHaveBeenCalledTimes(2);
  });

  it('drops local session when another tab broadcasts signed-out', async () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      username: 'alice@example.com',
      role: 'ROLE_CUSTOMER',
      emailVerified: true,
    });

    render(
      <FlashProvider>
        <AuthProvider>
          <AuthHarness />
        </AuthProvider>
      </FlashProvider>,
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Login' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ROLE_CUSTOMER'));

    const otherTab = new FakeBroadcastChannel(SESSION_CHANNEL_NAME);
    act(() => {
      otherTab.postMessage({ type: 'signed-out', tabId: 'other-tab-id' });
    });

    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ANON'));
  });

  it('ignores stale bootstrap /me results that resolve after a newer login', async () => {
    document.cookie = 'taskflow_session=1; path=/';
    let resolveMe!: (val: {
      username: string;
      role: 'ROLE_CUSTOMER';
      emailVerified: boolean;
    }) => void;
    vi.spyOn(authApi, 'me').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve;
        }),
    );
    vi.spyOn(authApi, 'login').mockResolvedValue({
      username: 'admin',
      role: 'ROLE_ADMIN',
      emailVerified: true,
    });

    render(
      <FlashProvider>
        <AuthProvider>
          <AuthHarness />
        </AuthProvider>
      </FlashProvider>,
    );

    // Login completes before the slow initial /me resolves
    await act(async () => {
      screen.getByRole('button', { name: 'Login' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('ROLE_ADMIN'));

    // Now the stale /me resolves with an older customer session; it must be ignored
    await act(async () => {
      resolveMe({ username: 'old@example.com', role: 'ROLE_CUSTOMER', emailVerified: true });
    });
    expect(screen.getByTestId('role')).toHaveTextContent('ROLE_ADMIN');
    expect(screen.getByTestId('username')).toHaveTextContent('admin');
  });
});
