import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/lib/api/endpoints';
import { AdminEventsProvider, useAdminEvents } from './admin-events-context';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(event: Event) => void>>();

  constructor(public readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListener) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, data?: string) {
    const event = data !== undefined ? new MessageEvent(type, { data }) : new Event(type);
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

function EventsConsumer() {
  const { appointmentsVersion, connected, liveUpdatesEvicted, resumeLiveUpdates } =
    useAdminEvents();
  return (
    <div>
      <span data-testid="version">{appointmentsVersion}</span>
      <span data-testid="connected">{String(connected)}</span>
      <span data-testid="evicted">{String(liveUpdatesEvicted)}</span>
      <button type="button" onClick={resumeLiveUpdates}>
        Resume
      </button>
    </div>
  );
}

describe('AdminEventsProvider', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('listens to Spring Boot dotted event names and ignores hyphenated legacy names', () => {
    render(
      <AdminEventsProvider
        eventSourceFactory={(url) => new FakeEventSource(url) as unknown as EventSource}
      >
        <EventsConsumer />
      </AdminEventsProvider>,
    );

    const source = FakeEventSource.instances[0]!;
    act(() => {
      source.onopen?.();
    });
    expect(screen.getByTestId('connected')).toHaveTextContent('true');
    expect(screen.getByTestId('version')).toHaveTextContent('0');

    // Old broken event name should NOT trigger updates
    act(() => {
      source.emit(
        'appointment-created',
        JSON.stringify({ type: 'CREATED', appointmentId: 10, occurredAt: '2026-12-27T10:00:00Z' }),
      );
    });
    expect(screen.getByTestId('version')).toHaveTextContent('0');

    // Exact Spring Boot event names DO trigger updates
    act(() => {
      source.emit(
        'appointment.created',
        JSON.stringify({ type: 'CREATED', appointmentId: 10, occurredAt: '2026-12-27T10:00:00Z' }),
      );
      source.emit(
        'appointment.updated',
        JSON.stringify({ type: 'UPDATED', appointmentId: 11, occurredAt: '2026-12-27T10:01:00Z' }),
      );
      source.emit(
        'appointment.deleted',
        JSON.stringify({ type: 'DELETED', appointmentId: 12, occurredAt: '2026-12-27T10:02:00Z' }),
      );
    });
    expect(screen.getByTestId('version')).toHaveTextContent('3');
  });

  it('probes session and reconnects with backoff when EventSource closes on error', () => {
    const pingSpy = vi.spyOn(authApi, 'pingSession').mockResolvedValue(undefined);

    render(
      <AdminEventsProvider
        eventSourceFactory={(url) => new FakeEventSource(url) as unknown as EventSource}
      >
        <EventsConsumer />
      </AdminEventsProvider>,
    );

    const first = FakeEventSource.instances[0]!;
    act(() => {
      first.onopen?.();
      first.readyState = 2; // CLOSED
      first.onerror?.();
    });

    expect(pingSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('version')).toHaveTextContent('1');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeEventSource.instances).toHaveLength(2);

    // Reconnect open triggers catch-up bump
    act(() => {
      FakeEventSource.instances[1]!.onopen?.();
    });
    expect(screen.getByTestId('version')).toHaveTextContent('2');
  });

  it('pauses on evicted without looping and resumes on explicit action', () => {
    render(
      <AdminEventsProvider
        eventSourceFactory={(url) => new FakeEventSource(url) as unknown as EventSource}
      >
        <EventsConsumer />
      </AdminEventsProvider>,
    );

    const first = FakeEventSource.instances[0]!;
    act(() => {
      first.emit('evicted', 'connection-limit');
    });

    expect(first.closed).toBe(true);
    expect(screen.getByTestId('evicted')).toHaveTextContent('true');

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(FakeEventSource.instances).toHaveLength(1);

    act(() => {
      screen.getByRole('button', { name: 'Resume' }).click();
    });
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(screen.getByTestId('evicted')).toHaveTextContent('false');
  });
});
