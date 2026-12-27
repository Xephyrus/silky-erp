'use client';

import { useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  CapacityScheduleMode,
  CapacityScheduleObjective,
} from '@silky/common';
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
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type {
  CapacityCalendarDto,
  CapacityLoadDto,
  ItemDto,
  WarehouseDto,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
} from '@silky/contracts';
import { capacityApi, workCenterApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type WorkCenterCapacityPanelProps = {
  items: ItemDto[];
  warehouses: WarehouseDto[];
  liveWorkCenters: WorkCenterDto[];
  removedWorkCenterId: string | null;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
};

export function WorkCenterCapacityPanel({
  items,
  warehouses,
  liveWorkCenters,
  removedWorkCenterId,
  onRefresh,
  onMessage,
  onError,
}: WorkCenterCapacityPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [coMatrixWcId, setCoMatrixWcId] = useState('');
  const [coMatrixRules, setCoMatrixRules] = useState<
    WorkCenterChangeoverRuleDto[]
  >([]);
  const [coFromItemId, setCoFromItemId] = useState('*');
  const [coToItemId, setCoToItemId] = useState('*');
  const [coMinutes, setCoMinutes] = useState('0');
  const [editCoRuleId, setEditCoRuleId] = useState<string | null>(null);
  const [editCoFromItemId, setEditCoFromItemId] = useState('*');
  const [editCoToItemId, setEditCoToItemId] = useState('*');
  const [editCoMinutes, setEditCoMinutes] = useState('0');
  const [pendingDeleteCoRule, setPendingDeleteCoRule] =
    useState<WorkCenterChangeoverRuleDto | null>(null);
  const [capacityHorizonDays, setCapacityHorizonDays] = useState('7');
  const [capacityStartDate, setCapacityStartDate] = useState('');
  const [capacityWarehouseId, setCapacityWarehouseId] = useState('');
  const [capacityMode, setCapacityMode] = useState<CapacityScheduleMode>(
    CapacityScheduleMode.FORWARD,
  );
  const [capacityObjective, setCapacityObjective] =
    useState<CapacityScheduleObjective>(CapacityScheduleObjective.SEQUENCE);
  const [capacityOptimizeBest, setCapacityOptimizeBest] = useState(false);
  const [capacityAllowSplit, setCapacityAllowSplit] = useState(true);
  const [capacityLoad, setCapacityLoad] = useState<CapacityLoadDto | null>(null);
  const [capacityCalendar, setCapacityCalendar] =
    useState<CapacityCalendarDto | null>(null);

  const itemMap = useMemo(
    () => new Map(items.map((row) => [row.id, row])),
    [items],
  );

  function resetCoRuleForm() {
    setCoFromItemId('*');
    setCoToItemId('*');
    setCoMinutes('0');
  }

  function closeEditCoRule() {
    setEditCoRuleId(null);
    setEditCoFromItemId('*');
    setEditCoToItemId('*');
    setEditCoMinutes('0');
  }

  useEffect(() => {
    if (!removedWorkCenterId) return;
    if (removedWorkCenterId !== coMatrixWcId) return;
    setCoMatrixWcId('');
    setCoMatrixRules([]);
    resetCoRuleForm();
    closeEditCoRule();
  }, [removedWorkCenterId, coMatrixWcId]);

  async function loadChangeoverRules(workCenterId: string) {
    if (!workCenterId) {
      setCoMatrixRules([]);
      return;
    }
    const rows = await workCenterApi.listChangeoverRules(workCenterId);
    setCoMatrixRules(rows);
  }

  async function onSelectCoMatrixWc(workCenterId: string) {
    setCoMatrixWcId(workCenterId);
    resetCoRuleForm();
    closeEditCoRule();
    onError(null);
    try {
      await loadChangeoverRules(workCenterId);
    } catch (err) {
      onError(formatPanelError(err, t));
      setCoMatrixRules([]);
    }
  }

  function startEditCoRule(row: WorkCenterChangeoverRuleDto) {
    setEditCoRuleId(row.id);
    setEditCoFromItemId(row.fromItemId);
    setEditCoToItemId(row.toItemId);
    setEditCoMinutes(String(row.minutes ?? 0));
  }

  async function onCreateChangeoverRule(event: SubmitEvent) {
    event.preventDefault();
    if (!coMatrixWcId) return;
    setBusyId('create-co-rule');
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.createChangeoverRule(coMatrixWcId, {
        fromItemId: coFromItemId.trim() || '*',
        toItemId: coToItemId.trim() || '*',
        minutes: Number(coMinutes) || 0,
      });
      onMessage(t('manufacturing.workCenter.changeoverRuleCreated'));
      resetCoRuleForm();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateChangeoverRule(event: SubmitEvent) {
    event.preventDefault();
    if (!coMatrixWcId || !editCoRuleId) return;
    setBusyId(`co-edit-${editCoRuleId}`);
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.updateChangeoverRule(coMatrixWcId, editCoRuleId, {
        fromItemId: editCoFromItemId.trim() || '*',
        toItemId: editCoToItemId.trim() || '*',
        minutes: Number(editCoMinutes) || 0,
      });
      onMessage(t('manufacturing.workCenter.changeoverRuleUpdated'));
      closeEditCoRule();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteChangeoverRule() {
    const row = pendingDeleteCoRule;
    if (!row || !coMatrixWcId) return;
    setPendingDeleteCoRule(null);
    setBusyId(`co-del-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      await workCenterApi.deleteChangeoverRule(coMatrixWcId, row.id);
      onMessage(t('manufacturing.workCenter.changeoverRuleDeleted'));
      if (editCoRuleId === row.id) closeEditCoRule();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function formatChangeoverItem(itemId: string): string {
    if (itemId === '*') return t('manufacturing.workCenter.changeoverAnyItem');
    const item = itemMap.get(itemId);
    return item ? `${item.sku} · ${item.name}` : itemId;
  }

  function capacityWindowParams() {
    const horizon = Number(capacityHorizonDays);
    return {
      startDate: capacityStartDate.trim() || undefined,
      horizonDays: Number.isFinite(horizon) && horizon > 0 ? horizon : 7,
      warehouseId: capacityWarehouseId || undefined,
    };
  }

  function capacityScheduleParams() {
    return {
      ...capacityWindowParams(),
      mode: capacityMode,
      allowSplit: capacityAllowSplit,
      objective: capacityObjective,
      optimizeBest: capacityOptimizeBest,
    };
  }

  async function onLoadCapacity() {
    setBusyId('capacity-load');
    onError(null);
    onMessage(null);
    try {
      const data = await capacityApi.load(capacityWindowParams());
      setCapacityLoad(data);
      onMessage(
        t('manufacturing.capacity.loaded', {
          centers: data.rows.length,
          horizon: data.horizonDays,
        }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onScheduleCapacity() {
    setBusyId('capacity-schedule');
    onError(null);
    onMessage(null);
    try {
      const data = await capacityApi.schedule(capacityScheduleParams());
      onMessage(
        t('manufacturing.capacity.scheduledWithMetrics', {
          scheduled: data.scheduledCount,
          unscheduled: data.unscheduledCount,
          start: data.startDate,
          horizon: data.horizonDays,
          objective: data.objective,
          score: data.metrics?.score ?? 0,
          changeover: data.metrics?.changeoverMinutes ?? 0,
          tardiness: data.metrics?.tardinessDays ?? 0,
        }),
      );
      const calendar = await capacityApi.calendar({
        startDate: data.startDate,
        horizonDays: data.horizonDays,
        warehouseId: data.warehouseId || undefined,
      });
      setCapacityCalendar(calendar);
      setCapacityStartDate(data.startDate);
      const load = await capacityApi.load({
        horizonDays: data.horizonDays,
        warehouseId: data.warehouseId || undefined,
      });
      setCapacityLoad(load);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadCapacityCalendar() {
    setBusyId('capacity-calendar');
    onError(null);
    onMessage(null);
    try {
      const data = await capacityApi.calendar(capacityWindowParams());
      setCapacityCalendar(data);
      if (!capacityStartDate.trim()) setCapacityStartDate(data.startDate);
      onMessage(
        t('manufacturing.capacity.calendarLoaded', {
          days: data.days.length,
          unscheduled: data.unscheduled.length,
        }),
      );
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
          <h2>{t('manufacturing.workCenter.changeoverMatrixTitle')}</h2>
        </div>
        <p className="status-msg mb-3">
          {t('manufacturing.workCenter.changeoverMatrixLede')}
        </p>
        <div className="form-grid mb-4">
          <Field>
            <FieldLabel>
              {t('manufacturing.workCenter.changeoverMatrixWc')}
            </FieldLabel>
            <NativeSelect
              value={coMatrixWcId}
              onChange={(e) => void onSelectCoMatrixWc(e.target.value)}
            >
              <NativeSelectOption value="">
                {t('manufacturing.workCenter.changeoverMatrixPickWc')}
              </NativeSelectOption>
              {liveWorkCenters.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {coMatrixWcId ? (
          <>
            <form
              className="flex flex-col gap-4 mb-4"
              onSubmit={onCreateChangeoverRule}
            >
              <div className="form-grid">
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverFromItem')}
                  </FieldLabel>
                  <NativeSelect
                    value={coFromItemId}
                    onChange={(e) => setCoFromItemId(e.target.value)}
                  >
                    <NativeSelectOption value="*">
                      {t('manufacturing.workCenter.changeoverAnyItem')}
                    </NativeSelectOption>
                    {items.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverToItem')}
                  </FieldLabel>
                  <NativeSelect
                    value={coToItemId}
                    onChange={(e) => setCoToItemId(e.target.value)}
                  >
                    <NativeSelectOption value="*">
                      {t('manufacturing.workCenter.changeoverAnyItem')}
                    </NativeSelectOption>
                    {items.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverRuleMinutes')}
                  </FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.0001"
                    value={coMinutes}
                    onChange={(e) => setCoMinutes(e.target.value)}
                  />
                </Field>
              </div>
              <div className="form-actions">
                <Button type="submit" disabled={busyId === 'create-co-rule'}>
                  {t('manufacturing.workCenter.changeoverRuleCreate')}
                </Button>
              </div>
            </form>
            {coMatrixRules.length === 0 ? (
              <p className="status-msg">
                {t('manufacturing.workCenter.changeoverRuleEmpty')}
              </p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      {t('manufacturing.workCenter.changeoverFromItem')}
                    </TableHead>
                    <TableHead>
                      {t('manufacturing.workCenter.changeoverToItem')}
                    </TableHead>
                    <TableHead className="num">
                      {t('manufacturing.workCenter.changeoverRuleMinutes')}
                    </TableHead>
                    <TableHead>{t('common.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coMatrixRules.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatChangeoverItem(row.fromItemId)}</TableCell>
                      <TableCell>{formatChangeoverItem(row.toItemId)}</TableCell>
                      <TableCell className="num">
                        {Number(row.minutes ?? 0)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId != null}
                            onClick={() => startEditCoRule(row)}
                          >
                            {t('common.edit')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `co-del-${row.id}`}
                            onClick={() => setPendingDeleteCoRule(row)}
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
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.capacity.title')}</h2>
        </div>
        <p className="panel-lede">{t('manufacturing.capacity.lede')}</p>
        <div className="flex flex-col gap-4">
          <div className="form-grid">
            <Field>
              <FieldLabel>{t('manufacturing.capacity.startDate')}</FieldLabel>
              <Input
                type="date"
                value={capacityStartDate}
                onChange={(e) => setCapacityStartDate(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>{t('manufacturing.capacity.horizonDays')}</FieldLabel>
              <Input
                type="number"
                min={1}
                max={90}
                step={1}
                value={capacityHorizonDays}
                onChange={(e) => setCapacityHorizonDays(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>{t('inventory.warehouse')}</FieldLabel>
              <NativeSelect
                value={capacityWarehouseId}
                onChange={(e) => setCapacityWarehouseId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t('manufacturing.capacity.allWarehouses')}
                </NativeSelectOption>
                {warehouses.map((wh) => (
                  <NativeSelectOption key={wh.id} value={wh.id}>
                    {wh.code}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel>{t('manufacturing.capacity.mode')}</FieldLabel>
              <NativeSelect
                value={capacityMode}
                onChange={(e) =>
                  setCapacityMode(e.target.value as CapacityScheduleMode)
                }
              >
                <NativeSelectOption value={CapacityScheduleMode.FORWARD}>
                  {t('manufacturing.capacity.mode.FORWARD')}
                </NativeSelectOption>
                <NativeSelectOption value={CapacityScheduleMode.BACKWARD}>
                  {t('manufacturing.capacity.mode.BACKWARD')}
                </NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel>{t('manufacturing.capacity.objective')}</FieldLabel>
              <NativeSelect
                value={capacityObjective}
                disabled={capacityOptimizeBest}
                onChange={(e) =>
                  setCapacityObjective(
                    e.target.value as CapacityScheduleObjective,
                  )
                }
              >
                <NativeSelectOption value={CapacityScheduleObjective.SEQUENCE}>
                  {t('manufacturing.capacity.objective.SEQUENCE')}
                </NativeSelectOption>
                <NativeSelectOption value={CapacityScheduleObjective.DUE_DATE}>
                  {t('manufacturing.capacity.objective.DUE_DATE')}
                </NativeSelectOption>
                <NativeSelectOption
                  value={CapacityScheduleObjective.MIN_CHANGEOVER}
                >
                  {t('manufacturing.capacity.objective.MIN_CHANGEOVER')}
                </NativeSelectOption>
              </NativeSelect>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="capacity-allow-split"
                checked={capacityAllowSplit}
                onCheckedChange={(checked) =>
                  setCapacityAllowSplit(checked === true)
                }
              />
              <FieldLabel htmlFor="capacity-allow-split">
                {t('manufacturing.capacity.allowSplit')}
              </FieldLabel>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="capacity-optimize-best"
                checked={capacityOptimizeBest}
                onCheckedChange={(checked) =>
                  setCapacityOptimizeBest(checked === true)
                }
              />
              <FieldLabel htmlFor="capacity-optimize-best">
                {t('manufacturing.capacity.optimizeBest')}
              </FieldLabel>
            </Field>
          </div>
          <div className="form-actions">
            <Button
              type="button"
              disabled={busyId === 'capacity-load'}
              onClick={() => void onLoadCapacity()}
            >
              {t('manufacturing.capacity.refresh')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={
                busyId === 'capacity-schedule' || busyId === 'capacity-calendar'
              }
              onClick={() => void onScheduleCapacity()}
            >
              {t('manufacturing.capacity.schedule')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === 'capacity-calendar'}
              onClick={() => void onLoadCapacityCalendar()}
            >
              {t('manufacturing.capacity.calendar')}
            </Button>
          </div>
        </div>
        {!capacityLoad ? (
          <p className="status-msg">{t('manufacturing.capacity.empty')}</p>
        ) : capacityLoad.rows.length === 0 ? (
          <p className="status-msg">{t('manufacturing.workCenter.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.capacity.loadMinutes')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.capacity.capacityMinutes')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.capacity.utilization')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {capacityLoad.rows.map((row) => (
                <TableRow key={row.workCenterId}>
                  <TableCell>{row.workCenterCode}</TableCell>
                  <TableCell>{row.workCenterName}</TableCell>
                  <TableCell className="num">{row.loadMinutes}</TableCell>
                  <TableCell className="num">{row.capacityMinutes}</TableCell>
                  <TableCell className="num">
                    {`${Math.round(row.utilization * 10000) / 100}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {capacityCalendar ? (
          <div className="mt-4">
            <h3 className="mt-0">
              {t('manufacturing.capacity.calendarTitle', {
                start: capacityCalendar.startDate,
                horizon: capacityCalendar.horizonDays,
              })}
            </h3>
            {capacityCalendar.days.every((day) =>
              day.centers.every((c) => c.operations.length === 0),
            ) ? (
              <p className="status-msg">
                {t('manufacturing.capacity.calendarEmpty')}
              </p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('manufacturing.capacity.day')}</TableHead>
                    <TableHead>{t('common.encoding')}</TableHead>
                    <TableHead className="num">
                      {t('manufacturing.capacity.loadMinutes')}
                    </TableHead>
                    <TableHead className="num">
                      {t('manufacturing.capacity.utilization')}
                    </TableHead>
                    <TableHead>{t('manufacturing.routing.ops')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {capacityCalendar.days.flatMap((day) =>
                    day.centers
                      .filter((c) => c.operations.length > 0 || c.loadMinutes > 0)
                      .map((c) => (
                        <TableRow key={`${day.date}-${c.workCenterId}`}>
                          <TableCell>{day.date}</TableCell>
                          <TableCell>{c.workCenterCode}</TableCell>
                          <TableCell className="num">{c.loadMinutes}</TableCell>
                          <TableCell className="num">
                            {`${Math.round(c.utilization * 10000) / 100}%`}
                          </TableCell>
                          <TableCell>
                            {c.operations
                              .map(
                                (op) =>
                                  `${op.workOrderNumber}#${op.sequence}(${op.minutesOnDay}/${op.plannedMinutes})`,
                              )
                              .join(' · ')}
                          </TableCell>
                        </TableRow>
                      )),
                  )}
                </TableBody>
              </Table>
            )}
            {capacityCalendar.unscheduled.length > 0 ? (
              <p className="status-msg mt-2">
                {t('manufacturing.capacity.unscheduled', {
                  count: capacityCalendar.unscheduled.length,
                  detail: capacityCalendar.unscheduled
                    .map(
                      (op) =>
                        `${op.workCenterCode}:${op.workOrderNumber}#${op.sequence}`,
                    )
                    .join(' · '),
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <Dialog
        mask="form"
        open={editCoRuleId != null}
        onOpenChange={(open) => {
          if (!open) closeEditCoRule();
        }}
      >
        <DialogContent className="sm:max-w-lg" showCloseButton>
          <DialogHeader>
            <DialogTitle>
              {t('manufacturing.workCenter.changeoverRuleEditTitle')}
            </DialogTitle>
          </DialogHeader>
          <form
            className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1"
            onSubmit={onUpdateChangeoverRule}
          >
            <section className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium">
                {t('manufacturing.workCenter.changeoverMatrixTitle')}
              </h3>
              <div className="grid gap-3">
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverFromItem')}
                  </FieldLabel>
                  <NativeSelect className="w-full"
                    value={editCoFromItemId}
                    onChange={(e) => setEditCoFromItemId(e.target.value)}
                  >
                    <NativeSelectOption value="*">
                      {t('manufacturing.workCenter.changeoverAnyItem')}
                    </NativeSelectOption>
                    {items.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverToItem')}
                  </FieldLabel>
                  <NativeSelect className="w-full"
                    value={editCoToItemId}
                    onChange={(e) => setEditCoToItemId(e.target.value)}
                  >
                    <NativeSelectOption value="*">
                      {t('manufacturing.workCenter.changeoverAnyItem')}
                    </NativeSelectOption>
                    {items.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel>
                    {t('manufacturing.workCenter.changeoverRuleMinutes')}
                  </FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.0001"
                    value={editCoMinutes}
                    onChange={(e) => setEditCoMinutes(e.target.value)}
                  />
                </Field>
              </div>
            </section>
            <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0">
              <Button type="button" variant="secondary" onClick={closeEditCoRule}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={
                  editCoRuleId != null && busyId === `co-edit-${editCoRuleId}`
                }
              >
                {t('manufacturing.workCenter.changeoverRuleSave')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDeleteCoRule != null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteCoRule(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('manufacturing.workCenter.changeoverRuleConfirmDelete')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingDeleteCoRule != null &&
                busyId === `co-del-${pendingDeleteCoRule.id}`
              }
              onClick={() => void confirmDeleteChangeoverRule()}
            >
              {t('common.confirmDeleteAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
