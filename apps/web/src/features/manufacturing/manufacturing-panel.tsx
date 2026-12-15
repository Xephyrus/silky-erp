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
  Button,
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

export function ManufacturingPanel() {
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

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <PageHeaderHeading href="/manufacturing">
              {t('manufacturing.pageTitle')}
            </PageHeaderHeading>
            <p className="lede">{t('manufacturing.pageLedeShort')}</p>
          </div>
        </div>
        <StatusBanner
          error={error}
          message={message}
          loading={t('manufacturing.loading')}
        />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/manufacturing">
            {t('manufacturing.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('manufacturing.pageLede')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? t('manufacturing.loading') : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.bom.title')}</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitBom}>
          <label>
            {t('common.encoding')}
            <Input
              className="field"
              value={bomCode}
              onChange={(e) => setBomCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              className="field"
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
              className="field"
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

          <div className="col-span-full space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">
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
                    className="field"
                    type="number"
                    min="0.0001"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setBomLines((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, quantity: e.target.value } : row,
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

          <div className="form-actions col-span-full">
            <Button
              type="submit"
              disabled={
                busyId === 'create-bom' ||
                (editingBomId != null && busyId === `bom-edit-${editingBomId}`)
              }
            >
              {editingBomId
                ? t('manufacturing.bom.save')
                : t('manufacturing.bom.create')}
            </Button>
            {editingBomId ? (
              <Button type="button" variant="secondary" onClick={resetBomForm}>
                {t('manufacturing.bom.cancelEdit')}
              </Button>
            ) : null}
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
                <TableHead className="num">{t('manufacturing.bom.col.output')}</TableHead>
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
                        onClick={() => void onDeleteBom(row)}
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
          busy={pageBusy === 'boms'}
          onChange={(page) => void loadBomPage(page)}
        />
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.workCenter.title')}</h2>
        </div>
        <form className="form-grid mb-4" onSubmit={onSubmitWorkCenter}>
          <Field>
            <FieldLabel>{t('common.encoding')}</FieldLabel>
            <Input value={wcCode} onChange={(e) => setWcCode(e.target.value)} required />
          </Field>
          <Field>
            <FieldLabel>{t('common.name')}</FieldLabel>
            <Input value={wcName} onChange={(e) => setWcName(e.target.value)} required />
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
          <label className="flex items-center gap-2">
            <Checkbox
              checked={wcActive}
              onCheckedChange={(v) => setWcActive(v === true)}
            />
            {t('common.active')}
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busyId != null}>
              {editingWcId
                ? t('manufacturing.workCenter.save')
                : t('manufacturing.workCenter.create')}
            </Button>
            {editingWcId ? (
              <Button type="button" variant="secondary" onClick={resetWcForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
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
                        onClick={() => void onDeleteWorkCenter(row)}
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
          busy={pageBusy === 'work-centers'}
          onChange={(page) => void loadWorkCenterPage(page)}
        />
      </div>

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
            <form className="form-grid mb-4" onSubmit={onSubmitChangeoverRule}>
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
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busyId != null}>
                  {editingCoRuleId
                    ? t('manufacturing.workCenter.changeoverRuleSave')
                    : t('manufacturing.workCenter.changeoverRuleCreate')}
                </Button>
                {editingCoRuleId ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={resetCoRuleForm}
                  >
                    {t('common.cancel')}
                  </Button>
                ) : null}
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
                            onClick={() => void onDeleteChangeoverRule(row)}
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
        <p className="status-msg mb-3">{t('manufacturing.capacity.lede')}</p>
        <div className="form-grid mb-4">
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
          <label className="flex items-center gap-2">
            <Checkbox
              checked={capacityAllowSplit}
              onCheckedChange={(checked) =>
                setCapacityAllowSplit(checked === true)
              }
            />
            {t('manufacturing.capacity.allowSplit')}
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={capacityOptimizeBest}
              onCheckedChange={(checked) =>
                setCapacityOptimizeBest(checked === true)
              }
            />
            {t('manufacturing.capacity.optimizeBest')}
          </label>
          <div className="flex flex-wrap gap-2">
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

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.routing.title')}</h2>
        </div>
        <p className="status-msg mb-3">{t('manufacturing.routing.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onSubmitRouting}>
          <Field>
            <FieldLabel>{t('common.encoding')}</FieldLabel>
            <Input value={rtCode} onChange={(e) => setRtCode(e.target.value)} required />
          </Field>
          <Field>
            <FieldLabel>{t('common.name')}</FieldLabel>
            <Input value={rtName} onChange={(e) => setRtName(e.target.value)} required />
          </Field>
          <label>
            {t('manufacturing.finished')}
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
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={rtActive}
              onCheckedChange={(v) => setRtActive(v === true)}
            />
            {t('manufacturing.routing.setActive')}
          </label>
          <div className="col-span-full">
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
                <label>
                  {t('manufacturing.workCenter.title')}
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
                </label>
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
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busyId != null}>
              {editingRtId
                ? t('manufacturing.routing.save')
                : t('manufacturing.routing.create')}
            </Button>
            {editingRtId ? (
              <Button type="button" variant="secondary" onClick={resetRtForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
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
                        onClick={() => void onDeleteRouting(row)}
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

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.mrp.title')}</h2>
        </div>
        <p className="status-msg mb-3">{t('manufacturing.mrp.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onRunMrp}>
          <label>
            {t('manufacturing.mrp.activeBom')}
            <NativeSelect
              className="w-full"
              value={mrpBomId}
              onChange={(e) => setMrpBomId(e.target.value)}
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
            <NativeSelect
              className="w-full"
              value={mrpWarehouseId}
              onChange={(e) => setMrpWarehouseId(e.target.value)}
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
            {t('manufacturing.mrp.demandQty')}
            <Input
              className="field"
              type="number"
              min="0.0001"
              step="any"
              value={mrpQty}
              onChange={(e) => setMrpQty(e.target.value)}
              required
            />
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'mrp-run'}>
              {t('manufacturing.mrp.runManual')}
            </Button>
          </div>
        </form>

        {mrpLines.length > 0 ? (
          <>
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.gross')}</TableHead>
                  <TableHead className="num">{t('inventory.available')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.openPo')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.net')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mrpLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                {t('inventory.vendor')}
                <NativeSelect
                  className="w-full"
                  value={mrpVendorId}
                  onChange={(e) => setMrpVendorId(e.target.value)}
                >
                  <NativeSelectOption value="">
                    {t('manufacturing.mrp.selectVendor')}
                  </NativeSelectOption>
                  {vendors.map((vendor) => (
                    <NativeSelectOption key={vendor.id} value={vendor.id}>
                      {vendor.code} · {vendor.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label>
                {t('manufacturing.mrp.unitPrice')}
                <Input
                  className="field"
                  type="number"
                  min="0"
                  step="any"
                  value={mrpUnitPrice}
                  onChange={(e) => setMrpUnitPrice(e.target.value)}
                />
              </label>
              <div className="form-actions col-span-full">
                <Button
                  type="button"
                  disabled={busyId === 'mrp-po' || mrpNetLines.length === 0}
                  onClick={() => void onCreateMrpPo()}
                >
                  {t('manufacturing.mrp.createDraftPo', {
                    n: mrpNetLines.length,
                  })}
                </Button>
              </div>
            </div>
          </>
        ) : null}

        <h3 className="mb-2 mt-6 text-sm font-medium">
          {t('manufacturing.mrp.demandDrivenTitle')}
        </h3>
        <form className="form-grid mb-4" onSubmit={onRunDemandMrp}>
          <label>
            {t('inventory.warehouse')}
            <NativeSelect
              className="w-full"
              value={demandWarehouseId}
              onChange={(e) => setDemandWarehouseId(e.target.value)}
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
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-wo"
              checked={demandIncludeWo}
              onCheckedChange={(checked) => setDemandIncludeWo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-wo">
              {t('manufacturing.mrp.includeOpenWo')}
            </FieldLabel>
          </Field>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="demand-include-so"
              checked={demandIncludeSo}
              onCheckedChange={(checked) => setDemandIncludeSo(checked === true)}
            />
            <FieldLabel htmlFor="demand-include-so">
              {t('manufacturing.mrp.includeOpenSo')}
            </FieldLabel>
          </Field>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'demand-mrp-run'}>
              {t('manufacturing.mrp.runDemand')}
            </Button>
          </div>
        </form>

        {demandLines.length > 0 ? (
          <>
            {demandMeta ? (
              <p className="status-msg mb-2">
                {t('manufacturing.mrp.demandSourceMeta', {
                  wo: demandMeta.workOrderCount,
                  so: demandMeta.salesOrderCount,
                })}
              </p>
            ) : null}
            <Table className="table mb-4">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.item')}</TableHead>
                  <TableHead>{t('common.type')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.gross')}</TableHead>
                  <TableHead className="num">{t('inventory.available')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.openPo')}</TableHead>
                  <TableHead className="num">{t('manufacturing.mrp.net')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {demandLines.map((line) => (
                  <TableRow key={line.itemId}>
                    <TableCell>
                      {line.sku} · {line.name}
                    </TableCell>
                    <TableCell>
                      {line.hasActiveBom
                        ? t('manufacturing.mrp.make')
                        : t('manufacturing.mrp.buy')}
                    </TableCell>
                    <TableCell className="num">{line.grossQuantity}</TableCell>
                    <TableCell className="num">{line.availableQuantity}</TableCell>
                    <TableCell className="num">
                      {line.openPurchaseQuantity}
                    </TableCell>
                    <TableCell className="num">{line.netQuantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="form-grid">
              <label>
                {t('inventory.vendor')}
                <NativeSelect
                  className="w-full"
                  value={demandVendorId}
                  onChange={(e) => setDemandVendorId(e.target.value)}
                >
                  <NativeSelectOption value="">
                    {t('manufacturing.mrp.selectVendor')}
                  </NativeSelectOption>
                  {vendors.map((vendor) => (
                    <NativeSelectOption key={vendor.id} value={vendor.id}>
                      {vendor.code} · {vendor.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label>
                {t('manufacturing.mrp.unitPrice')}
                <Input
                  className="field"
                  type="number"
                  min="0"
                  step="any"
                  value={demandUnitPrice}
                  onChange={(e) => setDemandUnitPrice(e.target.value)}
                />
              </label>
              <div className="form-actions col-span-full">
                <Button
                  type="button"
                  disabled={
                    busyId === 'demand-mrp-po' || demandBuyLines.length === 0
                  }
                  onClick={() => void onCreateDemandMrpPo()}
                >
                  {t('manufacturing.mrp.createDemandDraftPo', {
                    n: demandBuyLines.length,
                  })}
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('manufacturing.workOrder.title')}</h2>
        </div>

        <form className="form-grid mb-4" onSubmit={onSubmitWorkOrder}>
          <label>
            {t('manufacturing.bom.title')}
            <NativeSelect
              className="w-full"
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
            <NativeSelect
              className="w-full"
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
              className="field"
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
              className="field"
              type="date"
              value={woDueDate}
              onChange={(e) => setWoDueDate(e.target.value)}
            />
          </label>
          <label>
            {t('manufacturing.workOrder.pegSoLine')}
            <NativeSelect
              className="w-full"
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
              className="field"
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
                const canComplete = canIssue;
                const pendingOps = (wo.operations ?? []).filter(
                  (op) => op.status === WorkOrderOperationStatus.PENDING,
                ).length;
                const remaining = Math.round(
                  (wo.plannedQuantity - wo.completedQuantity) * 10000,
                ) / 10000;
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
                      {Number(wo.wipAmount ?? 0)}
                    </TableCell>
                    <TableCell>
                      {wo.lines
                        .map(
                          (line) =>
                            `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} ${line.issuedQuantity}/${line.requiredQuantity}`,
                        )
                        .join('; ')}
                    </TableCell>
                    <TableCell>
                      {(wo.operations ?? []).length === 0 ? (
                        '—'
                      ) : (
                        <div className="flex flex-col gap-1">
                          {(wo.operations ?? []).map((op) => {
                            const empLabel = op.employeeId
                              ? employees.find((e) => e.id === op.employeeId)
                              : null;
                            return (
                              <div
                                key={op.id}
                                className="flex flex-col gap-1"
                              >
                                <span>
                                  {op.sequence}:{op.name}@{op.workCenterCode}{' '}
                                  {op.plannedMinutes}m / {op.laborAmount} [
                                  {op.status}]
                                  {op.scheduledDate
                                    ? ` · ${t('manufacturing.workOrder.scheduledShort', {
                                        date:
                                          op.scheduledEndDate &&
                                          op.scheduledEndDate !== op.scheduledDate
                                            ? `${op.scheduledDate}→${op.scheduledEndDate}`
                                            : op.scheduledDate,
                                      })}`
                                    : null}
                                  {op.status ===
                                    WorkOrderOperationStatus.DONE &&
                                  op.actualMinutes != null
                                    ? ` · ${t('manufacturing.workOrder.actualShort', { minutes: op.actualMinutes })}`
                                    : null}
                                  {empLabel
                                    ? ` · ${empLabel.code}`
                                    : null}
                                </span>
                                {canIssue &&
                                op.status ===
                                  WorkOrderOperationStatus.PENDING ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Input
                                      className="field w-24"
                                      type="number"
                                      min="0"
                                      step="any"
                                      placeholder={String(op.plannedMinutes)}
                                      value={opActualMinutesById[op.id] ?? ''}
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
                                    <NativeSelect
                                      className="w-40"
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
                                      {t('manufacturing.workOrder.completeOp')}
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-2">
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
                                onClick={() => void runWoAction(wo.id, 'cancel')}
                              >
                                {t('common.cancel')}
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `delete-${wo.id}`}
                                onClick={() => void runWoAction(wo.id, 'delete')}
                              >
                                {t('common.delete')}
                              </Button>
                            </>
                          ) : null}
                          {wo.status === WorkOrderStatus.PENDING_APPROVAL ||
                          wo.status === WorkOrderStatus.RELEASED ? (
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${wo.id}`}
                              onClick={() => void runWoAction(wo.id, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          ) : null}
                          {canIssue ? (
                            <>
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
                              <label className="flex items-center gap-2 text-sm">
                                <Checkbox
                                  checked={requireKitById[wo.id] === true}
                                  onCheckedChange={(v) =>
                                    setRequireKitById((prev) => ({
                                      ...prev,
                                      [wo.id]: v === true,
                                    }))
                                  }
                                />
                                {t('manufacturing.workOrder.requireKit')}
                              </label>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busyId === `issue-${wo.id}`}
                                onClick={() =>
                                  void runWoAction(wo.id, 'issue', wo)
                                }
                              >
                                {t('manufacturing.workOrder.issueRemaining')}
                              </Button>
                            </>
                          ) : null}
                        </div>
                        {kitStatusById[wo.id] ? (
                          <p className="text-muted-foreground text-sm">
                            {kitStatusById[wo.id]!.locked
                              ? `${t('manufacturing.workOrder.kitLockedBadge')} · `
                              : ''}
                            {kitStatusById[wo.id]!.ready
                              ? t('manufacturing.workOrder.kitReady')
                              : t('manufacturing.workOrder.kitShortDetail', {
                                  detail: kitStatusById[wo.id]!.lines
                                    .filter((line) => !line.ready)
                                    .map(
                                      (line) =>
                                        `${itemMap.get(line.componentItemId)?.sku ?? line.componentItemId} −${line.shortfallQuantity}`,
                                    )
                                    .join(', '),
                                })}
                          </p>
                        ) : null}
                        {canComplete && remaining > 0 ? (
                          <div className="flex flex-col gap-2">
                            {pendingOps > 0 ? (
                              <span className="text-muted-foreground text-sm">
                                {t('manufacturing.workOrder.opsMustFinish', {
                                  pending: pendingOps,
                                })}
                              </span>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                className="field w-28"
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
                                  void runWoAction(wo.id, 'complete')
                                }
                              >
                                {t('manufacturing.workOrder.complete')}
                              </Button>
                            </div>
                            <Field
                              orientation="horizontal"
                              className="w-auto items-center gap-2"
                            >
                              <Checkbox
                                id={`wo-backflush-${wo.id}`}
                                checked={backflushById[wo.id] === true}
                                disabled={pendingOps > 0}
                                onCheckedChange={(checked) =>
                                  setBackflushById((prev) => ({
                                    ...prev,
                                    [wo.id]: checked === true,
                                  }))
                                }
                              />
                              <FieldLabel htmlFor={`wo-backflush-${wo.id}`}>
                                {t('manufacturing.workOrder.backflush')}
                              </FieldLabel>
                            </Field>
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={workOrdersPage}
          totalPages={workOrdersMeta?.totalPages ?? 1}
          total={workOrdersMeta?.total ?? workOrders.length}
          busy={pageBusy === 'work-orders'}
          onChange={(page) => void loadWorkOrdersPage(page)}
        />
      </div>
    </div>
  );
}
