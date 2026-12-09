'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import type {
  ApprovalFlowDto,
  ApprovalFlowStepDto,
  ApprovalRequestDto,
  RoleDto,
} from '@silky/contracts';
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
import {
  ApiError,
  approvalApi,
  fetchMe,
  rbacApi,
} from '../../lib/api';

const DOC_TYPE_LABELS: Record<ApprovalDocumentType, string> = {
  [ApprovalDocumentType.PURCHASE_ORDER]: '采购单',
  [ApprovalDocumentType.SALES_ORDER]: '销售单',
  [ApprovalDocumentType.STOCK_TRANSFER]: '库存调拨',
  [ApprovalDocumentType.PURCHASE_RETURN]: '采购退货',
  [ApprovalDocumentType.SALES_RETURN]: '销售退货',
  [ApprovalDocumentType.WORK_ORDER]: '工单',
};

const STATUS_FILTERS: Array<ApprovalRequestStatus | ''> = [
  '',
  ApprovalRequestStatus.PENDING,
  ApprovalRequestStatus.APPROVED,
  ApprovalRequestStatus.REJECTED,
  ApprovalRequestStatus.CANCELLED,
];

type DraftStep = {
  stepOrder: number;
  amountMin: string;
  approverRoleId: string;
};

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要 approval_request 权限）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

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
  const [flowName, setFlowName] = useState('默认审批流');
  const [flowActive, setFlowActive] = useState(true);
  const [flowBusy, setFlowBusy] = useState(false);

  const roleCodeById = useMemo(
    () => new Map(roles.map((r) => [r.id, r.code])),
    [roles],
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
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter]);

  const loadFlow = useCallback(async (documentType: ApprovalDocumentType) => {
    setFlowBusy(true);
    setError(null);
    try {
      const flow = await approvalApi.getFlow(documentType);
      setFlowName(flow?.name ?? '默认审批流');
      setFlowActive(flow?.isActive ?? true);
      setDraftSteps(toDraftSteps(flow));
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setFlowBusy(false);
    }
  }, []);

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
        const more =
          updated.stepOrder < updated.stepCount
            ? `（步骤 ${updated.stepOrder}/${updated.stepCount}，单据仍待下级）`
            : '（单据已激活）';
        setMessage(`${updated.number} 已批准${more}`);
      } else if (action === 'reject') {
        const updated = await approvalApi.reject(row.id, {
          decisionNote: note,
        });
        setMessage(`${updated.number} 已拒绝（单据回草稿）`);
      } else {
        if (!window.confirm(`确认取消审批单 ${row.number}？`)) return;
        const updated = await approvalApi.cancel(row.id, {
          decisionNote: note,
        });
        setMessage(`${updated.number} 已取消`);
      }
      setDecisionNote('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        name: flowName.trim() || '默认审批流',
        isActive: flowActive,
        steps,
      });
      setDraftSteps(toDraftSteps(saved));
      setMessage(
        `${DOC_TYPE_LABELS[configType]} 审批流已保存（${saved.steps.length} 步）`,
      );
    } catch (err) {
      setError(errMessage(err));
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
        <h1 className="text-xl font-semibold tracking-tight">审批</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          交易单据多步审批：可按金额阈值与角色配置步骤；末步批准后自动激活单据。
        </p>
      </div>

      <StatusBanner error={error} message={message} />

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-40">
          <FieldLabel>状态</FieldLabel>
          <NativeSelect
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter((e.target.value || '') as ApprovalRequestStatus | '')
            }
          >
            {STATUS_FILTERS.map((status) => (
              <NativeSelectOption key={status || 'all'} value={status}>
                {status || '全部'}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-44">
          <FieldLabel>单据类型</FieldLabel>
          <NativeSelect
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter((e.target.value || '') as ApprovalDocumentType | '')
            }
          >
            <NativeSelectOption value="">全部</NativeSelectOption>
            {Object.values(ApprovalDocumentType).map((type) => (
              <NativeSelectOption key={type} value={type}>
                {DOC_TYPE_LABELS[type]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="min-w-[12rem] flex-1">
          <FieldLabel>审批备注（可选）</FieldLabel>
          <Input
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder="批准/拒绝时写入 decisionNote"
            maxLength={500}
          />
        </Field>
        <Button
          type="button"
          variant="secondary"
          disabled={loading}
          onClick={() => void refresh()}
        >
          刷新
        </Button>
      </div>

      {loading ? <TableSkeleton rows={6} /> : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>单号</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>步骤</TableHead>
            <TableHead>金额</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>提交时间</TableHead>
            <TableHead>备注</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-muted-foreground">
                暂无审批单
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => {
              const pending = row.status === ApprovalRequestStatus.PENDING;
              const allowed = canApprove(row);
              const roleCode = row.approverRoleId
                ? roleCodeById.get(row.approverRoleId)
                : null;
              return (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.number}</TableCell>
                  <TableCell>
                    {DOC_TYPE_LABELS[row.documentType] ?? row.documentType}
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
                  <TableCell className="max-w-[12rem] truncate text-xs">
                    {row.decisionNote || row.comment || '—'}
                  </TableCell>
                  <TableCell>
                    {pending ? (
                      <div className="form-actions flex-wrap">
                        <Button
                          type="button"
                          disabled={
                            busyId === `approve-${row.id}` || !allowed
                          }
                          title={
                            allowed
                              ? undefined
                              : `需要角色 ${roleCode ?? row.approverRoleId}`
                          }
                          onClick={() => void runAction(row, 'approve')}
                        >
                          批准
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `reject-${row.id}`}
                          onClick={() => void runAction(row, 'reject')}
                        >
                          拒绝
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={busyId === `cancel-${row.id}`}
                          onClick={() => void runAction(row, 'cancel')}
                        >
                          取消
                        </Button>
                        {!allowed ? (
                          <span className="text-muted-foreground text-xs">
                            需角色 {roleCode ?? '—'}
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
          <h2 className="text-lg font-medium tracking-tight">审批流配置</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            按单据类型配置有序步骤；金额下限为空表示始终适用；审批角色为空表示任意有
            approval_request:update 的用户可批。需要 manage 权限保存。
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field className="w-44">
            <FieldLabel>配置类型</FieldLabel>
            <NativeSelect
              value={configType}
              onChange={(e) =>
                setConfigType(e.target.value as ApprovalDocumentType)
              }
            >
              {Object.values(ApprovalDocumentType).map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {DOC_TYPE_LABELS[type]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field className="min-w-[10rem] flex-1">
            <FieldLabel>流名称</FieldLabel>
            <Input
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field className="w-36">
            <FieldLabel>启用</FieldLabel>
            <NativeSelect
              value={flowActive ? 'true' : 'false'}
              onChange={(e) => setFlowActive(e.target.value === 'true')}
            >
              <NativeSelectOption value="true">是</NativeSelectOption>
              <NativeSelectOption value="false">否</NativeSelectOption>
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
            加步骤
          </Button>
          <Button
            type="button"
            disabled={flowBusy || draftSteps.length === 0}
            onClick={() => void saveFlow()}
          >
            保存流
          </Button>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>顺序</TableHead>
              <TableHead>金额下限</TableHead>
              <TableHead>审批角色</TableHead>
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
                    className="w-32"
                    value={step.amountMin}
                    placeholder="空=始终"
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
                          i === index
                            ? { ...row, approverRoleId: value }
                            : row,
                        ),
                      );
                    }}
                  >
                    <NativeSelectOption value="">任意可更新者</NativeSelectOption>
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
                      setDraftSteps((prev) =>
                        prev.filter((_, i) => i !== index),
                      )
                    }
                  >
                    删除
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
