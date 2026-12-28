'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageContentLoading } from '../../components/page-loading';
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
import { RbacRolesPanel } from './rbac-roles-panel';
import { RbacUsersPanel } from './rbac-users-panel';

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

      <RbacRolesPanel
        permissions={permissions}
        roles={roles}
        liveRoles={liveRoles}
        rolePage={rolePage}
        roleMeta={roleMeta}
        loading={loading}
        busy={busy}
        pageBusy={pageBusy === 'roles'}
        onBusy={setBusy}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadRolesPage(page)}
      />

      <RbacUsersPanel
        users={users}
        liveRoles={liveRoles}
        organizations={organizations}
        userPage={userPage}
        userMeta={userMeta}
        loading={loading}
        busy={busy}
        pageBusy={pageBusy === 'users'}
        onBusy={setBusy}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadUsersPage(page)}
      />
    </div>
  );
}
