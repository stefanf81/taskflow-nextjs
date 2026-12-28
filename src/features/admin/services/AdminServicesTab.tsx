'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { RetailProductResponse, ServiceItem } from '@/types/api';
import { catalogApi, shopApi } from '@/lib/api/endpoints';
import { extractApiError } from '@/lib/api/validation';
import { formatUsd } from '@/lib/format';
import { useShopClock } from '@/lib/shop/shop-context';
import { useFlash } from '@/lib/ui/flash-context';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';

export function AdminServicesTab() {
  const { announcement, reloadShopInfo } = useShopClock();
  const { setErrorMessage, setSuccessMessage } = useFlash();

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [retired, setRetired] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<RetailProductResponse[]>([]);
  const [loading, setLoading] = useState(true);

  // Announcement form (null draft falls back to live shop announcement)
  const [announcementDraft, setAnnouncementDraft] = useState<string | null>(null);
  const announcementText = announcementDraft ?? announcement;
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);

  // Service form
  const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
  const [editingServiceVersion, setEditingServiceVersion] = useState<number | undefined>(undefined);
  const [svcName, setSvcName] = useState('');
  const [svcCategory, setSvcCategory] = useState('hair');
  const [svcPrice, setSvcPrice] = useState('35');
  const [svcDuration, setSvcDuration] = useState('30');
  const [svcDescription, setSvcDescription] = useState('');
  const [savingService, setSavingService] = useState(false);

  // Retail product form
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [editingProductVersion, setEditingProductVersion] = useState<number | undefined>(undefined);
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('24');
  const [prodSize, setProdSize] = useState('');
  const [prodOrder, setProdOrder] = useState('0');
  const [savingProduct, setSavingProduct] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState<ServiceItem | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<RetailProductResponse | null>(
    null,
  );

  const abortRef = useRef<AbortController | null>(null);

  const loadAll = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const [activeList, retiredList, productList] = await Promise.all([
        catalogApi.listServices(controller.signal),
        catalogApi.listRetiredServices(controller.signal),
        catalogApi.listProducts(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setServices(activeList);
      setRetired(retiredList);
      setProducts(productList);
      setLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setErrorMessage(extractApiError(err, 'Could not load catalog data.'));
      setLoading(false);
    }
  }, [setErrorMessage]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [loadAll]);

  async function handleSaveAnnouncement(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSavingAnnouncement(true);
    try {
      await shopApi.updateAnnouncement({ message: announcementText.trim() });
      setAnnouncementDraft(null);
      await reloadShopInfo();
      setSuccessMessage('Shop announcement updated.');
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not update announcement.'));
    } finally {
      setSavingAnnouncement(false);
    }
  }

  function resetServiceForm() {
    setEditingServiceId(null);
    setEditingServiceVersion(undefined);
    setSvcName('');
    setSvcCategory('hair');
    setSvcPrice('35');
    setSvcDuration('30');
    setSvcDescription('');
  }

  async function handleSaveService(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSavingService(true);
    const payload = {
      name: svcName.trim(),
      category: svcCategory.trim(),
      price: Number(svcPrice),
      durationMinutes: Number(svcDuration),
      ...(svcDescription.trim() ? { description: svcDescription.trim() } : {}),
      ...(editingServiceVersion !== undefined ? { version: editingServiceVersion } : {}),
    };
    try {
      if (editingServiceId !== null) {
        await catalogApi.updateService(editingServiceId, payload);
        setSuccessMessage('Service updated.');
      } else {
        await catalogApi.createService(payload);
        setSuccessMessage('Service created.');
      }
      resetServiceForm();
      await loadAll();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not save service.'));
    } finally {
      setSavingService(false);
    }
  }

  async function handleRetireService(service: ServiceItem) {
    setErrorMessage(null);
    try {
      await catalogApi.retireService(service.id);
      setConfirmRetire(null);
      setSuccessMessage(`Service "${service.name}" retired.`);
      await loadAll();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not retire service.'));
    }
  }

  async function handleRestoreService(service: ServiceItem) {
    setErrorMessage(null);
    try {
      await catalogApi.restoreService(service.id);
      setSuccessMessage(`Service "${service.name}" restored.`);
      await loadAll();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not restore service.'));
    }
  }

  function resetProductForm() {
    setEditingProductId(null);
    setEditingProductVersion(undefined);
    setProdName('');
    setProdPrice('24');
    setProdSize('');
    setProdOrder('0');
  }

  async function handleSaveProduct(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSavingProduct(true);
    const payload = {
      name: prodName.trim(),
      price: Number(prodPrice),
      sortOrder: Math.max(0, Math.trunc(Number(prodOrder) || 0)),
      ...(prodSize.trim() ? { sizeLabel: prodSize.trim() } : {}),
      ...(editingProductVersion !== undefined ? { version: editingProductVersion } : {}),
    };
    try {
      if (editingProductId !== null) {
        await catalogApi.updateProduct(editingProductId, payload);
        setSuccessMessage('Product updated.');
      } else {
        await catalogApi.createProduct(payload);
        setSuccessMessage('Product added.');
      }
      resetProductForm();
      await loadAll();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not save retail product.'));
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleDeleteProduct(product: RetailProductResponse) {
    setErrorMessage(null);
    try {
      await catalogApi.deleteProduct(product.id);
      setConfirmDeleteProduct(null);
      setSuccessMessage(`Product "${product.name}" deleted.`);
      await loadAll();
    } catch (err) {
      setErrorMessage(extractApiError(err, 'Could not delete product.'));
    }
  }

  return (
    <div className="space-y-10">
      {/* Announcement Strip */}
      <section className="space-y-3">
        <h2 className="text-lg font-black uppercase tracking-tight text-white">
          Landing Announcement Strip
        </h2>
        <form onSubmit={handleSaveAnnouncement} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            aria-label="Announcement message"
            value={announcementText}
            onChange={(e) => setAnnouncementDraft(e.target.value)}
            placeholder="Leave empty to hide the promo strip on the landing page"
            className="form-control flex-1"
          />
          <Button type="submit" disabled={savingAnnouncement}>
            {savingAnnouncement ? 'Saving…' : 'Save Announcement'}
          </Button>
        </form>
      </section>

      {/* Services */}
      <section className="space-y-5 pt-6 border-t border-white/10">
        <h2 className="text-lg font-black uppercase tracking-tight text-white">Service Menu</h2>

        <form
          onSubmit={handleSaveService}
          className="p-4 rounded-xl bg-page border border-white/10 space-y-3"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-accent">
            {editingServiceId !== null ? 'Edit Service' : 'Add New Service'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              aria-label="Service name"
              value={svcName}
              onChange={(e) => setSvcName(e.target.value)}
              placeholder="Service name"
              className="form-control"
            />
            <input
              type="text"
              required
              aria-label="Category"
              value={svcCategory}
              onChange={(e) => setSvcCategory(e.target.value)}
              placeholder="Category (hair, beard, combo)"
              className="form-control"
            />
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              aria-label="Price"
              value={svcPrice}
              onChange={(e) => setSvcPrice(e.target.value)}
              placeholder="Price"
              className="form-control"
            />
            <input
              type="number"
              required
              min="5"
              max="240"
              aria-label="Duration minutes"
              value={svcDuration}
              onChange={(e) => setSvcDuration(e.target.value)}
              placeholder="Duration (min)"
              className="form-control"
            />
          </div>
          <input
            type="text"
            aria-label="Service description"
            value={svcDescription}
            onChange={(e) => setSvcDescription(e.target.value)}
            placeholder="Short description (optional)"
            className="form-control w-full"
          />
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={savingService}>
              {savingService
                ? 'Saving…'
                : editingServiceId !== null
                  ? 'Update Service'
                  : 'Create Service'}
            </Button>
            {editingServiceId !== null ? (
              <Button variant="secondary" size="sm" onClick={resetServiceForm}>
                Cancel Edit
              </Button>
            ) : null}
          </div>
        </form>

        {loading && services.length === 0 ? (
          <EmptyState kind="loading" title="Loading services…" />
        ) : (
          <div className="space-y-2">
            {services.map((service) => (
              <div
                key={service.id}
                className="p-4 rounded-xl bg-page border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-white">
                    {service.name}{' '}
                    <span className="text-accent font-bold ml-1">{formatUsd(service.price)}</span>
                  </p>
                  <p className="text-xs text-zinc-400">
                    {service.category} · {service.durationMinutes} min
                    {service.description ? ` · ${service.description}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingServiceId(service.id);
                      setEditingServiceVersion(service.version);
                      setSvcName(service.name);
                      setSvcCategory(service.category);
                      setSvcPrice(String(service.price));
                      setSvcDuration(String(service.durationMinutes));
                      setSvcDescription(service.description ?? '');
                    }}
                  >
                    Edit
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => setConfirmRetire(service)}>
                    Retire
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {retired.length > 0 ? (
          <div className="space-y-2 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Retired Services
            </h3>
            {retired.map((service) => (
              <div
                key={service.id}
                className="p-3 rounded-xl bg-page/60 border border-white/5 flex items-center justify-between gap-3"
              >
                <span className="text-sm text-zinc-400">
                  {service.name} ({formatUsd(service.price)})
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleRestoreService(service)}
                >
                  Restore
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Retail Products */}
      <section className="space-y-5 pt-6 border-t border-white/10">
        <h2 className="text-lg font-black uppercase tracking-tight text-white">
          In-Shop Retail Products
        </h2>

        <form
          onSubmit={handleSaveProduct}
          className="p-4 rounded-xl bg-page border border-white/10 space-y-3"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-accent">
            {editingProductId !== null ? 'Edit Product' : 'Add Retail Product'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              type="text"
              required
              aria-label="Product name"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              placeholder="Product name"
              className="form-control sm:col-span-2"
            />
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              aria-label="Product price"
              value={prodPrice}
              onChange={(e) => setProdPrice(e.target.value)}
              placeholder="Price"
              className="form-control"
            />
            <input
              type="text"
              aria-label="Size label"
              value={prodSize}
              onChange={(e) => setProdSize(e.target.value)}
              placeholder="e.g. 100 ml"
              className="form-control"
            />
            <input
              type="number"
              min="0"
              step="1"
              aria-label="Sort order"
              value={prodOrder}
              onChange={(e) => setProdOrder(e.target.value)}
              placeholder="Order (0)"
              className="form-control"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={savingProduct}>
              {savingProduct
                ? 'Saving…'
                : editingProductId !== null
                  ? 'Update Product'
                  : 'Add Product'}
            </Button>
            {editingProductId !== null ? (
              <Button variant="secondary" size="sm" onClick={resetProductForm}>
                Cancel Edit
              </Button>
            ) : null}
          </div>
        </form>

        <div className="space-y-2">
          {products.map((product) => (
            <div
              key={product.id}
              className="p-4 rounded-xl bg-page border border-white/10 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold text-white">
                  {product.name}{' '}
                  <span className="text-accent font-bold ml-1">{formatUsd(product.price)}</span>
                </p>
                <p className="text-xs text-zinc-400">
                  {product.sizeLabel ? `${product.sizeLabel} · ` : ''}Order {product.sortOrder}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingProductId(product.id);
                    setEditingProductVersion(product.version);
                    setProdName(product.name);
                    setProdPrice(String(product.price));
                    setProdSize(product.sizeLabel);
                    setProdOrder(String(product.sortOrder));
                  }}
                >
                  Edit
                </Button>
                <Button variant="danger" size="sm" onClick={() => setConfirmDeleteProduct(product)}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {confirmRetire ? (
        <ConfirmDialog
          title="Retire Service"
          description={`Retire "${confirmRetire.name}" from the public booking menu? Existing appointments are unaffected and you can restore it later.`}
          confirmLabel="Retire Service"
          onConfirm={() => void handleRetireService(confirmRetire)}
          onCancel={() => setConfirmRetire(null)}
        />
      ) : null}

      {confirmDeleteProduct ? (
        <ConfirmDialog
          title="Delete Product"
          description={`Permanently remove "${confirmDeleteProduct.name}" from the retail catalog?`}
          confirmLabel="Delete Product"
          onConfirm={() => void handleDeleteProduct(confirmDeleteProduct)}
          onCancel={() => setConfirmDeleteProduct(null)}
        />
      ) : null}
    </div>
  );
}
