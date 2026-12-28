'use client';

import { useState, type FormEvent } from 'react';
import { authApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { extractApiError } from '@/lib/api/validation';
import { useAuth } from '@/lib/auth/auth-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { mailIcon } from '@/components/ui/icons/mail';

export function EmailVerification() {
  const { markEmailVerified } = useAuth();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);
    try {
      await sessionCoordinator.ensureCsrfToken().catch(() => undefined);
      await authApi.verifyEmail(code.trim());
      markEmailVerified();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Invalid or expired verification code.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setResending(true);
    try {
      await sessionCoordinator.ensureCsrfToken().catch(() => undefined);
      await authApi.resendVerificationCode();
      setSuccessMessage('A new short code is on its way. Your recovery code is unchanged.');
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not resend the code right now.'));
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="card p-6 sm:p-8 max-w-xl mx-auto space-y-5">
      <div className="flex items-start gap-3">
        <span className="size-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
          <Icon icon={mailIcon} className="size-5" />
        </span>
        <div>
          <h2 className="text-lg font-black uppercase text-white">Verify Your Email Address</h2>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Enter the 6-digit code from our email. If the short code no longer works, use the
            16-character recovery code from your first registration email.
          </p>
        </div>
      </div>

      {errorMessage ? <Alert tone="error">{errorMessage}</Alert> : null}
      {successMessage ? <Alert tone="success">{successMessage}</Alert> : null}

      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <label
            htmlFor="verify-code"
            className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
          >
            Verification or Recovery Code
          </label>
          <input
            id="verify-code"
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            required
            maxLength={16}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6-digit or 16-character code"
            className="form-control w-full font-mono tracking-widest text-center text-base"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Verifying…' : 'Verify Email'}
          </Button>
          <Button variant="secondary" onClick={() => void handleResend()} disabled={resending}>
            {resending ? 'Sending…' : 'Resend Code'}
          </Button>
        </div>
      </form>
    </div>
  );
}
