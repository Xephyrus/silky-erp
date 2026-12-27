'use client';

import {
  Button,
  Checkbox,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import type { PageMeta, VendorDto } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { purchaseApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export function PurchaseVendorsSection() {
  const t = useT();
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [vendorPage, setVendorPage] = useState(1);
  const [vendorMeta, setVendorMeta] = useState<PageMeta | null>(null);
  const [showDeletedVendors, setShowDeletedVendors] = useState(false);
  const [pageBusy, setPageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const initialLoadStarted = useRef(false);
  const hasLoadedRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [vendorCode, setVendorCode] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorContactName, setVendorContactName] = useState('');
  const [vendorContactPhone, setVendorContactPhone] = useState('');
  const [vendorContactEmail, setVendorContactEmail] = useState('');
  const [vendorAddress, setVendorAddress] = useState('');
  const [vendorPaymentTermsDays, setVendorPaymentTermsDays] = useState('');
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [editVendorCode, setEditVendorCode] = useState('');
  const [editVendorName, setEditVendorName] = useState('');
  const [editVendorContactName, setEditVendorContactName] = useState('');
  const [editVendorContactPhone, setEditVendorContactPhone] = useState('');
  const [editVendorContactEmail, setEditVendorContactEmail] = useState('');
  const [editVendorAddress, setEditVendorAddress] = useState('');
  const [editVendorPaymentTermsDays, setEditVendorPaymentTermsDays] =
    useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pagedVendors = await purchaseApi.listVendors({
        page: 1,
        pageSize: 20,
        deletedOnly: showDeletedVendors || undefined,
      });
      setVendors(pagedVendors.items);
      setVendorPage(1);
      setVendorMeta(pagedVendors.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setHasLoaded(true);
    }
  }, [showDeletedVendors, t]);

  async function loadVendorsPage(page: number) {
    setPageBusy(true);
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
      setPageBusy(false);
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
    void refresh();
  }, [showDeletedVendors]);

  function startEditVendor(vendor: VendorDto) {
    setEditingVendorId(vendor.id);
    setEditVendorCode(vendor.code);
    setEditVendorName(vendor.name);
    setEditVendorContactName(vendor.contactName ?? '');
    setEditVendorContactPhone(vendor.contactPhone ?? '');
    setEditVendorContactEmail(vendor.contactEmail ?? '');
    setEditVendorAddress(vendor.address ?? '');
    setEditVendorPaymentTermsDays(
      vendor.paymentTermsDays == null ? '' : String(vendor.paymentTermsDays),
    );
  }

  function parseOptionalTermsDays(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const value = Math.trunc(Number(trimmed));
    return Number.isFinite(value) && value >= 0 ? value : null;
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
        paymentTermsDays: parseOptionalTermsDays(vendorPaymentTermsDays),
      });
      setVendorCode('');
      setVendorName('');
      setVendorContactName('');
      setVendorContactPhone('');
      setVendorContactEmail('');
      setVendorAddress('');
      setVendorPaymentTermsDays('');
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
        paymentTermsDays: parseOptionalTermsDays(editVendorPaymentTermsDays),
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
        <div className="panel-toolbar">
          <h2>{t('purchase.vendors.title')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-vendors"
              name="showDeletedVendors"
              checked={showDeletedVendors}
              onCheckedChange={(checked) => {
                setVendorPage(1);
                setShowDeletedVendors(checked === true);
              }}
            />
            <FieldLabel
              htmlFor="show-deleted-vendors"
              className="h-4 items-center leading-none"
            >
              {t('common.showDeleted')}
            </FieldLabel>
          </Field>
        </div>
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead className="num">{t('purchase.vendors.colPaymentTerms')}</TableHead>
              <TableHead>{t('common.contactName')}</TableHead>
              <TableHead>{t('common.phone')}</TableHead>
              <TableHead>{t('common.address')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vendors.map((vendor) => (
              <TableRow key={vendor.id}>
                <TableCell className="mono">{vendor.code}</TableCell>
                <TableCell>{vendor.name}</TableCell>
                <TableCell className="num">
                  {vendor.paymentTermsDays == null || vendor.paymentTermsDays === 0
                    ? '0'
                    : vendor.paymentTermsDays}
                </TableCell>
                <TableCell>{vendor.contactName ?? '—'}</TableCell>
                <TableCell>{vendor.contactPhone ?? '—'}</TableCell>
                <TableCell>{vendor.address ?? '—'}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    {showDeletedVendors ? (
                      <Button variant="secondary" onClick={() => void onRestoreVendor(vendor)}>
                        {t('common.restore')}
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" onClick={() => startEditVendor(vendor)}>
                          {t('common.edit')}
                        </Button>
                        <Button variant="secondary" onClick={() => void onDeleteVendor(vendor)}>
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
          page={vendorPage}
          totalPages={vendorMeta?.totalPages ?? 1}
          total={vendorMeta?.total ?? vendors.length}
          busy={pageBusy}
          onChange={(page) => void loadVendorsPage(page)}
        />
        {!showDeletedVendors ? (
          <>
            <form className="form-grid mt-4" onSubmit={onCreateVendor}>
              <label>
                {t('common.encoding')}
                <Input
                  name="vendorCode"
                  value={vendorCode}
                  onChange={(e) => setVendorCode(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('common.name')}
                <Input
                  name="vendorName"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  required
                />
              </label>
              <label>
                {t('purchase.vendors.colPaymentTerms')}
                <Input
                  name="vendorPaymentTermsDays"
                  className="num"
                  value={vendorPaymentTermsDays}
                  onChange={(e) => setVendorPaymentTermsDays(e.target.value)}
                  placeholder={t('purchase.vendors.paymentTermsPlaceholder')}
                />
              </label>
              <label>
                {t('common.contactName')}
                <Input
                  name="vendorContactName"
                  value={vendorContactName}
                  onChange={(e) => setVendorContactName(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.phone')}
                <Input
                  name="vendorContactPhone"
                  value={vendorContactPhone}
                  onChange={(e) => setVendorContactPhone(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.email')}
                <Input
                  name="vendorContactEmail"
                  value={vendorContactEmail}
                  onChange={(e) => setVendorContactEmail(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <label>
                {t('common.address')}
                <Input
                  name="vendorAddress"
                  value={vendorAddress}
                  onChange={(e) => setVendorAddress(e.target.value)}
                  placeholder={t('common.optional')}
                />
              </label>
              <div className="form-actions">
                <Button type="submit">{t('purchase.vendors.create')}</Button>
              </div>
            </form>
            {editingVendorId ? (
              <form className="form-grid mt-4" onSubmit={onUpdateVendor}>
                <label>
                  {t('common.encoding')}
                  <Input
                    name="editVendorCode"
                    value={editVendorCode}
                    onChange={(e) => setEditVendorCode(e.target.value)}
                    required
                  />
                </label>
                <label>
                  {t('common.name')}
                  <Input
                    name="editVendorName"
                    value={editVendorName}
                    onChange={(e) => setEditVendorName(e.target.value)}
                    required
                  />
                </label>
                <label>
                  {t('purchase.vendors.colPaymentTerms')}
                  <Input
                    name="editVendorPaymentTermsDays"
                    className="num"
                    value={editVendorPaymentTermsDays}
                    onChange={(e) => setEditVendorPaymentTermsDays(e.target.value)}
                    placeholder={t('purchase.vendors.paymentTermsPlaceholder')}
                  />
                </label>
                <label>
                  {t('common.contactName')}
                  <Input
                    name="editVendorContactName"
                    value={editVendorContactName}
                    onChange={(e) => setEditVendorContactName(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.phone')}
                  <Input
                    name="editVendorContactPhone"
                    value={editVendorContactPhone}
                    onChange={(e) => setEditVendorContactPhone(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.email')}
                  <Input
                    name="editVendorContactEmail"
                    value={editVendorContactEmail}
                    onChange={(e) => setEditVendorContactEmail(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <label>
                  {t('common.address')}
                  <Input
                    name="editVendorAddress"
                    value={editVendorAddress}
                    onChange={(e) => setEditVendorAddress(e.target.value)}
                    placeholder={t('common.optional')}
                  />
                </label>
                <div className="form-actions">
                  <Button type="submit">{t('purchase.vendors.save')}</Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEditingVendorId(null)}
                  >
                    {t('common.cancel')}
                  </Button>
                </div>
              </form>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
