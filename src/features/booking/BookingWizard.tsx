'use client';

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from 'react';
import { DEFAULT_TIME_SLOTS, NO_PREFERENCE_BARBER, rescheduleDates } from '@taskflow/domain';
import type { AppointmentItem, PublicBarber, ServiceItem } from '@/types/api';
import { appointmentsApi, barbersApi, catalogApi } from '@/lib/api/endpoints';
import { sessionCoordinator } from '@/lib/api/http-client';
import { useAuth } from '@/lib/auth/auth-context';
import { formatUsd } from '@/lib/format';
import { usePublicRatings } from '@/lib/shop/public-ratings-context';
import { useShopClock } from '@/lib/shop/shop-context';
import {
  computeEstimatedEndTime,
  formatLocalDate,
  formatTime12Hour,
  parseLocalDate,
} from '@/lib/time-utils';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { calendarIcon } from '@/components/ui/icons/calendar';
import { checkIcon } from '@/components/ui/icons/check';
import { clockIcon } from '@/components/ui/icons/clock';
import { scissorsIcon } from '@/components/ui/icons/scissors';
import { searchIcon } from '@/components/ui/icons/search';
import { shuffleIcon } from '@/components/ui/icons/shuffle';
import { userRoundIcon } from '@/components/ui/icons/user-round';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { LookbookSelection } from '@/features/landing/Lookbook';
import { ReceiptModal } from './ReceiptModal';
import { ALL_CATEGORIES, categoryKey, categoryOptions } from './service-categories';
import { toStylistProfiles } from './stylist-profiles';
import { useBookingAvailability } from './useBookingAvailability';
import { useBookingSubmission } from './useBookingSubmission';

const WEEKDAY_SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short' });

const STEPS = [
  { id: 1, label: 'Service' },
  { id: 2, label: 'Stylist' },
  { id: 3, label: 'Date & Time' },
  { id: 4, label: 'Details' },
] as const;

export interface BookingWizardHandle {
  selectLookbookService: (selection: LookbookSelection) => void;
}

interface BookingWizardProps {
  wizardRef?: Ref<BookingWizardHandle>;
  /** True when rendered inside `/customer/book` for a signed-in customer. */
  isCustomer?: boolean;
  onBooked?: (appointment: AppointmentItem) => void;
}

export function BookingWizard({ wizardRef, isCustomer = false, onBooked }: BookingWizardProps) {
  const { now, rules } = useShopClock();
  const { username, emailVerified } = useAuth();
  const { ratings, ratingsState } = usePublicRatings();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [servicesState, setServicesState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [barbers, setBarbers] = useState<PublicBarber[]>([]);
  const [barbersState, setBarbersState] = useState<'loading' | 'ready' | 'error'>('loading');

  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [serviceSearch, setServiceSearch] = useState('');
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [selectedBarber, setSelectedBarber] = useState<string>(NO_PREFERENCE_BARBER);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [dayCount, setDayCount] = useState(14);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  const sessionContactRef = useRef({ customerName: '', customerEmail: '', customerPhone: '' });
  const pendingLookbookRef = useRef<LookbookSelection | null>(null);

  const {
    submitting,
    needsEmailVerificationFor,
    emailCode,
    setEmailCode,
    unconfirmedAttempt,
    unconfirmedWarning,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    receipt,
    submitBooking,
    retryUnconfirmed,
    discardUnconfirmed,
    resetSubmission,
  } = useBookingSubmission(onBooked);

  // Load catalog and public barbers
  const loadCatalogAndBarbers = useCallback((signal?: AbortSignal) => {
    setServicesState('loading');
    setBarbersState('loading');
    catalogApi
      .listServices(signal)
      .then((items) => {
        if (signal?.aborted) return;
        setServices(items);
        setServicesState('ready');
      })
      .catch(() => {
        if (!signal?.aborted) setServicesState('error');
      });

    barbersApi
      .listPublic(signal)
      .then((list) => {
        if (signal?.aborted) return;
        setBarbers(list);
        setBarbersState('ready');
      })
      .catch(() => {
        if (!signal?.aborted) setBarbersState('error');
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) loadCatalogAndBarbers(controller.signal);
    });
    return () => controller.abort();
  }, [loadCatalogAndBarbers]);

  // Pre-fill signed-in customer contact fields from session principal & latest booking without
  // overwriting anything the customer already typed.
  useEffect(() => {
    if (!isCustomer) return;
    const emailFromSession = username.includes('@') ? username : '';
    const controller = new AbortController();

    if (emailFromSession) {
      sessionContactRef.current.customerEmail = emailFromSession;
      void Promise.resolve().then(() => {
        if (!controller.signal.aborted) {
          setCustomerEmail((prev) => prev || emailFromSession);
        }
      });
    }

    // Only fetch protected customer booking history once the account email is verified.
    if (!emailVerified) {
      return () => controller.abort();
    }

    appointmentsApi
      .listCustomerAppointments(0, 1, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        const latest = page.content[0];
        if (!latest) return;
        sessionContactRef.current = {
          customerName: latest.customerName ?? '',
          customerEmail: emailFromSession || latest.customerEmail || '',
          customerPhone: latest.customerPhone ?? '',
        };
        setCustomerName((prev) => prev || sessionContactRef.current.customerName);
        setCustomerEmail((prev) => prev || sessionContactRef.current.customerEmail);
        setCustomerPhone((prev) => prev || sessionContactRef.current.customerPhone);
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [isCustomer, username, emailVerified]);

  // Clear private contact details and search whenever the session changes (shared-device hygiene).
  useEffect(() => {
    return sessionCoordinator.onSessionChanged(() => {
      sessionContactRef.current = { customerName: '', customerEmail: '', customerPhone: '' };
      setCustomerName('');
      setCustomerEmail('');
      setCustomerPhone('');
      setServiceSearch('');
    });
  }, []);

  const applyLookbookSelection = useCallback(
    (selection: LookbookSelection, catalog: ServiceItem[]) => {
      const wanted = selection.serviceName.toLowerCase();
      const match =
        catalog.find((s) => s.id === selection.serviceId) ??
        catalog.find((s) => s.name.toLowerCase() === wanted);

      if (!match) {
        const key = categoryKey(selection.category);
        setCategory(catalog.some((s) => categoryKey(s.category) === key) ? key : ALL_CATEGORIES);
        setServiceSearch('');
        setStep(1);
        setErrorMessage(
          `${selection.serviceName} is not available right now. Please choose a service from the list.`,
        );
        return;
      }

      setErrorMessage(null);
      setSelectedService(match);
      setSelectedTime('');
      setCategory(categoryKey(match.category));
      setServiceSearch('');
      setStep(2);
      setSuccessMessage(`Lookbook style selected: ${match.name}. Choose your stylist next.`);
    },
    [setErrorMessage, setSuccessMessage],
  );

  // If a lookbook card was clicked while catalog was still loading, apply once settled.
  useEffect(() => {
    if (servicesState === 'loading' || !pendingLookbookRef.current) return;
    const queued = pendingLookbookRef.current;
    pendingLookbookRef.current = null;
    void Promise.resolve().then(() => applyLookbookSelection(queued, services));
  }, [servicesState, services, applyLookbookSelection]);

  useImperativeHandle(
    wizardRef,
    () => ({
      selectLookbookService(selection: LookbookSelection) {
        if (servicesState === 'loading') {
          pendingLookbookRef.current = selection;
          return;
        }
        applyLookbookSelection(selection, services);
      },
    }),
    [servicesState, services, applyLookbookSelection],
  );

  const categories = useMemo(() => categoryOptions(services), [services]);

  const filteredServices = useMemo(() => {
    const query = serviceSearch.trim().toLowerCase();
    return services.filter((s) => {
      if (category !== ALL_CATEGORIES && categoryKey(s.category) !== category) {
        return false;
      }
      if (!query) return true;
      return (
        s.name.toLowerCase().includes(query) ||
        (s.description?.toLowerCase().includes(query) ?? false) ||
        s.category.toLowerCase().includes(query)
      );
    });
  }, [services, category, serviceSearch]);

  const stylistProfiles = useMemo(
    () => toStylistProfiles(barbers, ratings, ratingsState),
    [barbers, ratings, ratingsState],
  );

  const allBookableDates = useMemo(
    () => rescheduleDates(now, rules, DEFAULT_TIME_SLOTS, rules.maxAdvanceDays + 1),
    [now, rules],
  );

  const bookableDates = useMemo(
    () => allBookableDates.slice(0, dayCount),
    [allBookableDates, dayCount],
  );

  const selectedDateExpired = selectedDate !== '' && !bookableDates.includes(selectedDate);

  // Never silently roll over a chosen date to the next open day when the clock passes its last slot.
  useEffect(() => {
    if (!selectedDateExpired) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedDate('');
      setSelectedTime('');
      if (step >= 3) {
        setStep(3);
        setErrorMessage(
          'The date you selected is no longer available. Please choose a new date and time.',
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDateExpired, step, setErrorMessage]);

  const activeDate = useMemo(() => {
    if (selectedDate && bookableDates.includes(selectedDate)) return selectedDate;
    if (selectedDateExpired) return '';
    return bookableDates[0] ?? '';
  }, [selectedDate, bookableDates, selectedDateExpired]);

  const availability = useBookingAvailability(
    step >= 3,
    selectedBarber,
    activeDate,
    selectedService?.name,
    now,
    rules,
  );

  const effectiveTime = availability.openSlots.includes(selectedTime) ? selectedTime : '';

  // If the customer is on Step 4 and the chosen time slot expires, return them to Step 3 explicitly.
  useEffect(() => {
    if (
      step === 4 &&
      !unconfirmedAttempt &&
      selectedTime !== '' &&
      availability.status === 'ready' &&
      !availability.openSlots.includes(selectedTime)
    ) {
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setSelectedTime('');
        setStep(3);
        setErrorMessage(
          'The time slot you selected is no longer available. Please choose another time.',
        );
      });
      return () => {
        cancelled = true;
      };
    }
  }, [
    step,
    unconfirmedAttempt,
    selectedTime,
    availability.status,
    availability.openSlots,
    setErrorMessage,
  ]);

  const emailVerificationRequired = needsEmailVerificationFor(
    unconfirmedAttempt ? unconfirmedAttempt.payload.customerEmail : customerEmail,
  );

  const estimatedEndTime = useMemo(() => {
    if (!effectiveTime || !selectedService) return '';
    return computeEstimatedEndTime(effectiveTime, selectedService.durationMinutes);
  }, [effectiveTime, selectedService]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (unconfirmedAttempt) {
      const outcome = await retryUnconfirmed();
      if (outcome.conflict) {
        setSelectedTime('');
        setStep(3);
        availability.retry();
      }
      return;
    }

    if (!selectedService || !activeDate) return;

    if (availability.status !== 'ready') {
      setErrorMessage(
        availability.error ?? 'Availability is still loading. Please wait or retry before booking.',
      );
      setStep(3);
      return;
    }

    if (!effectiveTime || availability.busySlots.includes(effectiveTime)) {
      setErrorMessage('That time slot is no longer available. Please pick another slot.');
      setSelectedTime('');
      setStep(3);
      availability.retry();
      return;
    }

    const outcome = await submitBooking(
      {
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
        barberName: selectedBarber,
        serviceType: selectedService.name,
        bookingDate: activeDate,
        bookingTime: effectiveTime,
      },
      selectedService.price,
    );

    if (outcome.conflict) {
      setSelectedTime('');
      setStep(3);
      availability.retry();
    }
  }

  function resetWizard() {
    resetSubmission();
    setStep(1);
    setSelectedService(null);
    setSelectedBarber(NO_PREFERENCE_BARBER);
    setSelectedDate('');
    setSelectedTime('');
    setServiceSearch('');
    if (isCustomer) {
      setCustomerName(sessionContactRef.current.customerName);
      setCustomerEmail(sessionContactRef.current.customerEmail);
      setCustomerPhone(sessionContactRef.current.customerPhone);
    } else {
      // Clear guest contact info after booking so nothing lingers on a shared device.
      setCustomerName('');
      setCustomerEmail('');
      setCustomerPhone('');
    }
  }

  return (
    <div className="space-y-6">
      {errorMessage ? (
        <Alert tone="error" dismissible onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
        </Alert>
      ) : null}

      {unconfirmedWarning ? (
        <Alert
          tone="warning"
          action={
            <Button
              variant="secondary"
              size="sm"
              disabled={submitting}
              onClick={discardUnconfirmed}
            >
              Start Different Booking
            </Button>
          }
        >
          {unconfirmedWarning}
        </Alert>
      ) : null}

      <div role="status">
        {successMessage ? (
          <Alert
            tone="success"
            announce={false}
            dismissible
            onDismiss={() => setSuccessMessage(null)}
          >
            {successMessage}
          </Alert>
        ) : null}
      </div>

      {/* Step tracker */}
      <ol className="grid grid-cols-4 gap-2 sm:gap-4" aria-label="Booking progress">
        {STEPS.map((s) => {
          const completed = step > s.id;
          const active = step === s.id;
          const clickable = completed;
          return (
            <li key={s.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(s.id)}
                className={`w-full flex items-center gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-xl border text-left transition-colors ${
                  active
                    ? 'border-accent/40 bg-accent/10 text-accent'
                    : completed
                      ? 'border-accent/20 bg-surface text-zinc-200 cursor-pointer hover:border-accent/50'
                      : 'border-white/10 bg-surface/60 text-zinc-500 cursor-default'
                }`}
              >
                <span
                  className={`wizard-step-node size-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                    completed ? 'completed' : active ? 'active' : 'border-white/15'
                  }`}
                >
                  {completed ? <Icon icon={checkIcon} className="size-3.5" /> : s.id}
                </span>
                <span className="text-xs sm:text-sm font-bold truncate">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Wizard Card */}
        <div className="lg:col-span-8 card p-6 sm:p-8 min-h-[480px]">
          {/* Step 1: Service Selection */}
          {step === 1 ? (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-black uppercase tracking-tight text-white">
                    1. Choose Your Service
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Select from our signature haircuts, fades, and straight-razor grooming.
                  </p>
                </div>
                <SegmentedControl
                  ariaLabel="Service categories"
                  value={category}
                  onChange={setCategory}
                  options={categories}
                />
              </div>

              <div className="relative">
                <Icon
                  icon={searchIcon}
                  className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  type="search"
                  aria-label="Search services"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  placeholder="Search haircuts, fades, beard care…"
                  className="search-input"
                />
              </div>

              {servicesState === 'loading' ? (
                <EmptyState kind="loading" title="Loading service menu…" />
              ) : servicesState === 'error' ? (
                <EmptyState
                  kind="error"
                  title="Could not load the service menu."
                  description="Please check that the backend is reachable and retry."
                >
                  <Button variant="secondary" size="sm" onClick={() => loadCatalogAndBarbers()}>
                    Retry
                  </Button>
                </EmptyState>
              ) : filteredServices.length === 0 ? (
                <EmptyState title="No matching services found." />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {filteredServices.map((service) => {
                    const selected = selectedService?.id === service.id;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedService(service);
                          setSelectedTime('');
                        }}
                        className={`card p-5 text-left cursor-pointer flex flex-col justify-between gap-3 ${
                          selected ? 'selected-service-item' : ''
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-base font-extrabold text-white">{service.name}</h3>
                            <span className="text-sm font-black text-accent shrink-0">
                              {formatUsd(service.price)}
                            </span>
                          </div>
                          {service.description ? (
                            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                              {service.description}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center justify-between text-xs text-zinc-400 pt-2 border-t border-white/5">
                          <span className="inline-flex items-center gap-1">
                            <Icon icon={clockIcon} className="size-3.5 text-accent" />
                            {service.durationMinutes} min
                          </span>
                          <span className="uppercase tracking-wider font-semibold text-zinc-500">
                            {service.category}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end pt-4 border-t border-white/10">
                <Button disabled={!selectedService} onClick={() => setStep(2)}>
                  Continue to Stylist
                </Button>
              </div>
            </div>
          ) : null}

          {/* Step 2: Stylist Selection */}
          {step === 2 ? (
            <div className="space-y-6 animate-fadeIn">
              <div>
                <h2 className="text-xl font-black uppercase tracking-tight text-white">
                  2. Choose Your Barber
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Pick a preferred master barber or choose No Preference for maximum availability.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  aria-pressed={selectedBarber === NO_PREFERENCE_BARBER}
                  onClick={() => {
                    setSelectedBarber(NO_PREFERENCE_BARBER);
                    setSelectedTime('');
                  }}
                  className={`card p-5 text-left cursor-pointer flex items-center gap-4 ${
                    selectedBarber === NO_PREFERENCE_BARBER ? 'selected-service-item' : ''
                  }`}
                >
                  <span className="size-11 rounded-full bg-accent/10 text-accent border border-accent/20 flex items-center justify-center shrink-0">
                    <Icon icon={shuffleIcon} className="size-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-white">No Preference</h3>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      First available master barber at your chosen time.
                    </p>
                  </div>
                </button>

                {barbersState === 'error' ? (
                  <Alert
                    tone="error"
                    className="sm:col-span-2"
                    action={
                      <Button variant="secondary" size="sm" onClick={() => loadCatalogAndBarbers()}>
                        Retry
                      </Button>
                    }
                  >
                    Could not load the barber roster. You can retry or continue with No Preference.
                  </Alert>
                ) : null}

                {stylistProfiles.map((profile) => {
                  const selected = selectedBarber === profile.name;
                  return (
                    <button
                      key={profile.name}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedBarber(profile.name);
                        setSelectedTime('');
                      }}
                      className={`card p-5 text-left cursor-pointer flex items-center gap-4 ${
                        selected ? 'selected-service-item' : ''
                      }`}
                    >
                      <span className="size-11 rounded-full bg-white/5 text-accent border border-white/10 flex items-center justify-center shrink-0">
                        <Icon icon={userRoundIcon} className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-white truncate">
                          {profile.name}
                        </h3>
                        <p className="text-xs text-zinc-400 mt-0.5">{profile.specialty}</p>
                        <p className="text-xs font-semibold text-accent mt-1">
                          {profile.rating}{' '}
                          <span className="text-zinc-400 font-normal">({profile.reviews})</span>
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-between pt-4 border-t border-white/10">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button
                  onClick={() => {
                    if (!selectedDate && bookableDates[0]) {
                      setSelectedDate(bookableDates[0]);
                    }
                    setStep(3);
                  }}
                >
                  Continue to Date &amp; Time
                </Button>
              </div>
            </div>
          ) : null}

          {/* Step 3: Date & Time */}
          {step === 3 ? (
            <div className="space-y-6 animate-fadeIn">
              <div>
                <h2 className="text-xl font-black uppercase tracking-tight text-white">
                  3. Select Date &amp; Time
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Showing live availability in the shop&apos;s local time zone.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Choose a Date
                  </span>
                  {activeDate ? (
                    <span className="text-xs font-semibold text-accent">
                      {formatLocalDate(activeDate)}
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                  {bookableDates.map((dateStr) => {
                    const parsed = parseLocalDate(dateStr);
                    const selected = dateStr === activeDate;
                    return (
                      <button
                        key={dateStr}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedDate(dateStr);
                          setSelectedTime('');
                        }}
                        className={`slot-picker-btn date-chip-btn cursor-pointer ${selected ? 'slot-selected' : ''}`}
                      >
                        <span className="date-chip-weekday">{WEEKDAY_SHORT.format(parsed)}</span>
                        <span className="date-chip-day">{parsed.getDate()}</span>
                        <span className="date-chip-month">{MONTH_SHORT.format(parsed)}</span>
                      </button>
                    );
                  })}
                </div>
                {bookableDates.length < allBookableDates.length ? (
                  <button
                    type="button"
                    onClick={() => setDayCount((c) => Math.min(c + 14, allBookableDates.length))}
                    className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                  >
                    Show more dates
                  </button>
                ) : null}
              </div>

              <div className="space-y-3">
                <span className="block text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Available Time Slots
                </span>
                {availability.status === 'loading' ? (
                  <EmptyState kind="loading" title="Checking real-time slot availability…" />
                ) : availability.status === 'error' ? (
                  <Alert
                    tone="error"
                    action={
                      <Button variant="secondary" size="sm" onClick={availability.retry}>
                        Retry
                      </Button>
                    }
                  >
                    {availability.error ?? 'Could not check availability right now.'}
                  </Alert>
                ) : availability.openSlots.length === 0 ? (
                  <EmptyState
                    title="No open slots on this date."
                    description="Try selecting another date or choosing No Preference for your stylist."
                  />
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {availability.openSlots.map((slot) => {
                      const selected = slot === effectiveTime;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setSelectedTime(slot)}
                          className={`slot-picker-btn time-slot-btn ${selected ? 'slot-selected' : ''}`}
                        >
                          {formatTime12Hour(slot)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-between pt-4 border-t border-white/10">
                <Button variant="secondary" onClick={() => setStep(2)}>
                  Back
                </Button>
                <Button
                  disabled={availability.status !== 'ready' || !activeDate || !effectiveTime}
                  onClick={() => {
                    if (activeDate) setSelectedDate(activeDate);
                    setStep(4);
                  }}
                >
                  Continue to Details
                </Button>
              </div>
            </div>
          ) : null}

          {/* Step 4: Contact Details & Submission */}
          {step === 4 ? (
            <form onSubmit={handleSubmit} className="space-y-5 animate-fadeIn">
              <div>
                <h2 className="text-xl font-black uppercase tracking-tight text-white">
                  4. Your Details
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  We&apos;ll send your booking reference and shop approval updates to this email.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="booking-name"
                    className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="booking-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="form-control w-full"
                  />
                </div>

                <div>
                  <label
                    htmlFor="booking-email"
                    className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="booking-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="form-control w-full"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="booking-phone"
                  className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Phone Number
                </label>
                <input
                  id="booking-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+1 555 0100"
                  className="form-control w-full"
                />
              </div>

              {emailVerificationRequired ? (
                <div className="p-4 rounded-xl bg-accent/10 border border-accent/30 space-y-2">
                  <label
                    htmlFor="booking-email-code"
                    className="block text-xs font-bold uppercase tracking-wider text-accent"
                  >
                    Email Verification Code (16 characters)
                  </label>
                  <p className="text-xs text-zinc-300">
                    Check your inbox for the verification code and enter it below to submit your
                    booking request.
                  </p>
                  <input
                    id="booking-email-code"
                    type="text"
                    required
                    minLength={16}
                    maxLength={16}
                    pattern="[A-Za-z0-9_-]{16}"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value)}
                    placeholder="Enter 16-character code"
                    className="form-control w-full font-mono"
                  />
                </div>
              ) : null}

              <div className="flex justify-between pt-4 border-t border-white/10">
                <Button variant="secondary" onClick={() => setStep(3)} disabled={submitting}>
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={submitting || (!unconfirmedAttempt && availability.status !== 'ready')}
                >
                  {submitting
                    ? 'Submitting…'
                    : unconfirmedAttempt
                      ? 'Retry Booking'
                      : emailVerificationRequired
                        ? 'Verify & Request Booking'
                        : 'Request Booking'}
                </Button>
              </div>
            </form>
          ) : null}
        </div>

        {/* Sticky Booking Summary */}
        <aside
          aria-label="Booking summary"
          className="lg:col-span-4 lg:sticky lg:top-6 card p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-white/10">
            <Icon icon={scissorsIcon} className="size-4 text-accent" />
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Booking Summary
            </h3>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-zinc-400">Service</dt>
              <dd className="font-bold text-zinc-100 text-right">
                {selectedService ? selectedService.name : 'Not selected'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-zinc-400">Stylist</dt>
              <dd className="font-bold text-zinc-100 text-right">{selectedBarber}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-zinc-400">Date</dt>
              <dd className="font-bold text-zinc-100 text-right inline-flex items-center gap-1.5">
                {activeDate && step >= 3 ? (
                  <>
                    <Icon icon={calendarIcon} className="size-3.5 text-accent" />
                    {formatLocalDate(activeDate)}
                  </>
                ) : (
                  'Not selected'
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-zinc-400">Time</dt>
              <dd className="font-bold text-zinc-100 text-right">
                {effectiveTime
                  ? `${formatTime12Hour(effectiveTime)}${estimatedEndTime ? ` – ${formatTime12Hour(estimatedEndTime)}` : ''}`
                  : 'Not selected'}
              </dd>
            </div>
          </dl>

          <div className="pt-4 border-t border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Estimated Total
            </span>
            <span className="text-xl font-black text-accent">
              {selectedService ? formatUsd(selectedService.price) : '$0.00'}
            </span>
          </div>
        </aside>
      </div>

      {receipt ? (
        <ReceiptModal
          appointment={receipt.appointment}
          price={receipt.agreedPrice}
          guestEmail={receipt.guestEmail}
          isCustomer={isCustomer}
          accountEmail={isCustomer && username.includes('@') ? username : undefined}
          onClose={resetWizard}
        />
      ) : null}
    </div>
  );
}
