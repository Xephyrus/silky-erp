import { describe, expect, it } from 'vitest';
import { BomExplosionMode } from '@silky/common';
import {
  ActiveBomGraph,
  assertAcyclicBomGraph,
  assertBomSaveAcyclic,
  BomExplodeError,
  explodeBomToLeaves,
  explodeBomWithLevelNetting,
  MAX_BOM_DEPTH,
} from './bom-explode.util.js';

function graphOf(
  nodes: Array<{
    itemId: string;
    outputQuantity?: number;
    lines: Array<{ componentItemId: string; quantity: number }>;
  }>,
): ActiveBomGraph {
  const map: ActiveBomGraph = new Map();
  for (const node of nodes) {
    map.set(node.itemId, {
      itemId: node.itemId,
      outputQuantity: node.outputQuantity ?? 1,
      lines: node.lines,
    });
  }
  return map;
}

describe('bom-explode.util', () => {
  it('explodes two-level BOM quantities', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        outputQuantity: 1,
        lines: [{ componentItemId: 'sub', quantity: 2 }],
      },
      {
        itemId: 'sub',
        outputQuantity: 1,
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    const leaves = explodeBomToLeaves(graph, 'fg', 4);
    expect(leaves).toEqual([{ itemId: 'leaf', quantity: 24 }]);
  });

  it('merges duplicate leaf items from sibling branches', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [
          { componentItemId: 'leaf', quantity: 1 },
          { componentItemId: 'sub', quantity: 1 },
        ],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 2 }],
      },
    ]);
    const leaves = explodeBomToLeaves(graph, 'fg', 1);
    expect(leaves).toEqual([{ itemId: 'leaf', quantity: 3 }]);
  });

  it('rejects cycles on save / explode', () => {
    const existing = graphOf([
      {
        itemId: 'a',
        lines: [{ componentItemId: 'b', quantity: 1 }],
      },
    ]);
    expect(() =>
      assertBomSaveAcyclic(existing, {
        itemId: 'b',
        outputQuantity: 1,
        lines: [{ componentItemId: 'a', quantity: 1 }],
      }),
    ).toThrow(BomExplodeError);

    const cyclic = graphOf([
      { itemId: 'a', lines: [{ componentItemId: 'b', quantity: 1 }] },
      { itemId: 'b', lines: [{ componentItemId: 'a', quantity: 1 }] },
    ]);
    expect(() => assertAcyclicBomGraph(cyclic)).toThrow(
      'manufacturing.bom.cycle',
    );
    expect(() => explodeBomToLeaves(cyclic, 'a', 1)).toThrow(
      'manufacturing.bom.cycle',
    );
  });

  it('rejects explode past max depth', () => {
    const nodes: Array<{
      itemId: string;
      lines: Array<{ componentItemId: string; quantity: number }>;
    }> = [];
    for (let i = 0; i <= MAX_BOM_DEPTH; i += 1) {
      nodes.push({
        itemId: `n${i}`,
        lines: [
          {
            componentItemId: i === MAX_BOM_DEPTH ? 'leaf' : `n${i + 1}`,
            quantity: 1,
          },
        ],
      });
    }
    const graph = graphOf(nodes);
    expect(() => explodeBomToLeaves(graph, 'n0', 1)).toThrow(
      'manufacturing.bom.maxDepth',
    );
  });

  it('rejects root without active BOM', () => {
    expect(() => explodeBomToLeaves(new Map(), 'fg', 1)).toThrow(
      'manufacturing.bom.rootNoActive',
    );
  });

  it('STOP_AT_MAKE stops on make-parts with active BOM', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        outputQuantity: 1,
        lines: [
          { componentItemId: 'sub', quantity: 2 },
          { componentItemId: 'raw', quantity: 1 },
        ],
      },
      {
        itemId: 'sub',
        outputQuantity: 1,
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    const rows = explodeBomToLeaves(
      graph,
      'fg',
      4,
      BomExplosionMode.STOP_AT_MAKE,
    );
    expect(rows).toEqual([
      { itemId: 'raw', quantity: 4 },
      { itemId: 'sub', quantity: 8 },
    ]);
  });

  it('STOP_AT_MAKE still flattens when LEAF mode is explicit', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [{ componentItemId: 'sub', quantity: 2 }],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    expect(
      explodeBomToLeaves(graph, 'fg', 2, BomExplosionMode.LEAF),
    ).toEqual([{ itemId: 'leaf', quantity: 12 }]);
  });

  it('level-nets intermediate supply before cascading LEAF demand', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [{ componentItemId: 'sub', quantity: 2 }],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    // FG×2 → sub gross 4; supply 1 → explode 3 → leaf 9
    const supply = new Map([['sub', 1]]);
    expect(
      explodeBomWithLevelNetting(
        graph,
        'fg',
        2,
        BomExplosionMode.LEAF,
        supply,
      ),
    ).toEqual([{ itemId: 'leaf', quantity: 9 }]);
    expect(supply.get('sub')).toBe(0);
  });

  it('level-net covers full intermediate demand (no child cascade)', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [{ componentItemId: 'sub', quantity: 2 }],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    const supply = new Map([['sub', 10]]);
    expect(
      explodeBomWithLevelNetting(
        graph,
        'fg',
        2,
        BomExplosionMode.LEAF,
        supply,
      ),
    ).toEqual([]);
    expect(supply.get('sub')).toBe(6);
  });

  it('level-net does not consume root supply', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [{ componentItemId: 'leaf', quantity: 1 }],
      },
    ]);
    const supply = new Map([['fg', 100]]);
    expect(
      explodeBomWithLevelNetting(
        graph,
        'fg',
        5,
        BomExplosionMode.LEAF,
        supply,
      ),
    ).toEqual([{ itemId: 'leaf', quantity: 5 }]);
    expect(supply.get('fg')).toBe(100);
  });

  it('STOP_AT_MAKE level-net path matches plain explode (no mid consume)', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [
          { componentItemId: 'sub', quantity: 2 },
          { componentItemId: 'raw', quantity: 1 },
        ],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 3 }],
      },
    ]);
    const supply = new Map([['sub', 100]]);
    expect(
      explodeBomWithLevelNetting(
        graph,
        'fg',
        4,
        BomExplosionMode.STOP_AT_MAKE,
        supply,
      ),
    ).toEqual([
      { itemId: 'raw', quantity: 4 },
      { itemId: 'sub', quantity: 8 },
    ]);
    expect(supply.get('sub')).toBe(100);
  });

  it('shares intermediate supply across sibling branches', () => {
    const graph = graphOf([
      {
        itemId: 'fg',
        lines: [
          { componentItemId: 'sub', quantity: 2 },
          { componentItemId: 'sub', quantity: 2 },
        ],
      },
      {
        itemId: 'sub',
        lines: [{ componentItemId: 'leaf', quantity: 1 }],
      },
    ]);
    // Two lines each qty 2 at demand 1 → sub gross 4; supply 3 → explode 1 leaf
    const supply = new Map([['sub', 3]]);
    expect(
      explodeBomWithLevelNetting(
        graph,
        'fg',
        1,
        BomExplosionMode.LEAF,
        supply,
      ),
    ).toEqual([{ itemId: 'leaf', quantity: 1 }]);
    expect(supply.get('sub')).toBe(0);
  });
});
