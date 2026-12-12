import { ApprovalStepDecisionMode } from '@silky/common';
import { describe, expect, it } from 'vitest';
import {
  isStepComplete,
  parseRoleIdsJson,
  pendingRoleIds,
  pendingUserIds,
  pickSatisfiableRoleId,
  serializeRoleIds,
  resolveStepRoleIds,
  resolveStepUserIds,
} from './approval-decision.util.js';

describe('approval-decision.util', () => {
  it('parses and serializes role id lists', () => {
    expect(parseRoleIdsJson(null)).toEqual([]);
    expect(parseRoleIdsJson('["a","b","a"]')).toEqual(['a', 'b']);
    expect(serializeRoleIds(['b', 'a', 'b'])).toBe('["b","a"]');
    expect(serializeRoleIds([])).toBeNull();
  });

  it('resolveStepRoleIds prefers JSON over single id', () => {
    expect(
      resolveStepRoleIds({
        approverRoleIdsJson: '["r2","r1"]',
        approverRoleId: 'r9',
      }),
    ).toEqual(['r2', 'r1']);
    expect(
      resolveStepRoleIds({
        approverRoleIdsJson: null,
        approverRoleId: 'r1',
      }),
    ).toEqual(['r1']);
  });

  it('resolveStepUserIds reads JSON list', () => {
    expect(
      resolveStepUserIds({ approverUserIdsJson: '["u1","u2"]' }),
    ).toEqual(['u1', 'u2']);
    expect(resolveStepUserIds({ approverUserIdsJson: null })).toEqual([]);
  });

  it('pickSatisfiableRoleId skips already satisfied roles', () => {
    expect(
      pickSatisfiableRoleId({
        requiredRoleIds: ['a', 'b'],
        satisfiedRoleIds: ['a'],
        actorRoleIds: ['a', 'b'],
      }),
    ).toBe('b');
    expect(
      pickSatisfiableRoleId({
        requiredRoleIds: ['a', 'b'],
        satisfiedRoleIds: ['a'],
        actorRoleIds: ['a'],
      }),
    ).toBeNull();
  });

  it('isStepComplete for ANY and ALL with roles', () => {
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ANY,
        requiredRoleIds: ['a', 'b'],
        satisfiedRoleIds: ['b'],
        decisionCount: 1,
      }),
    ).toBe(true);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ALL,
        requiredRoleIds: ['a', 'b'],
        satisfiedRoleIds: ['b'],
        decisionCount: 1,
      }),
    ).toBe(false);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ALL,
        requiredRoleIds: ['a', 'b'],
        satisfiedRoleIds: ['a', 'b'],
        decisionCount: 2,
      }),
    ).toBe(true);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ANY,
        requiredRoleIds: [],
        satisfiedRoleIds: [],
        decisionCount: 1,
      }),
    ).toBe(true);
  });

  it('isStepComplete with user matrix', () => {
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ANY,
        requiredRoleIds: [],
        satisfiedRoleIds: [],
        requiredUserIds: ['u1', 'u2'],
        satisfiedUserIds: ['u2'],
        decisionCount: 1,
      }),
    ).toBe(true);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ALL,
        requiredRoleIds: [],
        satisfiedRoleIds: [],
        requiredUserIds: ['u1', 'u2'],
        satisfiedUserIds: ['u2'],
        decisionCount: 1,
      }),
    ).toBe(false);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ALL,
        requiredRoleIds: ['r1'],
        satisfiedRoleIds: ['r1'],
        requiredUserIds: ['u1'],
        satisfiedUserIds: ['u1'],
        decisionCount: 2,
      }),
    ).toBe(true);
    expect(
      isStepComplete({
        mode: ApprovalStepDecisionMode.ANY,
        requiredRoleIds: ['r1'],
        satisfiedRoleIds: [],
        requiredUserIds: ['u1'],
        satisfiedUserIds: ['u1'],
        decisionCount: 1,
      }),
    ).toBe(true);
  });

  it('pendingRoleIds / pendingUserIds list unsatisfied', () => {
    expect(pendingRoleIds(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c']);
    expect(pendingUserIds(['u1', 'u2'], ['u1'])).toEqual(['u2']);
  });
});
