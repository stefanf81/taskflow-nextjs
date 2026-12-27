import {
  announcementResponseSchema,
  announcementSchema,
  appointmentCreateSchema,
  appointmentDashboardResponseSchema,
  appointmentResponseSchema,
  appointmentUpdateSchema,
  barberRatingResponseListSchema,
  barberResponseListSchema,
  barberResponseSchema,
  barberScheduleResponseSchema,
  barberSchema,
  barberTimeOffResponseListSchema,
  barberTimeOffResponseSchema,
  barberTimeOffSchema,
  busySlotsResponseSchema,
  calendarAppointmentListSchema,
  calendarExportRequestSchema,
  calendarExportResponseSchema,
  cancelRequestSchema,
  guestRescheduleRequestSchema,
  loginResponseSchema,
  loginSchema,
  notificationOutboxResponseListSchema,
  pagedAppointmentResponseSchema,
  publicBarberResponseListSchema,
  registerResponseSchema,
  registerSchema,
  rescheduleAvailabilityRequestSchema,
  rescheduleRequestSchema,
  retailProductResponseListSchema,
  retailProductResponseSchema,
  retailProductSchema,
  reviewSchema,
  scheduleChangeRequestSchema,
  schedulePreviewResponseSchema,
  serviceItemResponseListSchema,
  serviceItemResponseSchema,
  serviceItemSchema,
  shopInfoResponseSchema,
  verifyEmailSchema,
  type AnnouncementRequest,
  type AnnouncementResponse,
  type RetailProductRequest,
  type RetailProductResponse,
  type ServiceItemRequest,
  type ShopInfoResponse,
} from '@taskflow/schemas';
import type {
  AppointmentCreateRequest,
  AppointmentDashboardResponse,
  AppointmentItem,
  AppointmentUpdateRequest,
  Barber,
  BarberRating,
  BarberRequest,
  BarberScheduleResponse,
  BarberTimeOff,
  BarberTimeOffRequest,
  CalendarAppointmentResponse,
  CalendarExportResponse,
  GuestRescheduleRequest,
  LoginResponse,
  NotificationItem,
  AppointmentPage,
  PublicBarber,
  RegisterRequest,
  RegisterResponse,
  RescheduleRequest,
  ScheduleChangeRequest,
  SchedulePreviewResponse,
  ServiceItem,
  ReviewRequest,
} from '@/types/api';
import { apiRequest } from './http-client';
import { parseRequest, parseResponse } from './validation';

// ── Auth ────────────────────────────────────────────────────────────────────────────────────────

export const authApi = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const validated = parseRequest(loginSchema, { username, password });
    const raw = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: validated,
      isPublic: true,
    });
    return parseResponse(loginResponseSchema, raw, 'POST /api/v1/auth/login');
  },

  async register(request: RegisterRequest): Promise<RegisterResponse> {
    const validated = parseRequest(registerSchema, request);
    const raw = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: validated,
      isPublic: true,
    });
    return parseResponse(registerResponseSchema, raw, 'POST /api/v1/auth/register');
  },

  async me(): Promise<LoginResponse> {
    const raw = await apiRequest('/api/v1/auth/me', { method: 'GET', isPublic: true });
    return parseResponse(loginResponseSchema, raw, 'GET /api/v1/auth/me');
  },

  async pingSession(): Promise<void> {
    await apiRequest('/api/v1/auth/me', { method: 'HEAD' });
  },

  async verifyEmail(code: string): Promise<void> {
    const validated = parseRequest(verifyEmailSchema, { code });
    await apiRequest('/api/v1/auth/verify-email', { method: 'POST', body: validated });
  },

  async resendVerificationCode(): Promise<void> {
    await apiRequest('/api/v1/auth/verify-email/resend', { method: 'POST' });
  },

  async fetchCsrfToken(): Promise<void> {
    await apiRequest('/api/v1/auth/csrf', { method: 'GET', isPublic: true });
  },

  async logout(): Promise<void> {
    await apiRequest('/api/v1/auth/logout', { method: 'POST', isPublic: true });
  },
};

// ── Shop Info & Storefront ──────────────────────────────────────────────────────────────────────

export const shopApi = {
  async getShopInfo(signal?: AbortSignal): Promise<ShopInfoResponse> {
    const raw = await apiRequest('/api/v1/appointments/public/shop', {
      method: 'GET',
      isPublic: true,
      signal,
    });
    return parseResponse(shopInfoResponseSchema, raw, 'GET /api/v1/appointments/public/shop');
  },

  async updateAnnouncement(request: AnnouncementRequest): Promise<AnnouncementResponse> {
    const validated = parseRequest(announcementSchema, request);
    const raw = await apiRequest('/api/v1/catalog/announcement', {
      method: 'PUT',
      body: validated,
    });
    return parseResponse(announcementResponseSchema, raw, 'PUT /api/v1/catalog/announcement');
  },
};

// ── Catalog & Retail Products ───────────────────────────────────────────────────────────────────

export const catalogApi = {
  async listServices(signal?: AbortSignal): Promise<ServiceItem[]> {
    const raw = await apiRequest('/api/v1/catalog', { method: 'GET', isPublic: true, signal });
    return parseResponse(serviceItemResponseListSchema, raw, 'GET /api/v1/catalog');
  },

  async listRetiredServices(signal?: AbortSignal): Promise<ServiceItem[]> {
    const raw = await apiRequest('/api/v1/catalog/retired', { method: 'GET', signal });
    return parseResponse(serviceItemResponseListSchema, raw, 'GET /api/v1/catalog/retired');
  },

  async createService(request: ServiceItemRequest): Promise<ServiceItem> {
    const validated = parseRequest(serviceItemSchema, request);
    const raw = await apiRequest('/api/v1/catalog', { method: 'POST', body: validated });
    return parseResponse(serviceItemResponseSchema, raw, 'POST /api/v1/catalog');
  },

  async updateService(id: number, request: ServiceItemRequest): Promise<ServiceItem> {
    const validated = parseRequest(serviceItemSchema, request);
    const raw = await apiRequest(`/api/v1/catalog/${id}`, { method: 'PUT', body: validated });
    return parseResponse(serviceItemResponseSchema, raw, 'PUT /api/v1/catalog/{id}');
  },

  async retireService(id: number): Promise<void> {
    await apiRequest(`/api/v1/catalog/${id}`, { method: 'DELETE' });
  },

  async restoreService(id: number): Promise<ServiceItem> {
    const raw = await apiRequest(`/api/v1/catalog/${id}/restore`, { method: 'POST' });
    return parseResponse(serviceItemResponseSchema, raw, 'POST /api/v1/catalog/{id}/restore');
  },

  async listProducts(signal?: AbortSignal): Promise<RetailProductResponse[]> {
    const raw = await apiRequest('/api/v1/catalog/products', {
      method: 'GET',
      isPublic: true,
      signal,
    });
    return parseResponse(retailProductResponseListSchema, raw, 'GET /api/v1/catalog/products');
  },

  async createProduct(request: RetailProductRequest): Promise<RetailProductResponse> {
    const validated = parseRequest(retailProductSchema, request);
    const raw = await apiRequest('/api/v1/catalog/products', { method: 'POST', body: validated });
    return parseResponse(retailProductResponseSchema, raw, 'POST /api/v1/catalog/products');
  },

  async updateProduct(id: number, request: RetailProductRequest): Promise<RetailProductResponse> {
    const validated = parseRequest(retailProductSchema, request);
    const raw = await apiRequest(`/api/v1/catalog/products/${id}`, {
      method: 'PUT',
      body: validated,
    });
    return parseResponse(retailProductResponseSchema, raw, 'PUT /api/v1/catalog/products/{id}');
  },

  async deleteProduct(id: number): Promise<void> {
    await apiRequest(`/api/v1/catalog/products/${id}`, { method: 'DELETE' });
  },
};

// ── Barbers, Schedules & Time-Off ───────────────────────────────────────────────────────────────

export const barbersApi = {
  async listPublic(signal?: AbortSignal): Promise<PublicBarber[]> {
    const raw = await apiRequest('/api/v1/barbers', { method: 'GET', isPublic: true, signal });
    return parseResponse(publicBarberResponseListSchema, raw, 'GET /api/v1/barbers');
  },

  async listAdmin(signal?: AbortSignal): Promise<Barber[]> {
    const raw = await apiRequest('/api/v1/barbers/admin', { method: 'GET', signal });
    return parseResponse(barberResponseListSchema, raw, 'GET /api/v1/barbers/admin');
  },

  async createBarber(request: BarberRequest): Promise<Barber> {
    const validated = parseRequest(barberSchema, request);
    const raw = await apiRequest('/api/v1/barbers', { method: 'POST', body: validated });
    return parseResponse(barberResponseSchema, raw, 'POST /api/v1/barbers');
  },

  async listTimeOff(barberId: number, signal?: AbortSignal): Promise<BarberTimeOff[]> {
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/time-off`, {
      method: 'GET',
      signal,
    });
    return parseResponse(barberTimeOffResponseListSchema, raw, 'GET /api/v1/barbers/{id}/time-off');
  },

  async previewTimeOff(
    barberId: number,
    request: BarberTimeOffRequest,
  ): Promise<SchedulePreviewResponse> {
    const validated = parseRequest(barberTimeOffSchema, request);
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/time-off/preview`, {
      method: 'POST',
      body: validated,
    });
    return parseResponse(
      schedulePreviewResponseSchema,
      raw,
      'POST /api/v1/barbers/{id}/time-off/preview',
    );
  },

  async addTimeOff(barberId: number, request: BarberTimeOffRequest): Promise<BarberTimeOff> {
    const validated = parseRequest(barberTimeOffSchema, request);
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/time-off`, {
      method: 'POST',
      body: validated,
    });
    return parseResponse(barberTimeOffResponseSchema, raw, 'POST /api/v1/barbers/{id}/time-off');
  },

  async deleteTimeOff(barberId: number, timeOffId: number): Promise<void> {
    await apiRequest(`/api/v1/barbers/${barberId}/time-off/${timeOffId}`, { method: 'DELETE' });
  },

  async getSchedule(barberId: number, signal?: AbortSignal): Promise<BarberScheduleResponse> {
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/schedule`, {
      method: 'GET',
      signal,
    });
    return parseResponse(barberScheduleResponseSchema, raw, 'GET /api/v1/barbers/{id}/schedule');
  },

  async previewSchedule(
    barberId: number,
    request: ScheduleChangeRequest,
  ): Promise<SchedulePreviewResponse> {
    const validated = parseRequest(scheduleChangeRequestSchema, request);
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/schedule/preview`, {
      method: 'POST',
      body: validated,
    });
    return parseResponse(
      schedulePreviewResponseSchema,
      raw,
      'POST /api/v1/barbers/{id}/schedule/preview',
    );
  },

  async updateSchedule(
    barberId: number,
    request: ScheduleChangeRequest,
  ): Promise<BarberScheduleResponse> {
    const validated = parseRequest(scheduleChangeRequestSchema, request);
    const raw = await apiRequest(`/api/v1/barbers/${barberId}/schedule`, {
      method: 'PUT',
      body: validated,
    });
    return parseResponse(barberScheduleResponseSchema, raw, 'PUT /api/v1/barbers/{id}/schedule');
  },
};

// ── Appointments ────────────────────────────────────────────────────────────────────────────────

export const appointmentsApi = {
  async listDashboard(
    statusFilter: string,
    search: string,
    page: number,
    size: number,
    signal?: AbortSignal,
  ): Promise<AppointmentDashboardResponse> {
    const params = new URLSearchParams({
      page: String(page),
      size: String(size),
    });
    if (statusFilter && statusFilter !== 'all') {
      params.set('status', statusFilter.toUpperCase());
    }
    if (search.trim()) {
      params.set('search', search.trim());
    }
    const raw = await apiRequest(`/api/v1/appointments?${params.toString()}`, {
      method: 'GET',
      signal,
    });
    return parseResponse(appointmentDashboardResponseSchema, raw, 'GET /api/v1/appointments');
  },

  async listCalendar(
    from: string,
    to: string,
    signal?: AbortSignal,
  ): Promise<CalendarAppointmentResponse[]> {
    const params = new URLSearchParams({ from, to });
    const raw = await apiRequest(`/api/v1/appointments/calendar?${params.toString()}`, {
      method: 'GET',
      signal,
    });
    return parseResponse(calendarAppointmentListSchema, raw, 'GET /api/v1/appointments/calendar');
  },

  async listCustomerAppointments(
    page: number,
    size: number,
    signal?: AbortSignal,
  ): Promise<AppointmentPage> {
    const raw = await apiRequest(`/api/v1/customer/appointments?page=${page}&size=${size}`, {
      method: 'GET',
      signal,
    });
    return parseResponse(pagedAppointmentResponseSchema, raw, 'GET /api/v1/customer/appointments');
  },

  async createAppointment(
    request: AppointmentCreateRequest,
    idempotencyKey?: string,
    emailCode?: string,
  ): Promise<AppointmentItem> {
    const validated = parseRequest(appointmentCreateSchema, request);
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    if (emailCode) headers['X-Booking-Email-Code'] = emailCode;
    const raw = await apiRequest('/api/v1/appointments', {
      method: 'POST',
      body: validated,
      headers,
      isPublic: true,
    });
    return parseResponse(appointmentResponseSchema, raw, 'POST /api/v1/appointments');
  },

  async getBusySlots(
    barberName: string,
    bookingDate: string,
    serviceType?: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const params = new URLSearchParams({ barberName, bookingDate });
    if (serviceType) params.set('serviceType', serviceType);
    const raw = await apiRequest(`/api/v1/appointments/public/busy-slots?${params.toString()}`, {
      method: 'GET',
      isPublic: true,
      signal,
    });
    return parseResponse(
      busySlotsResponseSchema,
      raw,
      'GET /api/v1/appointments/public/busy-slots',
    );
  },

  async getCustomerRescheduleAvailability(
    publicId: string,
    bookingDate: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const params = new URLSearchParams({ bookingDate });
    const raw = await apiRequest(
      `/api/v1/customer/appointments/${encodeURIComponent(publicId)}/availability?${params.toString()}`,
      { method: 'GET', signal },
    );
    return parseResponse(
      busySlotsResponseSchema,
      raw,
      'GET /api/v1/customer/appointments/{publicId}/availability',
    );
  },

  async getPublicRescheduleAvailability(
    publicId: string,
    email: string,
    bookingDate: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const validated = parseRequest(rescheduleAvailabilityRequestSchema, { email, bookingDate });
    const raw = await apiRequest(
      `/api/v1/appointments/public/reschedule/${encodeURIComponent(publicId)}/availability`,
      { method: 'POST', body: validated, isPublic: true, signal },
    );
    return parseResponse(
      busySlotsResponseSchema,
      raw,
      'POST /api/v1/appointments/public/reschedule/{publicId}/availability',
    );
  },

  async publicCancel(publicId: string, email: string): Promise<void> {
    const validated = parseRequest(cancelRequestSchema, { email });
    await apiRequest(`/api/v1/appointments/public/cancel/${encodeURIComponent(publicId)}`, {
      method: 'PUT',
      body: validated,
      isPublic: true,
    });
  },

  async updateStatus(
    id: number,
    status: AppointmentUpdateRequest['status'],
  ): Promise<AppointmentItem> {
    const validated = parseRequest(appointmentUpdateSchema, { status });
    const raw = await apiRequest(`/api/v1/appointments/${id}`, { method: 'PUT', body: validated });
    return parseResponse(appointmentResponseSchema, raw, `PUT /api/v1/appointments/${id}`);
  },

  async deleteAppointment(id: number): Promise<void> {
    await apiRequest(`/api/v1/appointments/${id}`, { method: 'DELETE' });
  },

  async cancelCustomerAppointment(publicId: string): Promise<void> {
    await apiRequest(`/api/v1/customer/appointments/${encodeURIComponent(publicId)}`, {
      method: 'DELETE',
    });
  },

  async exportPublicCalendar(publicId: string, email: string): Promise<CalendarExportResponse> {
    const validated = parseRequest(calendarExportRequestSchema, { email });
    const raw = await apiRequest(
      `/api/v1/appointments/public/calendar/${encodeURIComponent(publicId)}`,
      { method: 'POST', body: validated, isPublic: true },
    );
    return parseResponse(
      calendarExportResponseSchema,
      raw,
      'POST /api/v1/appointments/public/calendar/{publicId}',
    );
  },

  async exportCustomerCalendar(publicId: string): Promise<CalendarExportResponse> {
    const raw = await apiRequest(
      `/api/v1/customer/appointments/${encodeURIComponent(publicId)}/calendar`,
      { method: 'GET' },
    );
    return parseResponse(
      calendarExportResponseSchema,
      raw,
      'GET /api/v1/customer/appointments/{publicId}/calendar',
    );
  },

  async publicReschedule(
    publicId: string,
    request: GuestRescheduleRequest,
  ): Promise<AppointmentItem> {
    const validated = parseRequest(guestRescheduleRequestSchema, request);
    const raw = await apiRequest(
      `/api/v1/appointments/public/reschedule/${encodeURIComponent(publicId)}`,
      { method: 'PUT', body: validated, isPublic: true },
    );
    return parseResponse(
      appointmentResponseSchema,
      raw,
      'PUT /api/v1/appointments/public/reschedule/{publicId}',
    );
  },

  async customerReschedule(publicId: string, request: RescheduleRequest): Promise<AppointmentItem> {
    const validated = parseRequest(rescheduleRequestSchema, request);
    const raw = await apiRequest(
      `/api/v1/customer/appointments/${encodeURIComponent(publicId)}/reschedule`,
      { method: 'PUT', body: validated },
    );
    return parseResponse(
      appointmentResponseSchema,
      raw,
      'PUT /api/v1/customer/appointments/{publicId}/reschedule',
    );
  },
};

// ── Reviews & Notifications ─────────────────────────────────────────────────────────────────────

export const reviewsApi = {
  async listRatings(signal?: AbortSignal): Promise<BarberRating[]> {
    const raw = await apiRequest('/api/v1/reviews/public/barber-ratings', {
      method: 'GET',
      isPublic: true,
      signal,
    });
    return parseResponse(
      barberRatingResponseListSchema,
      raw,
      'GET /api/v1/reviews/public/barber-ratings',
    );
  },

  async submitReview(publicId: string, request: ReviewRequest): Promise<void> {
    const validated = parseRequest(reviewSchema, request);
    await apiRequest(`/api/v1/reviews/public/${encodeURIComponent(publicId)}`, {
      method: 'POST',
      body: validated,
      isPublic: true,
    });
  },
};

export const notificationsApi = {
  async list(signal?: AbortSignal): Promise<NotificationItem[]> {
    const raw = await apiRequest('/api/v1/notifications', { method: 'GET', signal });
    return parseResponse(notificationOutboxResponseListSchema, raw, 'GET /api/v1/notifications');
  },
};
