'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { LoginResponse } from '@/types/api';
import { dashboardPathFor, useAuth } from '@/lib/auth/auth-context';
import { PublicRatingsProvider } from '@/lib/shop/public-ratings-context';
import { useShopClock } from '@/lib/shop/shop-context';
import { useFlash } from '@/lib/ui/flash-context';
import { Alert } from '@/components/ui/Alert';
import { Icon } from '@/components/ui/Icon';
import { circleCheckIcon } from '@/components/ui/icons/circle-check';
import { lockIcon } from '@/components/ui/icons/lock';
import { BookingWizard, type BookingWizardHandle } from '@/features/booking/BookingWizard';
import { AnnouncementBar } from './AnnouncementBar';
import { AuthModal } from './AuthModal';
import { BookBar } from './BookBar';
import { FaqSection } from './FaqSection';
import { Lookbook, type LookbookSelection } from './Lookbook';
import { PostBookingActions } from './PostBookingActions';
import { ShopDetails } from './ShopDetails';

export function LandingPage() {
  const {
    isLoggedIn,
    role,
    sessionExpiredNotice,
    loginPromptRequested,
    consumeLoginPrompt,
    clearSessionExpiredNotice,
  } = useAuth();
  const { openNow } = useShopClock();
  const { errorMessage, successMessage, setErrorMessage, setSuccessMessage } = useFlash();
  const router = useRouter();

  const [showAuthModal, setShowAuthModal] = useState(false);
  const wizardRef = useRef<BookingWizardHandle>(null);

  useEffect(() => {
    if (isLoggedIn) {
      router.replace(dashboardPathFor(role));
    }
  }, [isLoggedIn, role, router]);

  useEffect(() => {
    if (loginPromptRequested && !isLoggedIn) {
      consumeLoginPrompt();
      void Promise.resolve().then(() => setShowAuthModal(true));
    }
  }, [loginPromptRequested, isLoggedIn, consumeLoginPrompt]);

  function handleLoginSuccess(res: LoginResponse) {
    setShowAuthModal(false);
    clearSessionExpiredNotice();
    const targetRole = res.role === 'ROLE_ADMIN' ? 'ROLE_ADMIN' : 'ROLE_CUSTOMER';
    router.push(dashboardPathFor(targetRole));
  }

  function handleCloseAuthModal() {
    setShowAuthModal(false);
    clearSessionExpiredNotice();
  }

  function handleSelectLookbookStyle(selection: LookbookSelection) {
    wizardRef.current?.selectLookbookService(selection);
    document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth' });
  }

  if (isLoggedIn) {
    return null;
  }

  return (
    <PublicRatingsProvider>
      <div className="min-h-screen pb-24">
        <AnnouncementBar />

        <div className="w-full px-4 sm:px-8 lg:px-16 pt-12">
          {/* Sticky Navigation Header */}
          <nav className="flex justify-between items-center mb-16 py-4 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <Icon icon={circleCheckIcon} className="size-7 text-accent" />
              <span className="text-xl font-extrabold tracking-tight text-zinc-100 uppercase">
                TaskFlow <span className="text-accent font-light lowercase text-base">pro</span>
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  openNow === null
                    ? 'invisible border-transparent'
                    : openNow
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-zinc-800/60 text-zinc-400 border-white/10'
                }`}
              >
                {openNow ? '● Shop Open' : '● Closed Now'}
              </span>
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="text-xs font-bold text-zinc-400 hover:text-accent tracking-wide uppercase transition-colors cursor-pointer"
              >
                Sign in
              </button>
            </div>
          </nav>

          {errorMessage ? (
            <Alert
              tone="error"
              className="mb-6"
              dismissible
              onDismiss={() => setErrorMessage(null)}
            >
              {errorMessage}
            </Alert>
          ) : null}

          {successMessage ? (
            <Alert
              tone="success"
              className="mb-6"
              dismissible
              onDismiss={() => setSuccessMessage(null)}
            >
              {successMessage}
            </Alert>
          ) : null}

          <main>
            {/* Hero Intro Header — no opacity fade-in so LCP paints immediately */}
            <header className="text-center mb-16 max-w-2xl mx-auto">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-accent/10 text-accent border border-accent/20 uppercase tracking-widest mb-4">
                Squire Integrated
              </span>
              <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white uppercase mb-4 leading-none">
                Luxury Barber <span className="text-accent">Scheduler</span>
              </h1>
              <p className="text-base text-zinc-400 font-light leading-relaxed mb-6">
                Premium classic cuts, modern fades, hot towel straight-razor shaves, and beard
                sculpture managed with absolute scheduling precision.
              </p>
            </header>

            <Lookbook onSelectStyle={handleSelectLookbookStyle} />

            <section id="booking" className="scroll-mt-6" aria-label="Book an appointment">
              <BookingWizard wizardRef={wizardRef} />
            </section>

            <ShopDetails />
            <FaqSection />
            <PostBookingActions />
          </main>

          <footer className="mt-20 pt-10 border-t border-white/10 text-center">
            <p className="text-xs text-zinc-500 font-light leading-normal inline-flex items-center gap-1.5">
              <Icon icon={lockIcon} className="size-3.5" />
              <span>
                Protected with HTTPS/TLS and signed RS256 JWT sessions stored in HttpOnly cookies.
              </span>
            </p>
          </footer>

          <BookBar />

          {showAuthModal ? (
            <AuthModal
              notice={sessionExpiredNotice}
              onClose={handleCloseAuthModal}
              onLoginSuccess={handleLoginSuccess}
            />
          ) : null}
        </div>
      </div>
    </PublicRatingsProvider>
  );
}
