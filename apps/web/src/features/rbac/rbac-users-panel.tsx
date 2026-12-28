'use client';

import {
  Badge,
  Button,
  Checkbox,
  Field,
  FieldLabel,
  FieldLegend,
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
import { useCallback, useMemo, useState, type SubmitEvent } from 'react';
import { TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import type {
  OrganizationDto,
  PageMeta,
  RoleDto,
  UserDto,
} from '@silky/contracts';
import { usersApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { toggleId } from './rbac-helpers';

type RbacUsersPanelProps = {
  users: UserDto[];
  liveRoles: RoleDto[];
  organizations: OrganizationDto[];
  userPage: number;
  userMeta: PageMeta | null;
  loading: boolean;
  busy: boolean;
  pageBusy: boolean;
  onBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function RbacUsersPanel({
  users,
  liveRoles,
  organizations,
  userPage,
  userMeta,
  loading,
  busy,
  pageBusy,
  onBusy,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: RbacUsersPanelProps) {
  const t = useT();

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

  const roleCodeById = useMemo(
    () => new Map(liveRoles.map((r) => [r.id, r.code])),
    [liveRoles],
  );
  const orgById = useMemo(
    () => new Map(organizations.map((org) => [org.id, org])),
    [organizations],
  );

  function startAssignUser(user: UserDto) {
    const ids = liveRoles
      .filter((r) => user.roles.includes(r.code))
      .map((r) => r.id);
    setAssigningUserId(user.id);
    setAssignRoleIds(new Set(ids));
    setPasswordUserId(null);
    setOrgUserId(null);
    onMessage(null);
    onError(null);
  }

  function startSetPassword(user: UserDto) {
    setPasswordUserId(user.id);
    setPasswordValue('');
    setAssigningUserId(null);
    setOrgUserId(null);
    onMessage(null);
    onError(null);
  }

  function startAssignOrg(user: UserDto) {
    setOrgUserId(user.id);
    setOrgAssignId(user.organizationId ?? '');
    setAssigningUserId(null);
    setPasswordUserId(null);
    onMessage(null);
    onError(null);
  }

  async function onAssignRoles(e: SubmitEvent) {
    e.preventDefault();
    if (!assigningUserId) return;
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await usersApi.assignRoles(assigningUserId, { roleIds: [...assignRoleIds] });
      setAssigningUserId(null);
      onMessage(t('rbac.userRolesUpdated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onCreateUser(e: SubmitEvent) {
    e.preventDefault();
    onBusy(true);
    onError(null);
    onMessage(null);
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
      onMessage(t('rbac.userCreated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onToggleActive(user: UserDto) {
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await usersApi.updateUser(user.id, { isActive: !user.isActive });
      onMessage(user.isActive ? t('rbac.userDeactivated') : t('rbac.userActivated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onSetPassword(e: SubmitEvent) {
    e.preventDefault();
    if (!passwordUserId) return;
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await usersApi.setPassword(passwordUserId, { password: passwordValue });
      setPasswordUserId(null);
      setPasswordValue('');
      onMessage(t('rbac.passwordUpdated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  async function onAssignOrg(e: SubmitEvent) {
    e.preventDefault();
    if (!orgUserId) return;
    onBusy(true);
    onError(null);
    onMessage(null);
    try {
      await usersApi.updateUser(orgUserId, {
        organizationId: orgAssignId || null,
      });
      setOrgUserId(null);
      setOrgAssignId('');
      onMessage(t('rbac.userOrgUpdated'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      onBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>{t('rbac.usersTitle')}</h2>
      <p className="lede">{t('rbac.usersLede')}</p>
      {loading && users.length === 0 ? (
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
        busy={pageBusy}
        onChange={(page) => onLoadPage(page)}
      />

      {assigningUserId ? (
        <form
          onSubmit={(e) => void onAssignRoles(e)}
          className="mt-6 flex flex-col gap-4 border-t border-border pt-6"
        >
          <h3 className="m-0">
            {t('rbac.assignRoles')} —{' '}
            <span className="mono">
              {users.find((u) => u.id === assigningUserId)?.email ?? assigningUserId}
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
                    setAssignRoleIds(toggleId(assignRoleIds, role.id, checked === true))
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
              {users.find((u) => u.id === passwordUserId)?.email ?? passwordUserId}
            </span>
          </h3>
          <Field>
            <FieldLabel htmlFor="set-user-password">{t('rbac.newPassword')}</FieldLabel>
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
            <FieldLabel htmlFor="assign-user-org">{t('rbac.orgOptionalClear')}</FieldLabel>
            <NativeSelect
              id="assign-user-org"
              value={orgAssignId}
              onChange={(e) => setOrgAssignId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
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
            <FieldLabel htmlFor="new-user-name">{t('rbac.displayName')}</FieldLabel>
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
            <FieldLabel htmlFor="new-user-org">{t('rbac.orgOptional')}</FieldLabel>
            <NativeSelect
              id="new-user-org"
              value={createUserOrgId}
              onChange={(e) => setCreateUserOrgId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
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
  );
}
