'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
  ApprovalStepDecisionMode,
} from '@silky/common';
import type {
  ApprovalFlowDto,
  ApprovalFlowStepDto,
  ApprovalRequestDto,
  PageMeta,
  RoleDto,
  UserDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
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
import { PageHeaderHeading } from '../../components/console-icons';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { approvalApi, fetchMe, rbacApi, usersApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const DOC_TYPE_KEYS: Record<ApprovalDocumentType, MessageKey> = {
  [ApprovalDocumentType.PURCHASE_ORDER]: 'approval.doc.PURCHASE_ORDER',
  [ApprovalDocumentType.SALES_ORDER]: 'approval.doc.SALES_ORDER',
  [ApprovalDocumentType.STOCK_TRANSFER]: 'approval.doc.STOCK_TRANSFER',
  [ApprovalDocumentType.PURCHASE_RETURN]: 'approval.doc.PURCHASE_RETURN',
  [ApprovalDocumentType.SALES_RETURN]: 'approval.doc.SALES_RETURN',
  [ApprovalDocumentType.WORK_ORDER]: 'approval.doc.WORK_ORDER',
  [ApprovalDocumentType.SUBCONTRACT_ORDER]: 'approval.doc.SUBCONTRACT_ORDER',
  [ApprovalDocumentType.LEAVE_REQUEST]: 'approval.doc.LEAVE_REQUEST',
  [ApprovalDocumentType.OVERTIME_REQUEST]: 'approval.doc.OVERTIME_REQUEST',
  [ApprovalDocumentType.GL_JOURNAL]: 'approval.doc.GL_JOURNAL',
  [ApprovalDocumentType.SALES_INVOICE]: 'approval.doc.SALES_INVOICE',
  [ApprovalDocumentType.PURCHASE_INVOICE]: 'approval.doc.PURCHASE_INVOICE',
  [ApprovalDocumentType.SALES_CREDIT_NOTE]: 'approval.doc.SALES_CREDIT_NOTE',
  [ApprovalDocumentType.PURCHASE_DEBIT_NOTE]: 'approval.doc.PURCHASE_DEBIT_NOTE',
};

const STATUS_FILTERS: Array<ApprovalRequestStatus | ''> = [
  '',
  ApprovalRequestStatus.PENDING,
  ApprovalRequestStatus.APPROVED,
  ApprovalRequestStatus.REJECTED,
  ApprovalRequestStatus.CANCELLED,
];

const STATUS_KEYS: Record<ApprovalRequestStatus, MessageKey> = {
  [ApprovalRequestStatus.PENDING]: 'approval.status.PENDING',
  [ApprovalRequestStatus.APPROVED]: 'approval.status.APPROVED',
  [ApprovalRequestStatus.REJECTED]: 'approval.status.REJECTED',
  [ApprovalRequestStatus.CANCELLED]: 'approval.status.CANCELLED',
};

type DraftStep = {
  stepOrder: number;
  amountMin: string;
  approverRoleIds: string[];
  approverUserIds: string[];
  decisionMode: ApprovalStepDecisionMode;
};

function formatAmount(value: string | null | undefined): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : value;
}

function emptyDraftStep(stepOrder = 1): DraftStep {
  return {
    stepOrder,
    amountMin: '',
    approverRoleIds: [],
    approverUserIds: [],
    decisionMode: ApprovalStepDecisionMode.ANY,
  };
}

function toDraftSteps(flow: ApprovalFlowDto | null): DraftStep[] {
  if (!flow?.steps?.length) {
    return [emptyDraftStep(1)];
  }
  return [...flow.steps]
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .map((step: ApprovalFlowStepDto) => {
      const ids =
        step.approverRoleIds?.length > 0
          ? [...step.approverRoleIds]
          : step.approverRoleId
            ? [step.approverRoleId]
            : [];
      return {
        stepOrder: step.stepOrder,
        amountMin: step.amountMin ?? '',
        approverRoleIds: ids,
        approverUserIds: [...(step.approverUserIds ?? [])],
        decisionMode:
          step.decisionMode === ApprovalStepDecisionMode.ALL
            ? ApprovalStepDecisionMode.ALL
            : ApprovalStepDecisionMode.ANY,
      };
    });
}

function roleCodesLabel(
  roleIds: string[],
  roleCodeById: Map<string, string>,
): string {
  if (roleIds.length === 0) return '—';
  return roleIds.map((id) => roleCodeById.get(id) ?? id.slice(0, 8)).join('+');
}

function userLabels(
  userIds: string[],
  userLabelById: Map<string, string>,
): string {
  if (userIds.length === 0) return '—';
  return userIds
    .map((id) => userLabelById.get(id) ?? id.slice(0, 8))
    .join('+');
}

export function ApprovalsPanel() {
  const t = useT();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ApprovalRequestDto[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [statusFilter, setStatusFilter] = useState<ApprovalRequestStatus | ''>(
    ApprovalRequestStatus.PENDING,
  );
  const [typeFilter, setTypeFilter] = useState<ApprovalDocumentType | ''>('');
  const [decisionNote, setDecisionNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [myRoles, setMyRoles] = useState<string[]>([]);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [configType, setConfigType] = useState<ApprovalDocumentType>(
    ApprovalDocumentType.SALES_ORDER,
  );
  const [draftSteps, setDraftSteps] = useState<DraftStep[]>([
    emptyDraftStep(1),
  ]);
  const [flowName, setFlowName] = useState('');
  const [flowActive, setFlowActive] = useState(true);
  const [flowBusy, setFlowBusy] = useState(false);
  const flowSeqRef = useRef(0);

  const roleCodeById = useMemo(() => new Map(roles.map((r) => [r.id, r.code])), [roles]);
  const userLabelById = useMemo(
    () =>
      new Map(
        users.map((u) => [u.id, u.displayName || u.email || u.id.slice(0, 8)]),
      ),
    [users],
  );
  const activeUsers = useMemo(
    () => users.filter((u) => u.isActive),
    [users],
  );

  const docLabel = useCallback(
    (type: ApprovalDocumentType) => t(DOC_TYPE_KEYS[type]),
    [t],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [result, me] = await Promise.all([
        approvalApi.list({
          page,
          pageSize: 20,
          status: statusFilter || undefined,
          documentType: typeFilter || undefined,
        }),
        fetchMe(),
      ]);
      setRows(result.items);
      setMeta(result.meta);
      setMyRoles(me.roles ?? []);
      setMyUserId(me.id);
      // Reference data is only needed by the flow editor. A minimal approver
      // may not have role:read/user:read; that must not block the inbox.
      const [roleResult, userResult] = await Promise.allSettled([
        rbacApi.listRoles({ page: 1, pageSize: 100 }),
        usersApi.listUsers({ page: 1, pageSize: 100 }),
      ]);
      if (roleResult.status === 'fulfilled') {
        setRoles(roleResult.value.items);
      }
      if (userResult.status === 'fulfilled') {
        setUsers(userResult.value.items);
      }
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, typeFilter, t]);

  const loadFlow = useCallback(
    async (documentType: ApprovalDocumentType) => {
      const seq = ++flowSeqRef.current;
      setFlowBusy(true);
      setError(null);
      try {
        const flow = await approvalApi.getFlow(documentType);
        if (seq !== flowSeqRef.current) return;
        setFlowName(flow?.name ?? t('approval.defaultFlowName'));
        setFlowActive(flow?.isActive ?? true);
        setDraftSteps(toDraftSteps(flow));
      } catch (err) {
        if (seq !== flowSeqRef.current) return;
        setError(formatPanelError(err, t));
      } finally {
        if (seq === flowSeqRef.current) {
          setFlowBusy(false);
        }
      }
    },
    [t],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void loadFlow(configType);
  }, [configType, loadFlow]);

  function canApprove(row: ApprovalRequestDto): boolean {
    if (row.canDecide !== undefined) return row.canDecide;
    const requiredRoles =
      row.requiredRoleIds?.length > 0
        ? row.requiredRoleIds
        : row.approverRoleId
          ? [row.approverRoleId]
          : [];
    const requiredUsers = row.requiredUserIds ?? [];
    if (requiredRoles.length === 0 && requiredUsers.length === 0) return true;

    const pendingRoles =
      row.pendingRoleIds?.length > 0 ? row.pendingRoleIds : requiredRoles;
    const pendingUsers =
      row.pendingUserIds?.length > 0 ? row.pendingUserIds : requiredUsers;

    const roleOk = pendingRoles.some((id) => {
      const code = roleCodeById.get(id);
      return Boolean(code && myRoles.includes(code));
    });
    const userOk = Boolean(
      myUserId && pendingUsers.includes(myUserId),
    );
    const mode =
      row.decisionMode === ApprovalStepDecisionMode.ALL
        ? ApprovalStepDecisionMode.ALL
        : ApprovalStepDecisionMode.ANY;
    if (mode === ApprovalStepDecisionMode.ANY) {
      return roleOk || userOk;
    }
    return roleOk || userOk;
  }

  async function runAction(
    row: ApprovalRequestDto,
    action: 'approve' | 'reject' | 'cancel',
  ) {
    setBusyId(`${action}-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      const note = decisionNote.trim() || undefined;
      if (action === 'approve') {
        const updated = await approvalApi.approve(row.id, {
          decisionNote: note,
        });
        setMessage(
          updated.stepOrder < updated.stepCount
            ? t('approval.approvedWithNext', {
                number: updated.number,
                step: updated.stepOrder,
                count: updated.stepCount,
              })
            : t('approval.approvedFinal', { number: updated.number }),
        );
      } else if (action === 'reject') {
        const updated = await approvalApi.reject(row.id, {
          decisionNote: note,
        });
        setMessage(t('approval.rejected', { number: updated.number }));
      } else {
        if (!window.confirm(t('approval.confirmCancel', { number: row.number }))) {
          return;
        }
        const updated = await approvalApi.cancel(row.id, {
          decisionNote: note,
        });
        setMessage(t('approval.cancelled', { number: updated.number }));
      }
      setDecisionNote('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function saveFlow() {
    setFlowBusy(true);
    setError(null);
    setMessage(null);
    try {
      const steps = draftSteps.map((step, index) => ({
        stepOrder: Number(step.stepOrder) || index + 1,
        amountMin: step.amountMin.trim() === '' ? null : step.amountMin.trim(),
        approverRoleIds: step.approverRoleIds,
        approverUserIds: step.approverUserIds,
        decisionMode: step.decisionMode,
      }));
      const saved = await approvalApi.upsertFlow(configType, {
        name: flowName.trim() || t('approval.defaultFlowName'),
        isActive: flowActive,
        steps,
      });
      setDraftSteps(toDraftSteps(saved));
      setMessage(
        t('approval.flowSaved', {
          type: docLabel(configType),
          count: saved.steps.length,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setFlowBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/approvals">
            {t('approval.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('approval.pageLede')}</p>
        </div>
      </div>

      <StatusBanner error={error} message={message} loading={loading ? t('common.refreshing') : null} />

      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h2>{t('approval.requestsTitle')}</h2>
            <p className="status-msg">{t('approval.requestsLede')}</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {t('common.refresh')}
          </Button>
        </div>

        <div className="form-grid">
          <Field>
            <FieldLabel>{t('common.status')}</FieldLabel>
            <NativeSelect
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter((e.target.value || '') as ApprovalRequestStatus | '');
              }}
            >
              {STATUS_FILTERS.map((status) => (
                <NativeSelectOption key={status || 'all'} value={status}>
                  {status ? t(STATUS_KEYS[status]) : t('common.all')}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('approval.documentType')}</FieldLabel>
            <NativeSelect
              value={typeFilter}
              onChange={(e) => {
                setPage(1);
                setTypeFilter((e.target.value || '') as ApprovalDocumentType | '');
              }}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {Object.values(ApprovalDocumentType).map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {docLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel>{t('approval.decisionNote')}</FieldLabel>
            <Input
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              placeholder={t('approval.decisionNotePlaceholder')}
              maxLength={500}
            />
          </Field>
        </div>

        {loading && rows.length === 0 ? (
          <TableSkeleton rows={6} />
        ) : rows.length === 0 ? (
          <p className="status-msg">{t('approval.empty')}</p>
        ) : (
          <div className={loading ? 'table-busy' : undefined}>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('approval.number')}</TableHead>
                  <TableHead>{t('common.type')}</TableHead>
                  <TableHead>{t('approval.step')}</TableHead>
                  <TableHead className="num">{t('approval.amount')}</TableHead>
                  <TableHead>{t('common.status')}</TableHead>
                  <TableHead>{t('approval.submittedAt')}</TableHead>
                  <TableHead>{t('approval.note')}</TableHead>
                  <TableHead>{t('common.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const pending = row.status === ApprovalRequestStatus.PENDING;
                  const allowed = canApprove(row);
                  const requiredIds =
                    row.requiredRoleIds?.length > 0
                      ? row.requiredRoleIds
                      : row.approverRoleId
                        ? [row.approverRoleId]
                        : [];
                  const requiredUserIds = row.requiredUserIds ?? [];
                  const pendingIds =
                    row.pendingRoleIds?.length > 0
                      ? row.pendingRoleIds
                      : requiredIds;
                  const pendingUserIds =
                    row.pendingUserIds?.length > 0
                      ? row.pendingUserIds
                      : requiredUserIds;
                  const mode =
                    row.decisionMode === ApprovalStepDecisionMode.ALL
                      ? ApprovalStepDecisionMode.ALL
                      : ApprovalStepDecisionMode.ANY;
                  const roleLabel = roleCodesLabel(pendingIds, roleCodeById);
                  const userLabel = userLabels(pendingUserIds, userLabelById);
                  const partyLabel = [
                    pendingIds.length > 0 ? roleLabel : null,
                    pendingUserIds.length > 0 ? userLabel : null,
                  ]
                    .filter(Boolean)
                    .join(' / ');
                  const modeLabel =
                    mode === ApprovalStepDecisionMode.ALL
                      ? t('approval.mode.ALL')
                      : t('approval.mode.ANY');
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="mono">{row.number}</TableCell>
                      <TableCell>
                        {DOC_TYPE_KEYS[row.documentType]
                          ? docLabel(row.documentType)
                          : row.documentType}
                      </TableCell>
                      <TableCell className="mono text-xs">
                        {row.stepOrder}/{row.stepCount}
                        {requiredIds.length > 0 || requiredUserIds.length > 0
                          ? ` · ${modeLabel} · ${partyLabel}`
                          : ''}
                      </TableCell>
                      <TableCell className="num">
                        {formatAmount(row.documentAmount)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={row.status}
                          label={t(STATUS_KEYS[row.status])}
                        />
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.submittedAt.replace('T', ' ').slice(0, 19)}
                      </TableCell>
                      <TableCell className="max-w-48 truncate text-xs">
                        {row.decisionNote || row.comment || '—'}
                      </TableCell>
                      <TableCell>
                        {pending ? (
                          <div className="form-actions flex-wrap">
                            <Button
                              type="button"
                              disabled={busyId === `approve-${row.id}` || !allowed}
                              title={
                                allowed
                                  ? undefined
                                  : t('approval.requiresPartyTitle', {
                                      party: partyLabel,
                                    })
                              }
                              onClick={() => void runAction(row, 'approve')}
                            >
                              {t('approval.approve')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `reject-${row.id}`}
                              onClick={() => void runAction(row, 'reject')}
                            >
                              {t('approval.reject')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `cancel-${row.id}`}
                              onClick={() => void runAction(row, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                            {!allowed ? (
                              <span className="text-muted-foreground text-xs">
                                {t('approval.requiresParty', {
                                  party: partyLabel,
                                })}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pager
              page={page}
              totalPages={meta?.totalPages ?? 1}
              total={meta?.total ?? rows.length}
              busy={loading}
              onChange={setPage}
            />
          </div>
        )}
      </section>

      <section className="panel">
        <div>
          <h2>{t('approval.flowTitle')}</h2>
          <p className="status-msg mt-1">{t('approval.flowLede')}</p>
        </div>
        <div className="form-grid">
          <Field>
            <FieldLabel>{t('approval.configType')}</FieldLabel>
            <NativeSelect
              value={configType}
              onChange={(e) => setConfigType(e.target.value as ApprovalDocumentType)}
            >
              {Object.values(ApprovalDocumentType).map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {docLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel>{t('approval.flowName')}</FieldLabel>
            <Input
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field>
            <FieldLabel>{t('approval.enabled')}</FieldLabel>
            <NativeSelect
              value={flowActive ? 'true' : 'false'}
              onChange={(e) => setFlowActive(e.target.value === 'true')}
            >
              <NativeSelectOption value="true">{t('common.yes')}</NativeSelectOption>
              <NativeSelectOption value="false">{t('common.no')}</NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
        <div className="form-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={flowBusy}
            onClick={() =>
              setDraftSteps((prev) => [
                ...prev,
                emptyDraftStep((prev[prev.length - 1]?.stepOrder ?? 0) + 1),
              ])
            }
          >
            {t('approval.addStep')}
          </Button>
          <Button
            type="button"
            disabled={flowBusy || draftSteps.length === 0}
            onClick={() => void saveFlow()}
          >
            {t('approval.saveFlow')}
          </Button>
        </div>

        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('approval.stepOrder')}</TableHead>
              <TableHead>{t('approval.amountMin')}</TableHead>
              <TableHead>{t('approval.decisionMode')}</TableHead>
              <TableHead>{t('approval.approverRoles')}</TableHead>
              <TableHead>{t('approval.approverUsers')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {draftSteps.map((step, index) => (
              <TableRow key={`${step.stepOrder}-${index}`}>
                <TableCell>
                  <Input
                    className="field w-24"
                    value={String(step.stepOrder)}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraftSteps((prev) =>
                        prev.map((row, i) =>
                          i === index
                            ? { ...row, stepOrder: Number(value) || 1 }
                            : row,
                        ),
                      );
                    }}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="field w-32"
                    value={step.amountMin}
                    placeholder={t('approval.amountMinPlaceholder')}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraftSteps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, amountMin: value } : row,
                        ),
                      );
                    }}
                  />
                </TableCell>
                <TableCell>
                  <NativeSelect
                    value={step.decisionMode}
                    onChange={(e) => {
                      const value =
                        e.target.value === ApprovalStepDecisionMode.ALL
                          ? ApprovalStepDecisionMode.ALL
                          : ApprovalStepDecisionMode.ANY;
                      setDraftSteps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, decisionMode: value } : row,
                        ),
                      );
                    }}
                  >
                    <NativeSelectOption value={ApprovalStepDecisionMode.ANY}>
                      {t('approval.mode.ANY')}
                    </NativeSelectOption>
                    <NativeSelectOption value={ApprovalStepDecisionMode.ALL}>
                      {t('approval.mode.ALL')}
                    </NativeSelectOption>
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <div className="flex max-w-xs flex-col gap-1">
                    <span className="status-msg text-xs">
                      {step.approverRoleIds.length === 0 &&
                      step.approverUserIds.length === 0
                        ? t('approval.anyUpdater')
                        : null}
                    </span>
                    {roles.map((role) => {
                      const checked = step.approverRoleIds.includes(role.id);
                      return (
                        <label
                          key={role.id}
                          className="flex items-center gap-2 text-sm"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(v) => {
                              const on = v === true;
                              setDraftSteps((prev) =>
                                prev.map((row, i) => {
                                  if (i !== index) return row;
                                  const next = on
                                    ? [...row.approverRoleIds, role.id]
                                    : row.approverRoleIds.filter(
                                        (id) => id !== role.id,
                                      );
                                  return {
                                    ...row,
                                    approverRoleIds: [...new Set(next)],
                                  };
                                }),
                              );
                            }}
                          />
                          {role.code}
                        </label>
                      );
                    })}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex max-h-40 max-w-xs flex-col gap-1 overflow-y-auto">
                    {activeUsers.map((user) => {
                      const checked = step.approverUserIds.includes(user.id);
                      return (
                        <label
                          key={user.id}
                          className="flex items-center gap-2 text-sm"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(v) => {
                              const on = v === true;
                              setDraftSteps((prev) =>
                                prev.map((row, i) => {
                                  if (i !== index) return row;
                                  const next = on
                                    ? [...row.approverUserIds, user.id]
                                    : row.approverUserIds.filter(
                                        (id) => id !== user.id,
                                      );
                                  return {
                                    ...row,
                                    approverUserIds: [...new Set(next)],
                                  };
                                }),
                              );
                            }}
                          />
                          <span className="truncate">
                            {user.displayName || user.email}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={draftSteps.length <= 1}
                    onClick={() =>
                      setDraftSteps((prev) =>
                        prev.filter((_, i) => i !== index),
                      )
                    }
                  >
                    {t('common.delete')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
