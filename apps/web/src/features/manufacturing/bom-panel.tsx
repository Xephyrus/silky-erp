'use client';

import { useMemo, useState, type SubmitEvent } from 'react';
import { BomExplosionMode } from '@silky/common';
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
import type { BomDto, ItemDto, PageMeta } from '@silky/contracts';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { bomApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

type BomLineDraft = { componentItemId: string; quantity: string };

type BomPanelProps = {
  items: ItemDto[];
  boms: BomDto[];
  liveBoms: BomDto[];
  bomPage: number;
  bomMeta: PageMeta | null;
  pageBusy: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function BomPanel({
  items,
  boms,
  liveBoms,
  bomPage,
  bomMeta,
  pageBusy,
  loading,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: BomPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bomCode, setBomCode] = useState('');
  const [bomName, setBomName] = useState('');
  const [bomItemId, setBomItemId] = useState('');
  const [bomOutputQty, setBomOutputQty] = useState('1');
  const [bomActive, setBomActive] = useState(true);
  const [bomExplosionMode, setBomExplosionMode] = useState<BomExplosionMode>(
    BomExplosionMode.LEAF,
  );
  const [bomLines, setBomLines] = useState<BomLineDraft[]>([
    { componentItemId: '', quantity: '1' },
  ]);
  const [editBomId, setEditBomId] = useState<string | null>(null);
  const [editBomCode, setEditBomCode] = useState('');
  const [editBomName, setEditBomName] = useState('');
  const [editBomItemId, setEditBomItemId] = useState('');
  const [editBomOutputQty, setEditBomOutputQty] = useState('1');
  const [editBomActive, setEditBomActive] = useState(true);
  const [editBomExplosionMode, setEditBomExplosionMode] =
    useState<BomExplosionMode>(BomExplosionMode.LEAF);
  const [editBomLines, setEditBomLines] = useState<BomLineDraft[]>([
    { componentItemId: '', quantity: '1' },
  ]);
  const [pendingDeleteBom, setPendingDeleteBom] = useState<BomDto | null>(null);

  const itemMap = useMemo(
    () => new Map(items.map((row) => [row.id, row])),
    [items],
  );
  const itemsWithActiveBom = useMemo(
    () =>
      new Set(
        liveBoms.filter((row) => row.isActive).map((row) => row.itemId),
      ),
    [liveBoms],
  );

  function resetBomForm() {
    setBomCode('');
    setBomName('');
    setBomItemId('');
    setBomOutputQty('1');
    setBomActive(true);
    setBomExplosionMode(BomExplosionMode.LEAF);
    setBomLines([{ componentItemId: '', quantity: '1' }]);
  }

  function closeEditBom() {
    setEditBomId(null);
    setEditBomCode('');
    setEditBomName('');
    setEditBomItemId('');
    setEditBomOutputQty('1');
    setEditBomActive(true);
    setEditBomExplosionMode(BomExplosionMode.LEAF);
    setEditBomLines([{ componentItemId: '', quantity: '1' }]);
  }

  function startEditBom(row: BomDto) {
    setEditBomId(row.id);
    setEditBomCode(row.code);
    setEditBomName(row.name);
    setEditBomItemId(row.itemId);
    setEditBomOutputQty(String(row.outputQuantity));
    setEditBomActive(row.isActive);
    setEditBomExplosionMode(row.explosionMode ?? BomExplosionMode.LEAF);
    setEditBomLines(
      row.lines.map((line) => ({
        componentItemId: line.componentItemId,
        quantity: String(line.quantity),
      })),
    );
  }

  async function onCreateBom(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-bom');
    onError(null);
    onMessage(null);
    try {
      const lines = bomLines
        .filter((line) => line.componentItemId && line.quantity)
        .map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        }));
      await bomApi.create({
        code: bomCode.trim(),
        name: bomName.trim(),
        itemId: bomItemId,
        outputQuantity: Number(bomOutputQty),
        isActive: bomActive,
        explosionMode: bomExplosionMode,
        lines,
      });
      onMessage(t('manufacturing.bom.created'));
      resetBomForm();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateBom(event: SubmitEvent) {
    event.preventDefault();
    if (!editBomId) return;
    setBusyId(`bom-edit-${editBomId}`);
    onError(null);
    onMessage(null);
    try {
      const lines = editBomLines
        .filter((line) => line.componentItemId && line.quantity)
        .map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        }));
      await bomApi.update(editBomId, {
        code: editBomCode.trim(),
        name: editBomName.trim(),
        itemId: editBomItemId,
        outputQuantity: Number(editBomOutputQty),
        isActive: editBomActive,
        explosionMode: editBomExplosionMode,
        lines,
      });
      onMessage(t('manufacturing.bom.updated'));
      closeEditBom();
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteBom() {
    const row = pendingDeleteBom;
    if (!row) return;
    setPendingDeleteBom(null);
    setBusyId(`bom-del-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      await bomApi.delete(row.id);
      onMessage(t('manufacturing.bom.deleted', { code: row.code }));
      if (editBomId === row.id) closeEditBom();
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
          <h2>{t('manufacturing.bom.title')}</h2>
        </div>

        <form className="flex flex-col gap-4 mb-4" onSubmit={onCreateBom}>
          <div className="form-grid">
            <label>
              {t('common.encoding')}
              <Input
                value={bomCode}
                onChange={(e) => setBomCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                value={bomName}
                onChange={(e) => setBomName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('manufacturing.finished')}
              <NativeSelect
                className="w-full"
                value={bomItemId}
                onChange={(e) => setBomItemId(e.target.value)}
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
            </label>
            <label>
              {t('manufacturing.bom.outputQty')}
              <Input
                type="number"
                min="0.0001"
                step="any"
                value={bomOutputQty}
                onChange={(e) => setBomOutputQty(e.target.value)}
                required
              />
            </label>
            <Field orientation="horizontal" className="w-auto items-center gap-2">
              <Checkbox
                id="bom-active"
                checked={bomActive}
                onCheckedChange={(checked) => setBomActive(checked === true)}
              />
              <FieldLabel htmlFor="bom-active">
                {t('manufacturing.bom.setActive')}
              </FieldLabel>
            </Field>
            <label>
              {t('manufacturing.bom.explosionMode')}
              <NativeSelect
                className="w-full"
                value={bomExplosionMode}
                onChange={(e) =>
                  setBomExplosionMode(e.target.value as BomExplosionMode)
                }
              >
                <NativeSelectOption value={BomExplosionMode.LEAF}>
                  {t('manufacturing.bom.mode.leaf')}
                </NativeSelectOption>
                <NativeSelectOption value={BomExplosionMode.STOP_AT_MAKE}>
                  {t('manufacturing.bom.mode.stopAtMake')}
                </NativeSelectOption>
              </NativeSelect>
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-medium">
                {t('manufacturing.bom.linesHint')}
              </h3>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setBomLines((prev) => [
                    ...prev,
                    { componentItemId: '', quantity: '1' },
                  ])
                }
              >
                {t('manufacturing.bom.addLine')}
              </Button>
            </div>
            {bomLines.map((line, index) => (
              <div key={index} className="form-grid">
                <label>
                  {t('manufacturing.component')}
                  <NativeSelect
                    className="w-full"
                    value={line.componentItemId}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, componentItemId: e.target.value }
                            : row,
                        ),
                      )
                    }
                    required
                  >
                    <NativeSelectOption value="">
                      {t('manufacturing.bom.selectComponent')}
                    </NativeSelectOption>
                    {items
                      .filter((item) => item.id !== bomItemId)
                      .map((item) => (
                        <NativeSelectOption key={item.id} value={item.id}>
                          {item.sku} · {item.name}
                          {itemsWithActiveBom.has(item.id)
                            ? t('manufacturing.bom.hasBomSuffix')
                            : ''}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </label>
                <label>
                  {t('manufacturing.bom.qty')}
                  <Input
                    type="number"
                    min="0.0001"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, quantity: e.target.value }
                            : row,
                        ),
                      )
                    }
                    required
                  />
                </label>
                <div className="form-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={bomLines.length <= 1}
                    onClick={() =>
                      setBomLines((prev) => prev.filter((_, i) => i !== index))
                    }
                  >
                    {t('manufacturing.bom.removeLine')}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-bom'}>
              {t('manufacturing.bom.create')}
            </Button>
          </div>
        </form>

        {loading && !boms.length ? (
          <TableSkeleton />
        ) : boms.length === 0 ? (
          <p className="status-msg">{t('manufacturing.bom.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.bom.col.output')}
                </TableHead>
                <TableHead>{t('manufacturing.bom.col.explosion')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('manufacturing.component')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {boms.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {itemMap.get(row.itemId)?.sku ?? row.itemId}
                  </TableCell>
                  <TableCell className="num">{row.outputQuantity}</TableCell>
                  <TableCell>
                    {row.explosionMode === BomExplosionMode.STOP_AT_MAKE
                      ? 'STOP_AT_MAKE'
                      : 'LEAF'}
                  </TableCell>
                  <TableCell>
                    {row.isActive ? (
                      <StatusBadge status="ACTIVE" />
                    ) : (
                      <StatusBadge status="INACTIVE" />
                    )}
                  </TableCell>
                  <TableCell>
                    {row.lines
                      .map(
                        (line) =>
                          `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId}x${line.quantity}`,
                      )
                      .join(', ')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId != null}
                        onClick={() => startEditBom(row)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `bom-del-${row.id}`}
                        onClick={() => setPendingDeleteBom(row)}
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
          page={bomPage}
          totalPages={bomMeta?.totalPages ?? 1}
          total={bomMeta?.total ?? boms.length}
          busy={pageBusy}
          onChange={onLoadPage}
        />
      </div>

      <Dialog
        mask="form"
        open={editBomId != null}
        onOpenChange={(open) => {
          if (!open) closeEditBom();
        }}
      >
        <DialogContent className="sm:max-w-2xl" showCloseButton>
          <DialogHeader>
            <DialogTitle>{t('manufacturing.bom.editTitle')}</DialogTitle>
          </DialogHeader>
          <form
            className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1"
            onSubmit={onUpdateBom}
          >
            <section className="flex flex-col gap-3">
              <h3 className="m-0 text-sm font-medium">{t('common.name')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel>{t('common.encoding')}</FieldLabel>
                  <Input
                    value={editBomCode}
                    onChange={(e) => setEditBomCode(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('common.name')}</FieldLabel>
                  <Input
                    value={editBomName}
                    onChange={(e) => setEditBomName(e.target.value)}
                    required
                  />
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel>{t('manufacturing.finished')}</FieldLabel>
                  <NativeSelect
                    className="w-full"
                    value={editBomItemId}
                    onChange={(e) => setEditBomItemId(e.target.value)}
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
                <Field>
                  <FieldLabel>{t('manufacturing.bom.outputQty')}</FieldLabel>
                  <Input
                    type="number"
                    min="0.0001"
                    step="any"
                    value={editBomOutputQty}
                    onChange={(e) => setEditBomOutputQty(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel>{t('manufacturing.bom.explosionMode')}</FieldLabel>
                  <NativeSelect
                    className="w-full"
                    value={editBomExplosionMode}
                    onChange={(e) =>
                      setEditBomExplosionMode(
                        e.target.value as BomExplosionMode,
                      )
                    }
                  >
                    <NativeSelectOption value={BomExplosionMode.LEAF}>
                      {t('manufacturing.bom.mode.leaf')}
                    </NativeSelectOption>
                    <NativeSelectOption value={BomExplosionMode.STOP_AT_MAKE}>
                      {t('manufacturing.bom.mode.stopAtMake')}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field
                  orientation="horizontal"
                  className="w-auto items-center gap-2 sm:col-span-2"
                >
                  <Checkbox
                    id="bom-edit-active"
                    checked={editBomActive}
                    onCheckedChange={(checked) =>
                      setEditBomActive(checked === true)
                    }
                  />
                  <FieldLabel htmlFor="bom-edit-active">
                    {t('manufacturing.bom.setActive')}
                  </FieldLabel>
                </Field>
              </div>
            </section>

            <section className="flex flex-col gap-3 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="m-0 text-sm font-medium">
                  {t('manufacturing.bom.linesHint')}
                </h3>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setEditBomLines((prev) => [
                      ...prev,
                      { componentItemId: '', quantity: '1' },
                    ])
                  }
                >
                  {t('manufacturing.bom.addLine')}
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                {editBomLines.map((line, index) => (
                  <div
                    key={index}
                    className="grid items-end gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_8rem_auto]"
                  >
                    <Field>
                      <FieldLabel>{t('manufacturing.component')}</FieldLabel>
                      <NativeSelect
                        className="w-full"
                        value={line.componentItemId}
                        onChange={(e) =>
                          setEditBomLines((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, componentItemId: e.target.value }
                                : row,
                            ),
                          )
                        }
                        required
                      >
                        <NativeSelectOption value="">
                          {t('manufacturing.bom.selectComponent')}
                        </NativeSelectOption>
                        {items
                          .filter((item) => item.id !== editBomItemId)
                          .map((item) => (
                            <NativeSelectOption key={item.id} value={item.id}>
                              {item.sku} · {item.name}
                              {itemsWithActiveBom.has(item.id)
                                ? t('manufacturing.bom.hasBomSuffix')
                                : ''}
                            </NativeSelectOption>
                          ))}
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel>{t('manufacturing.bom.qty')}</FieldLabel>
                      <Input
                        type="number"
                        min="0.0001"
                        step="any"
                        value={line.quantity}
                        onChange={(e) =>
                          setEditBomLines((prev) =>
                            prev.map((row, i) =>
                              i === index
                                ? { ...row, quantity: e.target.value }
                                : row,
                            ),
                          )
                        }
                        required
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={editBomLines.length <= 1}
                      onClick={() =>
                        setEditBomLines((prev) =>
                          prev.filter((_, i) => i !== index),
                        )
                      }
                    >
                      {t('manufacturing.bom.removeLine')}
                    </Button>
                  </div>
                ))}
              </div>
            </section>

            <DialogFooter className="mx-0 mb-0 rounded-none border-0 bg-transparent p-0">
              <Button type="button" variant="secondary" onClick={closeEditBom}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={
                  editBomId != null && busyId === `bom-edit-${editBomId}`
                }
              >
                {t('manufacturing.bom.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDeleteBom != null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteBom(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteBom
                ? t('manufacturing.bom.confirmDelete', {
                    code: pendingDeleteBom.code,
                  })
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingDeleteBom != null &&
                busyId === `bom-del-${pendingDeleteBom.id}`
              }
              onClick={() => void confirmDeleteBom()}
            >
              {t('common.confirmDeleteAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
