'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  BomExplosionMode,
  CapacityScheduleMode,
  CapacityScheduleObjective,
  EmployeeStatus,
  SalesOrderStatus,
  WorkOrderOperationStatus,
  WorkOrderStatus,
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
  DialogDescription,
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
  Textarea,
} from '@silky/ui';
import type {
  BomDto,
  CapacityCalendarDto,
  CapacityLoadDto,
  EmployeeDto,
  ItemDto,
  MrpDemandNetRequirementLineDto,
  MrpNetRequirementLineDto,
  PageMeta,
  RoutingDto,
  SalesOrderDto,
  VendorDto,
  WarehouseDto,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
  WorkOrderDto,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import { PageHeaderHeading } from '../../components/console-icons';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import {
  bomApi,
  capacityApi,
  employeeApi,
  inventoryApi,
  mrpApi,
  purchaseApi,
  routingApi,
  salesApi,
  workCenterApi,
  workOrderApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { parseSerialCodesInput } from '../inventory/serial-codes';

type BomLineDraft = { componentItemId: string; quantity: string };
type RoutingOpDraft = {
  sequence: string;
  workCenterId: string;
  name: string;
  setupMinutes: string;
  runMinutesPerUnit: string;
};

export function ManufacturingWorkOrdersSection() {

  const t = useT();
  const [items, setItems] = useState<ItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([]);
  const [boms, setBoms] = useState<BomDto[]>([]);
  const [liveBoms, setLiveBoms] = useState<BomDto[]>([]);
  const [bomPage, setBomPage] = useState(1);
  const [bomMeta, setBomMeta] = useState<PageMeta | null>(null);
  const [workCenters, setWorkCenters] = useState<WorkCenterDto[]>([]);
  const [liveWorkCenters, setLiveWorkCenters] = useState<WorkCenterDto[]>([]);
  const [workCenterPage, setWorkCenterPage] = useState(1);
  const [workCenterMeta, setWorkCenterMeta] = useState<PageMeta | null>(null);
  const [routings, setRoutings] = useState<RoutingDto[]>([]);
  const [routingPage, setRoutingPage] = useState(1);
  const [routingMeta, setRoutingMeta] = useState<PageMeta | null>(null);
  const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
  const [workOrdersPage, setWorkOrdersPage] = useState(1);
  const [workOrdersMeta, setWorkOrdersMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<
    'boms' | 'work-centers' | 'routings' | 'work-orders' | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const [editingBomId, setEditingBomId] = useState<string | null>(null);

  const [wcCode, setWcCode] = useState('');
  const [wcName, setWcName] = useState('');
  const [wcActive, setWcActive] = useState(true);
  const [wcLaborRate, setWcLaborRate] = useState('0');
  const [wcCapacityMinutes, setWcCapacityMinutes] = useState('480');
  const [wcChangeoverMinutes, setWcChangeoverMinutes] = useState('0');
  const [editingWcId, setEditingWcId] = useState<string | null>(null);
  const [coMatrixWcId, setCoMatrixWcId] = useState('');
  const [coMatrixRules, setCoMatrixRules] = useState<
    WorkCenterChangeoverRuleDto[]
  >([]);
  const [coFromItemId, setCoFromItemId] = useState('*');
  const [coToItemId, setCoToItemId] = useState('*');
  const [coMinutes, setCoMinutes] = useState('0');
  const [editingCoRuleId, setEditingCoRuleId] = useState<string | null>(null);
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

  const [rtCode, setRtCode] = useState('');
  const [rtName, setRtName] = useState('');
  const [rtItemId, setRtItemId] = useState('');
  const [rtActive, setRtActive] = useState(true);
  const [rtOps, setRtOps] = useState<RoutingOpDraft[]>([
    {
      sequence: '10',
      workCenterId: '',
      name: '',
      setupMinutes: '0',
      runMinutesPerUnit: '0',
    },
  ]);
  const [editingRtId, setEditingRtId] = useState<string | null>(null);

  const [woBomId, setWoBomId] = useState('');
  const [woDueDate, setWoDueDate] = useState('');
  const [woWarehouseId, setWoWarehouseId] = useState('');
  const [woPlannedQty, setWoPlannedQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  /** Encoded as `${salesOrderId}::${salesOrderLineId}` or empty. */
  const [woPegKey, setWoPegKey] = useState('');
  const [firmSalesOrders, setFirmSalesOrders] = useState<SalesOrderDto[]>([]);
  const [completeQtyById, setCompleteQtyById] = useState<Record<string, string>>({});
  const [completeSerialsById, setCompleteSerialsById] = useState<
    Record<string, string>
  >({});
  /** Per work-order line id → serial codes text for issue. */
  const [issueSerialsByLineId, setIssueSerialsByLineId] = useState<
    Record<string, string>
  >({});
  /** Per work-order line id → serial codes text for unissue. */
  const [unissueSerialsByLineId, setUnissueSerialsByLineId] = useState<
    Record<string, string>
  >({});
  const [scrapQtyById, setScrapQtyById] = useState<Record<string, string>>({});
  const [backflushById, setBackflushById] = useState<Record<string, boolean>>({});
  const [scrapBackflushById, setScrapBackflushById] = useState<
    Record<string, boolean>
  >({});
  const [requireKitById, setRequireKitById] = useState<Record<string, boolean>>(
    {},
  );
  const [kitStatusById, setKitStatusById] = useState<
    Record<string, WorkOrderKitStatusDto>
  >({});
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [opActualMinutesById, setOpActualMinutesById] = useState<
    Record<string, string>
  >({});
  const [opEmployeeIdById, setOpEmployeeIdById] = useState<
    Record<string, string>
  >({});
  const [manageWoId, setManageWoId] = useState<string | null>(null);
  const [pendingWoConfirm, setPendingWoConfirm] = useState<{
    id: string;
    action: 'cancel' | 'delete';
  } | null>(null);

  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [mrpBomId, setMrpBomId] = useState('');
  const [mrpWarehouseId, setMrpWarehouseId] = useState('');
  const [mrpQty, setMrpQty] = useState('1');
  const [mrpVendorId, setMrpVendorId] = useState('');
  const [mrpUnitPrice, setMrpUnitPrice] = useState('1');
  const [mrpLines, setMrpLines] = useState<MrpNetRequirementLineDto[]>([]);
  const [demandWarehouseId, setDemandWarehouseId] = useState('');
  const [demandIncludeWo, setDemandIncludeWo] = useState(true);
  const [demandIncludeSo, setDemandIncludeSo] = useState(true);
  const [demandVendorId, setDemandVendorId] = useState('');
  const [demandUnitPrice, setDemandUnitPrice] = useState('1');
  const [demandLines, setDemandLines] = useState<
    MrpDemandNetRequirementLineDto[]
  >([]);
  const [demandMeta, setDemandMeta] = useState<{
    workOrderCount: number;
    salesOrderCount: number;
  } | null>(null);

  const itemMap = useMemo(() => new Map(items.map((row) => [row.id, row])), [items]);
  const warehouseMap = useMemo(
    () => new Map(warehouses.map((row) => [row.id, row])),
    [warehouses],
  );
  const activeBoms = useMemo(
    () => liveBoms.filter((row) => row.isActive),
    [liveBoms],
  );
  const itemsWithActiveBom = useMemo(
    () => new Set(activeBoms.map((row) => row.itemId)),
    [activeBoms],
  );
  const fulfillmentWarehouses = useMemo(
    () => warehouses.filter((row) => !row.isTransit),
    [warehouses],
  );
  const manageWo = useMemo(
    () => workOrders.find((row) => row.id === manageWoId) ?? null,
    [manageWoId, workOrders],
  );

  const mrpNetLines = useMemo(
    () => mrpLines.filter((line) => line.netQuantity > 1e-9),
    [mrpLines],
  );
  const demandBuyLines = useMemo(
    () =>
      demandLines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ),
    [demandLines],
  );

  const selectedWoBom = useMemo(
    () => activeBoms.find((bom) => bom.id === woBomId) ?? null,
    [activeBoms, woBomId],
  );

  const peggableSoLines = useMemo(() => {
    if (!selectedWoBom || !woWarehouseId) return [];
    const options: Array<{
      key: string;
      label: string;
    }> = [];
    for (const order of firmSalesOrders) {
      if (order.warehouseId !== woWarehouseId) continue;
      for (const line of order.lines ?? []) {
        if (line.itemId !== selectedWoBom.itemId) continue;
        const open = Number(line.quantity) - Number(line.shippedQuantity);
        if (!(open > 1e-9)) continue;
        options.push({
          key: `${order.id}::${line.id}`,
          label: `${order.number} · ${itemMap.get(line.itemId)?.sku ?? line.itemId} · open ${open}`,
        });
      }
    }
    return options;
  }, [firmSalesOrders, itemMap, selectedWoBom, woWarehouseId]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextItems,
        nextWarehouses,
        pagedBoms,
        liveBomPage,
        pagedWorkCenters,
        liveWorkCenterPage,
        pagedRoutings,
        pagedWorkOrders,
        nextVendors,
        nextEmployees,
        confirmedSo,
        partialSo,
      ] = await Promise.all([
        inventoryApi.listItems({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        inventoryApi
          .listWarehouses({ page: 1, pageSize: 100 })
          .then((paged) => paged.items),
        bomApi.list({ page: 1, pageSize: 20 }),
        bomApi.list({ page: 1, pageSize: 100 }),
        workCenterApi.list({ page: 1, pageSize: 20 }),
        workCenterApi.list({ page: 1, pageSize: 100 }),
        routingApi.list({ page: 1, pageSize: 20 }),
        workOrderApi.list({ page: 1, pageSize: 20 }),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        employeeApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as EmployeeDto[]),
        salesApi.listOrders({
          status: SalesOrderStatus.CONFIRMED,
          page: 1,
          pageSize: 100,
        }),
        salesApi.listOrders({
          status: SalesOrderStatus.PARTIALLY_SHIPPED,
          page: 1,
          pageSize: 100,
        }),
      ]);
      setItems(nextItems.filter((row) => row.isActive));
      setWarehouses(nextWarehouses);
      setBoms(pagedBoms.items);
      setBomPage(1);
      setBomMeta(pagedBoms.meta);
      setLiveBoms(liveBomPage.items);
      setWorkCenters(pagedWorkCenters.items);
      setWorkCenterPage(1);
      setWorkCenterMeta(pagedWorkCenters.meta);
      setLiveWorkCenters(liveWorkCenterPage.items);
      setRoutings(pagedRoutings.items);
      setRoutingPage(1);
      setRoutingMeta(pagedRoutings.meta);
      setWorkOrders(pagedWorkOrders.items);
      setWorkOrdersPage(1);
      setWorkOrdersMeta(pagedWorkOrders.meta);
      setVendors(nextVendors);
      setEmployees(
        nextEmployees.filter((row) => row.status === EmployeeStatus.ACTIVE),
      );
      setFirmSalesOrders([...confirmedSo.items, ...partialSo.items]);
      setHasLoaded(true);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  async function loadBomPage(page: number) {
    setPageBusy('boms');
    setError(null);
    try {
      const paged = await bomApi.list({ page, pageSize: 20 });
      setBoms(paged.items);
      setBomPage(page);
      setBomMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadWorkCenterPage(page: number) {
    setPageBusy('work-centers');
    setError(null);
    try {
      const paged = await workCenterApi.list({ page, pageSize: 20 });
      setWorkCenters(paged.items);
      setWorkCenterPage(page);
      setWorkCenterMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadRoutingPage(page: number) {
    setPageBusy('routings');
    setError(null);
    try {
      const paged = await routingApi.list({ page, pageSize: 20 });
      setRoutings(paged.items);
      setRoutingPage(page);
      setRoutingMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadWorkOrdersPage(page: number) {
    setPageBusy('work-orders');
    setError(null);
    try {
      const paged = await workOrderApi.list({ page, pageSize: 20 });
      setWorkOrders(paged.items);
      setWorkOrdersPage(page);
      setWorkOrdersMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function resetBomForm() {
    setBomCode('');
    setBomName('');
    setBomItemId('');
    setBomOutputQty('1');
    setBomActive(true);
    setBomExplosionMode(BomExplosionMode.LEAF);
    setBomLines([{ componentItemId: '', quantity: '1' }]);
    setEditingBomId(null);
  }

  function startEditBom(row: BomDto) {
    setEditingBomId(row.id);
    setBomCode(row.code);
    setBomName(row.name);
    setBomItemId(row.itemId);
    setBomOutputQty(String(row.outputQuantity));
    setBomActive(row.isActive);
    setBomExplosionMode(row.explosionMode ?? BomExplosionMode.LEAF);
    setBomLines(
      row.lines.map((line) => ({
        componentItemId: line.componentItemId,
        quantity: String(line.quantity),
      })),
    );
  }

  async function onSubmitBom(event: SubmitEvent) {
    event.preventDefault();
    setBusyId(editingBomId ? `bom-edit-${editingBomId}` : 'create-bom');
    setError(null);
    setMessage(null);
    try {
      const lines = bomLines
        .filter((line) => line.componentItemId && line.quantity)
        .map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        }));
      const body = {
        code: bomCode.trim(),
        name: bomName.trim(),
        itemId: bomItemId,
        outputQuantity: Number(bomOutputQty),
        isActive: bomActive,
        explosionMode: bomExplosionMode,
        lines,
      };
      if (editingBomId) {
        await bomApi.update(editingBomId, body);
        setMessage(t('manufacturing.bom.updated'));
      } else {
        await bomApi.create(body);
        setMessage(t('manufacturing.bom.created'));
      }
      resetBomForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteBom(row: BomDto) {
    if (!window.confirm(t('manufacturing.bom.confirmDelete', { code: row.code })))
      return;
    setBusyId(`bom-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await bomApi.delete(row.id);
      setMessage(t('manufacturing.bom.deleted', { code: row.code }));
      if (editingBomId === row.id) resetBomForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function resetWcForm() {
    setWcCode('');
    setWcName('');
    setWcActive(true);
    setWcLaborRate('0');
    setWcCapacityMinutes('480');
    setWcChangeoverMinutes('0');
    setEditingWcId(null);
  }

  function startEditWc(row: WorkCenterDto) {
    setEditingWcId(row.id);
    setWcCode(row.code);
    setWcName(row.name);
    setWcActive(row.isActive);
    setWcLaborRate(String(row.laborRatePerHour ?? 0));
    setWcCapacityMinutes(String(row.capacityMinutesPerDay ?? 480));
    setWcChangeoverMinutes(String(row.changeoverMinutes ?? 0));
  }

  async function onSubmitWorkCenter(event: SubmitEvent) {
    event.preventDefault();
    setBusyId(editingWcId ? `wc-edit-${editingWcId}` : 'create-wc');
    setError(null);
    setMessage(null);
    try {
      const body = {
        code: wcCode.trim(),
        name: wcName.trim(),
        isActive: wcActive,
        laborRatePerHour: Number(wcLaborRate) || 0,
        capacityMinutesPerDay: Number(wcCapacityMinutes) || 0,
        changeoverMinutes: Number(wcChangeoverMinutes) || 0,
      };
      if (editingWcId) {
        await workCenterApi.update(editingWcId, body);
        setMessage(t('manufacturing.workCenter.updated'));
      } else {
        await workCenterApi.create(body);
        setMessage(t('manufacturing.workCenter.created'));
      }
      resetWcForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteWorkCenter(row: WorkCenterDto) {
    if (
      !window.confirm(
        t('manufacturing.workCenter.confirmDelete', { code: row.code }),
      )
    ) {
      return;
    }
    setBusyId(`wc-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.delete(row.id);
      setMessage(t('manufacturing.workCenter.deleted', { code: row.code }));
      if (editingWcId === row.id) resetWcForm();
      if (coMatrixWcId === row.id) {
        setCoMatrixWcId('');
        setCoMatrixRules([]);
        resetCoRuleForm();
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function resetCoRuleForm() {
    setCoFromItemId('*');
    setCoToItemId('*');
    setCoMinutes('0');
    setEditingCoRuleId(null);
  }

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
    setError(null);
    try {
      await loadChangeoverRules(workCenterId);
    } catch (err) {
      setError(formatPanelError(err, t));
      setCoMatrixRules([]);
    }
  }

  function startEditCoRule(row: WorkCenterChangeoverRuleDto) {
    setEditingCoRuleId(row.id);
    setCoFromItemId(row.fromItemId);
    setCoToItemId(row.toItemId);
    setCoMinutes(String(row.minutes ?? 0));
  }

  async function onSubmitChangeoverRule(event: SubmitEvent) {
    event.preventDefault();
    if (!coMatrixWcId) return;
    setBusyId(
      editingCoRuleId ? `co-edit-${editingCoRuleId}` : 'create-co-rule',
    );
    setError(null);
    setMessage(null);
    try {
      const body = {
        fromItemId: coFromItemId.trim() || '*',
        toItemId: coToItemId.trim() || '*',
        minutes: Number(coMinutes) || 0,
      };
      if (editingCoRuleId) {
        await workCenterApi.updateChangeoverRule(
          coMatrixWcId,
          editingCoRuleId,
          body,
        );
        setMessage(t('manufacturing.workCenter.changeoverRuleUpdated'));
      } else {
        await workCenterApi.createChangeoverRule(coMatrixWcId, body);
        setMessage(t('manufacturing.workCenter.changeoverRuleCreated'));
      }
      resetCoRuleForm();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteChangeoverRule(row: WorkCenterChangeoverRuleDto) {
    if (!coMatrixWcId) return;
    if (
      !window.confirm(t('manufacturing.workCenter.changeoverRuleConfirmDelete'))
    ) {
      return;
    }
    setBusyId(`co-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.deleteChangeoverRule(coMatrixWcId, row.id);
      setMessage(t('manufacturing.workCenter.changeoverRuleDeleted'));
      if (editingCoRuleId === row.id) resetCoRuleForm();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      setError(formatPanelError(err, t));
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
    setError(null);
    setMessage(null);
    try {
      const data = await capacityApi.load(capacityWindowParams());
      setCapacityLoad(data);
      setMessage(
        t('manufacturing.capacity.loaded', {
          centers: data.rows.length,
          horizon: data.horizonDays,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onScheduleCapacity() {
    setBusyId('capacity-schedule');
    setError(null);
    setMessage(null);
    try {
      const data = await capacityApi.schedule(capacityScheduleParams());
      setMessage(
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
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadCapacityCalendar() {
    setBusyId('capacity-calendar');
    setError(null);
    setMessage(null);
    try {
      const data = await capacityApi.calendar(capacityWindowParams());
      setCapacityCalendar(data);
      if (!capacityStartDate.trim()) setCapacityStartDate(data.startDate);
      setMessage(
        t('manufacturing.capacity.calendarLoaded', {
          days: data.days.length,
          unscheduled: data.unscheduled.length,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function resetRtForm() {
    setRtCode('');
    setRtName('');
    setRtItemId('');
    setRtActive(true);
    setRtOps([
      {
        sequence: '10',
        workCenterId: '',
        name: '',
        setupMinutes: '0',
        runMinutesPerUnit: '0',
      },
    ]);
    setEditingRtId(null);
  }

  function startEditRt(row: RoutingDto) {
    setEditingRtId(row.id);
    setRtCode(row.code);
    setRtName(row.name);
    setRtItemId(row.itemId);
    setRtActive(row.isActive);
    setRtOps(
      row.operations.map((op) => ({
        sequence: String(op.sequence),
        workCenterId: op.workCenterId,
        name: op.name,
        setupMinutes: String(op.setupMinutes),
        runMinutesPerUnit: String(op.runMinutesPerUnit),
      })),
    );
  }

  async function onSubmitRouting(event: SubmitEvent) {
    event.preventDefault();
    setBusyId(editingRtId ? `rt-edit-${editingRtId}` : 'create-rt');
    setError(null);
    setMessage(null);
    try {
      const operations = rtOps
        .filter((op) => op.workCenterId && op.name.trim())
        .map((op) => ({
          sequence: Number(op.sequence),
          workCenterId: op.workCenterId,
          name: op.name.trim(),
          setupMinutes: Number(op.setupMinutes) || 0,
          runMinutesPerUnit: Number(op.runMinutesPerUnit) || 0,
        }));
      const body = {
        code: rtCode.trim(),
        name: rtName.trim(),
        itemId: rtItemId,
        isActive: rtActive,
        operations,
      };
      if (editingRtId) {
        await routingApi.update(editingRtId, body);
        setMessage(t('manufacturing.routing.updated'));
      } else {
        await routingApi.create(body);
        setMessage(t('manufacturing.routing.created'));
      }
      resetRtForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteRouting(row: RoutingDto) {
    if (
      !window.confirm(
        t('manufacturing.routing.confirmDelete', { code: row.code }),
      )
    ) {
      return;
    }
    setBusyId(`rt-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await routingApi.delete(row.id);
      setMessage(t('manufacturing.routing.deleted', { code: row.code }));
      if (editingRtId === row.id) resetRtForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCompleteOperation(
    woId: string,
    operationId: string,
    plannedMinutes: number,
  ) {
    setBusyId(`op-${operationId}`);
    setError(null);
    setMessage(null);
    try {
      const rawMinutes = opActualMinutesById[operationId];
      const actualMinutes =
        rawMinutes == null || rawMinutes.trim() === ''
          ? plannedMinutes
          : Number(rawMinutes);
      if (!Number.isFinite(actualMinutes) || actualMinutes < 0) {
        throw new Error(t('manufacturing.workOrder.actualMinutesInvalid'));
      }
      const employeeId = opEmployeeIdById[operationId]?.trim() || undefined;
      const updated = await workOrderApi.completeOperation(woId, operationId, {
        actualMinutes,
        employeeId,
      });
      setMessage(
        t('manufacturing.workOrder.operationDone', { number: updated.number }),
      );
      setOpActualMinutesById((prev) => {
        const next = { ...prev };
        delete next[operationId];
        return next;
      });
      setOpEmployeeIdById((prev) => {
        const next = { ...prev };
        delete next[operationId];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUncompleteOperation(woId: string, operationId: string) {
    setBusyId(`op-un-${operationId}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await workOrderApi.uncompleteOperation(woId, operationId);
      setMessage(
        t('manufacturing.workOrder.operationUndone', {
          number: updated.number,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSubmitWorkOrder(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-wo');
    setError(null);
    setMessage(null);
    try {
      let salesOrderId: string | undefined;
      let salesOrderLineId: string | undefined;
      if (woPegKey) {
        const [soId, lineId] = woPegKey.split('::');
        salesOrderId = soId;
        salesOrderLineId = lineId;
      }
      const created = await workOrderApi.create({
        bomId: woBomId,
        warehouseId: woWarehouseId,
        plannedQuantity: Number(woPlannedQty),
        notes: woNotes.trim() || undefined,
        dueDate: woDueDate.trim() || undefined,
        salesOrderId,
        salesOrderLineId,
      });
      setMessage(t('manufacturing.workOrder.created', { number: created.number }));
      setWoBomId('');
      setWoPlannedQty('1');
      setWoNotes('');
      setWoDueDate('');
      setWoPegKey('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunMrp(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('mrp-run');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.netRequirements({
        bomId: mrpBomId,
        quantity: Number(mrpQty),
        warehouseId: mrpWarehouseId,
      });
      setMrpLines(result.lines);
      setMessage(
        t('manufacturing.mrp.ranManual', {
          lines: result.lines.length,
          net: result.lines.filter((l) => l.netQuantity > 1e-9).length,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateMrpPo() {
    if (!mrpVendorId) {
      setError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = mrpNetLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(mrpUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError(t('manufacturing.mrp.noNet'));
      return;
    }
    setBusyId('mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: mrpVendorId,
        warehouseId: mrpWarehouseId,
        lines,
      });
      const skipped = result.skippedMakePartItemIds?.length
        ? t('manufacturing.mrp.skippedMake', {
            n: result.skippedMakePartItemIds.length,
          })
        : '';
      setMessage(
        t('manufacturing.mrp.draftPoCreated', {
          number: result.purchaseOrder.number,
          skipped,
        }),
      );
      setMrpLines([]);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRunDemandMrp(event: SubmitEvent) {
    event.preventDefault();
    if (!demandIncludeWo && !demandIncludeSo) {
      setError(t('manufacturing.mrp.selectSource'));
      return;
    }
    setBusyId('demand-mrp-run');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.demandNetRequirements({
        warehouseId: demandWarehouseId,
        includeWorkOrders: demandIncludeWo,
        includeSalesOrders: demandIncludeSo,
      });
      setDemandLines(result.lines);
      setDemandMeta({
        workOrderCount: result.workOrderCount,
        salesOrderCount: result.salesOrderCount,
      });
      const buyable = result.lines.filter(
        (line) => line.netQuantity > 1e-9 && !line.hasActiveBom,
      ).length;
      setMessage(
        t('manufacturing.mrp.ranDemand', {
          wo: result.workOrderCount,
          so: result.salesOrderCount,
          lines: result.lines.length,
          buyable,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateDemandMrpPo() {
    if (!demandVendorId) {
      setError(t('inventory.reorder.vendorRequired'));
      return;
    }
    const lines = demandBuyLines.map((line) => ({
      itemId: line.itemId,
      quantity: line.netQuantity,
      unitPrice: Number(demandUnitPrice) || 0,
    }));
    if (lines.length === 0) {
      setError(t('manufacturing.mrp.noBuyableNet'));
      return;
    }
    setBusyId('demand-mrp-po');
    setError(null);
    setMessage(null);
    try {
      const result = await mrpApi.createPurchaseOrder({
        vendorId: demandVendorId,
        warehouseId: demandWarehouseId,
        lines,
      });
      setMessage(
        t('manufacturing.mrp.demandDraftPoCreated', {
          number: result.purchaseOrder.number,
        }),
      );
      setDemandLines([]);
      setDemandMeta(null);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runWoAction(
    id: string,
    action:
      | 'submit'
      | 'issue'
      | 'unissue'
      | 'complete'
      | 'scrap'
      | 'cancel'
      | 'delete',
    wo?: WorkOrderDto,
  ) {
    setBusyId(`${action}-${id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'submit') {
        const updated = await workOrderApi.submit(id);
        setMessage(
          t('inventory.transfer.submitted', { number: updated.number }),
        );
      } else if (action === 'issue') {
        if (!wo) throw new Error(t('manufacturing.workOrder.missing'));
        const lines: Array<{
          workOrderLineId: string;
          quantity: number;
          serialNumbers?: string[];
        }> = [];
        for (const line of wo.lines) {
          const quantity =
            Math.round(
              (line.requiredQuantity - line.issuedQuantity) * 10000,
            ) / 10000;
          if (!(quantity > 0)) continue;
          const item = itemMap.get(line.componentItemId);
          if (item?.serialTracked) {
            const serialNumbers = parseSerialCodesInput(
              issueSerialsByLineId[line.id],
            );
            if (serialNumbers.length !== quantity) {
              throw new Error(t('inventory.serial.codesRequired'));
            }
            lines.push({
              workOrderLineId: line.id,
              quantity,
              serialNumbers,
            });
          } else {
            lines.push({ workOrderLineId: line.id, quantity });
          }
        }
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noIssuable'));
        }
        const updated = await workOrderApi.issue(id, {
          lines,
          requireKit: requireKitById[id] === true,
        });
        setMessage(t('manufacturing.workOrder.issued', { number: updated.number }));
        setIssueSerialsByLineId((prev) => {
          const next = { ...prev };
          for (const line of lines) {
            delete next[line.workOrderLineId];
          }
          return next;
        });
      } else if (action === 'unissue') {
        if (!wo) throw new Error(t('manufacturing.workOrder.missing'));
        if (
          Number(wo.completedQuantity) > 1e-9 ||
          Number(wo.scrapedQuantity ?? 0) > 1e-9
        ) {
          throw new Error(t('manufacturing.workOrder.cannotUnissueAfterComplete'));
        }
        const lines: Array<{
          workOrderLineId: string;
          quantity: number;
          serialNumbers?: string[];
        }> = [];
        for (const line of wo.lines) {
          const quantity =
            Math.round(Number(line.issuedQuantity) * 10000) / 10000;
          if (!(quantity > 0)) continue;
          const item = itemMap.get(line.componentItemId);
          if (item?.serialTracked) {
            const serialNumbers = parseSerialCodesInput(
              unissueSerialsByLineId[line.id],
            );
            if (serialNumbers.length !== quantity) {
              throw new Error(t('inventory.serial.codesRequired'));
            }
            lines.push({
              workOrderLineId: line.id,
              quantity,
              serialNumbers,
            });
          } else {
            lines.push({ workOrderLineId: line.id, quantity });
          }
        }
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noUnissuable'));
        }
        const updated = await workOrderApi.unissue(id, { lines });
        setMessage(
          t('manufacturing.workOrder.unissued', { number: updated.number }),
        );
        setUnissueSerialsByLineId((prev) => {
          const next = { ...prev };
          for (const line of lines) {
            delete next[line.workOrderLineId];
          }
          return next;
        });
      } else if (action === 'complete') {
        const raw = completeQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.completeQtyRequired'));
        }
        const backflush = backflushById[id] === true;
        const completeWo =
          wo ?? workOrders.find((row) => row.id === id) ?? null;
        if (!completeWo) {
          throw new Error(t('manufacturing.workOrder.missing'));
        }
        const fgItem = itemMap.get(completeWo.itemId);
        let serialNumbers: string[] | undefined;
        if (fgItem?.serialTracked) {
          serialNumbers = parseSerialCodesInput(completeSerialsById[id]);
          if (serialNumbers.length !== quantity) {
            throw new Error(t('inventory.serial.codesRequired'));
          }
        }
        const updated = await workOrderApi.complete(id, {
          quantity,
          backflush,
          ...(serialNumbers ? { serialNumbers } : {}),
        });
        setMessage(
          t('manufacturing.workOrder.completed', {
            number: updated.number,
            quantity,
          }),
        );
        setCompleteQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setCompleteSerialsById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setBackflushById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'scrap') {
        const raw = scrapQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.scrapQtyRequired'));
        }
        const backflush = scrapBackflushById[id] === true;
        const updated = await workOrderApi.scrap(id, { quantity, backflush });
        setMessage(
          t('manufacturing.workOrder.scraped', {
            number: updated.number,
            quantity,
          }),
        );
        setScrapQtyById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setScrapBackflushById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'cancel') {
        const updated = await workOrderApi.cancel(id);
        setMessage(t('inventory.docCancelled', { number: updated.number }));
      } else {
        await workOrderApi.delete(id);
        setMessage(t('manufacturing.workOrder.draftDeleted'));
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function checkKitStatus(id: string) {
    setBusyId(`kit-${id}`);
    setError(null);
    setMessage(null);
    try {
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      setMessage(
        status.ready
          ? t('manufacturing.workOrder.kitReady')
          : t('manufacturing.workOrder.kitShort', {
              count: status.lines.filter((line) => !line.ready).length,
            }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function lockKit(id: string) {
    setBusyId(`kit-lock-${id}`);
    setError(null);
    setMessage(null);
    try {
      await workOrderApi.lockKit(id);
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      setMessage(t('manufacturing.workOrder.kitLocked'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function unlockKit(id: string) {
    setBusyId(`kit-unlock-${id}`);
    setError(null);
    setMessage(null);
    try {
      await workOrderApi.unlockKit(id);
      const status = await workOrderApi.kitStatus(id);
      setKitStatusById((prev) => ({ ...prev, [id]: status }));
      setMessage(t('manufacturing.workOrder.kitUnlocked'));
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
        <StatusBanner error={error} message={message} loading={t('manufacturing.loading')} />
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
          <h2>{t('manufacturing.workOrder.title')}</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitWorkOrder}>
          <label>
            {t('manufacturing.bom.title')}
            <NativeSelect className="w-full"
              value={woBomId}
              onChange={(e) => {
                setWoBomId(e.target.value);
                setWoPegKey('');
              }}
              required
            >
              <NativeSelectOption value="">
                {t('manufacturing.mrp.selectActiveBom')}
              </NativeSelectOption>
              {activeBoms.map((bom) => (
                <NativeSelectOption key={bom.id} value={bom.id}>
                  {bom.code} · {itemMap.get(bom.itemId)?.sku ?? bom.itemId}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect className="w-full"
              value={woWarehouseId}
              onChange={(e) => {
                setWoWarehouseId(e.target.value);
                setWoPegKey('');
              }}
              required
            >
              <NativeSelectOption value="">
                {t('inventory.validation.selectWarehouse')}
              </NativeSelectOption>
              {fulfillmentWarehouses.map((wh) => (
                <NativeSelectOption key={wh.id} value={wh.id}>
                  {wh.code} · {wh.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('manufacturing.workOrder.plannedQty')}
            <Input
              type="number"
              min="0.0001"
              step="any"
              value={woPlannedQty}
              onChange={(e) => setWoPlannedQty(e.target.value)}
              required
            />
          </label>
          <label>
            {t('manufacturing.workOrder.dueDate')}
            <Input
              type="date"
              value={woDueDate}
              onChange={(e) => setWoDueDate(e.target.value)}
            />
          </label>
          <label>
            {t('manufacturing.workOrder.pegSoLine')}
            <NativeSelect className="w-full"
              value={woPegKey}
              onChange={(e) => setWoPegKey(e.target.value)}
            >
              <NativeSelectOption value="">
                {t('manufacturing.workOrder.pegNone')}
              </NativeSelectOption>
              {peggableSoLines.map((opt) => (
                <NativeSelectOption key={opt.key} value={opt.key}>
                  {opt.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.notes')}
            <Input
              value={woNotes}
              onChange={(e) => setWoNotes(e.target.value)}
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'create-wo'}>
              {t('manufacturing.workOrder.create')}
            </Button>
          </div>
        </form>

        {loading && !workOrders.length ? (
          <TableSkeleton />
        ) : workOrders.length === 0 ? (
          <p className="status-msg">{t('manufacturing.workOrder.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('manufacturing.finished')}</TableHead>
                <TableHead>{t('inventory.warehouse')}</TableHead>
                <TableHead>{t('manufacturing.workOrder.col.peg')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.planned')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.completed')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.scraped')}
                </TableHead>
                <TableHead className="num">
                  {t('manufacturing.workOrder.col.wip')}
                </TableHead>
                <TableHead>{t('manufacturing.workOrder.col.issue')}</TableHead>
                <TableHead>{t('manufacturing.workOrder.col.ops')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workOrders.map((wo) => {
                const canIssue =
                  wo.status === WorkOrderStatus.RELEASED ||
                  wo.status === WorkOrderStatus.IN_PROGRESS;
                const pendingOps = (wo.operations ?? []).filter(
                  (op) => op.status === WorkOrderOperationStatus.PENDING,
                ).length;
                return (
                  <TableRow key={wo.id}>
                    <TableCell>{wo.number}</TableCell>
                    <TableCell>
                      {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                    </TableCell>
                    <TableCell>
                      {warehouseMap.get(wo.warehouseId)?.code ?? wo.warehouseId}
                    </TableCell>
                    <TableCell className="mono">
                      {wo.salesOrderId
                        ? firmSalesOrders.find((so) => so.id === wo.salesOrderId)
                            ?.number ?? wo.salesOrderId.slice(0, 8)
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={wo.status} />
                    </TableCell>
                    <TableCell className="num">{wo.plannedQuantity}</TableCell>
                    <TableCell className="num">{wo.completedQuantity}</TableCell>
                    <TableCell className="num">
                      {Number(wo.scrapedQuantity ?? 0)}
                    </TableCell>
                    <TableCell className="num">
                      {Number(wo.wipAmount ?? 0)}
                    </TableCell>
                    <TableCell>
                      {wo.lines.length === 0 ? (
                        '—'
                      ) : (
                        <span className="mono text-xs">
                          {wo.lines
                            .map(
                              (line) =>
                                `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} ${line.issuedQuantity}/${line.requiredQuantity}`,
                            )
                            .join(' · ')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {(wo.operations ?? []).length === 0 ? (
                        '—'
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm">
                            {t('manufacturing.workOrder.opsSummary', {
                              done:
                                (wo.operations ?? []).length - pendingOps,
                              total: (wo.operations ?? []).length,
                            })}
                          </span>
                          {pendingOps > 0 ? (
                            <span className="text-muted-foreground text-xs">
                              {t('manufacturing.workOrder.opsPendingShort', {
                                pending: pendingOps,
                              })}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        {wo.status === WorkOrderStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `submit-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'submit')}
                            >
                              {t('inventory.transfer.submitApproval')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${wo.id}`}
                              onClick={() =>
                                setPendingWoConfirm({
                                  id: wo.id,
                                  action: 'cancel',
                                })
                              }
                            >
                              {t('common.cancel')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `delete-${wo.id}`}
                              onClick={() =>
                                setPendingWoConfirm({
                                  id: wo.id,
                                  action: 'delete',
                                })
                              }
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {wo.status === WorkOrderStatus.PENDING_APPROVAL ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `cancel-${wo.id}`}
                            onClick={() =>
                              setPendingWoConfirm({
                                id: wo.id,
                                action: 'cancel',
                              })
                            }
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                        {canIssue ||
                        (wo.operations ?? []).length > 0 ||
                        wo.status === WorkOrderStatus.RELEASED ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setManageWoId(wo.id)}
                          >
                            {t('manufacturing.workOrder.openManage')}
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

        <Dialog
          mask="form"
          open={manageWoId != null}
          onOpenChange={(open) => {
            if (!open) setManageWoId(null);
          }}
        >
          <DialogContent className="sm:max-w-2xl" showCloseButton>
            {manageWo ? (
              (() => {
                const wo = manageWo;
                const canIssue =
                  wo.status === WorkOrderStatus.RELEASED ||
                  wo.status === WorkOrderStatus.IN_PROGRESS;
                const canComplete = canIssue;
                const canScrap = canIssue;
                const pendingOps = (wo.operations ?? []).filter(
                  (op) => op.status === WorkOrderOperationStatus.PENDING,
                ).length;
                const remaining =
                  Math.round(
                    (wo.plannedQuantity -
                      wo.completedQuantity -
                      Number(wo.scrapedQuantity ?? 0)) *
                      10000,
                  ) / 10000;
                return (
                  <>
                    <DialogHeader>
                      <DialogTitle>
                        {t('manufacturing.workOrder.manageTitle', {
                          number: wo.number,
                        })}
                      </DialogTitle>
                      <DialogDescription>
                        {itemMap.get(wo.itemId)?.sku ?? wo.itemId}
                        {' · '}
                        {warehouseMap.get(wo.warehouseId)?.code ??
                          wo.warehouseId}
                        {' · '}
                        <StatusBadge status={wo.status} />
                      </DialogDescription>
                    </DialogHeader>

                    <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
                      <section className="flex flex-col gap-3">
                        <h3 className="m-0 text-sm font-medium">
                          {t('manufacturing.workOrder.manageOps')}
                        </h3>
                        {(wo.operations ?? []).length === 0 ? (
                          <p className="status-msg">—</p>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {(wo.operations ?? []).map((op) => {
                              const empLabel = op.employeeId
                                ? employees.find((e) => e.id === op.employeeId)
                                : null;
                              const scheduleLabel = op.scheduledDate
                                ? t('manufacturing.workOrder.scheduledShort', {
                                    date:
                                      op.scheduledEndDate &&
                                      op.scheduledEndDate !== op.scheduledDate
                                        ? `${op.scheduledDate}→${op.scheduledEndDate}`
                                        : op.scheduledDate,
                                  })
                                : null;
                              const actualLabel =
                                op.status === WorkOrderOperationStatus.DONE &&
                                op.actualMinutes != null
                                  ? t('manufacturing.workOrder.actualShort', {
                                      minutes: op.actualMinutes,
                                    })
                                  : null;
                              return (
                                <div
                                  key={op.id}
                                  className="flex flex-col gap-2 rounded-md border border-border p-3"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium">
                                      {op.sequence}:{op.name}
                                      <span className="text-muted-foreground font-normal">
                                        {' '}
                                        @{op.workCenterCode}
                                      </span>
                                    </span>
                                    <StatusBadge status={op.status} />
                                  </div>
                                  <p className="text-muted-foreground m-0 text-xs leading-snug">
                                    {op.plannedMinutes}m / {op.laborAmount}
                                    {scheduleLabel
                                      ? ` · ${scheduleLabel}`
                                      : null}
                                    {actualLabel ? ` · ${actualLabel}` : null}
                                    {empLabel ? ` · ${empLabel.code}` : null}
                                  </p>
                                  {canIssue &&
                                  op.status ===
                                    WorkOrderOperationStatus.PENDING ? (
                                    <div className="flex flex-wrap items-end gap-2">
                                      <Input className="w-24"
                                        type="number"
                                        min="0"
                                        step="any"
                                        placeholder={String(op.plannedMinutes)}
                                        value={
                                          opActualMinutesById[op.id] ?? ''
                                        }
                                        onChange={(e) =>
                                          setOpActualMinutesById((prev) => ({
                                            ...prev,
                                            [op.id]: e.target.value,
                                          }))
                                        }
                                        aria-label={t(
                                          'manufacturing.workOrder.actualMinutes',
                                        )}
                                      />
                                      <NativeSelect className="w-44"
                                        value={opEmployeeIdById[op.id] ?? ''}
                                        onChange={(e) =>
                                          setOpEmployeeIdById((prev) => ({
                                            ...prev,
                                            [op.id]: e.target.value,
                                          }))
                                        }
                                      >
                                        <NativeSelectOption value="">
                                          {t(
                                            'manufacturing.workOrder.opEmployeeNone',
                                          )}
                                        </NativeSelectOption>
                                        {employees.map((emp) => (
                                          <NativeSelectOption
                                            key={emp.id}
                                            value={emp.id}
                                          >
                                            {emp.code} · {emp.name}
                                          </NativeSelectOption>
                                        ))}
                                      </NativeSelect>
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        disabled={busyId === `op-${op.id}`}
                                        onClick={() =>
                                          void onCompleteOperation(
                                            wo.id,
                                            op.id,
                                            op.plannedMinutes,
                                          )
                                        }
                                      >
                                        {t(
                                          'manufacturing.workOrder.completeOp',
                                        )}
                                      </Button>
                                    </div>
                                  ) : null}
                                  {canIssue &&
                                  op.status ===
                                    WorkOrderOperationStatus.DONE &&
                                  Number(wo.completedQuantity) <= 1e-9 &&
                                  Number(wo.scrapedQuantity ?? 0) <= 1e-9 ? (
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      className="w-fit"
                                      disabled={busyId === `op-un-${op.id}`}
                                      onClick={() =>
                                        void onUncompleteOperation(
                                          wo.id,
                                          op.id,
                                        )
                                      }
                                    >
                                      {t(
                                        'manufacturing.workOrder.uncompleteOp',
                                      )}
                                    </Button>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      <section className="flex flex-col gap-3 border-t border-border pt-4">
                        <h3 className="m-0 text-sm font-medium">
                          {t('manufacturing.workOrder.manageActions')}
                        </h3>
                        {wo.status === WorkOrderStatus.RELEASED ||
                        wo.status === WorkOrderStatus.PENDING_APPROVAL ? (
                          <div className="form-actions">
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${wo.id}`}
                              onClick={() =>
                                setPendingWoConfirm({
                                  id: wo.id,
                                  action: 'cancel',
                                })
                              }
                            >
                              {t('common.cancel')}
                            </Button>
                          </div>
                        ) : null}
                        {canIssue ? (
                          <div className="flex flex-col gap-3">
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `kit-${wo.id}`}
                                onClick={() => void checkKitStatus(wo.id)}
                              >
                                {t('manufacturing.workOrder.checkKit')}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `kit-lock-${wo.id}`}
                                onClick={() => void lockKit(wo.id)}
                              >
                                {t('manufacturing.workOrder.lockKit')}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `kit-unlock-${wo.id}`}
                                onClick={() => void unlockKit(wo.id)}
                              >
                                {t('manufacturing.workOrder.unlockKit')}
                              </Button>
                            </div>
                            <Field
                              orientation="horizontal"
                              className="w-auto items-center gap-2"
                            >
                              <Checkbox
                                id={`wo-require-kit-dialog-${wo.id}`}
                                checked={requireKitById[wo.id] === true}
                                onCheckedChange={(v) =>
                                  setRequireKitById((prev) => ({
                                    ...prev,
                                    [wo.id]: v === true,
                                  }))
                                }
                              />
                              <FieldLabel
                                htmlFor={`wo-require-kit-dialog-${wo.id}`}
                              >
                                {t('manufacturing.workOrder.requireKit')}
                              </FieldLabel>
                            </Field>
                            {wo.lines
                              .filter((line) => {
                                const rem =
                                  Math.round(
                                    (line.requiredQuantity -
                                      line.issuedQuantity) *
                                      10000,
                                  ) / 10000;
                                return (
                                  rem > 0 &&
                                  itemMap.get(line.componentItemId)
                                    ?.serialTracked === true
                                );
                              })
                              .map((line) => (
                                <Field key={`issue-sn-${line.id}`}>
                                  <FieldLabel
                                    htmlFor={`wo-issue-serials-${line.id}`}
                                  >
                                    {t('inventory.serial.codesLabel')} ·{' '}
                                    {itemMap.get(line.componentItemId)?.sku ??
                                      line.componentItemId}
                                  </FieldLabel>
                                  <Textarea
                                    id={`wo-issue-serials-${line.id}`}
                                    name={`issueSerials-${line.id}`}
                                    className="min-h-14 font-mono text-xs"
                                    value={issueSerialsByLineId[line.id] ?? ''}
                                    onChange={(e) =>
                                      setIssueSerialsByLineId((prev) => ({
                                        ...prev,
                                        [line.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={t(
                                      'inventory.serial.codesPlaceholder',
                                    )}
                                  />
                                </Field>
                              ))}
                            <Button
                              type="button"
                              variant="secondary"
                              className="w-fit"
                              disabled={busyId === `issue-${wo.id}`}
                              onClick={() =>
                                void runWoAction(wo.id, 'issue', wo)
                              }
                            >
                              {t('manufacturing.workOrder.issueRemaining')}
                            </Button>
                            {Number(wo.completedQuantity) <= 1e-9 &&
                            Number(wo.scrapedQuantity ?? 0) <= 1e-9 &&
                            wo.lines.some(
                              (line) => Number(line.issuedQuantity) > 1e-9,
                            ) ? (
                              <div className="flex flex-col gap-2">
                                {wo.lines
                                  .filter(
                                    (line) =>
                                      Number(line.issuedQuantity) > 1e-9 &&
                                      itemMap.get(line.componentItemId)
                                        ?.serialTracked === true,
                                  )
                                  .map((line) => (
                                    <Field key={`unissue-sn-${line.id}`}>
                                      <FieldLabel
                                        htmlFor={`wo-unissue-serials-${line.id}`}
                                      >
                                        {t('manufacturing.workOrder.unissueSerials')}{' '}
                                        ·{' '}
                                        {itemMap.get(line.componentItemId)
                                          ?.sku ?? line.componentItemId}
                                      </FieldLabel>
                                      <Textarea
                                        id={`wo-unissue-serials-${line.id}`}
                                        name={`unissueSerials-${line.id}`}
                                        className="min-h-14 font-mono text-xs"
                                        value={
                                          unissueSerialsByLineId[line.id] ?? ''
                                        }
                                        onChange={(e) =>
                                          setUnissueSerialsByLineId((prev) => ({
                                            ...prev,
                                            [line.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={t(
                                          'inventory.serial.codesPlaceholder',
                                        )}
                                      />
                                    </Field>
                                  ))}
                                <Button
                                  type="button"
                                  variant="secondary"
                                  className="w-fit"
                                  disabled={busyId === `unissue-${wo.id}`}
                                  onClick={() =>
                                    void runWoAction(wo.id, 'unissue', wo)
                                  }
                                >
                                  {t('manufacturing.workOrder.unissueIssued')}
                                </Button>
                              </div>
                            ) : null}
                            {kitStatusById[wo.id] ? (
                              <p className="text-muted-foreground m-0 text-xs leading-snug">
                                {kitStatusById[wo.id]!.locked
                                  ? `${t('manufacturing.workOrder.kitLockedBadge')} · `
                                  : ''}
                                {kitStatusById[wo.id]!.ready
                                  ? t('manufacturing.workOrder.kitReady')
                                  : t(
                                      'manufacturing.workOrder.kitShortDetail',
                                      {
                                        detail: kitStatusById[wo.id]!.lines
                                          .filter((line) => !line.ready)
                                          .map(
                                            (line) =>
                                              `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} −${line.shortfallQuantity}`,
                                          )
                                          .join(', '),
                                      },
                                    )}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {canComplete && remaining > 0 ? (
                          <div className="flex flex-col gap-2">
                            {pendingOps > 0 ? (
                              <span className="text-muted-foreground text-xs leading-snug">
                                {t('manufacturing.workOrder.opsMustFinish', {
                                  pending: pendingOps,
                                })}
                              </span>
                            ) : null}
                            <div className="flex flex-wrap items-end gap-2">
                              <Input className="w-28"
                                type="number"
                                min="0.0001"
                                step="any"
                                placeholder={`<=${remaining}`}
                                value={completeQtyById[wo.id] ?? ''}
                                disabled={pendingOps > 0}
                                onChange={(e) =>
                                  setCompleteQtyById((prev) => ({
                                    ...prev,
                                    [wo.id]: e.target.value,
                                  }))
                                }
                              />
                              <Button
                                type="button"
                                disabled={
                                  pendingOps > 0 ||
                                  busyId === `complete-${wo.id}`
                                }
                                onClick={() =>
                                  void runWoAction(wo.id, 'complete', wo)
                                }
                              >
                                {t('manufacturing.workOrder.complete')}
                              </Button>
                            </div>
                            {itemMap.get(wo.itemId)?.serialTracked ? (
                              <Textarea
                                name={`completeSerials-${wo.id}`}
                                className="min-h-14 font-mono text-xs"
                                value={completeSerialsById[wo.id] ?? ''}
                                disabled={pendingOps > 0}
                                onChange={(e) =>
                                  setCompleteSerialsById((prev) => ({
                                    ...prev,
                                    [wo.id]: e.target.value,
                                  }))
                                }
                                placeholder={t(
                                  'inventory.serial.codesPlaceholder',
                                )}
                              />
                            ) : null}
                            <Field
                              orientation="horizontal"
                              className="w-auto items-center gap-2"
                            >
                              <Checkbox
                                id={`wo-backflush-dialog-${wo.id}`}
                                checked={backflushById[wo.id] === true}
                                disabled={pendingOps > 0}
                                onCheckedChange={(checked) =>
                                  setBackflushById((prev) => ({
                                    ...prev,
                                    [wo.id]: checked === true,
                                  }))
                                }
                              />
                              <FieldLabel
                                htmlFor={`wo-backflush-dialog-${wo.id}`}
                              >
                                {t('manufacturing.workOrder.backflush')}
                              </FieldLabel>
                            </Field>
                          </div>
                        ) : null}
                        {canScrap && remaining > 0 ? (
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-end gap-2">
                              <Input
                                className="w-28"
                                type="number"
                                min="0.0001"
                                step="any"
                                placeholder={`<=${remaining}`}
                                value={scrapQtyById[wo.id] ?? ''}
                                onChange={(e) =>
                                  setScrapQtyById((prev) => ({
                                    ...prev,
                                    [wo.id]: e.target.value,
                                  }))
                                }
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `scrap-${wo.id}`}
                                onClick={() =>
                                  void runWoAction(wo.id, 'scrap')
                                }
                              >
                                {t('manufacturing.workOrder.scrap')}
                              </Button>
                            </div>
                            <Field
                              orientation="horizontal"
                              className="w-auto items-center gap-2"
                            >
                              <Checkbox
                                id={`wo-scrap-backflush-${wo.id}`}
                                checked={scrapBackflushById[wo.id] === true}
                                onCheckedChange={(checked) =>
                                  setScrapBackflushById((prev) => ({
                                    ...prev,
                                    [wo.id]: checked === true,
                                  }))
                                }
                              />
                              <FieldLabel htmlFor={`wo-scrap-backflush-${wo.id}`}>
                                {t('manufacturing.workOrder.backflush')}
                              </FieldLabel>
                            </Field>
                          </div>
                        ) : null}
                      </section>
                    </div>

                    <DialogFooter>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setManageWoId(null)}
                      >
                        {t('common.close')}
                      </Button>
                    </DialogFooter>
                  </>
                );
              })()
            ) : null}
          </DialogContent>
        </Dialog>

        <Pager
          page={workOrdersPage}
          totalPages={workOrdersMeta?.totalPages ?? 1}
          total={workOrdersMeta?.total ?? workOrders.length}
          busy={pageBusy === 'work-orders'}
          onChange={(page) => void loadWorkOrdersPage(page)}
        />
      </div>

      <AlertDialog
        open={pendingWoConfirm != null}
        onOpenChange={(open) => {
          if (!open) setPendingWoConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingWoConfirm?.action === 'delete'
                ? t('common.confirmDeleteTitle')
                : t('manufacturing.workOrder.confirmCancel')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingWoConfirm?.action === 'delete'
                ? t('manufacturing.workOrder.confirmDeleteDraft')
                : t('manufacturing.workOrder.confirmCancel')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.close')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                pendingWoConfirm != null &&
                busyId ===
                  `${pendingWoConfirm.action}-${pendingWoConfirm.id}`
              }
              onClick={() => {
                const pending = pendingWoConfirm;
                if (!pending) return;
                setPendingWoConfirm(null);
                void runWoAction(pending.id, pending.action);
              }}
            >
              {pendingWoConfirm?.action === 'delete'
                ? t('common.confirmDeleteAction')
                : t('common.yes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
