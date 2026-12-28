'use client';

import { useRouter } from 'next/navigation';
import { extractApiError } from '@/lib/api/validation';
import { useAuth } from '@/lib/auth/auth-context';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { calendarIcon } from '@/components/ui/icons/calendar';
import { PageHeader } from '@/components/ui/PageHeader';
import { BookingWizard } from '@/features/booking/BookingWizard';
import { EmailVerification } from '@/features/customer/EmailVerification';

export default function CustomerBookPage() {
  const { emailVerified, logout, isSigningOut } = useAuth();
  const { errorMessage, setErrorMessage } = useFlash();
  const router = useRouter();

  async function handleLogout() {
    setErrorMessage(null);
    try {
      await logout();
      router.replace('/');
    } catch (err) {
      setErrorMessage(
        extractApiError(err, 'Could not sign out right now. Your session may still be active.'),
      );
    }
  }

  return (
    <main className="block w-full px-4 sm:px-8 lg:px-16 pt-12 pb-20">
      <PageHeader
        icon={calendarIcon}
        title="Book an Appointment"
        subtitle="Reserve your next visit directly from your account"
      >
        <ButtonLink variant="secondary" href="/customer">
          Back to My Appointments
        </ButtonLink>
        <Button
          variant="danger"
          className="btn-logout"
          disabled={isSigningOut}
          onClick={() => void handleLogout()}
        >
          {isSigningOut ? 'Signing out…' : 'Log Out'}
        </Button>
      </PageHeader>

      {errorMessage ? (
        <Alert tone="error" className="mb-6" dismissible onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </Alert>
      ) : null}

      {!emailVerified ? (
        <div className="space-y-4">
          <Alert tone="warning">
            Verify your email address before booking from your customer account, or return to the
            home page to book as a guest.
          </Alert>
          <EmailVerification />
        </div>
      ) : (
        <BookingWizard isCustomer />
      )}
    </main>
  );
}
