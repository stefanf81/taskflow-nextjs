import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/lib/api/endpoints';
import { AuthProvider } from '@/lib/auth/auth-context';
import { EmailVerification } from './EmailVerification';

describe('EmailVerification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a 16-character alphanumeric recovery code as well as a 6-digit code (M1)', async () => {
    const verifySpy = vi.spyOn(authApi, 'verifyEmail').mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <EmailVerification />
      </AuthProvider>,
    );

    const input = screen.getByLabelText(/Verification or Recovery Code/i) as HTMLInputElement;
    expect(input.maxLength).toBe(16);
    expect(input.inputMode).toBe('text');

    fireEvent.change(input, { target: { value: 'AbCd1234EfGh5678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }));

    await waitFor(() => expect(verifySpy).toHaveBeenCalledWith('AbCd1234EfGh5678'));
  });
});
