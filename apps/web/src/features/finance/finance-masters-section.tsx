'use client';

import {
  useCallback,
  useEffect,
  useState,
  type SubmitEvent,
} from 'react';
import {
  Button,
  Checkbox,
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
import { GlAccountType } from '@silky/common';
import { TableSkeleton, PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import type { GlAccountDto, PageMeta, TaxRateDto } from '@silky/contracts';
import { glAccountApi, taxRateApi } from '../../lib/api';
import { Pager } from '../../components/pager';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const ACCOUNT_TYPE_KEYS: Record<
  GlAccountType,
  | 'finance.coa.type.asset'
  | 'finance.coa.type.liability'
  | 'finance.coa.type.equity'
  | 'finance.coa.type.revenue'
  | 'finance.coa.type.expense'
> = {
  [GlAccountType.ASSET]: 'finance.coa.type.asset',
  [GlAccountType.LIABILITY]: 'finance.coa.type.liability',
  [GlAccountType.EQUITY]: 'finance.coa.type.equity',
  [GlAccountType.REVENUE]: 'finance.coa.type.revenue',
  [GlAccountType.EXPENSE]: 'finance.coa.type.expense',
};

const ACCOUNT_TYPES = Object.values(GlAccountType);

export function FinanceMastersSection() {
  const t = useT();
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [taxRatePage, setTaxRatePage] = useState(1);
  const [taxRateMeta, setTaxRateMeta] = useState<PageMeta | null>(null);
  const [accounts, setAccounts] = useState<GlAccountDto[]>([]);
  const [accountPage, setAccountPage] = useState(1);
  const [accountMeta, setAccountMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);

  const [taxCode, setTaxCode] = useState('VAT13');
  const [taxName, setTaxName] = useState(() => t('finance.tax.defaultName'));
  const [taxRateValue, setTaxRateValue] = useState('0.13');
  const [taxIsDefault, setTaxIsDefault] = useState(true);

  const [acctCode, setAcctCode] = useState('');
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<GlAccountType>(GlAccountType.ASSET);
  const [acctCurrency, setAcctCurrency] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pagedTaxRates, pagedAccounts] = await Promise.all([
        taxRateApi.list({ page: 1, pageSize: 20 }),
        glAccountApi.list({ page: 1, pageSize: 20 }),
      ]);
      setTaxRates(pagedTaxRates.items);
      setTaxRatePage(1);
      setTaxRateMeta(pagedTaxRates.meta);
      setAccounts(pagedAccounts.items);
      setAccountPage(1);
      setAccountMeta(pagedAccounts.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadTaxRatesPage(page: number) {
    setPageBusy('tax-rates');
    setError(null);
    try {
      const paged = await taxRateApi.list({ page, pageSize: 20 });
      setTaxRates(paged.items);
      setTaxRatePage(page);
      setTaxRateMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadAccountsPage(page: number) {
    setPageBusy('accounts');
    setError(null);
    try {
      const paged = await glAccountApi.list({ page, pageSize: 20 });
      setAccounts(paged.items);
      setAccountPage(page);
      setAccountMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreateTaxRate(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const rate = Number(taxRateValue);
    if (!taxCode.trim() || !taxName.trim() || !Number.isFinite(rate) || rate < 0) {
      setError(t('finance.tax.invalid'));
      return;
    }
    setBusyId('create-tax');
    try {
      const created = await taxRateApi.create({
        code: taxCode.trim(),
        name: taxName.trim(),
        rate,
        isDefault: taxIsDefault,
        isActive: true,
      });
      setMessage(t('finance.tax.created', { code: created.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSetDefaultTax(rate: TaxRateDto) {
    setBusyId(rate.id);
    setError(null);
    setMessage(null);
    try {
      await taxRateApi.update(rate.id, { isDefault: true, isActive: true });
      setMessage(t('finance.tax.defaultSet', { code: rate.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAccount(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!acctCode.trim() || !acctName.trim()) {
      setError(t('finance.coa.codeNameRequired'));
      return;
    }
    setBusyId('create-acct');
    try {
      const created = await glAccountApi.create({
        code: acctCode.trim(),
        name: acctName.trim(),
        type: acctType,
        isPostable: true,
        currency: acctCurrency.trim() || null,
      });
      setMessage(t('finance.coa.created', { code: created.code }));
      setAcctCode('');
      setAcctName('');
      setAcctCurrency('');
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
        <StatusBanner error={error} message={message} loading={t('finance.loading')} />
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
        <h2>{t('finance.tax.title')}</h2>
        <p className="status-msg mt-0">{t('finance.tax.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateTaxRate}>
          <label>
            {t('common.encoding')}
            <Input
              value={taxCode}
              onChange={(e) => setTaxCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              value={taxName}
              onChange={(e) => setTaxName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.tax.rate')}
            <Input className="num"
              type="number"
              min="0"
              step="any"
              value={taxRateValue}
              onChange={(e) => setTaxRateValue(e.target.value)}
              required
            />
          </label>
          <label className="flex items-center gap-2 self-end pb-2">
            <Checkbox
              checked={taxIsDefault}
              onCheckedChange={(checked) => setTaxIsDefault(checked === true)}
            />
            {t('finance.tax.setDefault')}
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-tax'}>
              {t('finance.tax.create')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : taxRates.length === 0 ? (
          <p className="status-msg">{t('finance.tax.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead className="num">{t('finance.tax.rate')}</TableHead>
                <TableHead>{t('finance.tax.colDefault')}</TableHead>
                <TableHead>{t('finance.tax.colActive')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {taxRates.map((rate) => (
                <TableRow key={rate.id}>
                  <TableCell className="mono">{rate.code}</TableCell>
                  <TableCell>{rate.name}</TableCell>
                  <TableCell className="num">{(Number(rate.rate) * 100).toFixed(2)}%</TableCell>
                  <TableCell>{rate.isDefault ? t('common.yes') : '—'}</TableCell>
                  <TableCell>{rate.isActive ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell>
                    {!rate.isDefault ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === rate.id}
                        onClick={() => void onSetDefaultTax(rate)}
                      >
                        {t('finance.tax.setDefaultAction')}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={taxRatePage}
          totalPages={taxRateMeta?.totalPages ?? 1}
          total={taxRateMeta?.total ?? taxRates.length}
          busy={pageBusy === 'tax-rates'}
          onChange={(page) => void loadTaxRatesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('finance.coa.title')}</h2>
        <p className="status-msg mt-0">{t('finance.coa.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateAccount}>
          <label>
            {t('common.encoding')}
            <Input
              value={acctCode}
              onChange={(e) => setAcctCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              value={acctName}
              onChange={(e) => setAcctName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.type')}
            <NativeSelect className="w-full"
              value={acctType}
              onChange={(e) => setAcctType(e.target.value as GlAccountType)}
            >
              {ACCOUNT_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {t(ACCOUNT_TYPE_KEYS[type])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.coa.currency')}
            <Input
              value={acctCurrency}
              onChange={(e) => setAcctCurrency(e.target.value.toUpperCase())}
              placeholder={t('finance.coa.currencyPlaceholder')}
              maxLength={3}
              disabled={acctType !== GlAccountType.ASSET}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-acct'}>
              {t('finance.coa.create')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : accounts.length === 0 ? (
          <p className="status-msg">{t('finance.coa.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('finance.coa.currency')}</TableHead>
                <TableHead>{t('finance.coa.colPostable')}</TableHead>
                <TableHead>{t('finance.coa.colSystem')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((acct) => (
                <TableRow key={acct.id}>
                  <TableCell className="mono">{acct.code}</TableCell>
                  <TableCell>{acct.name}</TableCell>
                  <TableCell>{t(ACCOUNT_TYPE_KEYS[acct.type]) ?? acct.type}</TableCell>
                  <TableCell>{acct.currency ?? '—'}</TableCell>
                  <TableCell>{acct.isPostable ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell>{acct.isSystem ? t('common.yes') : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={accountPage}
          totalPages={accountMeta?.totalPages ?? 1}
          total={accountMeta?.total ?? accounts.length}
          busy={pageBusy === 'accounts'}
          onChange={(page) => void loadAccountsPage(page)}
        />
      </div>
    </>
  );
}
