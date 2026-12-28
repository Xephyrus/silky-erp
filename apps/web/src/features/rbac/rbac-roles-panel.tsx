'use client';

import {
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import { useMemo, useState, type SubmitEvent } from 'react';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import type { PageMeta, PermissionDto, RoleDto } from '@silky/contracts';
import { rbacApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  buildPermissionGroups,
  groupPermissionsByResource,
  PERMISSION_ACTION_COLUMNS,
  permissionActionLabel,
  permissionResourceLabel,
  PROTECTED_ROLE_CODES,
  setGroupPermissions,
  toggleId,
} from './rbac-helpers';

type PermissionCheckboxesProps = {
  permissions: PermissionDto[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  idPrefix: string;
};

function PermissionCheckboxes({
  permissions,
  selected,
  onChange,
  idPrefix,
}: PermissionCheckboxesProps) {
  const t = useT();
  const permissionGroups = useMemo(
    () => buildPermissionGroups(groupPermissionsByResource(permissions)),
    [permissions],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h4 className="m-0 text-sm font-medium">{t('rbac.permissionsTitle')}</h4>
        <p className="panel-lede">{t('rbac.permissionsLede')}</p>
      </div>
      {permissionGroups.map(([group, resources]) => {
        const groupIds = resources.flatMap(([, list]) => list.map((p) => p.id));
        const selectedInGroup = groupIds.filter((id) => selected.has(id)).length;
        const allSelected =
          groupIds.length > 0 && selectedInGroup === groupIds.length;

        return (
          <div
            key={group}
            className="flex flex-col gap-3 rounded-md border border-border p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="m-0 text-sm font-medium">
                {t(`rbac.permission.group.${group}`)}
              </h5>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={allSelected || groupIds.length === 0}
                  onClick={() =>
                    onChange(setGroupPermissions(selected, resources, true))
                  }
                >
                  {t('rbac.selectGroupAll')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={selectedInGroup === 0}
                  onClick={() =>
                    onChange(setGroupPermissions(selected, resources, false))
                  }
                >
                  {t('rbac.clearGroup')}
                </Button>
              </div>
            </div>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('rbac.permission.resourceColumn')}</TableHead>
                  {PERMISSION_ACTION_COLUMNS.map((action) => (
                    <TableHead key={action} className="text-center whitespace-nowrap">
                      {permissionActionLabel(t, action)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {resources.map(([resource, list]) => {
                  const byAction = new Map(
                    list.map((p) => [String(p.action), p] as const),
                  );
                  return (
                    <TableRow key={resource}>
                      <TableCell>
                        <div className="font-medium">
                          {permissionResourceLabel(t, resource)}
                        </div>
                      </TableCell>
                      {PERMISSION_ACTION_COLUMNS.map((action) => {
                        const perm = byAction.get(action);
                        return (
                          <TableCell key={action} className="text-center">
                            {perm ? (
                              <div className="flex justify-center">
                                <Checkbox
                                  id={`${idPrefix}-${perm.id}`}
                                  checked={selected.has(perm.id)}
                                  onCheckedChange={(checked) =>
                                    onChange(
                                      toggleId(selected, perm.id, checked === true),
                                    )
                                  }
                                  aria-label={`${permissionResourceLabel(t, resource)} · ${permissionActionLabel(t, action)}`}
                                />
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        );
      })}
    </div>
  );
}

type RbacRolesPanelProps = {
  permissions: PermissionDto[];
  roles: RoleDto[];
  liveRoles: RoleDto[];
  rolePage: number;
  roleMeta: PageMeta | null;
  loading: boolean;
  busy: boolean;
  pageBusy: boolean;
  onBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function RbacRolesPanel({
  permissions,
  roles,
  liveRoles,
  rolePage,
  roleMeta,
  loading,
  busy,
  pageBusy,
  onBusy,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: RbacRolesPanelProps) {
  const t = useT();

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [createPermissionIds, setCreatePermissionIds] = useState<Set<string>>(
    new Set(),
  );

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editPermissionIds, setEditPermissionIds] = useState<Set<string>>(new Set());

  const [metaRoleId, setMetaRoleId] = useState<string | null>(null);
  const [editMetaCode, setEditMetaCode] = useState('');
  const [editMetaName, setEditMetaName] = useState('');

  function startEditRole(role: RoleDto) {
    setEditingRoleId(role.id);
    setEditPermissionIds(new Set(role.permissions.map((p) => p.id)));
    setMetaRoleId(null);
    onMessage(null);
    onError(null);
  }

  function startEditMeta(role: RoleDto) {
    setMetaRoleId(role.id);
    setEditMetaCode(role.code);
    setEditMetaName(role.name);
    setEditingRoleId(null);
    onMessage(null);
    onError(null);
  }

  async function onCreateRole(e: SubmitEvent) {
    e.preventDefault();
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await rbacApi.createRole({
        code: newCode.trim(),
        name: newName.trim(),
        permissionIds: [...createPermissionIds],
      });
      setNewCode('');
      setNewName('');
      setCreatePermissionIds(new Set());
      onMessage(t('rbac.roleCreated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onSaveRolePermissions(e: SubmitEvent) {
    e.preventDefault();
    if (!editingRoleId) return;
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await rbacApi.setRolePermissions(editingRoleId, {
        permissionIds: [...editPermissionIds],
      });
      setEditingRoleId(null);
      onMessage(t('rbac.rolePermissionsSaved'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onSaveRoleMeta(e: SubmitEvent) {
    e.preventDefault();
    if (!metaRoleId) return;
    const role = roles.find((r) => r.id === metaRoleId);
    if (!role) return;

    const name = editMetaName.trim();
    const code = editMetaCode.trim();
    if (!name) {
      onError(t('rbac.roleNameRequired'));
      return;
    }
    if (!code) {
      onError(t('rbac.roleCodeRequired'));
      return;
    }

    const body: { name?: string; code?: string } = {};
    if (name !== role.name) body.name = name;
    if (role.code !== 'admin' && code !== role.code) body.code = code;
    if (Object.keys(body).length === 0) {
      setMetaRoleId(null);
      onMessage(t('rbac.noChanges'));
      return;
    }

    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await rbacApi.updateRole(metaRoleId, body);
      setMetaRoleId(null);
      onMessage(t('rbac.roleMetaUpdated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onDeleteRole(role: RoleDto) {
    if (PROTECTED_ROLE_CODES.has(role.code)) return;
    if (
      !window.confirm(
        t('rbac.confirmDeleteRole', { name: role.name, code: role.code }),
      )
    ) {
      return;
    }
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await rbacApi.deleteRole(role.id);
      if (editingRoleId === role.id) setEditingRoleId(null);
      if (metaRoleId === role.id) setMetaRoleId(null);
      onMessage(t('rbac.roleDeleted'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>{t('rbac.rolesTitle')}</h2>
      <p className="lede">{t('rbac.rolesLede')}</p>
      {loading && roles.length === 0 ? (
        <TableSkeleton rows={4} />
      ) : (
        <Table className={loading ? 'table table-busy' : 'table'}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.code')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('rbac.permissionCount')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.map((role) => {
              const isProtected = PROTECTED_ROLE_CODES.has(role.code);
              return (
                <TableRow key={role.id}>
                  <TableCell className="mono">{role.code}</TableCell>
                  <TableCell>{role.name}</TableCell>
                  <TableCell className="num">{role.permissions.length}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => startEditMeta(role)}
                      >
                        {t('rbac.editMeta')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => startEditRole(role)}
                      >
                        {t('rbac.editPermissions')}
                      </Button>
                      {!isProtected ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void onDeleteRole(role)}
                        >
                          {t('common.delete')}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {roles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4}>{t('rbac.emptyRoles')}</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      )}
      <Pager
        page={rolePage}
        totalPages={roleMeta?.totalPages ?? 1}
        total={roleMeta?.total ?? roles.length}
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />

      {metaRoleId ? (
        <form
          onSubmit={(e) => void onSaveRoleMeta(e)}
          className="mt-4 flex flex-col gap-4 border-t border-border pt-4"
        >
          <h3 className="m-0">
            {t('rbac.editRoleMeta')} —{' '}
            <span className="mono">
              {roles.find((r) => r.id === metaRoleId)?.code ??
                liveRoles.find((r) => r.id === metaRoleId)?.code ??
                metaRoleId}
            </span>
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="edit-role-code">{t('common.code')}</FieldLabel>
              <Input
                id="edit-role-code"
                className="mono"
                value={editMetaCode}
                onChange={(e) => setEditMetaCode(e.target.value)}
                required
                readOnly={roles.find((r) => r.id === metaRoleId)?.code === 'admin'}
                disabled={roles.find((r) => r.id === metaRoleId)?.code === 'admin'}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-role-name">{t('common.name')}</FieldLabel>
              <Input
                id="edit-role-name"
                value={editMetaName}
                onChange={(e) => setEditMetaName(e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="form-actions">
            <Button
              type="submit"
              disabled={busy || !editMetaCode.trim() || !editMetaName.trim()}
            >
              {busy ? t('common.saving') : t('rbac.saveMeta')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setMetaRoleId(null)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      {editingRoleId ? (
        <form
          onSubmit={(e) => void onSaveRolePermissions(e)}
          className="mt-6 flex flex-col gap-6 border-t border-border pt-6"
        >
          <div className="flex flex-col gap-1.5">
            <h3 className="m-0">
              {t('rbac.editRolePermissions')} —{' '}
              <span className="mono">
                {roles.find((r) => r.id === editingRoleId)?.code ?? editingRoleId}
              </span>
            </h3>
            <p className="panel-lede">{t('rbac.permissionsLede')}</p>
          </div>
          <PermissionCheckboxes
            permissions={permissions}
            selected={editPermissionIds}
            onChange={setEditPermissionIds}
            idPrefix="edit-perm"
          />
          <div className="form-actions">
            <Button type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('rbac.savePermissions')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setEditingRoleId(null)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      <form
        onSubmit={(e) => void onCreateRole(e)}
        className="mt-6 flex flex-col gap-6 border-t border-border pt-6"
      >
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0">{t('rbac.newRole')}</h3>
          <p className="panel-lede">{t('rbac.newRoleLede')}</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="role-code">{t('common.code')}</FieldLabel>
            <Input
              id="role-code"
              className="mono"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              required
              placeholder={t('rbac.roleCodePlaceholder')}
              autoComplete="off"
            />
            <FieldDescription>{t('rbac.roleCodeHint')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="role-name">{t('common.name')}</FieldLabel>
            <Input
              id="role-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
              placeholder={t('rbac.roleNamePlaceholder')}
              autoComplete="off"
            />
          </Field>
        </div>
        <PermissionCheckboxes
          permissions={permissions}
          selected={createPermissionIds}
          onChange={setCreatePermissionIds}
          idPrefix="create-perm"
        />
        <div className="form-actions">
          <Button type="submit" disabled={busy || !newCode.trim() || !newName.trim()}>
            {busy ? t('common.creating') : t('rbac.createRole')}
          </Button>
        </div>
      </form>
    </section>
  );
}
