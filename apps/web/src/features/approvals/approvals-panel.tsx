'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ApprovalDocumentType,
  ApprovalRequestStatus,
} from '@silky/common';
import type { ApprovalRequestDto } from '@silky/contracts';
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
import { ApiError, approvalApi } from '../../lib/api';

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

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要 approval_request 权限）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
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

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await approvalApi.list({
        page: 1,
        pageSize: 50,
        status: statusFilter || undefined,
        documentType: typeFilter || undefined,
      });
      setRows(result.data);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
        setMessage(`${updated.number} 已批准（单据已激活）`);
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

  if (loading && rows.length === 0) {
    return <PageContentLoading label="加载审批列表…" />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">审批</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          交易单据单级审批：待审列表批准后自动激活（PO/采退提交、SO/销退确认预留、调拨发出、工单下达）。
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
            <TableHead>单据 ID</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>提交时间</TableHead>
            <TableHead>备注</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="text-muted-foreground">
                暂无审批单
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => {
              const pending = row.status === ApprovalRequestStatus.PENDING;
              return (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.number}</TableCell>
                  <TableCell>
                    {DOC_TYPE_LABELS[row.documentType] ?? row.documentType}
                  </TableCell>
                  <TableCell className="mono text-xs">
                    {row.documentId.slice(0, 8)}…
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
                          disabled={busyId === `approve-${row.id}`}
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
    </div>
  );
}
