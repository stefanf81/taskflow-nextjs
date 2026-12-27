'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth/auth-context';
import { ShopClockProvider } from '@/lib/shop/shop-context';
import { TelemetryReporter } from '@/lib/telemetry/TelemetryReporter';
import { FlashProvider } from '@/lib/ui/flash-context';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <FlashProvider>
      <AuthProvider>
        <ShopClockProvider>
          <TelemetryReporter />
          {children}
        </ShopClockProvider>
      </AuthProvider>
    </FlashProvider>
  );
}
