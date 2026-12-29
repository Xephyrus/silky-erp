'use client';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type { HrHolidayDto } from '@silky/contracts';
import { StatusBanner } from '../../components/status-banner';
import { hrHolidayApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

export function HrHolidaysPanel() {
  const t = useT();
  const [rows, setRows] = useState<HrHolidayDto[]>([]);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await hrHolidayApi.list());
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreateHoliday(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!holidayDate.trim()) {
      setError(t('hr.holiday.dateRequired'));
      return;
    }
    setBusyId('create-holiday');
    try {
      const created = await hrHolidayApi.create({
        holidayDate: holidayDate.trim(),
        name: holidayName.trim() || undefined,
      });
      setMessage(t('hr.holiday.created', { date: created.holidayDate }));
      setHolidayDate('');
      setHolidayName('');
      await load();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteHoliday(row: HrHolidayDto) {
    if (!window.confirm(t('hr.holiday.deleteConfirm', { date: row.holidayDate }))) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await hrHolidayApi.delete(row.id);
      setMessage(t('hr.holiday.deleted', { date: row.holidayDate }));
      await load();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('hr.holiday.title')}</h2>
      <p className="status-msg mt-0">{t('hr.holiday.lede')}</p>
      <StatusBanner message={message} error={error} loading={loading ? t('hr.loading') : null} />
      <form className="form-grid mb-4" onSubmit={(e) => void onCreateHoliday(e)}>
        <label>
          {t('hr.holiday.date')}
          <Input type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} />
        </label>
        <label>
          {t('hr.holiday.name')}
          <Input
            value={holidayName}
            maxLength={120}
            placeholder={t('hr.holiday.namePlaceholder')}
            onChange={(e) => setHolidayName(e.target.value)}
          />
        </label>
        <div className="form-actions">
          <Button type="submit" disabled={busyId === 'create-holiday'}>
            {t('hr.holiday.add')}
          </Button>
        </div>
      </form>
      {rows.length === 0 ? (
        <p className="status-msg">{t('hr.holiday.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.holiday.date')}</TableHead>
              <TableHead>{t('hr.holiday.name')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="mono">{row.holidayDate}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyId === row.id}
                    onClick={() => void onDeleteHoliday(row)}
                  >
                    {t('common.delete')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
