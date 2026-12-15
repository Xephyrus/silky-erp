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

export function ManufacturingResourcesSection() {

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
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.create({
        code: wcCode.trim(),
        name: wcName.trim(),
        isActive: wcActive,
        laborRatePerHour: Number(wcLaborRate) || 0,
        capacityMinutesPerDay: Number(wcCapacityMinutes) || 0,
        changeoverMinutes: Number(wcChangeoverMinutes) || 0,
      });
      setMessage(t('manufacturing.workCenter.created'));
      resetWcForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateWorkCenter(event: SubmitEvent) {
    event.preventDefault();
    if (!editWcId) return;
    setBusyId(`wc-edit-${editWcId}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.update(editWcId, {
        code: editWcCode.trim(),
        name: editWcName.trim(),
        isActive: editWcActive,
        laborRatePerHour: Number(editWcLaborRate) || 0,
        capacityMinutesPerDay: Number(editWcCapacityMinutes) || 0,
        changeoverMinutes: Number(editWcChangeoverMinutes) || 0,
      });
      setMessage(t('manufacturing.workCenter.updated'));
      closeEditWc();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteWorkCenter() {
    const row = pendingDeleteWc;
    if (!row) return;
    setPendingDeleteWc(null);
    setBusyId(`wc-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.delete(row.id);
      setMessage(t('manufacturing.workCenter.deleted', { code: row.code }));
      if (editWcId === row.id) closeEditWc();
      if (coMatrixWcId === row.id) {
        setCoMatrixWcId('');
        setCoMatrixRules([]);
        resetCoRuleForm();
        closeEditCoRule();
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
  }

  function closeEditCoRule() {
    setEditCoRuleId(null);
    setEditCoFromItemId('*');
    setEditCoToItemId('*');
    setEditCoMinutes('0');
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
    closeEditCoRule();
    setError(null);
    try {
      await loadChangeoverRules(workCenterId);
    } catch (err) {
      setError(formatPanelError(err, t));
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
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.createChangeoverRule(coMatrixWcId, {
        fromItemId: coFromItemId.trim() || '*',
        toItemId: coToItemId.trim() || '*',
        minutes: Number(coMinutes) || 0,
      });
      setMessage(t('manufacturing.workCenter.changeoverRuleCreated'));
      resetCoRuleForm();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateChangeoverRule(event: SubmitEvent) {
    event.preventDefault();
    if (!coMatrixWcId || !editCoRuleId) return;
    setBusyId(`co-edit-${editCoRuleId}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.updateChangeoverRule(coMatrixWcId, editCoRuleId, {
        fromItemId: editCoFromItemId.trim() || '*',
        toItemId: editCoToItemId.trim() || '*',
        minutes: Number(editCoMinutes) || 0,
      });
      setMessage(t('manufacturing.workCenter.changeoverRuleUpdated'));
      closeEditCoRule();
      await loadChangeoverRules(coMatrixWcId);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteChangeoverRule() {
    const row = pendingDeleteCoRule;
    if (!row || !coMatrixWcId) return;
    setPendingDeleteCoRule(null);
    setBusyId(`co-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workCenterApi.deleteChangeoverRule(coMatrixWcId, row.id);
      setMessage(t('manufacturing.workCenter.changeoverRuleDeleted'));
      if (editCoRuleId === row.id) closeEditCoRule();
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
