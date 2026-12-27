import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RoleGuard } from '@/components/auth/RoleGuard';

export const metadata: Metadata = {
  title: 'My Appointments',
};

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <RoleGuard requiredRole="ROLE_CUSTOMER">{children}</RoleGuard>;
}
