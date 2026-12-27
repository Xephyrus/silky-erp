'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type { ItemDto, PurchaseOrderDto, PurchaseRfqDto, VendorDto } from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import { StatusBanner } from '../../components/status-banner';
import { inventoryApi, purchaseApi, purchaseRfqApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export function PurchaseRfqSection() {
  const t = useT();
  const [liveVendors, setLiveVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [rfqs, setRfqs] = useState<PurchaseRfqDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [rfqVendorId, setRfqVendorId] = useState('');
  const [rfqItemId, setRfqItemId] = useState('');
  const [rfqQty, setRfqQty] = useState('10');
  const [rfqUnitPrice, setRfqUnitPrice] = useState('12.5');
  const [rfqNotes, setRfqNotes] = useState('');

  const vendorMap = useMemo(
    () => new Map(liveVendors.map((vendor) => [vendor.id, vendor])),
    [liveVendors],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const orderNumberById = useMemo(
    () => new Map(orders.map((order) => [order.id, order.number])),
    [orders],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveVendorPage, nextItems, pagedOrders, pagedRfqs] = await Promise.all([
        purchaseApi.listVendors({ page: 1, pageSize: 100 }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        purchaseApi.listOrders({ page: 1, pageSize: 100 }),
        purchaseRfqApi.list({ page: 1, pageSize: 100 }),
      ]);

      setLiveVendors(liveVendorPage.items);
      setItems(nextItems);
      setOrders(pagedOrders.items);
      setRfqs(pagedRfqs.items);

      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setRfqVendorId((value) => value || liveVendorPage.items[0]?.id || '');
      setRfqItemId((value) => value || firstActive?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  async function onCreatePurchaseRfq(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(rfqQty);
    const unitPrice = Number(rfqUnitPrice);
    if (
      !rfqVendorId ||
      !rfqItemId ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0
    ) {
      setError(t('purchase.rfq.validation'));
      return;
    }
    setBusyId('create-rfq');
    try {
      const created = await purchaseRfqApi.create({
        vendorId: rfqVendorId,
        notes: rfqNotes.trim() || undefined,
        lines: [{ itemId: rfqItemId, quantity: qty, unitPrice }],
      });
      setMessage(t('purchase.rfq.created', { number: created.number }));
      setRfqNotes('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseRfqAction(
    doc: PurchaseRfqDto,
    action: 'send' | 'accept' | 'reject' | 'cancel' | 'convert' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseRfqApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'send') {
        await purchaseRfqApi.send(doc.id);
        setMessage(t('purchase.rfq.sent', { number: doc.number }));
      } else if (action === 'accept') {
        await purchaseRfqApi.accept(doc.id);
        setMessage(t('purchase.rfq.accepted', { number: doc.number }));
      } else if (action === 'reject') {
        await purchaseRfqApi.reject(doc.id);
        setMessage(t('purchase.rfq.rejected', { number: doc.number }));
      } else if (action === 'cancel') {
        await purchaseRfqApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      } else {
        const result = await purchaseRfqApi.convert(doc.id);
        setMessage(
          t('purchase.rfq.converted', {
            number: doc.number,
            poNumber: result.purchaseOrder.number,
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('purchase.loading')} />
        <PageContentLoading />
      </>
    );
  }

  return (
    <>
      <StatusBanner
        error={error}
        message={message}
        loading={loading ? t('common.refreshing') : null}
      />
      <div className="panel">
        <h2>{t('purchase.rfq.title')}</h2>
        <p className="status-msg mt-0">{t('purchase.rfq.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseRfq}>
          <label>
            {t('inventory.vendor')}
            <NativeSelect
              name="rfqVendorId"
              className="w-full"
              value={rfqVendorId}
              onChange={(e) => setRfqVendorId(e.target.value)}
              required
            >
              {liveVendors.map((vendor) => (
                <NativeSelectOption key={vendor.id} value={vendor.id}>
                  {vendor.code} · {vendor.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="rfqItemId"
              className="w-full"
              value={rfqItemId}
              onChange={(e) => setRfqItemId(e.target.value)}
              required
            >
              {activeItems.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.quantity')}
            <Input
              name="rfqQty"
              value={rfqQty}
              onChange={(e) => setRfqQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.unitPrice')}
            <Input
              name="rfqUnitPrice"
              value={rfqUnitPrice}
              onChange={(e) => setRfqUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.notes')}
            <Input
              name="rfqNotes"
              value={rfqNotes}
              onChange={(e) => setRfqNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-rfq'}>
              {t('purchase.rfq.create')}
            </Button>
          </div>
        </form>

        {rfqs.length === 0 ? (
          <p className="status-msg">{t('purchase.rfq.empty')}</p>
        ) : (
          <Table className="table mb-6">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('inventory.vendor')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('purchase.po.title')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rfqs.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const lineSummary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.quantity}@${line.unitPrice}`;
                  })
                  .join(', ');
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{lineSummary || '—'}</TableCell>
                    <TableCell className="mono">
                      {doc.purchaseOrderId
                        ? (orderNumberById.get(doc.purchaseOrderId) ??
                          doc.purchaseOrderId.slice(0, 8))
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'send')}
                            >
                              {t('purchase.rfq.send')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'SENT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'accept')}
                            >
                              {t('purchase.rfq.accept')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'reject')}
                            >
                              {t('purchase.rfq.reject')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseRfqAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ACCEPTED' && !doc.purchaseOrderId ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseRfqAction(doc, 'convert')}
                          >
                            {t('purchase.rfq.convert')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </>
  );
}
