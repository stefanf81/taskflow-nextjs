'use client';

import { useCallback, useEffect, useState } from 'react';
import type { NotificationItem } from '@/types/api';
import { notificationsApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { refreshCwIcon } from '@/components/ui/icons/refresh-cw';
import { StatusBadge, type BadgeTone } from '@/components/ui/StatusBadge';

function toneForDeliveryStatus(status: string): BadgeTone {
  switch (status.toUpperCase()) {
    case 'SENT':
      return 'success';
    case 'PENDING':
      return 'warning';
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AdminNotificationsTab() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    notificationsApi
      .list(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setItems(list);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(extractApiError(err, 'Could not load notification outbox.'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [reloadTick]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-white">
            Notification Outbox
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Transactional email delivery audit log and retry counts.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <Icon icon={refreshCwIcon} className="size-3.5" />
          Refresh
        </Button>
      </div>

      {loadError ? (
        <EmptyState kind="error" title={loadError}>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </EmptyState>
      ) : loading && items.length === 0 ? (
        <EmptyState kind="loading" title="Loading notifications…" />
      ) : items.length === 0 ? (
        <EmptyState title="No notifications have been queued yet." />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="p-4 rounded-xl bg-page border border-white/10 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-accent">
                    {item.type}
                  </span>
                  <StatusBadge tone={toneForDeliveryStatus(item.status)}>{item.status}</StatusBadge>
                  {item.retryCount > 0 ? (
                    <span className="text-xs text-zinc-400">Retries: {item.retryCount}</span>
                  ) : null}
                </div>
                <span className="text-xs text-zinc-500">
                  {item.sentAt ? formatDateTime(item.sentAt) : 'Queued'}
                </span>
              </div>
              <p className="text-xs text-zinc-300 font-semibold">{item.recipient}</p>
              <p className="text-xs text-zinc-400 leading-relaxed">{item.message}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
