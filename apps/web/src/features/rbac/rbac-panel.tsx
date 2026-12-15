'use client';

import {
  Badge,
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldLegend,
  FieldLabel,
  FieldSet,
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

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import type {
  OrganizationDto,
  PageMeta,
  PermissionDto,
  RoleDto,
  UserDto,
} from '@silky/contracts';
import { organizationApi, rbacApi, usersApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const PROTECTED_ROLE_CODES = new Set(['admin', 'viewer']);

const PERMISSION_ACTION_ORDER: Record<string, number> = {
  create: 0,
  read: 1,
  update: 2,
  delete: 3,
  manage: 4,
};

const PERMISSION_GROUP_ORDER = [
  'org',
  'inventory',
  'purchase',
  'sales',
  'finance',
  'hr',
  'manufacturing',
  'approval',
  'other',
] as const;

const PERMISSION_RESOURCE_GROUP: Record<
  string,
  (typeof PERMISSION_GROUP_ORDER)[number]
> = {
  organization: 'org',
  user: 'org',
  role: 'org',
  item: 'inventory',
  warehouse: 'inventory',
  stock: 'inventory',
  stocktake: 'inventory',
  stock_transfer: 'inventory',
  vendor: 'purchase',
  purchase_order: 'purchase',
  purchase_rfq: 'purchase',
  purchase_return: 'purchase',
  purchase_invoice: 'purchase',
  purchase_debit_note: 'purchase',
  customer: 'sales',
  sales_order: 'sales',
  sales_quote: 'sales',
  sales_return: 'sales',
  sales_invoice: 'sales',
  sales_credit_note: 'sales',
  gl_account: 'finance',
  gl_journal: 'finance',
  tax_rate: 'finance',
  accounting_period: 'finance',
  bank_account: 'finance',
  bank_statement: 'finance',
  employee: 'hr',
  attendance_record: 'hr',
  leave_request: 'hr',
  leave_policy: 'hr',
  leave_balance: 'hr',
  overtime_request: 'hr',
  payroll_run: 'hr',
  bom: 'manufacturing',
  work_order: 'manufacturing',
  work_center: 'manufacturing',
  routing: 'manufacturing',
  approval_request: 'approval',
};

function permissionGroupFor(
  resource: string,
): (typeof PERMISSION_GROUP_ORDER)[number] {
  return PERMISSION_RESOURCE_GROUP[resource] ?? 'other';
}

export function RbacPanel() {
  const t = useT();
  const [permissions, setPermissions] = useState<PermissionDto[]>([]);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [liveRoles, setLiveRoles] = useState<RoleDto[]>([]);
  const [rolePage, setRolePage] = useState(1);
  const [roleMeta, setRoleMeta] = useState<PageMeta | null>(null);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [userPage, setUserPage] = useState(1);
  const [userMeta, setUserMeta] = useState<PageMeta | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pageBusy, setPageBusy] = useState<'roles' | 'users' | null>(null);

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [createPermissionIds, setCreatePermissionIds] = useState<Set<string>>(new Set());

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editPermissionIds, setEditPermissionIds] = useState<Set<string>>(new Set());

  const [metaRoleId, setMetaRoleId] = useState<string | null>(null);
  const [editMetaCode, setEditMetaCode] = useState('');
  const [editMetaName, setEditMetaName] = useState('');

  const [assigningUserId, setAssigningUserId] = useState<string | null>(null);
  const [assignRoleIds, setAssignRoleIds] = useState<Set<string>>(new Set());

  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [createUserRoleIds, setCreateUserRoleIds] = useState<Set<string>>(new Set());
  const [createUserOrgId, setCreateUserOrgId] = useState('');

  const [passwordUserId, setPasswordUserId] = useState<string | null>(null);
  const [passwordValue, setPasswordValue] = useState('');

  const [orgUserId, setOrgUserId] = useState<string | null>(null);
  const [orgAssignId, setOrgAssignId] = useState('');

  const typeLabel = useCallback(
    (orgType: OrganizationDto['type']) =>
      orgType === 'DEPARTMENT' ? t('org.typeDepartment') : t('org.typeOrganization'),
    [t],
  );

  const permissionsByResource = useMemo(() => {
    const map = new Map<string, PermissionDto[]>();
    for (const p of permissions) {
      const list = map.get(p.resource) ?? [];
      list.push(p);
      map.set(p.resource, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          (PERMISSION_ACTION_ORDER[a.action] ?? 99) -
          (PERMISSION_ACTION_ORDER[b.action] ?? 99),
      );
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [permissions]);

  const permissionGroups = useMemo(() => {
    const buckets = new Map<
      (typeof PERMISSION_GROUP_ORDER)[number],
      Array<[string, PermissionDto[]]>
    >();
    for (const entry of permissionsByResource) {
      const group = permissionGroupFor(entry[0]);
      const list = buckets.get(group) ?? [];
      list.push(entry);
      buckets.set(group, list);
    }
    return PERMISSION_GROUP_ORDER.filter((g) => (buckets.get(g)?.length ?? 0) > 0).map(
      (group) => [group, buckets.get(group) ?? []] as const,
    );
  }, [permissionsByResource]);

  function permissionResourceLabel(resource: string): string {
    const key = `rbac.permission.resource.${resource}`;
    const label = t(key);
    if (label === key) {
      return resource.replace(/_/g, ' ');
    }
    return label;
  }

  function permissionActionLabel(action: string): string {
    const key = `rbac.permission.action.${action}`;
    const label = t(key);
    if (label === key) return action;
    return label;
  }

  const permissionActionColumns = [
    'create',
    'read',
    'update',
    'delete',
    'manage',
  ] as const;

  const roleCodeById = useMemo(
    () => new Map(liveRoles.map((r) => [r.id, r.code])),
    [liveRoles],
  );
  const orgById = useMemo(
    () => new Map(organizations.map((org) => [org.id, org])),
    [organizations],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextPermissions,
        pagedRoles,
        liveRolePage,
        pagedUsers,
        nextOrgs,
      ] = await Promise.all([
        rbacApi.listPermissions(),
        rbacApi.listRoles({ page: 1, pageSize: 20 }),
        rbacApi.listRoles({ page: 1, pageSize: 100 }),
        usersApi.listUsers({ page: 1, pageSize: 20 }),
        organizationApi.listOrganizations(),
      ]);
      setPermissions(nextPermissions);
      setRoles(pagedRoles.items);
      setRolePage(1);
      setRoleMeta(pagedRoles.meta);
      setLiveRoles(liveRolePage.items);
      setUsers(pagedUsers.items);
      setUserPage(1);
      setUserMeta(pagedUsers.meta);
      setOrganizations(nextOrgs);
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

  async function loadRolesPage(page: number) {
    setPageBusy('roles');
    setError(null);
    try {
      const paged = await rbacApi.listRoles({ page, pageSize: 20 });
      setRoles(paged.items);
      setRolePage(page);
      setRoleMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadUsersPage(page: number) {
    setPageBusy('users');
    setError(null);
    try {
      const paged = await usersApi.listUsers({ page, pageSize: 20 });
      setUsers(paged.items);
      setUserPage(page);
      setUserMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  function toggleId(set: Set<string>, id: string, on: boolean): Set<string> {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  }

  function startEditRole(role: RoleDto) {
    setEditingRoleId(role.id);
    setEditPermissionIds(new Set(role.permissions.map((p) => p.id)));
    setMetaRoleId(null);
    setMessage(null);
    setError(null);
  }

  function startEditMeta(role: RoleDto) {
    setMetaRoleId(role.id);
    setEditMetaCode(role.code);
    setEditMetaName(role.name);
    setEditingRoleId(null);
    setMessage(null);
    setError(null);
  }

  function startAssignUser(user: UserDto) {
    const ids = liveRoles
      .filter((r) => user.roles.includes(r.code))
      .map((r) => r.id);
    setAssigningUserId(user.id);
    setAssignRoleIds(new Set(ids));
    setPasswordUserId(null);
    setOrgUserId(null);
    setMessage(null);
    setError(null);
  }

  function startSetPassword(user: UserDto) {
    setPasswordUserId(user.id);
    setPasswordValue('');
    setAssigningUserId(null);
    setOrgUserId(null);
    setMessage(null);
    setError(null);
  }

  function startAssignOrg(user: UserDto) {
    setOrgUserId(user.id);
    setOrgAssignId(user.organizationId ?? '');
    setAssigningUserId(null);
    setPasswordUserId(null);
    setMessage(null);
    setError(null);
  }

  async function onCreateRole(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await rbacApi.createRole({
        code: newCode.trim(),
        name: newName.trim(),
        permissionIds: [...createPermissionIds],
      });
      setNewCode('');
      setNewName('');
      setCreatePermissionIds(new Set());
      setMessage(t('rbac.roleCreated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onSaveRolePermissions(e: SubmitEvent) {
    e.preventDefault();
    if (!editingRoleId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await rbacApi.setRolePermissions(editingRoleId, {
        permissionIds: [...editPermissionIds],
      });
      setEditingRoleId(null);
      setMessage(t('rbac.rolePermissionsSaved'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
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
      setError(t('rbac.roleNameRequired'));
      return;
    }
    if (!code) {
      setError(t('rbac.roleCodeRequired'));
      return;
    }

    const body: { name?: string; code?: string } = {};
    if (name !== role.name) body.name = name;
    if (role.code !== 'admin' && code !== role.code) body.code = code;
    if (Object.keys(body).length === 0) {
      setMetaRoleId(null);
      setMessage(t('rbac.noChanges'));
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await rbacApi.updateRole(metaRoleId, body);
      setMetaRoleId(null);
      setMessage(t('rbac.roleMetaUpdated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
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
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await rbacApi.deleteRole(role.id);
      if (editingRoleId === role.id) setEditingRoleId(null);
      if (metaRoleId === role.id) setMetaRoleId(null);
      setMessage(t('rbac.roleDeleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onAssignRoles(e: SubmitEvent) {
    e.preventDefault();
    if (!assigningUserId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await usersApi.assignRoles(assigningUserId, { roleIds: [...assignRoleIds] });
      setAssigningUserId(null);
      setMessage(t('rbac.userRolesUpdated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onCreateUser(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await usersApi.createUser({
        email: newUserEmail.trim(),
        displayName: newUserName.trim(),
        password: newUserPassword,
        roleIds: [...createUserRoleIds],
        organizationId: createUserOrgId || null,
      });
      setNewUserEmail('');
      setNewUserName('');
      setNewUserPassword('');
      setCreateUserRoleIds(new Set());
      setCreateUserOrgId('');
      setMessage(t('rbac.userCreated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onToggleActive(user: UserDto) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await usersApi.updateUser(user.id, { isActive: !user.isActive });
      setMessage(user.isActive ? t('rbac.userDeactivated') : t('rbac.userActivated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onSetPassword(e: SubmitEvent) {
    e.preventDefault();
    if (!passwordUserId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await usersApi.setPassword(passwordUserId, { password: passwordValue });
      setPasswordUserId(null);
      setPasswordValue('');
      setMessage(t('rbac.passwordUpdated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onAssignOrg(e: SubmitEvent) {
    e.preventDefault();
    if (!orgUserId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await usersApi.updateUser(orgUserId, {
        organizationId: orgAssignId || null,
      });
      setOrgUserId(null);
      setOrgAssignId('');
      setMessage(t('rbac.userOrgUpdated'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusy(false);
    }
  }

  function setGroupPermissions(
    selected: Set<string>,
    resources: Array<[string, PermissionDto[]]>,
    enabled: boolean,
  ): Set<string> {
    const next = new Set(selected);
    for (const [, list] of resources) {
      for (const p of list) {
        if (enabled) next.add(p.id);
        else next.delete(p.id);
      }
    }
    return next;
  }

  function renderPermissionCheckboxes(
    selected: Set<string>,
    onChange: (next: Set<string>) => void,
    idPrefix: string,
  ) {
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
                    {permissionActionColumns.map((action) => (
                      <TableHead key={action} className="text-center whitespace-nowrap">
                        {permissionActionLabel(action)}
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
                            {permissionResourceLabel(resource)}
                          </div>
                        </TableCell>
                        {permissionActionColumns.map((action) => {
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
                                        toggleId(
                                          selected,
                                          perm.id,
                                          checked === true,
                                        ),
                                      )
                                    }
                                    aria-label={`${permissionResourceLabel(resource)} · ${permissionActionLabel(action)}`}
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

  if (!hasLoaded) {
    return (
      <div className="page">
        <StatusBanner
          error={error}
          message={message}
          loading={t('rbac.loadingRolesUsers')}
        />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <StatusBanner
        error={error}
        message={message}
        loading={loading ? t('common.refreshing') : null}
      />

      <section className="panel">
        <h2>{t('rbac.rolesTitle')}</h2>
        <p className="lede">{t('rbac.rolesLede')}</p>
        {loading && !hasLoaded && roles.length === 0 ? (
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
          busy={pageBusy === 'roles'}
          onChange={(page) => void loadRolesPage(page)}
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
                  {roles.find((r) => r.id === editingRoleId)?.code ??
                    editingRoleId}
                </span>
              </h3>
              <p className="panel-lede">{t('rbac.permissionsLede')}</p>
            </div>
            {renderPermissionCheckboxes(
              editPermissionIds,
              setEditPermissionIds,
              'edit-perm',
            )}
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
          {renderPermissionCheckboxes(
            createPermissionIds,
            setCreatePermissionIds,
            'create-perm',
          )}
          <div className="form-actions">
            <Button type="submit" disabled={busy || !newCode.trim() || !newName.trim()}>
              {busy ? t('common.creating') : t('rbac.createRole')}
            </Button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>{t('rbac.usersTitle')}</h2>
        <p className="lede">{t('rbac.usersLede')}</p>
        {loading && !hasLoaded && users.length === 0 ? (
          <TableSkeleton />
        ) : (
          <Table className={loading ? 'table table-busy' : 'table'}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.email')}</TableHead>
                <TableHead>{t('rbac.displayName')}</TableHead>
                <TableHead>{t('rbac.status')}</TableHead>
                <TableHead>{t('rbac.organization')}</TableHead>
                <TableHead>{t('rbac.currentRoles')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => {
                const org = user.organizationId ? orgById.get(user.organizationId) : null;
                return (
                  <TableRow key={user.id}>
                    <TableCell className="mono">{user.email}</TableCell>
                    <TableCell>{user.displayName}</TableCell>
                    <TableCell>
                      {user.isActive ? t('rbac.active') : t('rbac.inactive')}
                    </TableCell>
                    <TableCell className="mono">
                      {org
                        ? `${org.code} · ${typeLabel(org.type)}`
                        : user.organizationId
                          ? user.organizationId.slice(0, 8)
                          : '—'}
                    </TableCell>
                    <TableCell className="mono">{user.roles.join(', ') || '—'}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => startAssignUser(user)}
                        >
                          {t('rbac.assignRoles')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => startAssignOrg(user)}
                        >
                          {t('rbac.assignOrg')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void onToggleActive(user)}
                        >
                          {user.isActive ? t('rbac.inactive') : t('rbac.active')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => startSetPassword(user)}
                        >
                          {t('rbac.setPassword')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6}>{t('rbac.emptyUsers')}</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        )}
        <Pager
          page={userPage}
          totalPages={userMeta?.totalPages ?? 1}
          total={userMeta?.total ?? users.length}
          busy={pageBusy === 'users'}
          onChange={(page) => void loadUsersPage(page)}
        />

        {assigningUserId ? (
          <form
            onSubmit={(e) => void onAssignRoles(e)}
            className="mt-6 flex flex-col gap-4 border-t border-border pt-6"
          >
            <h3 className="m-0">
              {t('rbac.assignRoles')} —{' '}
              <span className="mono">
                {users.find((u) => u.id === assigningUserId)?.email ??
                  assigningUserId}
              </span>
            </h3>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {liveRoles.map((role) => (
                <Field
                  key={role.id}
                  orientation="horizontal"
                  className="w-auto items-center gap-2"
                >
                  <Checkbox
                    id={`assign-role-${role.id}`}
                    name="assignRoleIds-has-role-id"
                    checked={assignRoleIds.has(role.id)}
                    onCheckedChange={(checked) =>
                      setAssignRoleIds(
                        toggleId(assignRoleIds, role.id, checked === true),
                      )
                    }
                  />
                  <FieldLabel htmlFor={`assign-role-${role.id}`}>
                    <span className="mono">{role.code}</span>
                    <span>{role.name}</span>
                  </FieldLabel>
                </Field>
              ))}
            </div>
            <p className="status-msg m-0">
              {t('rbac.selectedRoles', {
                list:
                  [...assignRoleIds]
                    .map((id) => roleCodeById.get(id) ?? id)
                    .join(', ') || t('common.none'),
              })}
            </p>
            <div className="form-actions">
              <Button type="submit" disabled={busy}>
                {busy ? t('common.saving') : t('rbac.saveRoles')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setAssigningUserId(null)}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {passwordUserId ? (
          <form
            onSubmit={(e) => void onSetPassword(e)}
            className="mt-6 flex flex-col gap-4 border-t border-border pt-6"
          >
            <h3 className="m-0">
              {t('rbac.setPassword')} —{' '}
              <span className="mono">
                {users.find((u) => u.id === passwordUserId)?.email ??
                  passwordUserId}
              </span>
            </h3>
            <Field>
              <FieldLabel htmlFor="set-user-password">
                {t('rbac.newPassword')}
              </FieldLabel>
              <Input
                id="set-user-password"
                type="password"
                value={passwordValue}
                onChange={(e) => setPasswordValue(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </Field>
            <div className="form-actions">
              <Button type="submit" disabled={busy || passwordValue.length < 8}>
                {busy ? t('common.saving') : t('rbac.savePassword')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setPasswordUserId(null);
                  setPasswordValue('');
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {orgUserId ? (
          <form
            onSubmit={(e) => void onAssignOrg(e)}
            className="mt-6 flex flex-col gap-4 border-t border-border pt-6"
          >
            <h3 className="m-0">
              {t('rbac.assignOrgTitle')} —{' '}
              <span className="mono">
                {users.find((u) => u.id === orgUserId)?.email ?? orgUserId}
              </span>
            </h3>
            <Field>
              <FieldLabel htmlFor="assign-user-org">
                {t('rbac.orgOptionalClear')}
              </FieldLabel>
              <NativeSelect
                id="assign-user-org"
                value={orgAssignId}
                onChange={(e) => setOrgAssignId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t('common.none')}
                </NativeSelectOption>
                {organizations.map((org) => (
                  <NativeSelectOption key={org.id} value={org.id}>
                    {org.code} · {org.name} · {typeLabel(org.type)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <div className="form-actions">
              <Button type="submit" disabled={busy}>
                {busy ? t('common.saving') : t('rbac.saveOrg')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setOrgUserId(null);
                  setOrgAssignId('');
                }}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        <form
          onSubmit={(e) => void onCreateUser(e)}
          className="mt-6 flex flex-col gap-4 border-t border-border pt-6"
        >
          <h3 className="m-0">{t('rbac.newUser')}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="new-user-email">{t('common.email')}</FieldLabel>
              <Input
                id="new-user-email"
                type="email"
                className="mono"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                required
                placeholder="user@example.com"
                autoComplete="off"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-user-name">
                {t('rbac.displayName')}
              </FieldLabel>
              <Input
                id="new-user-name"
                autoComplete="name"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                required
                placeholder={t('rbac.displayNamePlaceholder')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-user-password">
                {t('rbac.initialPassword')}
              </FieldLabel>
              <Input
                id="new-user-password"
                type="password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-user-org">
                {t('rbac.orgOptional')}
              </FieldLabel>
              <NativeSelect
                id="new-user-org"
                value={createUserOrgId}
                onChange={(e) => setCreateUserOrgId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t('common.none')}
                </NativeSelectOption>
                {organizations.map((org) => (
                  <NativeSelectOption key={org.id} value={org.id}>
                    {org.code} · {org.name} · {typeLabel(org.type)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <FieldSet className="gap-3 rounded-md border border-border bg-muted/20 p-3 sm:p-4">
            <FieldLegend variant="label">{t('rbac.optionalRoles')}</FieldLegend>
            <div className="grid gap-2 sm:grid-cols-2">
              {liveRoles.map((role) => (
                <Field
                  key={role.id}
                  orientation="horizontal"
                  data-selected={createUserRoleIds.has(role.id)}
                  className="w-full max-w-xs items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2.5 transition-colors hover:bg-muted/50 data-[selected=true]:border-primary/40 data-[selected=true]:bg-primary/5"
                >
                  <Checkbox
                    id={`create-user-role-${role.id}`}
                    name="createUserRoleIds-has-role-id"
                    checked={createUserRoleIds.has(role.id)}
                    onCheckedChange={(checked) =>
                      setCreateUserRoleIds(
                        toggleId(createUserRoleIds, role.id, checked === true),
                      )
                    }
                  />
                  <FieldLabel
                    htmlFor={`create-user-role-${role.id}`}
                    className="flex-1 cursor-pointer items-center gap-2.5"
                  >
                    <Badge
                      variant="outline"
                      className="w-16 justify-center font-mono"
                    >
                      {role.code}
                    </Badge>
                    <span className="inline-flex h-6 items-center pt-px font-normal leading-none">
                      {role.name}
                    </span>
                  </FieldLabel>
                </Field>
              ))}
            </div>
          </FieldSet>
          <div className="form-actions">
            <Button
              type="submit"
              disabled={
                busy ||
                !newUserEmail.trim() ||
                !newUserName.trim() ||
                newUserPassword.length < 8
              }
            >
              {busy ? t('common.creating') : t('rbac.createUser')}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
