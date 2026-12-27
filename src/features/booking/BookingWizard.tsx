'use client';

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from 'react';
import {
  DEFAULT_TIME_SLOTS,
  NO_PREFERENCE_BARBER,
  openSlotsOn,
  rescheduleDates,
} from '@taskflow/domain';
import type { AppointmentItem, BarberRating, PublicBarber, ServiceItem } from '@/types/api';
import { appointmentsApi, barbersApi, catalogApi, reviewsApi } from '@/lib/api/endpoints';
import { ApiError, extractApiError } from '@/lib/api/validation';
import { formatUsd } from '@/lib/format';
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
import { shuffleIcon } from '@/components/ui/icons/shuffle';
import { userRoundIcon } from '@/components/ui/icons/user-round';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { ReceiptModal } from './ReceiptModal';
import { ALL_CATEGORIES, categoryKey, categoryOptions } from './service-categories';
import { toStylistProfiles, type RatingsDisplayState } from './stylist-profiles';

const WEEKDAY_SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short' });

const STEPS = [
  { id: 1, label: 'Service' },
  { id: 2, label: 'Stylist' },
  { id: 3, label: 'Date & Time' },
  { id: 4, label: 'Details' },
] as const;

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface BookingWizardHandle {
  selectLookbookService: (serviceName: string) => void;
}

interface BookingWizardProps {
  wizardRef?: Ref<BookingWizardHandle>;
  /** True when rendered inside `/customer/book` for a signed-in customer. */
  isCustomer?: boolean;
  onBooked?: (appointment: AppointmentItem) => void;
}

export function BookingWizard({ wizardRef, isCustomer = false, onBooked }: BookingWizardProps) {
  const { now, rules } = useShopClock();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [servicesState, setServicesState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [barbers, setBarbers] = useState<PublicBarber[]>([]);
  const [ratings, setRatings] = useState<BarberRating[]>([]);
  const [ratingsState, setRatingsState] = useState<RatingsDisplayState>('loading');

  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [selectedBarber, setSelectedBarber] = useState<string>(NO_PREFERENCE_BARBER);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [dayCount, setDayCount] = useState(14);

  const [busySlotsState, setBusySlotsState] = useState<{ key: string; busy: string[] }>({
    key: '',
    busy: [],
  });

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Guest email verification 428 challenge state
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const idempotencyKeyRef = useRef<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [confirmedAppointment, setConfirmedAppointment] = useState<AppointmentItem | null>(null);

  // Load catalog, public barbers, and public ratings
  useEffect(() => {
    const controller = new AbortController();
    catalogApi
      .listServices(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setServices(items);
        setServicesState('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setServicesState('error');
      });

    barbersApi
      .listPublic(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setBarbers(list);
      })
      .catch(() => undefined);

    reviewsApi
      .listRatings(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setRatings(list);
          setRatingsState('ready');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRatingsState('error');
      });

    return () => controller.abort();
  }, []);

  useImperativeHandle(
    wizardRef,
    () => ({
      selectLookbookService(serviceName: string) {
        const lower = serviceName.toLowerCase();
        const match =
          services.find((s) => s.name.toLowerCase() === lower) ??
          services.find((s) => s.name.toLowerCase().includes(lower));
        if (match) {
          setSelectedService(match);
          setStep(2);
        }
      },
    }),
    [services],
  );

  const categories = useMemo(() => categoryOptions(services), [services]);

  const filteredServices = useMemo(() => {
    if (category === ALL_CATEGORIES) return services;
    return services.filter((s) => categoryKey(s.category) === category);
  }, [services, category]);

  const stylistProfiles = useMemo(
    () => toStylistProfiles(barbers, ratings, ratingsState),
    [barbers, ratings, ratingsState],
  );

  const bookableDates = useMemo(
    () => rescheduleDates(now, rules, DEFAULT_TIME_SLOTS, dayCount),
    [now, rules, dayCount],
  );

  const activeDate = useMemo(() => {
    if (selectedDate && bookableDates.includes(selectedDate)) return selectedDate;
    return bookableDates[0] ?? '';
  }, [selectedDate, bookableDates]);

  const slotsKey =
    step >= 3 && activeDate ? `${selectedBarber}|${activeDate}|${selectedService?.name ?? ''}` : '';

  // Load busy slots whenever barber, date, or service changes on step 3+
  useEffect(() => {
    if (!slotsKey || !activeDate) return;
    const controller = new AbortController();
    appointmentsApi
      .getBusySlots(selectedBarber, activeDate, selectedService?.name, controller.signal)
      .then((busy) => {
        if (!controller.signal.aborted) {
          setBusySlotsState({ key: slotsKey, busy });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setBusySlotsState({ key: slotsKey, busy: [] });
        }
      });
    return () => controller.abort();
  }, [slotsKey, activeDate, selectedBarber, selectedService?.name]);

  const loadingSlots = Boolean(slotsKey) && busySlotsState.key !== slotsKey;

  const openSlots = useMemo(() => {
    const busy = busySlotsState.key === slotsKey ? busySlotsState.busy : [];
    return activeDate ? openSlotsOn(activeDate, now, rules, DEFAULT_TIME_SLOTS, busy) : [];
  }, [activeDate, now, rules, busySlotsState, slotsKey]);

  const effectiveTime = openSlots.includes(selectedTime) ? selectedTime : '';

  const estimatedEndTime = useMemo(() => {
    if (!effectiveTime || !selectedService) return '';
    return computeEstimatedEndTime(effectiveTime, selectedService.durationMinutes);
  }, [effectiveTime, selectedService]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selectedService || !activeDate || !effectiveTime) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmitting(true);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    try {
      const created = await appointmentsApi.createAppointment(
        {
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          barberName: selectedBarber,
          serviceType: selectedService.name,
          bookingDate: activeDate,
          bookingTime: effectiveTime,
        },
        idempotencyKeyRef.current,
        emailVerificationRequired && emailCode.trim() ? emailCode.trim() : undefined,
      );

      idempotencyKeyRef.current = null;
      setEmailVerificationRequired(false);
      setEmailCode('');
      setConfirmedAppointment(created);
      setSuccessMessage(`Appointment ${created.publicId} confirmed!`);
      onBooked?.(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        setEmailVerificationRequired(true);
        setErrorMessage(
          extractApiError(
            err,
            'We emailed a 16-character verification code to your address. Enter it below to confirm your booking.',
          ),
        );
      } else {
        idempotencyKeyRef.current = null;
        setErrorMessage(extractApiError(err, 'Could not complete your booking. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetWizard() {
    setConfirmedAppointment(null);
    setStep(1);
    setSelectedService(null);
    setSelectedBarber(NO_PREFERENCE_BARBER);
    setSelectedDate('');
    setSelectedTime('');
    setEmailVerificationRequired(false);
    setEmailCode('');
    idempotencyKeyRef.current = null;
  }

  return (
    <div className="space-y-6">
      {errorMessage ? (
        <Alert tone="error" dismissible onDismiss={() => setErrorMessage(null)}>
          {errorMessage}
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
          {/* Step 1: Service Selection (no entrance animation on initial load for LCP/contrast stability) */}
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

              {servicesState === 'loading' ? (
                <EmptyState kind="loading" title="Loading service menu…" />
              ) : servicesState === 'error' ? (
                <EmptyState
                  kind="error"
                  title="Could not load the service menu."
                  description="Please check that the backend is reachable and retry."
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setServicesState('loading');
                      catalogApi
                        .listServices()
                        .then((items) => {
                          setServices(items);
                          setServicesState('ready');
                        })
                        .catch(() => setServicesState('error'));
                    }}
                  >
                    Retry
                  </Button>
                </EmptyState>
              ) : filteredServices.length === 0 ? (
                <EmptyState title="No services in this category." />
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
                  Pick a preferred master barber or let us assign the first available chair.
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
                  className={`card p-5 text-left cursor-pointer flex flex-col justify-between gap-3 ${
                    selectedBarber === NO_PREFERENCE_BARBER ? 'selected-service-item' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="size-9 rounded-full bg-accent/10 text-accent flex items-center justify-center">
                        <Icon icon={shuffleIcon} className="size-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-extrabold text-white">
                          {NO_PREFERENCE_BARBER}
                        </h3>
                        <p className="text-xs text-zinc-400">Fastest availability</p>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Automatically pairs you with an available master barber for your time slot.
                  </p>
                </button>

                {stylistProfiles.map((stylist) => {
                  const selected = selectedBarber === stylist.name;
                  return (
                    <button
                      key={stylist.name}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedBarber(stylist.name);
                        setSelectedTime('');
                      }}
                      className={`card p-5 text-left cursor-pointer flex flex-col justify-between gap-3 ${
                        selected ? 'selected-service-item' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="size-9 rounded-full bg-white/5 text-accent flex items-center justify-center">
                            <Icon icon={userRoundIcon} className="size-4" />
                          </span>
                          <div>
                            <h3 className="text-sm font-extrabold text-white">{stylist.name}</h3>
                            <p className="text-xs text-zinc-400">{stylist.title}</p>
                          </div>
                        </div>
                        {stylist.badge ? (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/20">
                            {stylist.badge}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-white/5">
                        <span className="text-zinc-400">{stylist.specialty}</span>
                        <span className="font-bold text-accent">
                          {stylist.rating}{' '}
                          <span className="text-zinc-500 font-normal">({stylist.reviews})</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-between pt-4 border-t border-white/10">
                <Button variant="secondary" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button onClick={() => setStep(3)}>Continue to Date &amp; Time</Button>
              </div>
            </div>
          ) : null}

          {/* Step 3: Date & Time */}
          {step === 3 ? (
            <div className="space-y-6 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-black uppercase tracking-tight text-white">
                    3. Select Date &amp; Time
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Real-time availability for{' '}
                    <strong className="text-zinc-200">{selectedBarber}</strong>.
                  </p>
                </div>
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

              {dayCount < rules.maxAdvanceDays ? (
                <button
                  type="button"
                  onClick={() => setDayCount((c) => Math.min(c + 14, rules.maxAdvanceDays))}
                  className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                >
                  Show more dates
                </button>
              ) : null}

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  Available Times
                </h3>
                {loadingSlots ? (
                  <p className="text-xs text-zinc-400 py-4">Checking live availability…</p>
                ) : openSlots.length === 0 ? (
                  <EmptyState
                    title="No open slots on this date."
                    description="Try selecting another date or choosing No Preference for your barber."
                  />
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {openSlots.map((slot) => {
                      const selected = slot === effectiveTime;
                      return (
                        <button
                          key={slot}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setSelectedTime(slot)}
                          className={`slot-picker-btn time-slot-btn ${selected ? 'slot-selected' : ''}`}
                        >
                          <Icon icon={clockIcon} className="size-3.5" />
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
                <Button disabled={!activeDate || !effectiveTime} onClick={() => setStep(4)}>
                  Continue to Details
                </Button>
              </div>
            </div>
          ) : null}

          {/* Step 4: Contact Details & Confirmation */}
          {step === 4 ? (
            <form onSubmit={handleSubmit} className="space-y-5 animate-fadeIn">
              <div>
                <h2 className="text-xl font-black uppercase tracking-tight text-white">
                  4. Your Details
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  We&apos;ll send your confirmation code and reminders to this email.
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
                    Check your inbox for the verification code and enter it below to finalize your
                    booking.
                  </p>
                  <input
                    id="booking-email-code"
                    type="text"
                    required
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
                <Button type="submit" disabled={submitting}>
                  {submitting
                    ? 'Confirming…'
                    : emailVerificationRequired
                      ? 'Verify & Confirm Booking'
                      : 'Confirm Booking'}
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

      {confirmedAppointment ? (
        <ReceiptModal
          appointment={confirmedAppointment}
          price={selectedService?.price}
          guestEmail={customerEmail.trim()}
          isCustomer={isCustomer}
          onClose={resetWizard}
        />
      ) : null}
    </div>
  );
}
