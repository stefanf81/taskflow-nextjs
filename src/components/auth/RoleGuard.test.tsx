import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { AuthProvider, useAuth } from '@/lib/auth/auth-context';
import { FlashProvider } from '@/lib/ui/flash-context';
import { RoleGuard } from './RoleGuard';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

function GuardedArea() {
  const { login, logout } = useAuth();
  return (
    <div>
      <button
        type="button"
        onClick={() => void login('admin', 'admin-password').catch(() => undefined)}
      >
        SignIn
      </button>
      <RoleGuard requiredRole="ROLE_ADMIN">
        <div>
          <span>Owner Content</span>
          <button type="button" onClick={() => void logout().catch(() => undefined)}>
            SignOut
          </button>
        </div>
      </RoleGuard>
    </div>
  );
}

describe('RoleGuard logout race protection (C3)', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    document.cookie = 'taskflow_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    sessionCoordinator.bumpEpoch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not trigger session bootstrap while logout is in flight', async () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      username: 'admin',
      role: 'ROLE_ADMIN',
      emailVerified: true,
    });
    const meSpy = vi.spyOn(authApi, 'me');
    let resolveLogout!: () => void;
    vi.spyOn(authApi, 'logout').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLogout = resolve;
        }),
    );

    render(
      <FlashProvider>
        <AuthProvider>
          <GuardedArea />
        </AuthProvider>
      </FlashProvider>,
    );

    await act(async () => {
      screen.getByRole('button', { name: 'SignIn' }).click();
    });
    await waitFor(() => expect(screen.getByText('Owner Content')).toBeInTheDocument());
    meSpy.mockClear();

    act(() => {
      screen.getByRole('button', { name: 'SignOut' }).click();
    });
    expect(screen.getByText('Signing out…')).toBeInTheDocument();
    expect(meSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveLogout();
    });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/'));
    expect(meSpy).not.toHaveBeenCalled();
  });
});
