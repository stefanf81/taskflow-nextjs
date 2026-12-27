import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RoleGuard } from '@/components/auth/RoleGuard';
import { AdminEventsProvider } from '@/features/admin/admin-events-context';
import { AdminShell } from '@/features/admin/AdminShell';

export const metadata: Metadata = {
  title: 'Owner Dashboard',
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RoleGuard requiredRole="ROLE_ADMIN">
      <AdminEventsProvider>
        <AdminShell>{children}</AdminShell>
      </AdminEventsProvider>
    </RoleGuard>
  );
}
