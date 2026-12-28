'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { LoginResponse } from '@/types/api';
import { useAuth } from '@/lib/auth/auth-context';
import { extractApiError } from '@/lib/api/validation';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { keyRoundIcon } from '@/components/ui/icons/key-round';
import { userIcon } from '@/components/ui/icons/user';
import { xIcon } from '@/components/ui/icons/x';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useDialogFocus } from '@/components/ui/useDialogFocus';

type AuthMode = 'login' | 'register';

interface AuthModalProps {
  notice?: string | null;
  onClose: () => void;
  onLoginSuccess: (res: LoginResponse) => void;
}

export function AuthModal({ notice = null, onClose, onLoginSuccess }: AuthModalProps) {
  const { login, register } = useAuth();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useDialogFocus(dialogRef, onClose);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);
    try {
      const res = await login(username.trim(), password);
      onLoginSuccess(res);
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Invalid username or password.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);
    try {
      const normalizedEmail = email.trim();
      await register({
        fullName: fullName.trim(),
        email: normalizedEmail,
        phone: phone.trim(),
        password,
      });
      // Backend returns the same neutral response for a new or already-verified address (ADR-025).
      setMode('login');
      setUsername(normalizedEmail);
      setPassword('');
      setSuccessMessage(
        'Registration received. If this email is new, check your inbox for a verification code, then sign in below.',
      );
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not submit registration. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="modal-card rounded-2xl p-6 sm:p-8 animate-fadeIn focus:outline-none"
      >
        <button
          type="button"
          className="modal-close"
          aria-label="Close sign in dialog"
          onClick={onClose}
        >
          <Icon icon={xIcon} className="size-4" />
        </button>

        <div className="flex items-center gap-2.5 mb-2">
          <Icon icon={mode === 'login' ? keyRoundIcon : userIcon} className="size-5 text-accent" />
          <h2 id="auth-modal-title" className="text-xl font-black text-white uppercase">
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </h2>
        </div>
        <p className="text-xs text-zinc-400 mb-5">
          {mode === 'login'
            ? 'Access your customer appointments or the shop owner panel.'
            : 'Track, reschedule, and manage your barbershop bookings in one place.'}
        </p>

        {notice ? (
          <Alert tone="warning" className="mb-4">
            {notice}
          </Alert>
        ) : null}

        <SegmentedControl
          ariaLabel="Authentication mode"
          value={mode}
          onChange={(next) => {
            setMode(next);
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          options={[
            { value: 'login', label: 'Sign In' },
            { value: 'register', label: 'Create Account' },
          ]}
          className="w-full grid grid-cols-2 mb-5"
        />

        {errorMessage ? (
          <Alert tone="error" className="mb-4">
            {errorMessage}
          </Alert>
        ) : null}

        {successMessage ? (
          <Alert tone="success" className="mb-4">
            {successMessage}
          </Alert>
        ) : null}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="auth-username"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Username
              </label>
              <input
                id="auth-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="form-control w-full"
                placeholder="Enter your username"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="form-control w-full"
                placeholder="Enter your password"
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Signing in…' : 'Sign In'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label
                htmlFor="reg-fullname"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1"
              >
                Full Name
              </label>
              <input
                id="reg-fullname"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="form-control w-full"
                placeholder="Jane Doe"
              />
            </div>

            <div>
              <label
                htmlFor="reg-email"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1"
              >
                Email
              </label>
              <input
                id="reg-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="form-control w-full"
                placeholder="jane@example.com"
              />
            </div>

            <div>
              <label
                htmlFor="reg-phone"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1"
              >
                Phone
              </label>
              <input
                id="reg-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="form-control w-full"
                placeholder="+1 555 0100"
              />
            </div>

            <div>
              <label
                htmlFor="reg-password"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1"
              >
                Password
              </label>
              <input
                id="reg-password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="form-control w-full"
                placeholder="Min 8 chars, letters & numbers"
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Creating account…' : 'Create Account'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
