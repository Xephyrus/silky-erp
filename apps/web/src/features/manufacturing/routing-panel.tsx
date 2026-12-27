'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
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
  ItemDto,
  PageMeta,
  RoutingDto,
  WorkCenterDto,
} from '@silky/contracts';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { routingApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type RoutingOpDraft = {
  sequence: string;
  workCenterId: string;
  name: string;
  setupMinutes: string;
  runMinutesPerUnit: string;
};

const emptyOpDraft = (): RoutingOpDraft => ({
  sequence: '10',
  workCenterId: '',
  name: '',
  setupMinutes: '0',
  runMinutesPerUnit: '0',
});

type RoutingPanelProps = {
  items: ItemDto[];
  liveWorkCenters: WorkCenterDto[];
  routings: RoutingDto[];
  routingPage: number;
  routingMeta: PageMeta | null;
  pageBusy: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function RoutingPanel({
  items,
  liveWorkCenters,
  routings,
  routingPage,
  routingMeta,
  pageBusy,
  loading,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: RoutingPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [rtCode, setRtCode] = useState('');
  const [rtName, setRtName] = useState('');
  const [rtItemId, setRtItemId] = useState('');
  const [rtActive, setRtActive] = useState(true);
  const [rtOps, setRtOps] = useState<RoutingOpDraft[]>([emptyOpDraft()]);
  const [editRtId, setEditRtId] = useState<string | null>(null);
  const [editRtCode, setEditRtCode] = useState('');
  const [editRtName, setEditRtName] = useState('');
  const [editRtItemId, setEditRtItemId] = useState('');
  const [editRtActive, setEditRtActive] = useState(true);
  const [editRtOps, setEditRtOps] = useState<RoutingOpDraft[]>([
    emptyOpDraft(),
  ]);
  const [pendingDeleteRt, setPendingDeleteRt] = useState<RoutingDto | null>(
    null,
  );

  const itemMap = useMemo(
    () => new Map(items.map((row) => [row.id, row])),
    [items],
  );
  const workCenterMap = useMemo(
    () => new Map(liveWorkCenters.map((row) => [row.id, row])),
    [liveWorkCenters],
  );

  function resetRtForm() {
    setRtCode('');
    setRtName('');
    setRtItemId('');
    setRtActive(true);
    setRtOps([emptyOpDraft()]);
  }

  function closeEditRt() {
    setEditRtId(null);
    setEditRtCode('');
    setEditRtName('');
    setEditRtItemId('');
    setEditRtActive(true);
    setEditRtOps([emptyOpDraft()]);
  }

  function startEditRt(row: RoutingDto) {
    setEditRtId(row.id);
    setEditRtCode(row.code);
    setEditRtName(row.name);
    setEditRtItemId(row.itemId);
    setEditRtActive(row.isActive);
    setEditRtOps(
      row.operations.map((op) => ({
        sequence: String(op.sequence),
        workCenterId: op.workCenterId,
        name: op.name,
        setupMinutes: String(op.setupMinutes),
        runMinutesPerUnit: String(op.runMinutesPerUnit),
      })),
    );
  }

  function mapOps(ops: RoutingOpDraft[]) {
    return ops
      .filter((op) => op.workCenterId && op.name.trim())
      .map((op) => ({
        sequence: Number(op.sequence),
        workCenterId: op.workCenterId,
        name: op.name.trim(),
        setupMinutes: Number(op.setupMinutes) || 0,
        runMinutesPerUnit: Number(op.runMinutesPerUnit) || 0,
      }));
  }

  async function onCreateRouting(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-rt');
    onError(null);
    onMessage(null);
    try {
      await routingApi.create({
        code: rtCode.trim(),
        name: rtName.trim(),
        itemId: rtItemId,
        isActive: rtActive,
        operations: mapOps(rtOps),
      });
      onMessage(t('manufacturing.routing.created'));
      resetRtForm();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateRouting(event: SubmitEvent) {
    event.preventDefault();
    if (!editRtId) return;
    setBusyId(`rt-edit-${editRtId}`);
    onError(null);
    onMessage(null);
    try {
      await routingApi.update(editRtId, {
        code: editRtCode.trim(),
        name: editRtName.trim(),
        itemId: editRtItemId,
        isActive: editRtActive,
        operations: mapOps(editRtOps),
      });
      onMessage(t('manufacturing.routing.updated'));
      closeEditRt();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteRouting() {
    const row = pendingDeleteRt;
    if (!row) return;
    setPendingDeleteRt(null);
    setBusyId(`rt-del-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      await routingApi.delete(row.id);
      onMessage(t('manufacturing.routing.deleted', { code: row.code }));
      if (editRtId === row.id) closeEditRt();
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
          <h2>{t('manufacturing.routing.title')}</h2>
        </div>
        <p className="status-msg mb-3">{t('manufacturing.routing.lede')}</p>
        <form className="flex flex-col gap-4 mb-4" onSubmit={onCreateRouting}>
          <div className="form-grid">
            <Field>
              <FieldLabel>{t('common.encoding')}</FieldLabel>
              <Input
                value={rtCode}
                onChange={(e) => setRtCode(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t('common.name')}</FieldLabel>
              <Input
                value={rtName}
                onChange={(e) => setRtName(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t('manufacturing.finished')}</FieldLabel>
              <NativeSelect
                value={rtItemId}
                onChange={(e) => setRtItemId(e.target.value)}
                required
              >
                <NativeSelectOption value="">
                  {t('manufacturing.bom.selectFinished')}
                </NativeSelectOption>
                {items.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.sku} · {item.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="rt-active"
                checked={rtActive}
                onCheckedChange={(v) => setRtActive(v === true)}
              />
              <FieldLabel htmlFor="rt-active">
                {t('manufacturing.routing.setActive')}
              </FieldLabel>
            </Field>
          </div>
          <div>
            <p className="status-msg mb-2">{t('manufacturing.routing.opsHint')}</p>
            {rtOps.map((op, index) => (
              <div key={index} className="form-grid mb-2">
                <Field>
                  <FieldLabel>{t('manufacturing.routing.seq')}</FieldLabel>
                  <Input
                    value={op.sequence}
                    onChange={(e) =>
                      setRtOps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, sequence: e.target.value } : row,
                        ),
                      )
                    }
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('manufacturing.workCenter.title')}</FieldLabel>
                  <NativeSelect
                    value={op.workCenterId}
                    onChange={(e) =>
                      setRtOps((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, workCenterId: e.target.value }
                            : row,
                        ),
                      )
                    }
                    required
                  >
                    <NativeSelectOption value="">
                      {t('manufacturing.routing.selectWorkCenter')}
                    </NativeSelectOption>
                    {liveWorkCenters
                      .filter((wc) => wc.isActive || wc.id === op.workCenterId)
                      .map((wc) => (
                        <NativeSelectOption key={wc.id} value={wc.id}>
                          {wc.code} · {wc.name}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel>{t('manufacturing.routing.opName')}</FieldLabel>
                  <Input
                    value={op.name}
                    onChange={(e) =>
                      setRtOps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, name: e.target.value } : row,
                        ),
                      )
                    }
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('manufacturing.routing.setupMin')}</FieldLabel>
                  <Input
                    value={op.setupMinutes}
                    onChange={(e) =>
                      setRtOps((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, setupMinutes: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('manufacturing.routing.runMin')}</FieldLabel>
                  <Input
                    value={op.runMinutesPerUnit}
                    onChange={(e) =>
                      setRtOps((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, runMinutesPerUnit: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={rtOps.length <= 1}
                  onClick={() =>
                    setRtOps((prev) => prev.filter((_, i) => i !== index))
                  }
                >
                  {t('manufacturing.bom.removeLine')}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setRtOps((prev) => [
                  ...prev,
                  {
                    sequence: String((prev.length + 1) * 10),
                    workCenterId: '',
                    name: '',
                    setupMinutes: '0',
                    runMinutesPerUnit: '0',
                  },
                ])
              }
            >
              {t('manufacturing.routing.addOp')}
            </Button>
          </div>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-rt'}>
              {t('manufacturing.routing.create')}
            </Button>
          </div>
        </form>
        {loading && !routings.length ? (
          <TableSkeleton />
        ) : routings.length === 0 ? (
          <p className="status-msg">{t('manufacturing.routing.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('manufacturing.routing.ops')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {routings.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {itemMap.get(row.itemId)?.sku ?? row.itemId}
                  </TableCell>
                  <TableCell>
                    {row.isActive ? (
                      <StatusBadge status="ACTIVE" />
                    ) : (
                      <StatusBadge status="INACTIVE" />
                    )}
                  </TableCell>
                  <TableCell>
                    {row.operations
                      .map(
                        (op) =>
                          `${op.sequence}:${op.name}@${workCenterMap.get(op.workCenterId)?.code ?? op.workCenterId}`,
                      )
                      .join('; ')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId != null}
                        onClick={() => startEditRt(row)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `rt-del-${row.id}`}
                        onClick={() => setPendingDeleteRt(row)}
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
          page={routingPage}
          totalPages={routingMeta?.totalPages ?? 1}
          total={routingMeta?.total ?? routings.length}
          busy={pageBusy}
          onChange={onLoadPage}
        />
      </div>

      <Dialog
        mask="form"
        open={editRtId != null}
        onOpenChange={(open) => {
          if (!open) closeEditRt();
        }}
      >
        <DialogContent className="sm:max-w-2xl" showCloseButton>
          <DialogHeader>
            <DialogTitle>{t('manufacturing.routing.editTitle')}</DialogTitle>
          </DialogHeader>
          <form
            className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1"
            onSubmit={onUpdateRouting}
          >
            <section className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium">{t('common.name')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>{t('common.encoding')}</FieldLabel>
                  <Input
                    value={editRtCode}
                    onChange={(e) => setEditRtCode(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('common.name')}</FieldLabel>
                  <Input
                    value={editRtName}
                    onChange={(e) => setEditRtName(e.target.value)}
                    required
                  />
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel>{t('manufacturing.finished')}</FieldLabel>
                  <NativeSelect
                    className="w-full"
                    value={editRtItemId}
                    onChange={(e) => setEditRtItemId(e.target.value)}
                    required
                  >
                    <NativeSelectOption value="">
                      {t('manufacturing.bom.selectFinished')}
                    </NativeSelectOption>
                    {items.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {item.sku} · {item.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field
                  orientation="horizontal"
                  className="w-auto items-center gap-2 sm:col-span-2"
                >
                  <Checkbox
                    id="rt-edit-active"
                    checked={editRtActive}
                    onCheckedChange={(v) => setEditRtActive(v === true)}
                  />
                  <FieldLabel htmlFor="rt-edit-active">
                    {t('manufacturing.routing.setActive')}
                  </FieldLabel>
                </Field>
              </div>
            </section>

            <section className="flex flex-col gap-3 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="m-0 text-sm font-medium">
                  {t('manufacturing.routing.opsHint')}
                </h3>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setEditRtOps((prev) => [
                      ...prev,
                      {
                        sequence: String((prev.length + 1) * 10),
                        workCenterId: '',
                        name: '',
                        setupMinutes: '0',
                        runMinutesPerUnit: '0',
                      },
                    ])
                  }
                >
                  {t('manufacturing.routing.addOp')}
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                {editRtOps.map((op, index) => (
                  <div
                    key={index}
                    className="grid items-end gap-3 rounded-md border border-border p-3 sm:grid-cols-2"
                  >
                    <Field>
                      <FieldLabel>{t('manufacturing.routing.seq')}</FieldLabel>
                      <Input
                        value={op.sequence}
                        onChange={(e) =>
                          setEditRtOps((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, sequence: e.target.value }
                                : row,
                            ),
                          )
                        }
                        required
                      />
                    </Field>
                    <Field>
                      <FieldLabel>
                        {t('manufacturing.workCenter.title')}
                      </FieldLabel>
                      <NativeSelect
                        className="w-full"
                        value={op.workCenterId}
                        onChange={(e) =>
                          setEditRtOps((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, workCenterId: e.target.value }
                                : row,
                            ),
                          )
                        }
                        required
                      >
                        <NativeSelectOption value="">
                          {t('manufacturing.routing.selectWorkCenter')}
                        </NativeSelectOption>
                        {liveWorkCenters
                          .filter(
                            (wc) => wc.isActive || wc.id === op.workCenterId,
                          )
                          .map((wc) => (
                            <NativeSelectOption key={wc.id} value={wc.id}>
                              {wc.code} · {wc.name}
                            </NativeSelectOption>
                          ))}
                      </NativeSelect>
                    </Field>
                    <Field className="sm:col-span-2">
                      <FieldLabel>{t('manufacturing.routing.opName')}</FieldLabel>
                      <Input
                        value={op.name}
                        onChange={(e) =>
                          setEditRtOps((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, name: e.target.value }
                                : row,
                            ),
                          )
                        }
                        required
                      />
                    </Field>
                    <Field>
                      <FieldLabel>
                        {t('manufacturing.routing.setupMin')}
                      </FieldLabel>
                      <Input
                        value={op.setupMinutes}
                        onChange={(e) =>
                          setEditRtOps((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, setupMinutes: e.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel>
                        {t('manufacturing.routing.runMin')}
                      </FieldLabel>
                      <Input
                        value={op.runMinutesPerUnit}
                        onChange={(e) =>
                          setEditRtOps((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? {
                                    ...row,
                                    runMinutesPerUnit: e.target.value,
                                  }
                                : row,
                            ),
                          )
                        }
                      />
                    </Field>
                    <div className="sm:col-span-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={editRtOps.length <= 1}
                        onClick={() =>
                          setEditRtOps((prev) =>
                            prev.filter((_, i) => i !== index),
                          )
                        }
                      >
                        {t('manufacturing.bom.removeLine')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0">
              <Button type="button" variant="secondary" onClick={closeEditRt}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={editRtId != null && busyId === `rt-edit-${editRtId}`}
              >
                {t('manufacturing.routing.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDeleteRt != null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteRt(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteRt
                ? t('manufacturing.routing.confirmDelete', {
                    code: pendingDeleteRt.code,
                  })
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingDeleteRt != null &&
                busyId === `rt-del-${pendingDeleteRt.id}`
              }
              onClick={() => void confirmDeleteRouting()}
            >
              {t('common.confirmDeleteAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
