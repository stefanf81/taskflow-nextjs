'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppointmentCreateRequest, AppointmentItem } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { SessionChangedError, sessionCoordinator } from '@/lib/api/http-client';
import { ApiError, RequestValidationError, extractApiError } from '@/lib/api/validation';

/** HTTP statuses that leave open whether the server already committed the booking. */
const AMBIGUOUS_STATUSES = new Set([0, 502, 504]);
const EMAIL_CODE_PATTERN = /^[A-Za-z0-9_-]{16}$/;

export interface BookingAttempt {
  payload: AppointmentCreateRequest;
  key: string;
  agreedPrice: number;
  emailCode?: string;
}

export interface BookingReceipt {
  appointment: AppointmentItem;
  agreedPrice: number;
  guestEmail: string;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isSlotConflictError(err: ApiError): boolean {
  if (err.status === 409) return true;
  if (err.status === 400) {
    const detail = extractApiError(err, '');
    return /slot|booked|unavailable|occupied|conflict/i.test(detail);
  }
  return false;
}

function statusSuccessMessage(created: AppointmentItem): string {
  switch (created.status.toUpperCase()) {
    case 'PENDING':
      return `Booking request ${created.publicId} received — pending shop approval.`;
    case 'APPROVED':
      return `Appointment ${created.publicId} confirmed.`;
    case 'DENIED':
      return `Booking ${created.publicId} was declined by the shop.`;
    case 'CANCELLED':
      return `Booking ${created.publicId} has been cancelled.`;
    default:
      return `Booking ${created.publicId} recorded (${created.status}).`;
  }
}

export interface SubmitOutcome {
  ok: boolean;
  conflict?: boolean;
  ambiguous?: boolean;
  emailChallenge?: boolean;
}

/**
 * Owns idempotent booking submission, email-bound 428 challenge state, and immutable retries after
 * ambiguous network/gateway/parse failures so retrying never double-books or switches barbers.
 */
export function useBookingSubmission(onBooked?: (appointment: AppointmentItem) => void) {
  const attemptRef = useRef<BookingAttempt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [challengedEmail, setChallengedEmail] = useState<string | null>(null);
  const [emailCode, setEmailCode] = useState('');
  const [unconfirmedAttempt, setUnconfirmedAttempt] = useState<BookingAttempt | null>(null);
  const [unconfirmedWarning, setUnconfirmedWarning] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  const resetSubmission = useCallback(() => {
    attemptRef.current = null;
    setChallengedEmail(null);
    setEmailCode('');
    setUnconfirmedAttempt(null);
    setUnconfirmedWarning(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setReceipt(null);
  }, []);

  const discardUnconfirmed = useCallback(() => {
    attemptRef.current = null;
    setUnconfirmedAttempt(null);
    setUnconfirmedWarning(null);
    setErrorMessage(null);
  }, []);

  // Never let a previous session's receipt, email challenge, or unconfirmed attempt linger.
  useEffect(() => {
    return sessionCoordinator.onSessionChanged(() => {
      resetSubmission();
    });
  }, [resetSubmission]);

  const needsEmailVerificationFor = useCallback(
    (email: string) => challengedEmail !== null && challengedEmail === normalizeEmail(email),
    [challengedEmail],
  );

  const sendAttempt = useCallback(
    async (attempt: BookingAttempt): Promise<SubmitOutcome> => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setSubmitting(true);
      attemptRef.current = attempt;

      try {
        const created = await appointmentsApi.createAppointment(
          attempt.payload,
          attempt.key,
          attempt.emailCode,
        );

        attemptRef.current = null;
        setChallengedEmail(null);
        setEmailCode('');
        setUnconfirmedAttempt(null);
        setUnconfirmedWarning(null);
        setReceipt({
          appointment: created,
          agreedPrice: attempt.agreedPrice,
          guestEmail: attempt.payload.customerEmail,
        });
        setSuccessMessage(statusSuccessMessage(created));
        onBooked?.(created);
        return { ok: true };
      } catch (err) {
        if (err instanceof SessionChangedError) {
          return { ok: false };
        }

        if (err instanceof RequestValidationError) {
          // Client-side validation failed before any request was sent: this is a definite
          // rejection, never an ambiguous network failure. Clear the attempt key so a corrected
          // submission gets a fresh one.
          attemptRef.current = null;
          setUnconfirmedAttempt(null);
          setUnconfirmedWarning(null);
          setErrorMessage(
            extractApiError(err, 'Could not complete your booking. Please try again.'),
          );
          return { ok: false };
        }

        if (err instanceof ApiError && err.status === 428) {
          setChallengedEmail(normalizeEmail(attempt.payload.customerEmail));
          setEmailCode('');
          setErrorMessage(
            extractApiError(
              err,
              'We emailed a 16-character verification code to your address. Enter it below to submit your booking.',
            ),
          );
          return { ok: false, emailChallenge: true };
        }

        const isAmbiguous =
          (err instanceof ApiError && AMBIGUOUS_STATUSES.has(err.status)) ||
          !(err instanceof ApiError);

        if (isAmbiguous) {
          // Freeze the exact attempt snapshot so retrying replays the same payload & Idempotency-Key
          // independently of any subsequent form edits.
          setUnconfirmedAttempt(attempt);
          setUnconfirmedWarning(
            'The connection dropped before we received confirmation. Click Retry Booking to check safely without creating a duplicate appointment.',
          );
          setErrorMessage(
            extractApiError(err, 'Could not confirm whether your booking succeeded.'),
          );
          return { ok: false, ambiguous: true };
        }

        // Definite server rejection (400/409/422/etc.): discard the key so a subsequent attempt gets a fresh one.
        attemptRef.current = null;
        setUnconfirmedAttempt(null);
        setUnconfirmedWarning(null);
        setErrorMessage(extractApiError(err, 'Could not complete your booking. Please try again.'));
        return { ok: false, conflict: isSlotConflictError(err) };
      } finally {
        setSubmitting(false);
      }
    },
    [onBooked],
  );

  const submitBooking = useCallback(
    async (payload: AppointmentCreateRequest, agreedPrice: number): Promise<SubmitOutcome> => {
      // Never start a brand-new attempt while an unconfirmed attempt is pending explicit resolution.
      if (unconfirmedAttempt) {
        return sendAttempt(unconfirmedAttempt);
      }

      const normalized = normalizeEmail(payload.customerEmail);
      const challengeMatches = challengedEmail !== null && challengedEmail === normalized;
      let resolvedEmailCode: string | undefined;

      if (challengeMatches) {
        const trimmedCode = emailCode.trim();
        if (!EMAIL_CODE_PATTERN.test(trimmedCode)) {
          setErrorMessage('Enter the 16-character verification code from your email.');
          return { ok: false, emailChallenge: true };
        }
        resolvedEmailCode = trimmedCode;
      } else if (challengedEmail !== null) {
        // Email address changed away from the challenged address: clear stale challenge state.
        setChallengedEmail(null);
        setEmailCode('');
      }

      const fingerprint = JSON.stringify(payload);
      const prev = attemptRef.current;
      const key =
        prev && JSON.stringify(prev.payload) === fingerprint ? prev.key : generateIdempotencyKey();

      return sendAttempt({
        payload,
        key,
        agreedPrice,
        emailCode: resolvedEmailCode,
      });
    },
    [unconfirmedAttempt, challengedEmail, emailCode, sendAttempt],
  );

  const retryUnconfirmed = useCallback(async (): Promise<SubmitOutcome> => {
    if (!unconfirmedAttempt) return { ok: false };
    const normalized = normalizeEmail(unconfirmedAttempt.payload.customerEmail);
    let nextEmailCode = unconfirmedAttempt.emailCode;
    if (challengedEmail === normalized) {
      const trimmedCode = emailCode.trim();
      if (!EMAIL_CODE_PATTERN.test(trimmedCode)) {
        setErrorMessage('Enter the 16-character verification code from your email.');
        return { ok: false, emailChallenge: true };
      }
      nextEmailCode = trimmedCode;
    }
    return sendAttempt({
      ...unconfirmedAttempt,
      emailCode: nextEmailCode,
    });
  }, [unconfirmedAttempt, challengedEmail, emailCode, sendAttempt]);

  return {
    submitting,
    challengedEmail,
    needsEmailVerificationFor,
    emailCode,
    setEmailCode,
    unconfirmedAttempt,
    unconfirmedWarning,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    receipt,
    submitBooking,
    retryUnconfirmed,
    discardUnconfirmed,
    resetSubmission,
  };
}
