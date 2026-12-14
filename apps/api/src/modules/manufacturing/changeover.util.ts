import { roundMinutes } from './routing-time.util.js';

/** Wildcard finished-good key in changeover matrix rules. */
export const CHANGEOVER_ITEM_ANY = '*';

export type ChangeoverRuleInput = {
  fromItemId: string;
  toItemId: string;
  minutes: number;
};

/**
 * Normalize item key for matrix lookup: trim; empty → `*`.
 */
export function normalizeChangeoverItemKey(
  value: string | null | undefined,
): string {
  if (value == null) return CHANGEOVER_ITEM_ANY;
  const trimmed = String(value).trim();
  return trimmed === '' ? CHANGEOVER_ITEM_ANY : trimmed;
}

function ruleKey(fromItemId: string, toItemId: string): string {
  return `${fromItemId}\0${toItemId}`;
}

/**
 * Lookup precedence for same-WC different-WO changeover:
 * exact A→B → A→* → *→B → *→* → defaultMinutes.
 * Same WO (or missing previous) → 0.
 */
export function resolveChangeoverMinutes(input: {
  previousWorkOrderId: string | null | undefined;
  nextWorkOrderId: string | null | undefined;
  previousItemId?: string | null;
  nextItemId?: string | null;
  defaultMinutes?: number;
  rules?: ChangeoverRuleInput[];
}): number {
  const prevWo = input.previousWorkOrderId
    ? String(input.previousWorkOrderId)
    : '';
  const nextWo = input.nextWorkOrderId ? String(input.nextWorkOrderId) : '';
  if (!prevWo || !nextWo || prevWo === nextWo) return 0;

  const fromItem = normalizeChangeoverItemKey(input.previousItemId);
  const toItem = normalizeChangeoverItemKey(input.nextItemId);
  const byPair = new Map<string, number>();
  for (const rule of input.rules ?? []) {
    const from = normalizeChangeoverItemKey(rule.fromItemId);
    const to = normalizeChangeoverItemKey(rule.toItemId);
    const minutes = Math.max(0, Number(rule.minutes) || 0);
    byPair.set(ruleKey(from, to), minutes);
  }

  const candidates = [
    ruleKey(fromItem, toItem),
    ruleKey(fromItem, CHANGEOVER_ITEM_ANY),
    ruleKey(CHANGEOVER_ITEM_ANY, toItem),
    ruleKey(CHANGEOVER_ITEM_ANY, CHANGEOVER_ITEM_ANY),
  ];
  for (const key of candidates) {
    if (byPair.has(key)) {
      return roundMinutes(byPair.get(key)!);
    }
  }

  const fallback = Math.max(0, Number(input.defaultMinutes) || 0);
  return roundMinutes(fallback);
}

/**
 * Extra minutes when consecutive ops on the same WC belong to different WOs
 * (flat WC default; prefer resolveChangeoverMinutes when matrix rules exist).
 */
export function changeoverMinutesBetween(
  previousWorkOrderId: string | null | undefined,
  nextWorkOrderId: string | null | undefined,
  changeoverMinutes: number,
): number {
  return resolveChangeoverMinutes({
    previousWorkOrderId,
    nextWorkOrderId,
    defaultMinutes: changeoverMinutes,
  });
}
