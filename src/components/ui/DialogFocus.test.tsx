import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ReceiptModal } from '@/features/booking/ReceiptModal';
import { AuthModal } from '@/features/landing/AuthModal';
import { ConfirmDialog } from './ConfirmDialog';

function ModalHost({ kind }: { kind: 'auth' | 'receipt' }) {
  const [open, setOpen] = useState(false);
  return (
    <AuthProvider>
      <button type="button" onClick={() => setOpen(true)}>
        Open Dialog
      </button>
      {open && kind === 'auth' ? (
        <AuthModal onClose={() => setOpen(false)} onLoginSuccess={vi.fn()} />
      ) : null}
      {open && kind === 'receipt' ? (
        <ReceiptModal
          appointment={{
            id: 1,
            publicId: 'TF-0010',
            customerName: 'Alex Morgan',
            customerEmail: 'alex@example.com',
            customerPhone: '555-0100',
            barberName: 'Alex the Barber',
            bookingDate: '2027-01-10',
            bookingTime: '10:00',
            serviceType: 'Classic Haircut',
            status: 'PENDING',
            createdAt: '2026-12-27T10:00:00Z',
            updatedAt: '2026-12-27T10:00:00Z',
          }}
          price={35}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </AuthProvider>
  );
}

describe('Accessible modal focus management (M10)', () => {
  it('moves focus into AuthModal, closes on Escape, and restores focus to trigger', () => {
    render(<ModalHost kind="auth" />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('moves focus into ReceiptModal, closes on Escape, and restores focus to trigger', () => {
    render(<ModalHost kind="receipt" />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('does not dismiss a busy ConfirmDialog with Escape', () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        title="Delete product"
        description="This cannot be undone."
        busy
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
