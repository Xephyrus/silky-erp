import { ApprovalStepDecisionMode } from '@silky/common';

/** Parse JSON id array; invalid/empty → []. */
export function parseIdListJson(raw: string | null | undefined): string[] {
  if (raw == null || String(raw).trim() === '') return [];
  try {
    const parsed = JSON.parse(String(raw)) as unknown;
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed
          .map((id) => String(id ?? '').trim())
          .filter((id) => id.length > 0),
      ),
    ];
  } catch {
    return [];
  }
}

/** @deprecated alias — prefer parseIdListJson */
export function parseRoleIdsJson(raw: string | null | undefined): string[] {
  return parseIdListJson(raw);
}

export function serializeIdList(ids: string[]): string | null {
  const unique = [
    ...new Set(ids.map((id) => String(id).trim()).filter(Boolean)),
  ];
  return unique.length === 0 ? null : JSON.stringify(unique);
}

/** @deprecated alias — prefer serializeIdList */
export function serializeRoleIds(ids: string[]): string | null {
  return serializeIdList(ids);
}

/** Prefer JSON list; else fall back to single primary role id. */
export function resolveStepRoleIds(input: {
  approverRoleIdsJson?: string | null;
  approverRoleId?: string | null;
}): string[] {
  const fromJson = parseIdListJson(input.approverRoleIdsJson);
  if (fromJson.length > 0) return fromJson;
  const single = String(input.approverRoleId ?? '').trim();
  return single ? [single] : [];
}

export function resolveStepUserIds(input: {
  approverUserIdsJson?: string | null;
}): string[] {
  return parseIdListJson(input.approverUserIdsJson);
}

/**
 * Pick the first required role the actor holds that is not yet satisfied.
 * When required is empty, returns null (unrestricted gate).
 */
export function pickSatisfiableRoleId(input: {
  requiredRoleIds: string[];
  satisfiedRoleIds: string[];
  actorRoleIds: string[];
}): string | null {
  const satisfied = new Set(input.satisfiedRoleIds);
  const actor = new Set(input.actorRoleIds);
  for (const roleId of input.requiredRoleIds) {
    if (satisfied.has(roleId)) continue;
    if (actor.has(roleId)) return roleId;
  }
  return null;
}

export function isStepComplete(input: {
  mode: ApprovalStepDecisionMode | string;
  requiredRoleIds: string[];
  satisfiedRoleIds: string[];
  requiredUserIds?: string[];
  satisfiedUserIds?: string[];
  decisionCount: number;
}): boolean {
  const requiredRoles = input.requiredRoleIds;
  const requiredUsers = input.requiredUserIds ?? [];
  const satisfiedUsers = input.satisfiedUserIds ?? [];

  if (requiredRoles.length === 0 && requiredUsers.length === 0) {
    return input.decisionCount >= 1;
  }

  const mode =
    input.mode === ApprovalStepDecisionMode.ALL
      ? ApprovalStepDecisionMode.ALL
      : ApprovalStepDecisionMode.ANY;

  const roleOk =
    requiredRoles.length === 0
      ? false
      : mode === ApprovalStepDecisionMode.ANY
        ? input.satisfiedRoleIds.some((id) => requiredRoles.includes(id))
        : requiredRoles.every((id) => input.satisfiedRoleIds.includes(id));

  const userOk =
    requiredUsers.length === 0
      ? false
      : mode === ApprovalStepDecisionMode.ANY
        ? satisfiedUsers.some((id) => requiredUsers.includes(id))
        : requiredUsers.every((id) => satisfiedUsers.includes(id));

  if (mode === ApprovalStepDecisionMode.ANY) {
    return roleOk || userOk;
  }
  // ALL: every required role AND every required user (empty side is vacuously true).
  const rolesDone =
    requiredRoles.length === 0 ||
    requiredRoles.every((id) => input.satisfiedRoleIds.includes(id));
  const usersDone =
    requiredUsers.length === 0 ||
    requiredUsers.every((id) => satisfiedUsers.includes(id));
  return rolesDone && usersDone;
}

export function pendingRoleIds(
  requiredRoleIds: string[],
  satisfiedRoleIds: string[],
): string[] {
  const satisfied = new Set(satisfiedRoleIds);
  return requiredRoleIds.filter((id) => !satisfied.has(id));
}

export function pendingUserIds(
  requiredUserIds: string[],
  satisfiedUserIds: string[],
): string[] {
  const satisfied = new Set(satisfiedUserIds);
  return requiredUserIds.filter((id) => !satisfied.has(id));
}
