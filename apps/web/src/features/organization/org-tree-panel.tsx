'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  Badge,
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import type { OrganizationDto, OrganizationType } from '@silky/contracts';
import { organizationApi } from '../../lib/api';
import { TableSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const ROOT_PARENT_VALUE = '__root__';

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
  const t = useT();
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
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

  const typeLabel = useCallback(
    (orgType: OrganizationType) =>
      orgType === 'DEPARTMENT' ? t('org.typeDepartment') : t('org.typeOrganization'),
    [t],
  );

  const orgOptionLabel = useCallback(
    (org: OrganizationDto) => `${org.code} · ${org.name} · ${typeLabel(org.type)}`,
    [typeLabel],
  );

  const orgById = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  const sorted = useMemo(() => sortOrgTree(orgs), [orgs]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOrgs(await organizationApi.listOrganizations());
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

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
      setError(t('org.departmentNeedsParent'));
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
      setMessage(
        type === 'DEPARTMENT' ? t('org.createdDepartment') : t('org.createdOrganization'),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onUpdate(e: SubmitEvent) {
    e.preventDefault();
    if (!editingId) return;
    if (editType === 'DEPARTMENT' && !editParentId) {
      setError(t('org.departmentNeedsParent'));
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
      setMessage(t('org.nodeUpdated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(org: OrganizationDto) {
    const label = typeLabel(org.type);
    const ok = window.confirm(
      t('org.confirmDelete', { type: label, code: org.code }),
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await organizationApi.deleteOrganization(org.id);
      if (editingId === org.id) setEditingId(null);
      setMessage(t('org.deleted', { type: label }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
    <section className="panel">
      <h2>{t('org.treeTitle')}</h2>
      <p className="lede">{t('org.treeLede')}</p>
      <StatusBanner error={error} message={message} loading={loading} />

      {loading && !hasLoaded && sorted.length === 0 ? (
        <TableSkeleton rows={5} />
      ) : (
        <Table className={loading ? 'table table-busy' : 'table'}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.code')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('common.type')}</TableHead>
              <TableHead>{t('org.parent')}</TableHead>
              <TableHead>id</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((org) => {
              const parent = org.parentId ? orgById.get(org.parentId) : null;
              return (
                <TableRow key={org.id}>
                  <TableCell
                    className="mono"
                    style={{ paddingLeft: `${0.75 + org.depth * 1.25}rem` }}
                  >
                    {org.code}
                  </TableCell>
                  <TableCell>{org.name}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        org.type === 'DEPARTMENT' ? 'secondary' : 'outline'
                      }
                      className={
                        org.type === 'ORGANIZATION'
                          ? 'border-primary/25 bg-accent text-accent-foreground'
                          : undefined
                      }
                    >
                      {typeLabel(org.type)}
                    </Badge>
                  </TableCell>
                  <TableCell className="mono">
                    {parent ? parent.code : t('common.root')}
                  </TableCell>
                  <TableCell className="mono">{org.id.slice(0, 8)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => startEdit(org)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void onDelete(org)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {sorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  {t('org.empty')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      )}

      {editingId ? (
        <form onSubmit={(e) => void onUpdate(e)}>
          <h3>
            {t('org.editNode')} —{' '}
            <span className="mono">{orgById.get(editingId)?.code ?? editingId}</span>
          </h3>
          <FieldGroup className="mt-4">
            <Field>
              <FieldLabel htmlFor="edit-org-type">{t('common.type')}</FieldLabel>
              <Select
                value={editType}
                onValueChange={(value) => {
                  if (value) setEditType(value as OrganizationType);
                }}
              >
                <SelectTrigger id="edit-org-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="ORGANIZATION">{t('org.typeOrganization')}</SelectItem>
                    <SelectItem value="DEPARTMENT">{t('org.typeDepartment')}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-org-code">{t('common.code')}</FieldLabel>
              <Input
                id="edit-org-code"
                name="editCode"
                autoComplete="off"
                className="mono"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-org-name">{t('common.name')}</FieldLabel>
              <Input
                id="edit-org-name"
                name="editName"
                autoComplete="off"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-org-parent">
                {editParentRequired ? t('org.parentRequired') : t('org.parentOptionalRoot')}
              </FieldLabel>
              <Select
                value={editParentId || (editParentRequired ? null : ROOT_PARENT_VALUE)}
                onValueChange={(value) =>
                  setEditParentId(
                    !value || value === ROOT_PARENT_VALUE ? '' : value,
                  )
                }
              >
                <SelectTrigger id="edit-org-parent" className="w-full">
                  <SelectValue
                    placeholder={
                      editParentRequired ? t('org.selectParent') : t('common.root')
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {!editParentRequired ? (
                      <SelectItem value={ROOT_PARENT_VALUE}>{t('common.root')}</SelectItem>
                    ) : null}
                    {orgs
                      .filter((org) => org.id !== editingId)
                      .map((org) => (
                        <SelectItem key={org.id} value={org.id}>
                          {orgOptionLabel(org)}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
          <div className="form-actions mt-4">
            <Button type="submit" disabled={busy || !canSave}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditingId(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      <form onSubmit={(e) => void onCreate(e)} className="mt-4">
        <h3>{t('org.newNode')}</h3>
        <FieldGroup className="mt-4">
          <Field>
            <FieldLabel htmlFor="new-org-type">{t('common.type')}</FieldLabel>
            <Select
              value={type}
              onValueChange={(value) => {
                if (!value) return;
                const next = value as OrganizationType;
                setType(next);
                if (next === 'DEPARTMENT' && !parentId && orgs[0]) {
                  setParentId(orgs[0].id);
                }
              }}
            >
              <SelectTrigger id="new-org-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="ORGANIZATION">{t('org.typeOrganization')}</SelectItem>
                  <SelectItem value="DEPARTMENT">{t('org.typeDepartment')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="new-org-code">{t('common.code')}</FieldLabel>
            <Input
              id="new-org-code"
              name="code"
              autoComplete="off"
              className="mono"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              placeholder={type === 'DEPARTMENT' ? 'eg. HQ-SALES' : 'eg. WH-EAST'}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-org-name">{t('common.name')}</FieldLabel>
            <Input
              id="new-org-name"
              name="name"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder={
                type === 'DEPARTMENT'
                  ? t('org.namePlaceholderDept')
                  : t('org.namePlaceholderOrg')
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-org-parent">
              {createParentRequired ? t('org.parentRequired') : t('org.parentOptionalRoot')}
            </FieldLabel>
            <Select
              value={parentId || (createParentRequired ? null : ROOT_PARENT_VALUE)}
              onValueChange={(value) =>
                setParentId(!value || value === ROOT_PARENT_VALUE ? '' : value)
              }
            >
              <SelectTrigger id="new-org-parent" className="w-full">
                <SelectValue
                  placeholder={
                    createParentRequired ? t('org.selectParent') : t('common.root')
                  }
                />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {!createParentRequired ? (
                    <SelectItem value={ROOT_PARENT_VALUE}>{t('common.root')}</SelectItem>
                  ) : null}
                  {orgs.map((org) => (
                    <SelectItem key={org.id} value={org.id}>
                      {orgOptionLabel(org)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
        <div className="form-actions mt-4">
          <Button type="submit" disabled={busy || !canCreate}>
            {busy
              ? t('common.creating')
              : type === 'DEPARTMENT'
                ? t('org.createDepartment')
                : t('org.createOrganization')}
          </Button>
        </div>
      </form>
    </section>
  );
}
