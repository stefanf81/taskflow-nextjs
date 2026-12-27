'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { dashboardPathFor, useAuth } from '@/lib/auth/auth-context';

/**
 * 404 handler: redirects authenticated users to their dashboard; shows a minimal not-found
 * message for guests (matching Angular NotFoundComponent).
 */
export default function NotFound() {
  const { role } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (role === 'ROLE_ADMIN' || role === 'ROLE_CUSTOMER') {
      router.replace(dashboardPathFor(role));
    }
  }, [role, router]);

  return (
    <main className="flex flex-col items-center justify-center min-h-[50vh] text-center px-4">
      <h1 className="text-4xl font-black text-zinc-100 mb-4">404</h1>
      <p className="text-zinc-400 text-sm mb-8">
        The page you&apos;re looking for doesn&apos;t exist.
      </p>
      <Link
        href="/"
        className="text-accent text-sm font-bold uppercase tracking-wider hover:underline"
      >
        Go Home
      </Link>
    </main>
  );
}
