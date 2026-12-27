'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppointmentCreateRequest, AppointmentItem } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { ApiError, extractApiError } from '@/lib/api/validation';

/** HTTP statuses that leave open whether the server already committed the booking. */
const AMBIGUOUS_STATUSES = new Set([0, 502, 504]);

interface BookingAttempt {
  fingerprint: string;
  key: string;
  agreedPrice: number;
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

export interface SubmitOutcome {
  ok: boolean;
  conflict?: boolean;
  ambiguous?: boolean;
  emailChallenge?: boolean;
}

/**
 * Owns idempotent booking submission, 428 guest email challenge state, and safe retries after
 * ambiguous network/gateway failures so retrying never double-books or switches barbers.
 */
export function useBookingSubmission(onBooked?: (appointment: AppointmentItem) => void) {
  const attemptRef = useRef<BookingAttempt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [unconfirmedWarning, setUnconfirmedWarning] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  const resetSubmission = useCallback(() => {
    attemptRef.current = null;
    setEmailVerificationRequired(false);
    setEmailCode('');
    setUnconfirmedWarning(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setReceipt(null);
  }, []);

  // Never let a previous session's receipt, email challenge, or unconfirmed attempt linger.
  useEffect(() => {
    return sessionCoordinator.onSessionChanged(() => {
      resetSubmission();
    });
  }, [resetSubmission]);

  const submitBooking = useCallback(
    async (payload: AppointmentCreateRequest, agreedPrice: number): Promise<SubmitOutcome> => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setSubmitting(true);

      const fingerprint = JSON.stringify(payload);
      // Reuse the exact same Idempotency-Key and agreed price while the payload is unchanged.
      if (!attemptRef.current || attemptRef.current.fingerprint !== fingerprint) {
        attemptRef.current = {
          fingerprint,
          key: generateIdempotencyKey(),
          agreedPrice,
        };
        setUnconfirmedWarning(null);
      }

      const activeAttempt = attemptRef.current;

      try {
        const created = await appointmentsApi.createAppointment(
          payload,
          activeAttempt.key,
          emailVerificationRequired && emailCode.trim() ? emailCode.trim() : undefined,
        );

        attemptRef.current = null;
        setEmailVerificationRequired(false);
        setEmailCode('');
        setUnconfirmedWarning(null);
        setReceipt({
          appointment: created,
          agreedPrice: activeAttempt.agreedPrice,
          guestEmail: payload.customerEmail,
        });
        setSuccessMessage(
          created.status.toUpperCase() === 'PENDING'
            ? `Booking request ${created.publicId} received — pending shop approval.`
            : `Appointment ${created.publicId} confirmed.`,
        );
        onBooked?.(created);
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.status === 428) {
          setEmailVerificationRequired(true);
          setErrorMessage(
            extractApiError(
              err,
              'We emailed a 16-character verification code to your address. Enter it below to submit your booking.',
            ),
          );
          return { ok: false, emailChallenge: true };
        }

        if (err instanceof ApiError && AMBIGUOUS_STATUSES.has(err.status)) {
          // Keep attemptRef intact so retrying replays the exact same Idempotency-Key safely.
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
        setUnconfirmedWarning(null);
        setErrorMessage(extractApiError(err, 'Could not complete your booking. Please try again.'));
        return { ok: false, conflict: err instanceof ApiError && err.status === 409 };
      } finally {
        setSubmitting(false);
      }
    },
    [emailVerificationRequired, emailCode, onBooked],
  );

  return {
    submitting,
    emailVerificationRequired,
    emailCode,
    setEmailCode,
    unconfirmedWarning,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    receipt,
    submitBooking,
    resetSubmission,
  };
}
