'use client';

import { useRef, useState } from 'react';
import type { AppointmentItem } from '@/types/api';
import { appointmentsApi } from '@/lib/api/endpoints';
import { SessionChangedError } from '@/lib/api/http-client';
import { extractApiError } from '@/lib/api/validation';
import { downloadTextFile, ICS_MIME_TYPE } from '@/lib/download';
import { formatUsd } from '@/lib/format';
import { formatLocalDate, formatTime12Hour } from '@/lib/time-utils';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { circleCheckIcon } from '@/components/ui/icons/circle-check';
import { downloadIcon } from '@/components/ui/icons/download';
import { xIcon } from '@/components/ui/icons/x';
import { StatusBadge, toneForAppointmentStatus } from '@/components/ui/StatusBadge';
import { useDialogFocus } from '@/components/ui/useDialogFocus';

interface ReceiptModalProps {
  appointment: AppointmentItem;
  price?: number;
  guestEmail?: string;
  isCustomer?: boolean;
  /** Signed-in customer's account email so calendar export uses the right endpoint. */
  accountEmail?: string;
  onClose: () => void;
}

function receiptCopyForStatus(status: string): {
  heading: string;
  subtitle: string;
  exportable: boolean;
} {
  switch (status.toUpperCase()) {
    case 'PENDING':
      return {
        heading: 'Booking Request Received',
        subtitle:
          'The shop owner will review your slot request and confirm it. Keep your booking code:',
        exportable: true,
      };
    case 'APPROVED':
      return {
        heading: 'Booking Confirmed',
        subtitle: 'Keep your booking code for rescheduling or cancellation:',
        exportable: true,
      };
    case 'DENIED':
      return {
        heading: 'Booking Declined',
        subtitle: 'This booking request was declined by the shop. Reference code:',
        exportable: false,
      };
    case 'CANCELLED':
      return {
        heading: 'Booking Cancelled',
        subtitle: 'This appointment has been cancelled. Reference code:',
        exportable: false,
      };
    default:
      return {
        heading: 'Booking Recorded',
        subtitle: 'Keep your booking code for reference:',
        exportable: false,
      };
  }
}

export function ReceiptModal({
  appointment,
  price,
  guestEmail,
  isCustomer = false,
  accountEmail,
  onClose,
}: ReceiptModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useDialogFocus(dialogRef, onClose);

  const { heading, subtitle, exportable } = receiptCopyForStatus(appointment.status);
  const bookingEmail = (guestEmail ?? appointment.customerEmail ?? '').trim();
  const useCustomerEndpoint =
    isCustomer &&
    (!accountEmail || bookingEmail.toLowerCase() === accountEmail.trim().toLowerCase());

  async function handleDownloadCalendar() {
    if (!exportable) return;
    setErrorMessage(null);
    setDownloading(true);
    try {
      const exported = useCustomerEndpoint
        ? await appointmentsApi.exportCustomerCalendar(appointment.publicId)
        : await appointmentsApi.exportPublicCalendar(appointment.publicId, bookingEmail);
      const ok = downloadTextFile(exported.content, exported.filename, ICS_MIME_TYPE);
      if (!ok) {
        setErrorMessage('Could not start calendar download in this browser.');
      }
    } catch (err) {
      if (err instanceof SessionChangedError) return;
      setErrorMessage(extractApiError(err, 'Could not export the calendar file.'));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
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
          aria-label="Close booking receipt"
          onClick={onClose}
        >
          <Icon icon={xIcon} className="size-4" />
        </button>

        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center size-12 rounded-full bg-accent/10 text-accent border border-accent/20 mb-3">
            <Icon icon={circleCheckIcon} className="size-6" />
          </div>
          <h2 id="receipt-modal-title" className="text-xl font-black uppercase text-white">
            {heading}
          </h2>
          <div className="mt-2 flex items-center justify-center gap-2">
            <StatusBadge tone={toneForAppointmentStatus(appointment.status)}>
              {appointment.status}
            </StatusBadge>
          </div>
          <p className="text-xs text-zinc-400 mt-2.5 leading-relaxed">
            {subtitle} <strong className="text-accent font-mono">{appointment.publicId}</strong>
          </p>
        </div>

        {errorMessage ? (
          <Alert tone="error" className="mb-4">
            {errorMessage}
          </Alert>
        ) : null}

        <dl className="space-y-2.5 text-sm border-y border-white/10 py-4 mb-6">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400">Service</dt>
            <dd className="font-bold text-zinc-100 text-right">{appointment.serviceType}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400">Barber</dt>
            <dd className="font-bold text-zinc-100 text-right">{appointment.barberName}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400">Date</dt>
            <dd className="font-bold text-zinc-100 text-right">
              {formatLocalDate(appointment.bookingDate)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-400">Time</dt>
            <dd className="font-bold text-zinc-100 text-right">
              {formatTime12Hour(appointment.bookingTime)}
            </dd>
          </div>
          {price !== undefined ? (
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-400">Estimated Total</dt>
              <dd className="font-bold text-accent text-right">{formatUsd(price)}</dd>
            </div>
          ) : null}
        </dl>

        <div className="flex flex-col sm:flex-row gap-3">
          {exportable ? (
            <Button
              variant="secondary"
              onClick={() => void handleDownloadCalendar()}
              disabled={downloading}
              className="flex-1"
            >
              <Icon icon={downloadIcon} className="size-4" />
              {downloading ? 'Preparing…' : 'Add to Calendar (.ics)'}
            </Button>
          ) : null}
          <Button onClick={onClose} className="flex-1">
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
