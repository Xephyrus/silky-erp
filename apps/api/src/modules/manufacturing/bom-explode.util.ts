import { BomExplosionMode } from '@silky/common';

/** Max recursive BOM depth (root = 0). */
export const MAX_BOM_DEPTH = 8;

export interface BomGraphLine {
  componentItemId: string;
  quantity: number;
}

export interface BomGraphNode {
  /** Finished-good item this BOM produces. */
  itemId: string;
  outputQuantity: number;
  lines: BomGraphLine[];
}

/** Active BOMs keyed by finished-good item id (at most one active per FG). */
export type ActiveBomGraph = Map<string, BomGraphNode>;

export class BomExplodeError extends Error {
  constructor(
    message: string,
    public readonly args?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'BomExplodeError';
  }
}

export function roundBomQty(n: number): number {
  if (!Number.isFinite(n)) return n;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function requireBomExplosionMode(
  value: unknown,
  field = 'explosionMode',
): BomExplosionMode {
  if (value === undefined || value === null || value === '') {
    return BomExplosionMode.LEAF;
  }
  if (
    typeof value === 'string' &&
    Object.values(BomExplosionMode).includes(value as BomExplosionMode)
  ) {
    return value as BomExplosionMode;
  }
  throw new BomExplodeError('manufacturing.bom.explosionModeInvalid', {
    field,
  });
}

/** Adjacency: finished item → component item ids. */
export function bomGraphAdjacency(graph: ActiveBomGraph): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const [itemId, node] of graph) {
    adj.set(
      itemId,
      node.lines.map((line) => line.componentItemId),
    );
  }
  return adj;
}

/**
 * Reject if manufactured edges form a cycle (DFS with recursion stack).
 */
export function assertAcyclicBomGraph(graph: ActiveBomGraph): void {
  const adj = bomGraphAdjacency(graph);
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const dfs = (itemId: string): void => {
    if (visited.has(itemId)) return;
    if (visiting.has(itemId)) {
      throw new BomExplodeError('manufacturing.bom.cycle');
    }
    visiting.add(itemId);
    for (const child of adj.get(itemId) ?? []) {
      dfs(child);
    }
    visiting.delete(itemId);
    visited.add(itemId);
  };

  for (const itemId of graph.keys()) {
    dfs(itemId);
  }
}

/** Validate a proposed active BOM against other active nodes (replace same itemId). */
export function assertBomSaveAcyclic(
  existingActive: ActiveBomGraph,
  proposed: BomGraphNode,
): void {
  const next = new Map(existingActive);
  next.set(proposed.itemId, proposed);
  assertAcyclicBomGraph(next);
}

export interface ExplodedLeaf {
  itemId: string;
  quantity: number;
}

/**
 * Expand multi-level BOM demand.
 * - LEAF (default): flatten to items with no active BOM.
 * - STOP_AT_MAKE: stop at components that themselves have an active BOM
 *   (stocked intermediates); root is always exploded into its lines.
 * Merges duplicate item ids.
 */
export function explodeBomToLeaves(
  graph: ActiveBomGraph,
  rootItemId: string,
  demandQuantity: number,
  mode: BomExplosionMode = BomExplosionMode.LEAF,
): ExplodedLeaf[] {
  if (!(demandQuantity > 0) || !Number.isFinite(demandQuantity)) {
    throw new BomExplodeError('manufacturing.bom.demandPositive');
  }
  if (!graph.has(rootItemId)) {
    throw new BomExplodeError('manufacturing.bom.rootNoActive');
  }

  const totals = new Map<string, number>();
  const path = new Set<string>();

  const visit = (itemId: string, qty: number, depth: number): void => {
    if (depth > MAX_BOM_DEPTH) {
      throw new BomExplodeError('manufacturing.bom.maxDepth', {
        depth: MAX_BOM_DEPTH,
      });
    }
    if (path.has(itemId)) {
      throw new BomExplodeError('manufacturing.bom.cycle');
    }
    const node = graph.get(itemId);
    if (!node) {
      totals.set(itemId, roundBomQty((totals.get(itemId) ?? 0) + qty));
      return;
    }
    if (depth > 0 && mode === BomExplosionMode.STOP_AT_MAKE) {
      totals.set(itemId, roundBomQty((totals.get(itemId) ?? 0) + qty));
      return;
    }
    if (!node.lines.length) {
      throw new BomExplodeError('manufacturing.bom.noComponentLines');
    }
    const outputQty = Number(node.outputQuantity);
    if (!(outputQty > 0)) {
      throw new BomExplodeError('manufacturing.bom.outputPositive');
    }
    path.add(itemId);
    for (const line of node.lines) {
      const childQty = roundBomQty((qty * Number(line.quantity)) / outputQty);
      if (!(childQty > 0)) continue;
      visit(line.componentItemId, childQty, depth + 1);
    }
    path.delete(itemId);
  };

  visit(rootItemId, roundBomQty(demandQuantity), 0);

  return [...totals.entries()]
    .map(([itemId, quantity]) => ({ itemId, quantity: roundBomQty(quantity) }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));
}

/**
 * MRP explode with intermediate-level netting (LEAF path).
 * At each make-part below the root, consume supply (available + open PO +
 * firm WO FG remaining, etc.) before cascading residual demand to children.
 * Mutates `supplyByItem` as supply is consumed. STOP_AT_MAKE unchanged:
 * stop on make-parts without consuming supply here (final net via buildNetLines).
 * Root demand is never level-netted (intentional production / uncovered SO).
 */
export function explodeBomWithLevelNetting(
  graph: ActiveBomGraph,
  rootItemId: string,
  demandQuantity: number,
  mode: BomExplosionMode = BomExplosionMode.LEAF,
  supplyByItem: Map<string, number> = new Map(),
): ExplodedLeaf[] {
  if (!(demandQuantity > 0) || !Number.isFinite(demandQuantity)) {
    throw new BomExplodeError('manufacturing.bom.demandPositive');
  }
  if (!graph.has(rootItemId)) {
    throw new BomExplodeError('manufacturing.bom.rootNoActive');
  }

  const totals = new Map<string, number>();
  const path = new Set<string>();

  const takeSupply = (itemId: string, qty: number): number => {
    const available = Math.max(0, supplyByItem.get(itemId) ?? 0);
    if (!(available > 0) || !(qty > 0)) return qty;
    const take = roundBomQty(Math.min(qty, available));
    supplyByItem.set(itemId, roundBomQty(available - take));
    return roundBomQty(qty - take);
  };

  const visit = (itemId: string, qty: number, depth: number): void => {
    if (!(qty > 1e-9)) return;
    if (depth > MAX_BOM_DEPTH) {
      throw new BomExplodeError('manufacturing.bom.maxDepth', {
        depth: MAX_BOM_DEPTH,
      });
    }
    if (path.has(itemId)) {
      throw new BomExplodeError('manufacturing.bom.cycle');
    }
    const node = graph.get(itemId);
    if (!node) {
      totals.set(itemId, roundBomQty((totals.get(itemId) ?? 0) + qty));
      return;
    }
    if (depth > 0 && mode === BomExplosionMode.STOP_AT_MAKE) {
      totals.set(itemId, roundBomQty((totals.get(itemId) ?? 0) + qty));
      return;
    }
    let explodeQty = qty;
    if (depth > 0 && mode === BomExplosionMode.LEAF) {
      explodeQty = takeSupply(itemId, qty);
      if (!(explodeQty > 1e-9)) return;
    }
    if (!node.lines.length) {
      throw new BomExplodeError('manufacturing.bom.noComponentLines');
    }
    const outputQty = Number(node.outputQuantity);
    if (!(outputQty > 0)) {
      throw new BomExplodeError('manufacturing.bom.outputPositive');
    }
    path.add(itemId);
    for (const line of node.lines) {
      const childQty = roundBomQty(
        (explodeQty * Number(line.quantity)) / outputQty,
      );
      if (!(childQty > 0)) continue;
      visit(line.componentItemId, childQty, depth + 1);
    }
    path.delete(itemId);
  };

  visit(rootItemId, roundBomQty(demandQuantity), 0);

  return [...totals.entries()]
    .map(([itemId, quantity]) => ({ itemId, quantity: roundBomQty(quantity) }))
    .filter((row) => row.quantity > 1e-9)
    .sort((a, b) => a.itemId.localeCompare(b.itemId));
}
