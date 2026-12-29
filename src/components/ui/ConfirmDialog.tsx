'use client';

import { useCallback, useRef } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { xIcon } from './icons/x';
import { useDialogFocus } from './useDialogFocus';

export interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const requestCancel = useCallback(() => {
    if (!busy) onCancel();
  }, [busy, onCancel]);
  useDialogFocus(dialogRef, requestCancel);

  return (
    <div
      className="modal-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestCancel();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="modal-card rounded-2xl p-6 max-w-md w-full animate-fadeIn focus:outline-none space-y-4"
      >
        <button
          type="button"
          className="modal-close"
          aria-label="Close confirmation dialog"
          disabled={busy}
          onClick={requestCancel}
        >
          <Icon icon={xIcon} className="size-4" />
        </button>

        <div className="space-y-2 pr-8">
          <h2 id="confirm-dialog-title" className="text-lg font-black uppercase text-white">
            {title}
          </h2>
          <p id="confirm-dialog-description" className="text-sm text-zinc-300 leading-relaxed">
            {description}
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
          <Button variant="secondary" size="sm" onClick={requestCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={confirmVariant} size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
