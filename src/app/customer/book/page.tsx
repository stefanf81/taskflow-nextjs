'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/auth-context';
import { Button, ButtonLink } from '@/components/ui/Button';
import { calendarIcon } from '@/components/ui/icons/calendar';
import { PageHeader } from '@/components/ui/PageHeader';
import { BookingWizard } from '@/features/booking/BookingWizard';

export default function CustomerBookPage() {
  const { logout } = useAuth();
  const router = useRouter();

  async function handleLogout() {
    await logout();
    router.replace('/');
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
        <Button variant="danger" className="btn-logout" onClick={handleLogout}>
          Log Out
        </Button>
      </PageHeader>

      <BookingWizard isCustomer />
    </main>
  );
}
