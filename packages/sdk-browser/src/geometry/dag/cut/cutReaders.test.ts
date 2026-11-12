// What a pass beside the cut reads of its tables (`cutReaders`): the placement tree's shape, which
// the shadow views' descent reads every frame, is made once a tree — the same object at every read
// of any cut over it —, a packing's next tree its own, none without a tree or once the cut is gone.
// Defect this test catches: a shape made anew at each read (an allocation a read, five reads a
// frame), or one kept from a tree the packing no longer holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutReaders } from './cutReaders.ts'
import { placementTreeShape, type PlacementTree } from '../placement/placementTree.ts'
import type { DagResources } from '../resources.ts'

const table = { view: {} as GPUTextureView }

/** A cut's resources, over `packed`: only what its readers read. */
const resourcesOf = (packed: { placementTree?: PlacementTree }) =>
  ({
    cutTables: { nodes: table, clusters: table, cold: table },
    frames: { rows: table, worlds: table },
    treeTable: table,
    packed: Object.assign(packed, {
      worldCount: 5000,
      cutLinks: [],
      recordShift: new Uint32Array(1),
      recordCount: 1,
      infoShift: new Uint32Array(1),
      infoCount: 1,
    }),
    levelSizes: new Uint32Array(4),
    uniformData: new Uint32Array(4),
    pageCount: 1,
    blockCount: 1,
    listCap: 1,
    listCaps: {},
  }) as unknown as DagResources

/** The shape `tree`'s levels say: its cells, every level above its groups, then its groups. */
const shapeOf = (tree: PlacementTree) => {
  const groups = tree.levels.at(-1)!
  return { cells: groups.base, groups: groups.count }
}

test('a cut reads its placement tree’s shape as one object a tree, however often it is read', () => {
  const tree = placementTreeShape({ members: 200, worlds: 200 }, 0)!
  const packed: { placementTree?: PlacementTree } = { placementTree: tree }
  const { cutTables } = cutReaders({ resources: resourcesOf(packed) }, () => true)
  const first = cutTables()!.descent.tree
  assert.deepEqual(first, shapeOf(tree))
  assert.equal(cutTables()!.descent.tree, first, 'the next read hands the same shape')
  const other = cutReaders({ resources: resourcesOf({ placementTree: tree }) }, () => true)
  assert.equal(other.cutTables()!.descent.tree, first, 'another cut over the tree too')
  // The packing takes a deeper tree: its own shape, made once in turn.
  const grown = placementTreeShape({ members: 5000, worlds: 5000 }, 0)!
  packed.placementTree = grown
  const next = cutTables()!.descent.tree
  assert.deepEqual(next, shapeOf(grown))
  assert.notDeepEqual(next, first)
  assert.equal(cutTables()!.descent.tree, next)
  packed.placementTree = undefined
  assert.equal(cutTables()!.descent.tree, undefined, 'no tree, no shape')
  assert.equal(cutReaders({ resources: resourcesOf(packed) }, () => false).cutTables(), undefined)
})
