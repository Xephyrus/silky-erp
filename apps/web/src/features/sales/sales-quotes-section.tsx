'use client';

import {
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Button,
} from '@silky/ui';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import type { CustomerDto, ItemDto, PageMeta, SalesQuoteDto } from '@silky/contracts';
import { inventoryApi, salesApi, salesQuoteApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export function SalesQuotesSection() {
  const t = useT();
  const [liveCustomers, setLiveCustomers] = useState<CustomerDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [quotes, setQuotes] = useState<SalesQuoteDto[]>([]);
  const [quotesPage, setQuotesPage] = useState(1);
  const [quotesMeta, setQuotesMeta] = useState<PageMeta | null>(null);
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtItemId, setQtItemId] = useState('');
  const [qtQty, setQtQty] = useState('4');
  const [qtUnitPrice, setQtUnitPrice] = useState('');
  const [qtNotes, setQtNotes] = useState('');

  const customerMap = useMemo(
    () => new Map(liveCustomers.map((customer) => [customer.id, customer])),
    [liveCustomers],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [liveCustomerPage, nextItems, pagedQuotes] = await Promise.all([
        salesApi.listCustomers({ page: 1, pageSize: 100 }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        salesQuoteApi.list({ page: 1, pageSize: 20 }),
      ]);
      setLiveCustomers(liveCustomerPage.items);
      setItems(nextItems);
      setQuotes(pagedQuotes.items);
      setQuotesPage(1);
      setQuotesMeta(pagedQuotes.meta);
      setQtCustomerId((value) => value || liveCustomerPage.items[0]?.id || '');
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setQtItemId((value) => value || firstActive?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadQuotesPage(page: number) {
    setPageBusy('quotes');
    setError(null);
    try {
      const paged = await salesQuoteApi.list({ page, pageSize: 20 });
      setQuotes(paged.items);
      setQuotesPage(page);
      setQuotesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  async function onCreateSalesQuote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(qtQty);
    const unitPriceRaw = qtUnitPrice.trim();
    const unitPrice = unitPriceRaw === '' ? undefined : Number(unitPriceRaw);
    if (
      !qtCustomerId ||
      !qtItemId ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      (unitPrice !== undefined && (!Number.isFinite(unitPrice) || unitPrice < 0))
    ) {
      setError(t('sales.quote.validation'));
      return;
    }
    setBusyId('create-qt');
    try {
      const created = await salesQuoteApi.create({
        customerId: qtCustomerId,
        notes: qtNotes.trim() || undefined,
        lines: [
          {
            itemId: qtItemId,
            quantity: qty,
            ...(unitPrice === undefined ? {} : { unitPrice }),
          },
        ],
      });
      setMessage(t('sales.quote.created', { number: created.number }));
      setQtNotes('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runSalesQuoteAction(
    doc: SalesQuoteDto,
    action: 'send' | 'accept' | 'reject' | 'cancel' | 'convert' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await salesQuoteApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'send') {
        await salesQuoteApi.send(doc.id);
        setMessage(t('sales.quote.sent', { number: doc.number }));
      } else if (action === 'accept') {
        await salesQuoteApi.accept(doc.id);
        setMessage(t('sales.quote.accepted', { number: doc.number }));
      } else if (action === 'reject') {
        await salesQuoteApi.reject(doc.id);
        setMessage(t('sales.quote.rejected', { number: doc.number }));
      } else if (action === 'cancel') {
        await salesQuoteApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      } else {
        const result = await salesQuoteApi.convert(doc.id);
        setMessage(
          t('sales.quote.converted', {
            number: doc.number,
            soNumber: result.salesOrder.number,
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
        <StatusBanner error={error} message={message} loading={t('sales.loading')} />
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
        <h2>{t('sales.quote.title')}</h2>
        <p className="status-msg mt-0">{t('sales.quote.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateSalesQuote}>
          <label>
            {t('sales.so.customer')}
            <NativeSelect
              name="qtCustomerId"
              className="w-full"
              value={qtCustomerId}
              onChange={(e) => setQtCustomerId(e.target.value)}
              required
            >
              {liveCustomers.map((customer) => (
                <NativeSelectOption key={customer.id} value={customer.id}>
                  {customer.code} · {customer.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="qtItemId"
              className="w-full"
              value={qtItemId}
              onChange={(e) => setQtItemId(e.target.value)}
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
            <Input name="qtQty" value={qtQty} onChange={(e) => setQtQty(e.target.value)} required />
          </label>
          <label>
            {t('common.unitPrice')}
            <Input
              name="qtUnitPrice"
              value={qtUnitPrice}
              onChange={(e) => setQtUnitPrice(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.notes')}
            <Input
              name="qtNotes"
              value={qtNotes}
              onChange={(e) => setQtNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-qt'}>
              {t('sales.quote.create')}
            </Button>
          </div>
        </form>

        {quotes.length === 0 ? (
          <p className="status-msg">{t('sales.quote.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('sales.so.customer')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('inventory.lineSummary')}</TableHead>
                <TableHead>{t('sales.quote.colSalesOrder')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotes.map((doc) => {
                const customer = customerMap.get(doc.customerId);
                const lineSummary = doc.lines
                  .map((line) => {
                    const item = itemMap.get(line.itemId);
                    return `${item?.sku ?? 'item'}×${line.quantity}@${line.unitPrice}`;
                  })
                  .join(', ');
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{customer ? customer.code : doc.customerId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell>{lineSummary || '—'}</TableCell>
                    <TableCell className="mono">
                      {doc.salesOrderId ? doc.salesOrderId.slice(0, 8) : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'send')}
                            >
                              {t('sales.quote.send')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'SENT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'accept')}
                            >
                              {t('sales.quote.accept')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'reject')}
                            >
                              {t('sales.quote.reject')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runSalesQuoteAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'ACCEPTED' && !doc.salesOrderId ? (
                          <Button
                            disabled={busyId === doc.id}
                            onClick={() => void runSalesQuoteAction(doc, 'convert')}
                          >
                            {t('sales.quote.convert')}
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
        <Pager
          page={quotesPage}
          totalPages={quotesMeta?.totalPages ?? 1}
          total={quotesMeta?.total ?? quotes.length}
          busy={pageBusy === 'quotes'}
          onChange={(page) => void loadQuotesPage(page)}
        />
      </div>
    </>
  );
}
