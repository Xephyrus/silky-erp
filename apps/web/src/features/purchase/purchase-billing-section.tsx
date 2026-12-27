'use client';

import {
  Checkbox,
  Field,
  FieldLabel,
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

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { Button } from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { StatusBanner } from '../../components/status-banner';
import { Pager } from '../../components/pager';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import type {
  BankAccountDto,
  ItemDto,
  ListPurchaseOrdersQuery,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseOrderDto,
  PurchaseReturnDto,
  PurchaseRfqDto,
  TaxRateDto,
  VendorDto,
  WarehouseDto,
} from '@silky/contracts';
import {
  bankAccountApi,
  inventoryApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  purchaseReturnApi,
  purchaseRfqApi,
  salesApi,
  taxRateApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

/** Collapse IEEE float display noise at 4dp. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

const PO_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;

type DraftLine = {
  key: string;
  itemId: string;
  quantity: string;
  unitPrice: string;
};

function newDraftLine(itemId: string): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '10',
    unitPrice: '12.5',
  };
}

export function PurchaseBillingSection() {

  const t = useT();
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [vendorPage, setVendorPage] = useState(1);
  const [vendorMeta, setVendorMeta] = useState<PageMeta | null>(null);
  const [liveVendors, setLiveVendors] = useState<VendorDto[]>([]);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [orderMeta, setOrderMeta] = useState<PageMeta | null>(null);
  const [orderPage, setOrderPage] = useState(1);
  const [orderStatus, setOrderStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [filterVendorId, setFilterVendorId] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');
  const [receiveBinId, setReceiveBinId] = useState('');
  const [receiveLotCode, setReceiveLotCode] = useState('');
  const [receiveBins, setReceiveBins] = useState<
    import('@silky/contracts').WarehouseBinDto[]
  >([]);

  const [showDeletedVendors, setShowDeletedVendors] = useState(false);
  const [vendorCode, setVendorCode] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorContactName, setVendorContactName] = useState('');
  const [vendorContactPhone, setVendorContactPhone] = useState('');
  const [vendorContactEmail, setVendorContactEmail] = useState('');
  const [vendorAddress, setVendorAddress] = useState('');
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editVendorCode, setEditVendorCode] = useState('');
  const [editVendorName, setEditVendorName] = useState('');
  const [editVendorContactName, setEditVendorContactName] = useState('');
  const [editVendorContactPhone, setEditVendorContactPhone] = useState('');
  const [editVendorContactEmail, setEditVendorContactEmail] = useState('');
  const [editVendorAddress, setEditVendorAddress] = useState('');

  const [rfqs, setRfqs] = useState<PurchaseRfqDto[]>([]);
  const [rfqsPage, setRfqsPage] = useState(1);
  const [rfqsMeta, setRfqsMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [rfqVendorId, setRfqVendorId] = useState('');
  const [rfqItemId, setRfqItemId] = useState('');
  const [rfqQty, setRfqQty] = useState('10');
  const [rfqUnitPrice, setRfqUnitPrice] = useState('12.5');
  const [rfqNotes, setRfqNotes] = useState('');

  const [poVendorId, setPoVendorId] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([newDraftLine('')]);

  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});
  const [unreceivingOrderId, setUnreceivingOrderId] = useState<string | null>(null);
  const [unreceiveQtys, setUnreceiveQtys] = useState<Record<string, string>>({});

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editVendorId, setEditVendorId] = useState('');
  const [editLines, setEditLines] = useState<DraftLine[]>([]);

  const [returns, setReturns] = useState<PurchaseReturnDto[]>([]);
  const [returnMeta, setReturnMeta] = useState<PageMeta | null>(null);
  const [returnsPage, setReturnsPage] = useState(1);
  const [prVendorId, setPrVendorId] = useState('');
  const [prSourcePoId, setPrSourcePoId] = useState('');
  const [prQty, setPrQty] = useState('1');
  const [prReason, setPrReason] = useState('');
  const [prItemId, setPrItemId] = useState('');
  const [postingReturnId, setPostingReturnId] = useState<string | null>(null);
  const [postQtys, setPostQtys] = useState<Record<string, string>>({});

  const [invoices, setInvoices] = useState<PurchaseInvoiceDto[]>([]);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [invoicesMeta, setInvoicesMeta] = useState<PageMeta | null>(null);
  const [invPoId, setInvPoId] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invTaxRateId, setInvTaxRateId] = useState('');
  const [invCurrency, setInvCurrency] = useState('CNY');
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});

  const [debitNotes, setDebitNotes] = useState<PurchaseDebitNoteDto[]>([]);
  const [debitNotesPage, setDebitNotesPage] = useState(1);
  const [debitNotesMeta, setDebitNotesMeta] = useState<PageMeta | null>(null);
  const [dnReturnId, setDnReturnId] = useState('');
  const [dnNotes, setDnNotes] = useState('');
  const [dnCurrency, setDnCurrency] = useState('CNY');
  const [dnExchangeRate, setDnExchangeRate] = useState('1');
  const [dnRefundAmounts, setDnRefundAmounts] = useState<Record<string, string>>({});
  const [dnPayBanks, setDnPayBanks] = useState<Record<string, string>>({});
  const [salesOrderNumberById, setSalesOrderNumberById] = useState<Map<string, string>>(
    () => new Map(),
  );

  const vendorMap = useMemo(
    () => new Map(liveVendors.map((v) => [v.id, v])),
    [liveVendors],
  );
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((warehouse) => !warehouse.isTransit),
    [warehouses],
  );
  const receivablePos = useMemo(
    () =>
      orders.filter(
        (order) =>
          order.status === 'RECEIVED' ||
          order.status === 'PARTIALLY_RECEIVED' ||
          order.status === 'SUBMITTED',
      ),
    [orders],
  );
  const billablePos = useMemo(
    () =>
      orders.filter(
        (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
      ),
    [orders],
  );
  const debitableReturns = useMemo(
    () =>
      returns.filter(
        (doc) => doc.status === 'RETURNED' || doc.status === 'PARTIALLY_RETURNED',
      ),
    [returns],
  );
  const orderNumberById = useMemo(
    () => new Map(orders.map((order) => [order.id, order.number])),
    [orders],
  );
  const returnNumberById = useMemo(
    () => new Map(returns.map((doc) => [doc.id, doc.number])),
    [returns],
  );

  const fetchOrders = useCallback(async () => {
    const pagedOrders = await purchaseApi.listOrders({
      page: orderPage,
      pageSize: 20,
      status: orderStatus
        ? (orderStatus as NonNullable<ListPurchaseOrdersQuery['status']>)
        : undefined,
      number: orderNumber.trim() || undefined,
      vendorId: filterVendorId || undefined,
      from: filterFrom ? new Date(`${filterFrom}T00:00:00`).toISOString() : undefined,
      to: filterTo ? new Date(`${filterTo}T23:59:59.999`).toISOString() : undefined,
    });
    const linkedSoIds = [
      ...new Set(
        pagedOrders.items
          .map((order) => order.salesOrderId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    let nextSoNumbers = new Map<string, string>();
    if (linkedSoIds.length) {
      const soPage = await salesApi.listOrders({ page: 1, pageSize: 20 });
      nextSoNumbers = new Map(
        soPage.items.map((order) => [order.id, order.number] as const),
      );
    }
    return { pagedOrders, nextSoNumbers };
  }, [
    filterFrom,
    filterTo,
    filterVendorId,
    orderNumber,
    orderPage,
    orderStatus,
  ]);

  /** Pagination/filter changes only refresh the PO page, not every panel list. */
  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setError(null);
    try {
      const { pagedOrders, nextSoNumbers } = await fetchOrders();
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setSalesOrderNumberById(nextSoNumbers);
      const firstBillable = pagedOrders.items.find(
        (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
      );
      setInvPoId((value) => value || firstBillable?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setOrdersLoading(false);
    }
  }, [fetchOrders]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        pagedVendors,
        liveVendorPage,
        nextItems,
        nextWarehouses,
        nextTaxRates,
        nextBanks,
        { pagedOrders, nextSoNumbers },
        pagedRfqs,
        pagedReturns,
        pagedInvoices,
        pagedDebitNotes,
      ] = await Promise.all([
        purchaseApi.listVendors({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedVendors || undefined,
        }),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        taxRateApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        bankAccountApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as BankAccountDto[]),
        fetchOrders(),
        purchaseRfqApi.list({ page: 1, pageSize: 20 }),
        purchaseReturnApi.list({ page: 1, pageSize: 20 }),
        purchaseInvoiceApi.list({ page: 1, pageSize: 20 }),
        purchaseDebitNoteApi.list({ page: 1, pageSize: 20 }),
      ]);

      setVendors(pagedVendors.items);
      setVendorPage(1);
      setVendorMeta(pagedVendors.meta);
      setLiveVendors(liveVendorPage.items);
      setItems(nextItems);
      setWarehouses(nextWarehouses);
      setTaxRates(nextTaxRates);
      setBankAccounts(nextBanks.filter((row) => row.isActive));
      setInvTaxRateId(
        (value) =>
          value ||
          nextTaxRates.find((rate) => rate.isDefault && rate.isActive)?.id ||
          nextTaxRates.find((rate) => rate.isActive)?.id ||
          '',
      );
      setOrders(pagedOrders.items);
      setOrderMeta(pagedOrders.meta);
      setRfqs(pagedRfqs.items);
      setRfqsPage(1);
      setRfqsMeta(pagedRfqs.meta);
      setReturns(pagedReturns.items);
      setReturnsPage(1);
      setReturnMeta(pagedReturns.meta);
      setInvoices(pagedInvoices.items);
      setInvoicesPage(1);
      setInvoicesMeta(pagedInvoices.meta);
      setDebitNotes(pagedDebitNotes.items);
      setDebitNotesPage(1);
      setDebitNotesMeta(pagedDebitNotes.meta);
      setSalesOrderNumberById(nextSoNumbers);

      const firstBillable = pagedOrders.items.find(
        (order) => order.status === 'RECEIVED' || order.status === 'PARTIALLY_RECEIVED',
      );
      const firstDebitable = pagedReturns.items.find(
        (doc) => doc.status === 'RETURNED' || doc.status === 'PARTIALLY_RETURNED',
      );
      setPoVendorId((value) => value || liveVendorPage.items[0]?.id || '');
      setRfqVendorId((value) => value || liveVendorPage.items[0]?.id || '');
      setPrVendorId((value) => value || liveVendorPage.items[0]?.id || '');
      setInvPoId((value) => value || firstBillable?.id || '');
      setDnReturnId((value) => value || firstDebitable?.id || '');
      const firstActive = nextItems.find((item) => item.isActive) ?? nextItems[0];
      setPrItemId((value) => value || firstActive?.id || '');
      setRfqItemId((value) => value || firstActive?.id || '');
      setDraftLines((prev) => {
        if (prev.length === 1 && !prev[0].itemId && firstActive) {
          return [{ ...prev[0], itemId: firstActive.id }];
        }
        return prev.map((line) =>
          line.itemId ? line : { ...line, itemId: firstActive?.id ?? '' },
        );
      });
      setReceiveWarehouseId(
        (value) =>
          value || nextWarehouses.find((warehouse) => !warehouse.isTransit)?.id || '',
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [fetchOrders, showDeletedVendors]);

  async function loadVendorsPage(page: number) {
    setPageBusy('vendors');
    setError(null);
    try {
      const paged = await purchaseApi.listVendors({
        page,
        pageSize: 20,
        deletedOnly: showDeletedVendors || undefined,
      });
      setVendors(paged.items);
      setVendorPage(page);
      setVendorMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadRfqsPage(page: number) {
    setPageBusy('rfqs');
    setError(null);
    try {
      const paged = await purchaseRfqApi.list({ page, pageSize: 20 });
      setRfqs(paged.items);
      setRfqsPage(page);
      setRfqsMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadReturnsPage(page: number) {
    setPageBusy('returns');
    setError(null);
    try {
      const paged = await purchaseReturnApi.list({ page, pageSize: 20 });
      setReturns(paged.items);
      setReturnsPage(page);
      setReturnMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadInvoicesPage(page: number) {
    setPageBusy('invoices');
    setError(null);
    try {
      const paged = await purchaseInvoiceApi.list({ page, pageSize: 20 });
      setInvoices(paged.items);
      setInvoicesPage(page);
      setInvoicesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadDebitNotesPage(page: number) {
    setPageBusy('debitNotes');
    setError(null);
    try {
      const paged = await purchaseDebitNoteApi.list({ page, pageSize: 20 });
      setDebitNotes(paged.items);
      setDebitNotesPage(page);
      setDebitNotesMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    if (initialLoadStarted.current) {
      return;
    }
    initialLoadStarted.current = true;
    void refresh();
  }, []);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) {
      return;
    }
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) {
      return;
    }
    void refresh();
  }, [showDeletedVendors]);

  useEffect(() => {
    if (!receiveWarehouseId) {
      setReceiveBins([]);
      return;
    }
    void (async () => {
      try {
        const bins = await inventoryApi.listWarehouseBins(receiveWarehouseId);
        setReceiveBins(bins);
        const def = bins.find((b) => b.isDefault) ?? bins[0];
        if (def && (!receiveBinId || !bins.some((b) => b.id === receiveBinId))) {
          setReceiveBinId(def.id);
        }
      } catch {
        setReceiveBins([]);
      }
    })();
  }, [receiveWarehouseId, receiveBinId]);

  function startEditVendor(vendor: VendorDto) {
    setEditingVendorId(vendor.id);
    setEditVendorCode(vendor.code);
    setEditVendorName(vendor.name);
    setEditVendorContactName(vendor.contactName ?? '');
    setEditVendorContactPhone(vendor.contactPhone ?? '');
    setEditVendorContactEmail(vendor.contactEmail ?? '');
    setEditVendorAddress(vendor.address ?? '');
  }

  function updateDraftLine(key: string, patch: Partial<DraftLine>) {
    setDraftLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addDraftLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setDraftLines((prev) => [...prev, newDraftLine(itemId)]);
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  function startReceive(order: PurchaseOrderDto) {
    if (order.warehouseId) {
      setReceiveWarehouseId(order.warehouseId);
    }
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      const remaining = Math.max(0, line.quantity - line.receivedQuantity);
      qtys[line.id] = String(remaining);
    }
    setReceivingOrderId(order.id);
    setReceiveQtys(qtys);
    setUnreceivingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startUnreceive(order: PurchaseOrderDto) {
    if (order.warehouseId) {
      setReceiveWarehouseId(order.warehouseId);
    }
    const qtys: Record<string, string> = {};
    for (const line of order.lines) {
      qtys[line.id] = String(Math.max(0, line.receivedQuantity));
    }
    setUnreceivingOrderId(order.id);
    setUnreceiveQtys(qtys);
    setReceivingOrderId(null);
    setEditingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function startEditOrder(order: PurchaseOrderDto) {
    setEditingOrderId(order.id);
    setEditVendorId(order.vendorId);
    setEditLines(
      order.lines.map((line) => ({
        key: line.id,
        itemId: line.itemId,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setReceivingOrderId(null);
    setUnreceivingOrderId(null);
    setError(null);
    setMessage(null);
  }

  function updateEditLine(key: string, patch: Partial<DraftLine>) {
    setEditLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addEditLine() {
    const itemId = activeItems[0]?.id ?? items[0]?.id ?? '';
    setEditLines((prev) => [...prev, newDraftLine(itemId)]);
  }

  function removeEditLine(key: string) {
    setEditLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  }

  async function onCreateVendor(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.createVendor({
        code: vendorCode.trim(),
        name: vendorName.trim(),
        contactName: vendorContactName.trim() || undefined,
        contactPhone: vendorContactPhone.trim() || undefined,
        contactEmail: vendorContactEmail.trim() || undefined,
        address: vendorAddress.trim() || undefined,
      });
      setVendorCode('');
      setVendorName('');
      setVendorContactName('');
      setVendorContactPhone('');
      setVendorContactEmail('');
      setVendorAddress('');
      setMessage(t('purchase.vendors.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onUpdateVendor(event: SubmitEvent) {
    event.preventDefault();
    if (!editingVendorId) return;
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.updateVendor(editingVendorId, {
        code: editVendorCode.trim(),
        name: editVendorName.trim(),
        contactName: editVendorContactName.trim() || null,
        contactPhone: editVendorContactPhone.trim() || null,
        contactEmail: editVendorContactEmail.trim() || null,
        address: editVendorAddress.trim() || null,
      });
      setEditingVendorId(null);
      setMessage(t('purchase.vendors.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onRestoreVendor(vendor: VendorDto) {
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.restoreVendor(vendor.id);
      setMessage(t('purchase.vendors.restored'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteVendor(vendor: VendorDto) {
    if (!window.confirm(t('purchase.vendors.confirmDelete', { code: vendor.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await purchaseApi.deleteVendor(vendor.id);
      if (editingVendorId === vendor.id) setEditingVendorId(null);
      setMessage(t('purchase.vendors.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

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

  async function onCreateOrder(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = draftLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError(t('purchase.po.linesInvalid'));
      return;
    }
    try {
      await purchaseApi.createOrder({
        vendorId: poVendorId,
        lines,
      });
      const defaultItemId = activeItems[0]?.id ?? items[0]?.id ?? '';
      setDraftLines([newDraftLine(defaultItemId)]);
      setMessage(t('purchase.po.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function runOrderAction(order: PurchaseOrderDto, action: 'submit' | 'cancel' | 'delete') {
    setError(null);
    setMessage(null);
    if (action === 'delete') {
      const ok = window.confirm(t('inventory.confirmDeleteDraft', { number: order.number }));
      if (!ok) return;
    }
    setBusyId(order.id);
    try {
      if (action === 'submit') {
        await purchaseApi.submitOrder(order.id);
        setMessage(t('purchase.po.submitted', { number: order.number }));
      } else if (action === 'cancel') {
        await purchaseApi.cancelOrder(order.id);
        setMessage(t('inventory.docCancelled', { number: order.number }));
      } else {
        await purchaseApi.deleteOrder(order.id);
        setMessage(t('inventory.docDeleted', { number: order.number }));
      }
      if (editingOrderId === order.id) {
        setEditingOrderId(null);
        setEditLines([]);
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateOrder(event: SubmitEvent) {
    event.preventDefault();
    if (!editingOrderId) return;
    const lines = editLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.length === 0 || lines.some((line) => !line.itemId || !(line.quantity > 0))) {
      setError(t('purchase.po.linesInvalid'));
      return;
    }
    setBusyId(editingOrderId);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.updateOrder(editingOrderId, {
        vendorId: editVendorId,
        lines,
      });
      setEditingOrderId(null);
      setEditLines([]);
      setMessage(t('purchase.po.draftUpdated', { number: updated.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmReceive(event: SubmitEvent) {
    event.preventDefault();
    if (!receivingOrderId) return;
    const order = orders.find((row) => row.id === receivingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(receiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError(t('purchase.receive.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      setError(t('purchase.receive.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.receiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        binId: receiveBinId || undefined,
        lotCode: receiveLotCode.trim() || undefined,
        lines,
      });
      setReceivingOrderId(null);
      setReceiveQtys({});
      setMessage(
        updated.status === 'PARTIALLY_RECEIVED'
          ? t('purchase.receive.partial', { number: order.number })
          : t('purchase.receive.done', { number: order.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmUnreceive(event: SubmitEvent) {
    event.preventDefault();
    if (!unreceivingOrderId) return;
    const order = orders.find((row) => row.id === unreceivingOrderId);
    if (!order) return;

    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(unreceiveQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);

    if (lines.length === 0) {
      setError(t('purchase.unreceive.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      setError(t('purchase.unreceive.warehouseRequired'));
      return;
    }

    setBusyId(order.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseApi.unreceiveOrder(order.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setUnreceivingOrderId(null);
      setUnreceiveQtys({});
      setMessage(
        updated.status === 'SUBMITTED'
          ? t('purchase.unreceive.full', { number: order.number })
          : t('purchase.unreceive.partial', { number: order.number }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  const receivingOrder = orders.find((order) => order.id === receivingOrderId) ?? null;
  const unreceivingOrder = orders.find((order) => order.id === unreceivingOrderId) ?? null;
  const editingOrder = orders.find((order) => order.id === editingOrderId) ?? null;

  async function onCreatePurchaseInvoice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!invPoId) {
      setError(t('purchase.invoice.poRequired'));
      return;
    }
    setBusyId('create-pinv');
    try {
      const rate = Number(invExchangeRate);
      const created = await purchaseInvoiceApi.create({
        purchaseOrderId: invPoId,
        notes: invNotes.trim() || undefined,
        taxRateId: invTaxRateId || undefined,
        currency: invCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
      });
      setMessage(
        t('purchase.invoice.created', {
          number: created.number,
          net: created.netAmount,
          tax: created.taxAmount,
          gross: created.totalAmount,
        }),
      );
      setInvNotes('');
      setInvCurrency('CNY');
      setInvExchangeRate('1');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseInvoiceAction(
    doc: PurchaseInvoiceDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseInvoiceApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await purchaseInvoiceApi.submit(doc.id);
        setMessage(
          t('purchase.invoice.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await purchaseInvoiceApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchasePayment(doc: PurchaseInvoiceDto) {
    setError(null);
    setMessage(null);
    const amount = Number(payAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('purchase.invoice.payAmountInvalid'));
      return;
    }
    setBusyId(`pay-${doc.id}`);
    try {
      const bankAccountId = payBanks[doc.id]?.trim() || undefined;
      const updated = await purchaseInvoiceApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      setMessage(
        t('purchase.invoice.paid', {
          number: updated.number,
          amount,
          paid: updated.paidAmount,
          total: updated.totalAmount,
          status: updated.status,
        }),
      );
      setPayAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setPayBanks((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreatePurchaseDebitNote(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!dnReturnId) {
      setError(t('purchase.debitNote.returnRequired'));
      return;
    }
    setBusyId('create-dn');
    try {
      const rate = Number(dnExchangeRate);
      const created = await purchaseDebitNoteApi.create({
        purchaseReturnId: dnReturnId,
        notes: dnNotes.trim() || undefined,
        currency: dnCurrency.trim().toUpperCase() || undefined,
        exchangeRate: Number.isFinite(rate) ? rate : undefined,
      });
      setMessage(t('purchase.debitNote.created', { number: created.number }));
      setDnNotes('');
      setDnCurrency('CNY');
      setDnExchangeRate('1');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPurchaseDebitNoteAction(
    doc: PurchaseDebitNoteDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseDebitNoteApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        const submitted = await purchaseDebitNoteApi.submit(doc.id);
        setMessage(
          t('purchase.debitNote.submitted', {
            number: submitted.number,
            amount: submitted.totalAmount,
          }),
        );
      } else {
        await purchaseDebitNoteApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRecordPurchaseDebitRefund(doc: PurchaseDebitNoteDto) {
    setError(null);
    setMessage(null);
    const amount = Number(dnRefundAmounts[doc.id] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('purchase.debitNote.refundAmountInvalid'));
      return;
    }
    setBusyId(`dn-pay-${doc.id}`);
    try {
      const bankAccountId = dnPayBanks[doc.id]?.trim() || undefined;
      const updated = await purchaseDebitNoteApi.recordPayment(doc.id, {
        amount,
        bankAccountId,
      });
      setMessage(
        t('purchase.debitNote.refunded', {
          number: updated.number,
          amount,
          paid: updated.paidAmount,
          total: updated.totalAmount,
          status: updated.status,
        }),
      );
      setDnRefundAmounts((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setDnPayBanks((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateReturn(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const qty = Number(prQty);
    if (!prVendorId || !prItemId || !Number.isFinite(qty) || qty <= 0) {
      setError(t('purchase.return.validation'));
      return;
    }
    setBusyId('create-pr');
    try {
      const sourcePo = prSourcePoId
        ? orders.find((order) => order.id === prSourcePoId)
        : undefined;
      const sourceLine = sourcePo?.lines.find((line) => line.itemId === prItemId);
      const created = await purchaseReturnApi.create({
        vendorId: prVendorId,
        purchaseOrderId: prSourcePoId || undefined,
        reason: prReason.trim() || undefined,
        lines: [
          {
            itemId: prItemId,
            quantity: qty,
            unitPrice: sourceLine ? sourceLine.unitPrice : 0,
            purchaseOrderLineId: sourceLine?.id,
          },
        ],
      });
      setMessage(t('purchase.return.created', { number: created.number }));
      setPrQty('1');
      setPrReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runReturnAction(
    doc: PurchaseReturnDto,
    action: 'submit' | 'cancel' | 'delete',
  ) {
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('inventory.confirmDeleteDraft', { number: doc.number }))) return;
        await purchaseReturnApi.delete(doc.id);
        setMessage(t('inventory.docDeleted', { number: doc.number }));
      } else if (action === 'submit') {
        await purchaseReturnApi.submit(doc.id);
        setMessage(t('purchase.return.submitted', { number: doc.number }));
      } else {
        await purchaseReturnApi.cancel(doc.id);
        setMessage(t('inventory.docCancelled', { number: doc.number }));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function startPostReturn(doc: PurchaseReturnDto) {
    const qtys: Record<string, string> = {};
    for (const line of doc.lines) {
      qtys[line.id] = String(Math.max(0, line.quantity - line.returnedQuantity));
    }
    setPostingReturnId(doc.id);
    setPostQtys(qtys);
    if (doc.warehouseId) setReceiveWarehouseId(doc.warehouseId);
  }

  async function onConfirmPostReturn(event: SubmitEvent) {
    event.preventDefault();
    if (!postingReturnId) return;
    const doc = returns.find((row) => row.id === postingReturnId);
    if (!doc) return;
    const lines = doc.lines
      .map((line) => ({
        lineId: line.id,
        quantity: Number(postQtys[line.id] ?? '0'),
      }))
      .filter((line) => line.quantity > 0);
    if (lines.length === 0) {
      setError(t('purchase.return.qtyRequired'));
      return;
    }
    if (!receiveWarehouseId) {
      setError(t('purchase.return.warehouseRequired'));
      return;
    }
    setBusyId(doc.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await purchaseReturnApi.postReturn(doc.id, {
        warehouseId: receiveWarehouseId,
        lines,
      });
      setPostingReturnId(null);
      setPostQtys({});
      setMessage(
        updated.status === 'PARTIALLY_RETURNED'
          ? t('purchase.return.partialPosted', { number: doc.number })
          : t('purchase.return.posted', { number: doc.number }),
      );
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
        <h2>{t('purchase.invoice.title')}</h2>
        <p className="status-msg mt-0">
          {t('purchase.invoice.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseInvoice}>
          <label>
            {t('purchase.po.title')}
            <NativeSelect name="invPoId" className="w-full"
              value={invPoId}
              onChange={(e) => setInvPoId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('purchase.invoice.selectPo')}</NativeSelectOption>
              {billablePos.map((order) => (
                <NativeSelectOption key={order.id} value={order.id}>
                  {order.number} · {order.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('purchase.invoice.taxRate')}
            <NativeSelect
              name="invTaxRateId" className="w-full"
              value={invTaxRateId}
              onChange={(e) => setInvTaxRateId(e.target.value)}
            >
              <NativeSelectOption value="">{t('purchase.invoice.noTax')}</NativeSelectOption>
              {taxRates
                .filter((rate) => rate.isActive)
                .map((rate) => (
                  <NativeSelectOption key={rate.id} value={rate.id}>
                    {rate.code} · {(Number(rate.rate) * 100).toFixed(2)}%
                    {rate.isDefault ? t('common.defaultParen') : ''}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.fx.currency')}
            <Input
              value={invCurrency}
              onChange={(e) => setInvCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="CNY"
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              type="number"
              min="0"
              step="any"
              value={invExchangeRate}
              onChange={(e) => setInvExchangeRate(e.target.value)}
            />
          </label>
          <label>
            {t('common.notes')}
            <Input name="invNotes"
              value={invNotes}
              onChange={(e) => setInvNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-pinv'}>
              {t('purchase.invoice.createDraft')}
            </Button>
          </div>
        </form>

        {invoices.length === 0 ? (
          <p className="status-msg">{t('purchase.invoice.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('inventory.vendor')}</TableHead>
                <TableHead>{t('purchase.po.title')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('finance.fx.currency')}</TableHead>
                <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
                <TableHead className="num">{t('purchase.invoice.colNet')}</TableHead>
                <TableHead className="num">{t('purchase.invoice.colTax')}</TableHead>
                <TableHead className="num">{t('purchase.invoice.colGross')}</TableHead>
                <TableHead className="num">{t('purchase.invoice.colPaid')}</TableHead>
                <TableHead className="mono">{t('purchase.invoice.colDueDate')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const canPay =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Math.round(
                    (Number(doc.totalAmount) -
                      Number(doc.paidAmount) +
                      Number.EPSILON) *
                      10000,
                  ) / 10000,
                );
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                    <TableCell className="mono">
                      {orderNumberById.get(doc.purchaseOrderId) ??
                        doc.purchaseOrderId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell className="mono">{doc.currency}</TableCell>
                    <TableCell className="num">{formatMoney(doc.exchangeRate)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.netAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.taxAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.totalAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.paidAmount)}</TableCell>
                    <TableCell className="mono">{doc.dueDate ?? '—'}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'submit')}
                            >
                              {t('purchase.invoice.submit')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseInvoiceAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'PENDING_APPROVAL' ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseInvoiceAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canPay ? (
                          <>
                            <Input name="payAmounts" className="max-w-28"
                              value={payAmounts[doc.id] ?? String(openBalance || '')}
                              onChange={(e) =>
                                setPayAmounts((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                              placeholder={t('purchase.invoice.payPlaceholder')}
                            />
                            <NativeSelect
                              className="max-w-40"
                              aria-label={t('purchase.invoice.payBank')}
                              value={payBanks[doc.id] ?? ''}
                              onChange={(e) =>
                                setPayBanks((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                            >
                              <NativeSelectOption value="">
                                {t('purchase.invoice.payBankDefault')}
                              </NativeSelectOption>
                              {bankAccounts.map((bank) => (
                                <NativeSelectOption key={bank.id} value={bank.id}>
                                  {bank.code} · {bank.name}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <Button
                              disabled={busyId === `pay-${doc.id}`}
                              onClick={() => void onRecordPurchasePayment(doc)}
                            >
                              {t('purchase.invoice.pay')}
                            </Button>
                          </>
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
          page={invoicesPage}
          totalPages={invoicesMeta?.totalPages ?? 1}
          total={invoicesMeta?.total ?? invoices.length}
          busy={pageBusy === 'invoices'}
          onChange={(page) => void loadInvoicesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('purchase.debitNote.title')}</h2>
        <p className="status-msg mt-0">
          {t('purchase.debitNote.lede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePurchaseDebitNote}>
          <label>
            {t('purchase.return.title')}
            <NativeSelect name="dnReturnId" className="w-full"
              value={dnReturnId}
              onChange={(e) => setDnReturnId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('purchase.debitNote.selectReturn')}</NativeSelectOption>
              {debitableReturns.map((doc) => (
                <NativeSelectOption key={doc.id} value={doc.id}>
                  {doc.number} · {doc.status}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.fx.currency')}
            <Input
              value={dnCurrency}
              onChange={(e) => setDnCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="CNY"
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              type="number"
              min="0"
              step="any"
              value={dnExchangeRate}
              onChange={(e) => setDnExchangeRate(e.target.value)}
            />
          </label>
          <label>
            {t('common.notes')}
            <Input name="dnNotes"
              value={dnNotes}
              onChange={(e) => setDnNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-dn'}>
              {t('purchase.debitNote.createDraft')}
            </Button>
          </div>
        </form>

        {debitNotes.length === 0 ? (
          <p className="status-msg">{t('purchase.debitNote.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('inventory.vendor')}</TableHead>
                <TableHead>{t('purchase.return.shortLabel')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('finance.fx.currency')}</TableHead>
                <TableHead className="num">{t('finance.fx.exchangeRate')}</TableHead>
                <TableHead className="num">{t('purchase.debitNote.colAmount')}</TableHead>
                <TableHead className="num">{t('purchase.debitNote.colRefunded')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {debitNotes.map((doc) => {
                const vendor = vendorMap.get(doc.vendorId);
                const canRefund =
                  doc.status === 'ISSUED' || doc.status === 'PARTIALLY_PAID';
                const openBalance = Math.max(
                  0,
                  Math.round(
                    (Number(doc.totalAmount) -
                      Number(doc.paidAmount) +
                      Number.EPSILON) *
                      10000,
                  ) / 10000,
                );
                return (
                  <TableRow key={doc.id}>
                    <TableCell className="mono">{doc.number}</TableCell>
                    <TableCell>{vendor ? vendor.code : doc.vendorId.slice(0, 8)}</TableCell>
                    <TableCell className="mono">
                      {returnNumberById.get(doc.purchaseReturnId) ??
                        doc.purchaseReturnId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={doc.status} />
                    </TableCell>
                    <TableCell className="mono">{doc.currency}</TableCell>
                    <TableCell className="num">{formatMoney(doc.exchangeRate)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.totalAmount)}</TableCell>
                    <TableCell className="num">{formatMoney(doc.paidAmount)}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {doc.status === 'DRAFT' ? (
                          <>
                            <Button
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'submit')}
                            >
                              {t('purchase.debitNote.submit')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === doc.id}
                              onClick={() => void runPurchaseDebitNoteAction(doc, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {doc.status === 'PENDING_APPROVAL' ? (
                          <Button
                            variant="secondary"
                            disabled={busyId === doc.id}
                            onClick={() => void runPurchaseDebitNoteAction(doc, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canRefund ? (
                          <>
                            <Input name="dnRefundAmounts" className="max-w-28"
                              value={dnRefundAmounts[doc.id] ?? String(openBalance || '')}
                              onChange={(e) =>
                                setDnRefundAmounts((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                              placeholder={t('purchase.debitNote.refundPlaceholder')}
                            />
                            <NativeSelect
                              className="max-w-40"
                              aria-label={t('purchase.invoice.payBank')}
                              value={dnPayBanks[doc.id] ?? ''}
                              onChange={(e) =>
                                setDnPayBanks((prev) => ({
                                  ...prev,
                                  [doc.id]: e.target.value,
                                }))
                              }
                            >
                              <NativeSelectOption value="">
                                {t('purchase.invoice.payBankDefault')}
                              </NativeSelectOption>
                              {bankAccounts.map((bank) => (
                                <NativeSelectOption key={bank.id} value={bank.id}>
                                  {bank.code} · {bank.name}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <Button
                              disabled={busyId === `dn-pay-${doc.id}`}
                              onClick={() => void onRecordPurchaseDebitRefund(doc)}
                            >
                              {t('purchase.debitNote.refund')}
                            </Button>
                          </>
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
          page={debitNotesPage}
          totalPages={debitNotesMeta?.totalPages ?? 1}
          total={debitNotesMeta?.total ?? debitNotes.length}
          busy={pageBusy === 'debitNotes'}
          onChange={(page) => void loadDebitNotesPage(page)}
        />
      </div>
    </>
  );
}
