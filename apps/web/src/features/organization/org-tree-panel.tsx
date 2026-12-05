'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { Badge, Button } from '@silky/ui';
import type { OrganizationDto, OrganizationType } from '@silky/contracts';
import { ApiError, organizationApi } from '../../lib/api';
import { StatusBanner } from '../../components/status-banner';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

function typeLabel(type: OrganizationType): string {
  return type === 'DEPARTMENT' ? '部门' : '组织';
}

function orgOptionLabel(org: OrganizationDto): string {
  return `${org.code} · ${org.name} · ${typeLabel(org.type)}`;
}

function sortOrgTree(rows: OrganizationDto[]): Array<OrganizationDto & { depth: number }> {
  const byParent = new Map<string | null, OrganizationDto[]>();
  for (const row of rows) {
    const key = row.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(row);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.code.localeCompare(b.code));
  }

  const result: Array<OrganizationDto & { depth: number }> = [];
  function walk(parentId: string | null, depth: number) {
    for (const row of byParent.get(parentId) ?? []) {
      result.push({ ...row, depth });
      walk(row.id, depth + 1);
    }
  }
  walk(null, 0);

  const seen = new Set(result.map((r) => r.id));
  for (const row of rows) {
    if (!seen.has(row.id)) {
      result.push({ ...row, depth: 0 });
    }
  }
  return result;
}

export function OrgTreePanel() {
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<OrganizationType>('ORGANIZATION');
  const [parentId, setParentId] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<OrganizationType>('ORGANIZATION');
  const [editParentId, setEditParentId] = useState('');

  const orgById = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  const sorted = useMemo(() => sortOrgTree(orgs), [orgs]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOrgs(await organizationApi.listOrganizations());
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function startEdit(org: OrganizationDto) {
    setEditingId(org.id);
    setEditCode(org.code);
    setEditName(org.name);
    setEditType(org.type);
    setEditParentId(org.parentId ?? '');
    setMessage(null);
    setError(null);
  }

  async function onCreate(e: SubmitEvent) {
    e.preventDefault();
    if (type === 'DEPARTMENT' && !parentId) {
      setError('部门必须选择父级');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.createOrganization({
        code: code.trim(),
        name: name.trim(),
        type,
        parentId: parentId || null,
      });
      setCode('');
      setName('');
      setType('ORGANIZATION');
      setParentId('');
      setMessage(type === 'DEPARTMENT' ? '部门已创建' : '组织已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onUpdate(e: SubmitEvent) {
    e.preventDefault();
    if (!editingId) return;
    if (editType === 'DEPARTMENT' && !editParentId) {
      setError('部门必须选择父级');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.updateOrganization(editingId, {
        code: editCode.trim(),
        name: editName.trim(),
        type: editType,
        parentId: editParentId || null,
      });
      setEditingId(null);
      setMessage('节点已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(org: OrganizationDto) {
    const label = typeLabel(org.type);
    const ok = window.confirm(
      `确认删除${label} ${org.code}？有子节点或已挂用户时会被拒绝。`,
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.deleteOrganization(org.id);
      if (editingId === org.id) setEditingId(null);
      setMessage(`${label}已删除`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const createParentRequired = type === 'DEPARTMENT';
  const editParentRequired = editType === 'DEPARTMENT';
  const canCreate =
    Boolean(code.trim() && name.trim()) && (!createParentRequired || Boolean(parentId));
  const canSave =
    Boolean(editCode.trim() && editName.trim()) &&
    (!editParentRequired || Boolean(editParentId));

  return (
    <section className="panel mb-6">
      <h2>组织树</h2>
      <p className="text-muted-foreground m-0">
        组织与部门共用一棵树；部门必须挂在父节点下。删除前需无子节点且无用户挂靠。
      </p>
      <StatusBanner error={error} message={message} loading={loading} />

      <table className="table">
        <thead>
          <tr>
            <th>code</th>
            <th>名称</th>
            <th>类型</th>
            <th>父级</th>
            <th>id</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((org) => {
            const parent = org.parentId ? orgById.get(org.parentId) : null;
            return (
              <tr key={org.id}>
                <td
                  className="mono"
                  style={{ paddingLeft: `${0.75 + org.depth * 1.25}rem` }}
                >
                  {org.code}
                </td>
                <td>{org.name}</td>
                <td>
                  <Badge variant={org.type === 'DEPARTMENT' ? 'secondary' : 'outline'}>
                    {typeLabel(org.type)}
                  </Badge>
                </td>
                <td className="mono">{parent ? parent.code : '根'}</td>
                <td className="mono">{org.id.slice(0, 8)}</td>
                <td>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => startEdit(org)}
                    >
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void onDelete(org)}
                    >
                      删除
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
          {!loading && sorted.length === 0 ? (
            <tr>
              <td colSpan={6}>暂无组织</td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editingId ? (
        <form onSubmit={(e) => void onUpdate(e)} className="mt-4 flex flex-col gap-3">
          <h3>
            编辑节点 — <span className="mono">{orgById.get(editingId)?.code ?? editingId}</span>
          </h3>
          <label className="flex flex-col gap-1.5 text-sm">
            <span>类型</span>
            <select
              className="field"
              value={editType}
              onChange={(e) => setEditType(e.target.value as OrganizationType)}
            >
              <option value="ORGANIZATION">组织</option>
              <option value="DEPARTMENT">部门</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span>code</span>
            <input
              className="field mono"
              value={editCode}
              onChange={(e) => setEditCode(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span>名称</span>
            <input
              className="field"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span>{editParentRequired ? '父级（必填）' : '父级（空=根）'}</span>
            <select
              className="field"
              value={editParentId}
              onChange={(e) => setEditParentId(e.target.value)}
              required={editParentRequired}
            >
              <option value="">{editParentRequired ? '请选择父级' : '根'}</option>
              {orgs
                .filter((org) => org.id !== editingId)
                .map((org) => (
                  <option key={org.id} value={org.id}>
                    {orgOptionLabel(org)}
                  </option>
                ))}
            </select>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busy || !canSave}>
              {busy ? '保存中…' : '保存'}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditingId(null)}>
              取消
            </Button>
          </div>
        </form>
      ) : null}

      <form onSubmit={(e) => void onCreate(e)} className="mt-4 flex flex-col gap-3">
        <h3>新建节点</h3>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>类型</span>
          <select
            className="field"
            value={type}
            onChange={(e) => {
              const next = e.target.value as OrganizationType;
              setType(next);
              if (next === 'DEPARTMENT' && !parentId && orgs[0]) {
                setParentId(orgs[0].id);
              }
            }}
          >
            <option value="ORGANIZATION">组织</option>
            <option value="DEPARTMENT">部门</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>code</span>
          <input
            className="field mono"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            placeholder={type === 'DEPARTMENT' ? 'eg. HQ-SALES' : 'eg. WH-EAST'}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>名称</span>
          <input
            className="field"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder={type === 'DEPARTMENT' ? '销售部' : '华东仓'}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span>{createParentRequired ? '父级（必填）' : '父级（空=根）'}</span>
          <select
            className="field"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            required={createParentRequired}
          >
            <option value="">{createParentRequired ? '请选择父级' : '根'}</option>
            {orgs.map((org) => (
              <option key={org.id} value={org.id}>
                {orgOptionLabel(org)}
              </option>
            ))}
          </select>
        </label>
        <div className="form-actions">
          <Button type="submit" disabled={busy || !canCreate}>
            {busy ? '创建中…' : type === 'DEPARTMENT' ? '创建部门' : '创建组织'}
          </Button>
        </div>
      </form>
    </section>
  );
}
