'use client';

import { useState, type FormEvent } from 'react';
import { normalizePublicId } from '@taskflow/domain';
import { appointmentsApi, reviewsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { usePublicRatings } from '@/lib/shop/public-ratings-context';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { calendarXIcon } from '@/components/ui/icons/calendar-x';
import { repeatIcon } from '@/components/ui/icons/repeat';
import { starIcon } from '@/components/ui/icons/star';
import { ReschedulePicker } from '@/components/ui/ReschedulePicker';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

type ActionTab = 'cancel' | 'reschedule' | 'review';

export function PostBookingActions() {
  const { refreshRatings } = usePublicRatings();
  const [tab, setTab] = useState<ActionTab>('reschedule');
  const [publicId, setPublicId] = useState('');
  const [email, setEmail] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  function resetMessages() {
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleRequestCancel(event: FormEvent) {
    event.preventDefault();
    resetMessages();
    const id = normalizePublicId(publicId);
    if (!id) {
      setErrorMessage('Please enter your booking reference (e.g. TF-0042).');
      return;
    }
    setPublicId(id);
    setConfirmCancelId(id);
  }

  async function handleConfirmCancel() {
    if (!confirmCancelId) return;
    resetMessages();
    setSubmitting(true);
    try {
      await appointmentsApi.publicCancel(confirmCancelId, email.trim());
      setSuccessMessage(`Booking ${confirmCancelId} has been cancelled.`);
      setConfirmCancelId(null);
      setPublicId('');
    } catch (err) {
      setConfirmCancelId(null);
      setErrorMessage(extractApiError(err, 'Could not cancel this booking. Check your details.'));
    } finally {
      setSubmitting(false);
    }
  }

  function handleOpenReschedule(event: FormEvent) {
    event.preventDefault();
    resetMessages();
    const id = normalizePublicId(publicId);
    if (!id || !email.trim()) {
      setErrorMessage('Enter both your booking reference and booking email first.');
      return;
    }
    setPublicId(id);
    setShowPicker(true);
  }

  async function handleConfirmReschedule(newDate: string, newTime: string) {
    resetMessages();
    const id = normalizePublicId(publicId);
    setSubmitting(true);
    try {
      const updated = await appointmentsApi.publicReschedule(id, {
        email: email.trim(),
        bookingDate: newDate,
        bookingTime: newTime,
      });
      setShowPicker(false);
      setSuccessMessage(
        `Booking ${updated.publicId} moved to ${formatLocalDate(updated.bookingDate)} at ${formatTime12Hour(updated.bookingTime)}.`,
      );
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not reschedule this booking.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReview(event: FormEvent) {
    event.preventDefault();
    resetMessages();
    const id = normalizePublicId(publicId);
    if (!id) {
      setErrorMessage('Please enter your booking reference (e.g. TF-0042).');
      return;
    }
    setSubmitting(true);
    try {
      await reviewsApi.submitReview(id, {
        customerEmail: email.trim(),
        rating,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      refreshRatings();
      setSuccessMessage('Thank you! Your review has been submitted.');
      setComment('');
      setPublicId('');
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not submit your review.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="post-booking-heading" className="mt-16">
      <div className="card p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2
              id="post-booking-heading"
              className="text-xl font-black uppercase tracking-tight text-white"
            >
              Manage an Existing Booking
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Reschedule, cancel, or review your appointment using your reference code.
            </p>
          </div>
          <SegmentedControl
            ariaLabel="Post-booking actions"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setShowPicker(false);
              resetMessages();
            }}
            options={[
              { value: 'reschedule', label: 'Reschedule' },
              { value: 'cancel', label: 'Cancel' },
              { value: 'review', label: 'Leave Review' },
            ]}
          />
        </div>

        {errorMessage ? (
          <Alert tone="error" className="mb-4" dismissible onDismiss={() => setErrorMessage(null)}>
            {errorMessage}
          </Alert>
        ) : null}

        {successMessage ? (
          <Alert
            tone="success"
            className="mb-4"
            dismissible
            onDismiss={() => setSuccessMessage(null)}
          >
            {successMessage}
          </Alert>
        ) : null}

        {tab === 'reschedule' ? (
          <div>
            <form
              onSubmit={handleOpenReschedule}
              className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
            >
              <div>
                <label
                  htmlFor="resched-id"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Booking Reference
                </label>
                <input
                  id="resched-id"
                  type="text"
                  required
                  value={publicId}
                  onChange={(e) => {
                    setPublicId(e.target.value);
                    setShowPicker(false);
                  }}
                  placeholder="TF-0042"
                  className="form-control w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="resched-email"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Booking Email
                </label>
                <input
                  id="resched-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setShowPicker(false);
                  }}
                  placeholder="you@example.com"
                  className="form-control w-full"
                />
              </div>
              <Button type="submit" variant="secondary">
                <Icon icon={repeatIcon} className="size-4" />
                Check Availability
              </Button>
            </form>

            {showPicker ? (
              <ReschedulePicker
                publicId={normalizePublicId(publicId)}
                guestEmail={email.trim()}
                isSubmitting={submitting}
                onConfirm={handleConfirmReschedule}
                onCancel={() => setShowPicker(false)}
              />
            ) : null}
          </div>
        ) : null}

        {tab === 'cancel' ? (
          <form
            onSubmit={handleRequestCancel}
            className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
          >
            <div>
              <label
                htmlFor="cancel-id"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Booking Reference
              </label>
              <input
                id="cancel-id"
                type="text"
                required
                value={publicId}
                onChange={(e) => setPublicId(e.target.value)}
                placeholder="TF-0042"
                className="form-control w-full"
              />
            </div>
            <div>
              <label
                htmlFor="cancel-email"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Booking Email
              </label>
              <input
                id="cancel-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="form-control w-full"
              />
            </div>
            <Button type="submit" variant="danger" disabled={submitting}>
              <Icon icon={calendarXIcon} className="size-4" />
              {submitting ? 'Cancelling…' : 'Cancel Booking'}
            </Button>
          </form>
        ) : null}

        {tab === 'review' ? (
          <form onSubmit={handleReview} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="review-id"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Booking Reference
                </label>
                <input
                  id="review-id"
                  type="text"
                  required
                  value={publicId}
                  onChange={(e) => setPublicId(e.target.value)}
                  placeholder="TF-0042"
                  className="form-control w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="review-email"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Booking Email
                </label>
                <input
                  id="review-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="form-control w-full"
                />
              </div>
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Rating
                </span>
                <div className="flex items-center gap-1.5 pt-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
                      aria-pressed={rating === star}
                      className={
                        star <= rating
                          ? 'p-1.5 rounded-lg text-accent bg-accent/10 border border-accent/30 cursor-pointer'
                          : 'p-1.5 rounded-lg text-zinc-500 bg-page border border-white/10 cursor-pointer'
                      }
                    >
                      <Icon icon={starIcon} className="size-4" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="review-comment"
                className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Comment (optional)
              </label>
              <textarea
                id="review-comment"
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share how your visit went…"
                className="form-control w-full"
              />
            </div>

            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit Review'}
            </Button>
          </form>
        ) : null}
      </div>

      {confirmCancelId ? (
        <ConfirmDialog
          title="Cancel Booking"
          description={`Cancel booking ${confirmCancelId} for ${email.trim()}? This cannot be undone.`}
          confirmLabel="Confirm Cancellation"
          busy={submitting}
          onConfirm={() => void handleConfirmCancel()}
          onCancel={() => setConfirmCancelId(null)}
        />
      ) : null}
    </section>
  );
}
