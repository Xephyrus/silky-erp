'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApprovalDocumentType, ApprovalRequestStatus } from '@silky/common';
import type {
  ApprovalFlowDto,
  ApprovalFlowStepDto,
  ApprovalRequestDto,
  RoleDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import {
  Button,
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
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import { approvalApi, fetchMe, rbacApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const DOC_TYPE_KEYS: Record<ApprovalDocumentType, MessageKey> = {
  [ApprovalDocumentType.PURCHASE_ORDER]: 'approval.doc.PURCHASE_ORDER',
  [ApprovalDocumentType.SALES_ORDER]: 'approval.doc.SALES_ORDER',
  [ApprovalDocumentType.STOCK_TRANSFER]: 'approval.doc.STOCK_TRANSFER',
  [ApprovalDocumentType.PURCHASE_RETURN]: 'approval.doc.PURCHASE_RETURN',
  [ApprovalDocumentType.SALES_RETURN]: 'approval.doc.SALES_RETURN',
  [ApprovalDocumentType.WORK_ORDER]: 'approval.doc.WORK_ORDER',
  [ApprovalDocumentType.LEAVE_REQUEST]: 'approval.doc.LEAVE_REQUEST',
  [ApprovalDocumentType.OVERTIME_REQUEST]: 'approval.doc.OVERTIME_REQUEST',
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
  approverRoleId: string;
};

function formatAmount(value: string | null | undefined): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : value;
}

function toDraftSteps(flow: ApprovalFlowDto | null): DraftStep[] {
  if (!flow?.steps?.length) {
    return [{ stepOrder: 1, amountMin: '', approverRoleId: '' }];
  }
  return [...flow.steps]
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .map((step: ApprovalFlowStepDto) => ({
      stepOrder: step.stepOrder,
      amountMin: step.amountMin ?? '',
      approverRoleId: step.approverRoleId ?? '',
    }));
}

export function ApprovalsPanel() {
  const t = useT();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ApprovalRequestDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<ApprovalRequestStatus | ''>(
    ApprovalRequestStatus.PENDING,
  );
  const [typeFilter, setTypeFilter] = useState<ApprovalDocumentType | ''>('');
  const [decisionNote, setDecisionNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [myRoles, setMyRoles] = useState<string[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [configType, setConfigType] = useState<ApprovalDocumentType>(
    ApprovalDocumentType.SALES_ORDER,
  );
  const [draftSteps, setDraftSteps] = useState<DraftStep[]>([
    { stepOrder: 1, amountMin: '', approverRoleId: '' },
  ]);
  const [flowName, setFlowName] = useState('');
  const [flowActive, setFlowActive] = useState(true);
  const [flowBusy, setFlowBusy] = useState(false);

  const roleCodeById = useMemo(() => new Map(roles.map((r) => [r.id, r.code])), [roles]);

  const docLabel = useCallback(
    (type: ApprovalDocumentType) => t(DOC_TYPE_KEYS[type]),
    [t],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [result, me, roleRows] = await Promise.all([
        approvalApi.list({
          page: 1,
          pageSize: 50,
          status: statusFilter || undefined,
          documentType: typeFilter || undefined,
        }),
        fetchMe(),
        rbacApi.listRoles(),
      ]);
      setRows(result.items);
      setMyRoles(me.roles ?? []);
      setRoles(roleRows);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter, t]);

  const loadFlow = useCallback(
    async (documentType: ApprovalDocumentType) => {
      setFlowBusy(true);
      setError(null);
      try {
        const flow = await approvalApi.getFlow(documentType);
        setFlowName(flow?.name ?? t('approval.defaultFlowName'));
        setFlowActive(flow?.isActive ?? true);
        setDraftSteps(toDraftSteps(flow));
      } catch (err) {
        setError(formatPanelError(err, t));
      } finally {
        setFlowBusy(false);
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
    if (!row.approverRoleId) return true;
    const code = roleCodeById.get(row.approverRoleId);
    if (!code) return false;
    return myRoles.includes(code);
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
        approverRoleId: step.approverRoleId.trim() || null,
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

  if (loading && rows.length === 0) {
    return <PageContentLoading />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t('approval.pageTitle')}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t('approval.pageLede')}</p>
      </div>

      <StatusBanner error={error} message={message} />

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-40">
          <FieldLabel>{t('common.status')}</FieldLabel>
          <NativeSelect
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter((e.target.value || '') as ApprovalRequestStatus | '')
            }
          >
            {STATUS_FILTERS.map((status) => (
              <NativeSelectOption key={status || 'all'} value={status}>
                {status ? t(STATUS_KEYS[status]) : t('common.all')}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-44">
          <FieldLabel>{t('approval.documentType')}</FieldLabel>
          <NativeSelect
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter((e.target.value || '') as ApprovalDocumentType | '')
            }
          >
            <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
            {Object.values(ApprovalDocumentType).map((type) => (
              <NativeSelectOption key={type} value={type}>
                {docLabel(type)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="min-w-48 flex-1">
          <FieldLabel>{t('approval.decisionNote')}</FieldLabel>
          <Input
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder={t('approval.decisionNotePlaceholder')}
            maxLength={500}
          />
        </Field>
        <Button type="button" variant="secondary" disabled={loading} onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      {loading ? <TableSkeleton rows={6} /> : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('approval.number')}</TableHead>
            <TableHead>{t('common.type')}</TableHead>
            <TableHead>{t('approval.step')}</TableHead>
            <TableHead>{t('approval.amount')}</TableHead>
            <TableHead>{t('common.status')}</TableHead>
            <TableHead>{t('approval.submittedAt')}</TableHead>
            <TableHead>{t('approval.note')}</TableHead>
            <TableHead>{t('common.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-muted-foreground">
                {t('approval.empty')}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => {
              const pending = row.status === ApprovalRequestStatus.PENDING;
              const allowed = canApprove(row);
              const roleCode = row.approverRoleId
                ? roleCodeById.get(row.approverRoleId)
                : null;
              const roleLabel = roleCode ?? row.approverRoleId ?? '—';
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
                    {roleCode ? ` · ${roleCode}` : ''}
                  </TableCell>
                  <TableCell className="mono text-xs">
                    {formatAmount(row.documentAmount)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={row.status} />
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
                              : t('approval.requiresRoleTitle', { role: roleLabel })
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
                          variant="ghost"
                          disabled={busyId === `cancel-${row.id}`}
                          onClick={() => void runAction(row, 'cancel')}
                        >
                          {t('common.cancel')}
                        </Button>
                        {!allowed ? (
                          <span className="text-muted-foreground text-xs">
                            {t('approval.requiresRole', { role: roleLabel })}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      <section className="flex flex-col gap-3 border-t pt-6">
        <div>
          <h2 className="text-lg font-medium tracking-tight">{t('approval.flowTitle')}</h2>
          <p className="text-muted-foreground mt-1 text-sm">{t('approval.flowLede')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-44">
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
          <Field className="min-w-40 flex-1">
            <FieldLabel>{t('approval.flowName')}</FieldLabel>
            <Input
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field className="w-36">
            <FieldLabel>{t('approval.enabled')}</FieldLabel>
            <NativeSelect
              value={flowActive ? 'true' : 'false'}
              onChange={(e) => setFlowActive(e.target.value === 'true')}
            >
              <NativeSelectOption value="true">{t('common.yes')}</NativeSelectOption>
              <NativeSelectOption value="false">{t('common.no')}</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Button
            type="button"
            variant="secondary"
            disabled={flowBusy}
            onClick={() =>
              setDraftSteps((prev) => [
                ...prev,
                {
                  stepOrder: (prev[prev.length - 1]?.stepOrder ?? 0) + 1,
                  amountMin: '',
                  approverRoleId: '',
                },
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

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('approval.stepOrder')}</TableHead>
              <TableHead>{t('approval.amountMin')}</TableHead>
              <TableHead>{t('approval.approverRole')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {draftSteps.map((step, index) => (
              <TableRow key={`${step.stepOrder}-${index}`}>
                <TableCell>
                  <Input
                    className="w-20"
                    value={String(step.stepOrder)}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraftSteps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, stepOrder: Number(value) || 1 } : row,
                        ),
                      );
                    }}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="w-32"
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
                    value={step.approverRoleId}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraftSteps((prev) =>
                        prev.map((row, i) =>
                          i === index ? { ...row, approverRoleId: value } : row,
                        ),
                      );
                    }}
                  >
                    <NativeSelectOption value="">{t('approval.anyUpdater')}</NativeSelectOption>
                    {roles.map((role) => (
                      <NativeSelectOption key={role.id} value={role.id}>
                        {role.code}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={draftSteps.length <= 1}
                    onClick={() =>
                      setDraftSteps((prev) => prev.filter((_, i) => i !== index))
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
