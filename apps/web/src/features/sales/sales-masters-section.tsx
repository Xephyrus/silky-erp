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
  Button,
} from '@silky/ui';

import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { StatusBanner } from '../../components/status-banner';
import { PageContentLoading } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import type { CustomerDto, ItemDto, PageMeta, PriceListDto } from '@silky/contracts';
import { inventoryApi, salesApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseOptionalCreditLimit, parseOptionalTermsDays } from './sales-helpers';

export function SalesMastersSection() {
  const t = useT();
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerMeta, setCustomerMeta] = useState<PageMeta | null>(null);
  const [items, setItems] = useState<ItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [showDeletedCustomers, setShowDeletedCustomers] = useState(false);
  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContactName, setCustomerContactName] = useState('');
  const [customerContactPhone, setCustomerContactPhone] = useState('');
  const [customerContactEmail, setCustomerContactEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPriceListId, setCustomerPriceListId] = useState('');
  const [customerCreditLimit, setCustomerCreditLimit] = useState('');
  const [customerPaymentTermsDays, setCustomerPaymentTermsDays] = useState('');
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editCustomerCode, setEditCustomerCode] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerContactName, setEditCustomerContactName] = useState('');
  const [editCustomerContactPhone, setEditCustomerContactPhone] = useState('');
  const [editCustomerContactEmail, setEditCustomerContactEmail] = useState('');
  const [editCustomerAddress, setEditCustomerAddress] = useState('');
  const [editCustomerPriceListId, setEditCustomerPriceListId] = useState('');
  const [editCustomerCreditLimit, setEditCustomerCreditLimit] = useState('');
  const [editCustomerPaymentTermsDays, setEditCustomerPaymentTermsDays] = useState('');

  const [priceLists, setPriceLists] = useState<PriceListDto[]>([]);
  const [livePriceLists, setLivePriceLists] = useState<PriceListDto[]>([]);
  const [priceListPage, setPriceListPage] = useState(1);
  const [priceListMeta, setPriceListMeta] = useState<PageMeta | null>(null);
  const [plCode, setPlCode] = useState('');
  const [plName, setPlName] = useState('');
  const [plIsDefault, setPlIsDefault] = useState(false);
  const [plItemId, setPlItemId] = useState('');
  const [plUnitPrice, setPlUnitPrice] = useState('');
  const [editingPriceListId, setEditingPriceListId] = useState<string | null>(null);
  const [editPlCode, setEditPlCode] = useState('');
  const [editPlName, setEditPlName] = useState('');
  const [editPlIsDefault, setEditPlIsDefault] = useState(false);
  const [editPlIsActive, setEditPlIsActive] = useState(true);
  const [editPlItemId, setEditPlItemId] = useState('');
  const [editPlUnitPrice, setEditPlUnitPrice] = useState('');

  const activeItems = useMemo(() => items.filter((item) => item.isActive), [items]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pagedCustomers, nextItems, pagedPriceLists, livePriceListPage] = await Promise.all([
        salesApi.listCustomers({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedCustomers || undefined,
        }),
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        salesApi.listPriceLists({ page: 1, pageSize: 20 }),
        salesApi.listPriceLists({ page: 1, pageSize: 100 }),
      ]);
      setCustomers(pagedCustomers.items);
      setCustomerPage(1);
      setCustomerMeta(pagedCustomers.meta);
      setItems(nextItems);
      setPriceLists(pagedPriceLists.items);
      setPriceListPage(1);
      setPriceListMeta(pagedPriceLists.meta);
      setLivePriceLists(livePriceListPage.items);
      setPlItemId((value) => value || nextItems.find((item) => item.isActive)?.id || '');
      setEditPlItemId((value) => value || nextItems.find((item) => item.isActive)?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [showDeletedCustomers, t]);

  async function loadPriceListsPage(page: number) {
    setPageBusy('price-lists');
    setError(null);
    try {
      const paged = await salesApi.listPriceLists({ page, pageSize: 20 });
      setPriceLists(paged.items);
      setPriceListPage(page);
      setPriceListMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadCustomersPage(page: number) {
    setPageBusy('customers');
    setError(null);
    try {
      const paged = await salesApi.listCustomers({
        page,
        pageSize: 20,
        deletedOnly: showDeletedCustomers || undefined,
      });
      setCustomers(paged.items);
      setCustomerPage(page);
      setCustomerMeta(paged.meta);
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

  useEffect(() => {
    if (!initialLoadStarted.current || !hasLoadedRef.current) return;
    void refresh();
  }, [showDeletedCustomers]);

  function startEditCustomer(customer: CustomerDto) {
    setEditingCustomerId(customer.id);
    setEditCustomerCode(customer.code);
    setEditCustomerName(customer.name);
    setEditCustomerContactName(customer.contactName ?? '');
    setEditCustomerContactPhone(customer.contactPhone ?? '');
    setEditCustomerContactEmail(customer.contactEmail ?? '');
    setEditCustomerAddress(customer.address ?? '');
    setEditCustomerPriceListId(customer.priceListId ?? '');
    setEditCustomerCreditLimit(customer.creditLimit == null ? '' : String(customer.creditLimit));
    setEditCustomerPaymentTermsDays(
      customer.paymentTermsDays == null ? '' : String(customer.paymentTermsDays),
    );
  }

  function priceListLabel(priceListId: string | null): string {
    if (!priceListId) return '—';
    const list = priceLists.find((row) => row.id === priceListId);
    return list
      ? `${list.code}${list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}`
      : priceListId.slice(0, 8);
  }

  async function onCreateCustomer(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await salesApi.createCustomer({
        code: customerCode.trim(),
        name: customerName.trim(),
        contactName: customerContactName.trim() || undefined,
        contactPhone: customerContactPhone.trim() || undefined,
        contactEmail: customerContactEmail.trim() || undefined,
        address: customerAddress.trim() || undefined,
        priceListId: customerPriceListId || null,
        creditLimit: parseOptionalCreditLimit(customerCreditLimit),
        paymentTermsDays: parseOptionalTermsDays(customerPaymentTermsDays),
      });
      setCustomerCode('');
      setCustomerName('');
      setCustomerContactName('');
      setCustomerContactPhone('');
      setCustomerContactEmail('');
      setCustomerAddress('');
      setCustomerPriceListId('');
      setCustomerCreditLimit('');
      setCustomerPaymentTermsDays('');
      setMessage(t('sales.customers.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onUpdateCustomer(event: SubmitEvent) {
    event.preventDefault();
    if (!editingCustomerId) return;
    setError(null);
    setMessage(null);
    try {
      await salesApi.updateCustomer(editingCustomerId, {
        code: editCustomerCode.trim(),
        name: editCustomerName.trim(),
        contactName: editCustomerContactName.trim() || null,
        contactPhone: editCustomerContactPhone.trim() || null,
        contactEmail: editCustomerContactEmail.trim() || null,
        address: editCustomerAddress.trim() || null,
        priceListId: editCustomerPriceListId || null,
        creditLimit: parseOptionalCreditLimit(editCustomerCreditLimit),
        paymentTermsDays: parseOptionalTermsDays(editCustomerPaymentTermsDays),
      });
      setEditingCustomerId(null);
      setMessage(t('sales.customers.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onRestoreCustomer(customer: CustomerDto) {
    setError(null);
    setMessage(null);
    try {
      await salesApi.restoreCustomer(customer.id);
      setMessage(t('sales.customers.restored'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeleteCustomer(customer: CustomerDto) {
    if (!window.confirm(t('sales.customers.confirmDelete', { code: customer.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deleteCustomer(customer.id);
      if (editingCustomerId === customer.id) setEditingCustomerId(null);
      setMessage(t('sales.customers.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  function startEditPriceList(list: PriceListDto) {
    setEditingPriceListId(list.id);
    setEditPlCode(list.code);
    setEditPlName(list.name);
    setEditPlIsDefault(list.isDefault);
    setEditPlIsActive(list.isActive);
    const firstLine = list.lines[0];
    setEditPlItemId(firstLine?.itemId || activeItems[0]?.id || '');
    setEditPlUnitPrice(firstLine ? String(firstLine.unitPrice) : '');
  }

  async function onCreatePriceList(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const unitPrice = Number(plUnitPrice);
    const lines =
      plItemId && Number.isFinite(unitPrice) && unitPrice >= 0
        ? [{ itemId: plItemId, unitPrice }]
        : undefined;
    try {
      await salesApi.createPriceList({
        code: plCode.trim(),
        name: plName.trim(),
        isDefault: plIsDefault,
        lines,
      });
      setPlCode('');
      setPlName('');
      setPlIsDefault(false);
      setPlUnitPrice('');
      setMessage(t('sales.priceLists.created'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onUpdatePriceList(event: SubmitEvent) {
    event.preventDefault();
    if (!editingPriceListId) return;
    setError(null);
    setMessage(null);
    const current = priceLists.find((row) => row.id === editingPriceListId);
    const unitPrice = Number(editPlUnitPrice);
    let lines = current?.lines.map((line) => ({
      itemId: line.itemId,
      unitPrice: line.unitPrice,
    }));
    if (editPlItemId && Number.isFinite(unitPrice) && unitPrice >= 0) {
      const map = new Map((lines ?? []).map((line) => [line.itemId, line.unitPrice]));
      map.set(editPlItemId, unitPrice);
      lines = [...map.entries()].map(([itemId, price]) => ({
        itemId,
        unitPrice: price,
      }));
    }
    try {
      await salesApi.updatePriceList(editingPriceListId, {
        code: editPlCode.trim(),
        name: editPlName.trim(),
        isDefault: editPlIsDefault,
        isActive: editPlIsActive,
        lines,
      });
      setEditingPriceListId(null);
      setMessage(t('sales.priceLists.updated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function onDeletePriceList(list: PriceListDto) {
    if (!window.confirm(t('sales.priceLists.confirmDelete', { code: list.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await salesApi.deletePriceList(list.id);
      if (editingPriceListId === list.id) setEditingPriceListId(null);
      setMessage(t('sales.priceLists.deleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        <div className="panel-toolbar">
          <h2>{t('sales.customers.title')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-customers"
              name="showDeletedCustomers"
              checked={showDeletedCustomers}
              onCheckedChange={(checked) => setShowDeletedCustomers(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-customers" className="h-4 items-center leading-none">
              {t('common.showDeleted')}
            </FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('sales.customers.colPriceList')}</TableHead>
              <TableHead className="num">{t('sales.customers.colCreditLimit')}</TableHead>
              <TableHead className="num">{t('sales.customers.colPaymentTerms')}</TableHead>
              <TableHead>{t('common.contactName')}</TableHead>
              <TableHead>{t('common.phone')}</TableHead>
              <TableHead>{t('common.address')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.map((customer) => (
              <TableRow key={customer.id}>
                <TableCell className="mono">{customer.code}</TableCell>
                <TableCell>{customer.name}</TableCell>
                <TableCell className="mono">{priceListLabel(customer.priceListId)}</TableCell>
                <TableCell className="num">
                  {customer.creditLimit == null
                    ? t('sales.customers.creditUnlimited')
                    : customer.creditLimit}
                </TableCell>
                <TableCell className="num">
                  {customer.paymentTermsDays == null || customer.paymentTermsDays === 0
                    ? '0'
                    : customer.paymentTermsDays}
                </TableCell>
                <TableCell>{customer.contactName ?? '—'}</TableCell>
                <TableCell>{customer.contactPhone ?? '—'}</TableCell>
                <TableCell>{customer.address ?? '—'}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    {showDeletedCustomers ? (
                      <Button variant="secondary" onClick={() => void onRestoreCustomer(customer)}>
                        {t('common.restore')}
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" onClick={() => startEditCustomer(customer)}>
                          {t('common.edit')}
                        </Button>
                        <Button variant="secondary" onClick={() => void onDeleteCustomer(customer)}>
                          {t('common.delete')}
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          page={customerPage}
          totalPages={customerMeta?.totalPages ?? 1}
          total={customerMeta?.total ?? customers.length}
          busy={pageBusy === 'customers'}
          onChange={(page) => void loadCustomersPage(page)}
        />
        {!showDeletedCustomers ? (
          <>
            <form className="form-grid mt-4" onSubmit={onCreateCustomer}>
              <label>
                {t('common.encoding')}
                <Input
                  name="customerCode"
                  value={customerCode}
                  onChange={(e) => setCustomerCode(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('common.name')}
                <Input
                  name="customerName"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('sales.customers.colPriceList')}
                <NativeSelect
                  name="customerPriceListId"
                  className="w-full"
                  value={customerPriceListId}
                  onChange={(e) => setCustomerPriceListId(e.target.value)}
                >
                  <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
                  {livePriceLists
                    .filter((list) => list.isActive)
                    .map((list) => (
                      <NativeSelectOption key={list.id} value={list.id}>
                        {list.code} · {list.name}
                        {list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </label>
              <label>
                {t('sales.customers.colCreditLimit')}
                <Input
                  name="customerCreditLimit"
                  className="num"
                  value={customerCreditLimit}
                  onChange={(e) => setCustomerCreditLimit(e.target.value)}
                  placeholder={t('sales.customers.creditLimitPlaceholder')}
                />
              </label>
              <label>
                {t('sales.customers.colPaymentTerms')}
                <Input
                  name="customerPaymentTermsDays"
                  className="num"
                  value={customerPaymentTermsDays}
                  onChange={(e) => setCustomerPaymentTermsDays(e.target.value)}
                  placeholder={t('sales.customers.paymentTermsPlaceholder')}
                />
              </label>
              <label>
                {t('common.contactName')}
                <Input
                  name="customerContactName"
                  value={customerContactName}
                  onChange={(e) => setCustomerContactName(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.phone')}
                <Input
                  name="customerContactPhone"
                  value={customerContactPhone}
                  onChange={(e) => setCustomerContactPhone(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.email')}
                <Input
                  name="customerContactEmail"
                  value={customerContactEmail}
                  onChange={(e) => setCustomerContactEmail(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.address')}
                <Input
                  name="customerAddress"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <div className="form-actions">
                <Button type="submit">{t('sales.customers.create')}</Button>
              </div>
            </form>
            {editingCustomerId ? (
              <form className="form-grid mt-4" onSubmit={onUpdateCustomer}>
                <label>
                  {t('common.encoding')}
                  <Input
                    name="editCustomerCode"
                    value={editCustomerCode}
                    onChange={(e) => setEditCustomerCode(e.target.value)}
                    required
                  />
                </label>
                <label>
                  {t('common.name')}
                  <Input
                    name="editCustomerName"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    required
                  />
                </label>
                <label>
                  {t('sales.customers.colPriceList')}
                  <NativeSelect
                    name="editCustomerPriceListId"
                    className="w-full"
                    value={editCustomerPriceListId}
                    onChange={(e) => setEditCustomerPriceListId(e.target.value)}
                  >
                    <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
                    {livePriceLists
                      .filter((list) => list.isActive)
                      .map((list) => (
                        <NativeSelectOption key={list.id} value={list.id}>
                          {list.code} · {list.name}
                          {list.isDefault ? t('sales.customers.priceListDefaultSuffix') : ''}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </label>
                <label>
                  {t('sales.customers.colCreditLimit')}
                  <Input
                    name="editCustomerCreditLimit"
                    className="num"
                    value={editCustomerCreditLimit}
                    onChange={(e) => setEditCustomerCreditLimit(e.target.value)}
                    placeholder={t('sales.customers.creditLimitPlaceholder')}
                  />
                </label>
                <label>
                  {t('sales.customers.colPaymentTerms')}
                  <Input
                    name="editCustomerPaymentTermsDays"
                    className="num"
                    value={editCustomerPaymentTermsDays}
                    onChange={(e) => setEditCustomerPaymentTermsDays(e.target.value)}
                    placeholder={t('sales.customers.paymentTermsPlaceholder')}
                  />
                </label>
                <label>
                  {t('common.contactName')}
                  <Input
                    name="editCustomerContactName"
                    value={editCustomerContactName}
                    onChange={(e) => setEditCustomerContactName(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.phone')}
                  <Input
                    name="editCustomerContactPhone"
                    value={editCustomerContactPhone}
                    onChange={(e) => setEditCustomerContactPhone(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.email')}
                  <Input
                    name="editCustomerContactEmail"
                    value={editCustomerContactEmail}
                    onChange={(e) => setEditCustomerContactEmail(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.address')}
                  <Input
                    name="editCustomerAddress"
                    value={editCustomerAddress}
                    onChange={(e) => setEditCustomerAddress(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <div className="form-actions">
                  <Button type="submit">{t('sales.customers.save')}</Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEditingCustomerId(null)}
                  >
                    {t('common.cancel')}
                  </Button>
                </div>
              </form>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="panel">
        <h2>{t('sales.priceLists.title')}</h2>
        <p className="lede">{t('sales.priceLists.lede')}</p>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('sales.priceLists.colDefault')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="num">{t('sales.priceLists.colLineCount')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {priceLists.map((list) => (
              <TableRow key={list.id}>
                <TableCell className="mono">{list.code}</TableCell>
                <TableCell>{list.name}</TableCell>
                <TableCell>{list.isDefault ? t('common.yes') : '—'}</TableCell>
                <TableCell>{list.isActive ? t('common.active') : t('common.inactive')}</TableCell>
                <TableCell className="num">{list.lines.length}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => startEditPriceList(list)}>
                      {t('common.edit')}
                    </Button>
                    <Button variant="secondary" onClick={() => void onDeletePriceList(list)}>
                      {t('common.delete')}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager
          page={priceListPage}
          totalPages={priceListMeta?.totalPages ?? 1}
          total={priceListMeta?.total ?? priceLists.length}
          busy={pageBusy === 'price-lists'}
          onChange={(page) => void loadPriceListsPage(page)}
        />
        <form className="form-grid mt-4" onSubmit={(e) => void onCreatePriceList(e)}>
          <label>
            {t('common.encoding')}
            <Input
              name="plCode"
              value={plCode}
              onChange={(e) => setPlCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              name="plName"
              value={plName}
              onChange={(e) => setPlName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('inventory.item')}
            <NativeSelect
              name="plItemId"
              className="w-full"
              value={plItemId}
              onChange={(e) => setPlItemId(e.target.value)}
            >
              {activeItems.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.sku} · {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.unitPrice')}
            <Input
              name="plUnitPrice"
              className="num"
              value={plUnitPrice}
              onChange={(e) => setPlUnitPrice(e.target.value)}
              placeholder={t('sales.priceLists.unitPricePlaceholder')}
            />
          </label>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="pl-is-default"
              name="plIsDefault"
              checked={plIsDefault}
              onCheckedChange={(checked) => setPlIsDefault(checked === true)}
            />
            <FieldLabel htmlFor="pl-is-default">{t('sales.priceLists.setDefault')}</FieldLabel>
          </Field>
          <div className="form-actions">
            <Button type="submit">{t('sales.priceLists.create')}</Button>
          </div>
        </form>
        {editingPriceListId ? (
          <form className="form-grid mt-4" onSubmit={(e) => void onUpdatePriceList(e)}>
            <label>
              {t('common.encoding')}
              <Input
                name="editPlCode"
                value={editPlCode}
                onChange={(e) => setEditPlCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                name="editPlName"
                value={editPlName}
                onChange={(e) => setEditPlName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('sales.priceLists.itemUpsert')}
              <NativeSelect
                name="editPlItemId"
                className="w-full"
                value={editPlItemId}
                onChange={(e) => setEditPlItemId(e.target.value)}
              >
                {activeItems.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.sku} · {item.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.unitPrice')}
              <Input
                name="editPlUnitPrice"
                className="num"
                value={editPlUnitPrice}
                onChange={(e) => setEditPlUnitPrice(e.target.value)}
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-pl-default"
                name="editPlIsDefault"
                checked={editPlIsDefault}
                onCheckedChange={(checked) => setEditPlIsDefault(checked === true)}
              />
              <FieldLabel htmlFor="edit-pl-default">{t('sales.priceLists.default')}</FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="edit-pl-active"
                name="editPlIsActive"
                checked={editPlIsActive}
                onCheckedChange={(checked) => setEditPlIsActive(checked === true)}
              />
              <FieldLabel htmlFor="edit-pl-active">{t('common.active')}</FieldLabel>
            </Field>
            <div className="form-actions">
              <Button type="submit">{t('sales.priceLists.save')}</Button>
              <Button type="button" variant="secondary" onClick={() => setEditingPriceListId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </>
  );
}
