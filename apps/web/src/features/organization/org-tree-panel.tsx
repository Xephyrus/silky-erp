'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@silky/ui';
import type { OrganizationDto } from '@silky/contracts';
import { ApiError, organizationApi } from '../../lib/api';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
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
  const [parentId, setParentId] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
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
    setEditParentId(org.parentId ?? '');
    setMessage(null);
    setError(null);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.createOrganization({
        code: code.trim(),
        name: name.trim(),
        parentId: parentId || null,
      });
      setCode('');
      setName('');
      setParentId('');
      setMessage('组织已创建');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onUpdate(e: FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.updateOrganization(editingId, {
        code: editCode.trim(),
        name: editName.trim(),
        parentId: editParentId || null,
      });
      setEditingId(null);
      setMessage('组织已更新');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(org: OrganizationDto) {
    const ok = window.confirm(`确认删除组织 ${org.code}？有子节点或已挂用户时会被拒绝。`);
    if (!ok) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.deleteOrganization(org.id);
      if (editingId === org.id) setEditingId(null);
      setMessage('组织已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" style={{ marginBottom: '1.5rem' }}>
      <h2>组织树</h2>
      <p style={{ marginTop: 0 }}>创建/编辑/删除组织节点；删除前需无子节点且无用户挂靠。</p>
      {error ? <p className="status-msg error">{error}</p> : null}
      {message ? <p className="status-msg">{message}</p> : null}
      {loading ? <p className="status-msg">加载中…</p> : null}

      <table className="table">
        <thead>
          <tr>
            <th>code</th>
            <th>名称</th>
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
                <td className="mono" style={{ paddingLeft: `${0.75 + org.depth * 1.25}rem` }}>
                  {org.code}
                </td>
                <td>{org.name}</td>
                <td className="mono">{parent ? parent.code : '根'}</td>
                <td className="mono">{org.id.slice(0, 8)}</td>
                <td>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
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
              <td colSpan={5}>暂无组织</td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editingId ? (
        <form onSubmit={(e) => void onUpdate(e)} style={{ marginTop: '1rem' }}>
          <h3>
            编辑组织 — <span className="mono">{orgById.get(editingId)?.code ?? editingId}</span>
          </h3>
          <div className="field">
            <label htmlFor="edit-org-code">code</label>
            <input
              id="edit-org-code"
              className="mono"
              value={editCode}
              onChange={(e) => setEditCode(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="edit-org-name">名称</label>
            <input
              id="edit-org-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="edit-org-parent">父级（空=根）</label>
            <select
              id="edit-org-parent"
              className="field"
              value={editParentId}
              onChange={(e) => setEditParentId(e.target.value)}
            >
              <option value="">根</option>
              {orgs
                .filter((org) => org.id !== editingId)
                .map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.code} · {org.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="form-actions">
            <Button type="submit" disabled={busy || !editCode.trim() || !editName.trim()}>
              {busy ? '保存中…' : '保存'}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditingId(null)}>
              取消
            </Button>
          </div>
        </form>
      ) : null}

      <form onSubmit={(e) => void onCreate(e)} style={{ marginTop: '1rem' }}>
        <h3>新建组织</h3>
        <div className="field">
          <label htmlFor="org-code">code</label>
          <input
            id="org-code"
            className="mono"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            placeholder="eg. WH-EAST"
          />
        </div>
        <div className="field">
          <label htmlFor="org-name">名称</label>
          <input
            id="org-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="华东仓"
          />
        </div>
        <div className="field">
          <label htmlFor="org-parent">父级（空=根）</label>
          <select
            id="org-parent"
            className="field"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
          >
            <option value="">根</option>
            {orgs.map((org) => (
              <option key={org.id} value={org.id}>
                {org.code} · {org.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-actions">
          <Button type="submit" disabled={busy || !code.trim() || !name.trim()}>
            {busy ? '创建中…' : '创建组织'}
          </Button>
        </div>
      </form>
    </section>
  );
}
