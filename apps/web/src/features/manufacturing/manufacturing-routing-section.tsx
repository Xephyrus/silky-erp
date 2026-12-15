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

type BomLineDraft = { componentItemId: string; quantity: string };
type RoutingOpDraft = {
  sequence: string;
  workCenterId: string;
  name: string;
  setupMinutes: string;
  runMinutesPerUnit: string;
};

export function ManufacturingRoutingSection() {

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
  const [editRtId, setEditRtId] = useState<string | null>(null);
  const [editRtCode, setEditRtCode] = useState('');
  const [editRtName, setEditRtName] = useState('');
  const [editRtItemId, setEditRtItemId] = useState('');
  const [editRtActive, setEditRtActive] = useState(true);
  const [editRtOps, setEditRtOps] = useState<RoutingOpDraft[]>([
    {
      sequence: '10',
      workCenterId: '',
      name: '',
      setupMinutes: '0',
      runMinutesPerUnit: '0',
    },
  ]);
  const [pendingDeleteRt, setPendingDeleteRt] = useState<RoutingDto | null>(
    null,
  );

  const [woBomId, setWoBomId] = useState('');
  const [woDueDate, setWoDueDate] = useState('');
  const [woWarehouseId, setWoWarehouseId] = useState('');
  const [woPlannedQty, setWoPlannedQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  /** Encoded as `${salesOrderId}::${salesOrderLineId}` or empty. */
  const [woPegKey, setWoPegKey] = useState('');
  const [firmSalesOrders, setFirmSalesOrders] = useState<SalesOrderDto[]>([]);
  const [completeQtyById, setCompleteQtyById] = useState<Record<string, string>>({});
  const [backflushById, setBackflushById] = useState<Record<string, boolean>>({});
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
  }

  function closeEditRt() {
    setEditRtId(null);
    setEditRtCode('');
    setEditRtName('');
    setEditRtItemId('');
    setEditRtActive(true);
    setEditRtOps([
      {
        sequence: '10',
        workCenterId: '',
        name: '',
        setupMinutes: '0',
        runMinutesPerUnit: '0',
      },
    ]);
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

  async function onCreateRouting(event: SubmitEvent) {
    event.preventDefault();
    setBusyId('create-rt');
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
      await routingApi.create({
        code: rtCode.trim(),
        name: rtName.trim(),
        itemId: rtItemId,
        isActive: rtActive,
        operations,
      });
      setMessage(t('manufacturing.routing.created'));
      resetRtForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateRouting(event: SubmitEvent) {
    event.preventDefault();
    if (!editRtId) return;
    setBusyId(`rt-edit-${editRtId}`);
    setError(null);
    setMessage(null);
    try {
      const operations = editRtOps
        .filter((op) => op.workCenterId && op.name.trim())
        .map((op) => ({
          sequence: Number(op.sequence),
          workCenterId: op.workCenterId,
          name: op.name.trim(),
          setupMinutes: Number(op.setupMinutes) || 0,
          runMinutesPerUnit: Number(op.runMinutesPerUnit) || 0,
        }));
      await routingApi.update(editRtId, {
        code: editRtCode.trim(),
        name: editRtName.trim(),
        itemId: editRtItemId,
        isActive: editRtActive,
        operations,
      });
      setMessage(t('manufacturing.routing.updated'));
      closeEditRt();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteRouting() {
    const row = pendingDeleteRt;
    if (!row) return;
    setPendingDeleteRt(null);
    setBusyId(`rt-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await routingApi.delete(row.id);
      setMessage(t('manufacturing.routing.deleted', { code: row.code }));
      if (editRtId === row.id) closeEditRt();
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
    action: 'submit' | 'issue' | 'complete' | 'cancel' | 'delete',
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
        const lines = wo.lines
          .map((line) => ({
            workOrderLineId: line.id,
            quantity: Math.round((line.requiredQuantity - line.issuedQuantity) * 10000) / 10000,
          }))
          .filter((line) => line.quantity > 0);
        if (lines.length === 0) {
          throw new Error(t('manufacturing.workOrder.noIssuable'));
        }
        const updated = await workOrderApi.issue(id, {
          lines,
          requireKit: requireKitById[id] === true,
        });
        setMessage(t('manufacturing.workOrder.issued', { number: updated.number }));
      } else if (action === 'complete') {
        const raw = completeQtyById[id] ?? '';
        const quantity = Number(raw);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(t('manufacturing.workOrder.completeQtyRequired'));
        }
        const backflush = backflushById[id] === true;
        const updated = await workOrderApi.complete(id, { quantity, backflush });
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
        setBackflushById((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else if (action === 'cancel') {
        if (!window.confirm(t('manufacturing.workOrder.confirmCancel'))) return;
        const updated = await workOrderApi.cancel(id);
        setMessage(t('inventory.docCancelled', { number: updated.number }));
      } else {
        if (!window.confirm(t('manufacturing.workOrder.confirmDeleteDraft')))
          return;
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
        {routings.length === 0 ? (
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
                    {row.isActive ? t('common.active') : t('common.inactive')}
                  </TableCell>
                  <TableCell>
                    {row.operations
                      .map(
                        (op) =>
                          `${op.sequence}:${op.name}@${liveWorkCenters.find((wc) => wc.id === op.workCenterId)?.code ?? op.workCenterId}`,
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
          busy={pageBusy === 'routings'}
          onChange={(page) => void loadRoutingPage(page)}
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
                  <NativeSelect className="w-full"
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
                      <NativeSelect className="w-full"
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
