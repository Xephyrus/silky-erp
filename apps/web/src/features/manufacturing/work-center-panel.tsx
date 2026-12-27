'use client';

import { useState, type SubmitEvent } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import type { PageMeta, WorkCenterDto } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { workCenterApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type WorkCenterPanelProps = {
  workCenters: WorkCenterDto[];
  workCenterPage: number;
  workCenterMeta: PageMeta | null;
  pageBusy: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
  onDeletedWorkCenter: (id: string) => void;
};

export function WorkCenterPanel({
  workCenters,
  workCenterPage,
  workCenterMeta,
  pageBusy,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
  onDeletedWorkCenter,
}: WorkCenterPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [wcCode, setWcCode] = useState('');
  const [wcName, setWcName] = useState('');
  const [wcActive, setWcActive] = useState(true);
  const [wcLaborRate, setWcLaborRate] = useState('0');
  const [wcCapacityMinutes, setWcCapacityMinutes] = useState('480');
  const [wcChangeoverMinutes, setWcChangeoverMinutes] = useState('0');
  const [editWcId, setEditWcId] = useState<string | null>(null);
  const [editWcCode, setEditWcCode] = useState('');
  const [editWcName, setEditWcName] = useState('');
  const [editWcActive, setEditWcActive] = useState(true);
  const [editWcLaborRate, setEditWcLaborRate] = useState('0');
  const [editWcCapacityMinutes, setEditWcCapacityMinutes] = useState('480');
  const [editWcChangeoverMinutes, setEditWcChangeoverMinutes] = useState('0');
  const [pendingDeleteWc, setPendingDeleteWc] = useState<WorkCenterDto | null>(
    null,
  );

  function resetWcForm() {
    setWcCode('');
    setWcName('');
    setWcActive(true);
    setWcLaborRate('0');
    setWcCapacityMinutes('480');
    setWcChangeoverMinutes('0');
  }

  function closeEditWc() {
    setEditWcId(null);
    setEditWcCode('');
    setEditWcName('');
    setEditWcActive(true);
    setEditWcLaborRate('0');
    setEditWcCapacityMinutes('480');
    setEditWcChangeoverMinutes('0');
  }

  function startEditWc(row: WorkCenterDto) {
    setEditWcId(row.id);
    setEditWcCode(row.code);
    setEditWcName(row.name);
    setEditWcActive(row.isActive);
    setEditWcLaborRate(String(row.laborRatePerHour ?? 0));
    setEditWcCapacityMinutes(String(row.capacityMinutesPerDay ?? 480));
    setEditWcChangeoverMinutes(String(row.changeoverMinutes ?? 0));
  }

  async function onCreateWorkCenter(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-wc');
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.create({
        code: wcCode.trim(),
        name: wcName.trim(),
        isActive: wcActive,
        laborRatePerHour: Number(wcLaborRate) || 0,
        capacityMinutesPerDay: Number(wcCapacityMinutes) || 0,
        changeoverMinutes: Number(wcChangeoverMinutes) || 0,
      });
      onMessage(t('manufacturing.workCenter.created'));
      resetWcForm();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateWorkCenter(event: SubmitEvent) {
    event.preventDefault();
    if (!editWcId) return;
    setBusyId(`wc-edit-${editWcId}`);
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.update(editWcId, {
        code: editWcCode.trim(),
        name: editWcName.trim(),
        isActive: editWcActive,
        laborRatePerHour: Number(editWcLaborRate) || 0,
        capacityMinutesPerDay: Number(editWcCapacityMinutes) || 0,
        changeoverMinutes: Number(editWcChangeoverMinutes) || 0,
      });
      onMessage(t('manufacturing.workCenter.updated'));
      closeEditWc();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteWorkCenter() {
    const row = pendingDeleteWc;
    if (!row) return;
    setPendingDeleteWc(null);
    setBusyId(`wc-del-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.delete(row.id);
      onMessage(t('manufacturing.workCenter.deleted', { code: row.code }));
      if (editWcId === row.id) closeEditWc();
      onDeletedWorkCenter(row.id);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.workCenter.title')}</h2>
        </div>
        <form className="flex flex-col gap-4 mb-4" onSubmit={onCreateWorkCenter}>
          <div className="form-grid">
            <Field>
              <FieldLabel>{t('common.encoding')}</FieldLabel>
              <Input
                value={wcCode}
                onChange={(e) => setWcCode(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t('common.name')}</FieldLabel>
              <Input
                value={wcName}
                onChange={(e) => setWcName(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t('manufacturing.workCenter.laborRate')}</FieldLabel>
              <Input
                type="number"
                min={0}
                step="0.0001"
                value={wcLaborRate}
                onChange={(e) => setWcLaborRate(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>
                {t('manufacturing.workCenter.capacityMinutes')}
              </FieldLabel>
              <Input
                type="number"
                min={0}
                step="0.0001"
                value={wcCapacityMinutes}
                onChange={(e) => setWcCapacityMinutes(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>
                {t('manufacturing.workCenter.changeoverMinutes')}
              </FieldLabel>
              <Input
                type="number"
                min={0}
                step="0.0001"
                value={wcChangeoverMinutes}
                onChange={(e) => setWcChangeoverMinutes(e.target.value)}
              />
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="wc-active"
                checked={wcActive}
                onCheckedChange={(v) => setWcActive(v === true)}
              />
              <FieldLabel htmlFor="wc-active">{t('common.active')}</FieldLabel>
            </Field>
          </div>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-wc'}>
              {t('manufacturing.workCenter.create')}
            </Button>
          </div>
        </form>
        {workCenters.length === 0 ? (
          <p className="status-msg">{t('manufacturing.workCenter.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.workCenter.laborRate')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workCenter.capacityMinutes')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workCenter.changeoverMinutes')}
                </TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workCenters.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="num">
                    {Number(row.laborRatePerHour ?? 0)}
                  </TableCell>
                  <TableCell className="num">
                    {Number(row.capacityMinutesPerDay ?? 480)}
                  </TableCell>
                  <TableCell className="num">
                    {Number(row.changeoverMinutes ?? 0)}
                  </TableCell>
                  <TableCell>
                    {row.isActive ? t('common.active') : t('common.inactive')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId != null}
                        onClick={() => startEditWc(row)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `wc-del-${row.id}`}
                        onClick={() => setPendingDeleteWc(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={workCenterPage}
          totalPages={workCenterMeta?.totalPages ?? 1}
          total={workCenterMeta?.total ?? workCenters.length}
          busy={pageBusy}
          onChange={(page) => onLoadPage(page)}
        />
      </div>

      <Dialog
        mask="form"
        open={editWcId != null}
        onOpenChange={(open) => {
          if (!open) closeEditWc();
        }}
      >
        <DialogContent className="sm:max-w-xl" showCloseButton>
          <DialogHeader>
            <DialogTitle>{t('manufacturing.workCenter.editTitle')}</DialogTitle>
          </DialogHeader>
          <form
            className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1"
            onSubmit={onUpdateWorkCenter}
          >
            <section className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium">{t('common.name')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>{t('common.encoding')}</FieldLabel>
                  <Input
                    value={editWcCode}
                    onChange={(e) => setEditWcCode(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('common.name')}</FieldLabel>
                  <Input
                    value={editWcName}
                    onChange={(e) => setEditWcName(e.target.value)}
                    required
                  />
                </Field>
                <Field
                  orientation="horizontal"
                  className="w-auto items-center gap-2 sm:col-span-2"
                >
                  <Checkbox
                    id="wc-edit-active"
                    checked={editWcActive}
                    onCheckedChange={(v) => setEditWcActive(v === true)}
                  />
                  <FieldLabel htmlFor="wc-edit-active">
                    {t('common.active')}
                  </FieldLabel>
                </Field>
              </div>
            </section>

            <section className="flex flex-col gap-3 border-t border-border pt-4">
              <h3 className="m-0 text-sm font-medium">
                {t('manufacturing.workCenter.capacityMinutes')}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.laborRate')}
                  </FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.0001"
                    value={editWcLaborRate}
                    onChange={(e) => setEditWcLaborRate(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.capacityMinutes')}
                  </FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.0001"
                    value={editWcCapacityMinutes}
                    onChange={(e) => setEditWcCapacityMinutes(e.target.value)}
                  />
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverMinutes')}
                  </FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.0001"
                    value={editWcChangeoverMinutes}
                    onChange={(e) => setEditWcChangeoverMinutes(e.target.value)}
                  />
                </Field>
              </div>
            </section>

            <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0">
              <Button type="button" variant="secondary" onClick={closeEditWc}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={editWcId != null && busyId === `wc-edit-${editWcId}`}
              >
                {t('manufacturing.workCenter.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDeleteWc != null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteWc(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteWc
                ? t('manufacturing.workCenter.confirmDelete', {
                    code: pendingDeleteWc.code,
                  })
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingDeleteWc != null &&
                busyId === `wc-del-${pendingDeleteWc.id}`
              }
              onClick={() => void confirmDeleteWorkCenter()}
            >
              {t('common.confirmDeleteAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
